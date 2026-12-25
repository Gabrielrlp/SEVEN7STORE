import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test, { before, beforeEach, mock } from 'node:test';
import { app, COMPRADOR, comprar, Configuracao, criarCliente, criarFrete, criarProduto, limpar, Navegador, q, saldo, um } from '../apoio.js';
import { env } from '../../src/config/env.js';
import * as pedidos from '../../src/services/pedidos.js';
import * as pagamentos from '../../src/services/pagamentos.js';
import supertest from 'supertest';

let produto;
before(limpar);
beforeEach(async () => {
  for (const t of ['devolucao_itens', 'devolucoes', 'pagamentos', 'pedido_historico', 'estoque_movimentos', 'avaliacoes', 'pedido_itens', 'pedidos', 'cupons', 'frete_regras', 'clientes', 'promocoes']) await q(`DELETE FROM ${t}`);
  produto = await criarProduto();
  await criarFrete();
});

test('compra por Pix: total calculado no servidor, estoque reservado e pagamento confirmado', async () => {
  const n = new Navegador();
  const { pedido, codigo } = await comprar(n, produto, { quantidade: 2 });
  // 2 x 100,00, menos 3% no Pix, mais 20,00 de frete
  assert.deepEqual([pedido.subtotal, pedido.desconto_pix, pedido.frete, pedido.total], [20000, 600, 2000, 21400]);
  assert.equal(pedido.status, 'aguardando_pagamento');
  assert.equal(await saldo(produto.variacaoId), 8);
  assert.match((await n.abrir(`/pedido/${codigo}`)).text, /data:image\/png;base64/);
  await n.enviar(`/pedido/${codigo}/simular`, { resultado: 'aprovar' });
  assert.equal((await um('SELECT status FROM pedidos')).status, 'pago');
  assert.equal((await um('SELECT vendidos FROM produtos WHERE id = ?', [produto.id])).vendidos, 2);
  // Repetir o aviso não muda nada
  await pedidos.confirmarPagamento(pedido.id);
  assert.equal(await saldo(produto.variacaoId), 8);
});

test('valores enviados pelo navegador não mudam o preço', async () => {
  const n = new Navegador();
  const { r } = await comprar(n, produto, { total: 100 });
  assert.equal(r.status, 409);
  const outro = await comprar(new Navegador(), produto, { preco: '1', subtotal: '1', desconto_pix: '9999', frete_valor: '0', status: 'pago', cliente_id: '1' });
  assert.deepEqual([outro.pedido.total, outro.pedido.status, outro.pedido.cliente_id], [11700, 'aguardando_pagamento', null]);
});

test('frete precisa ser uma opção válida para o CEP', async () => {
  const { r } = await comprar(new Navegador(), produto, { frete: 'regra-9999' });
  assert.equal(r.status, 422);
  assert.equal(await saldo(produto.variacaoId), 10);
});

test('mudança de preço no meio da compra pede nova confirmação', async () => {
  const n = new Navegador();
  await n.enviar('/carrinho', { produto_id: produto.id, tamanho_id: produto.tamanho_id, cor_id: produto.cor_id, quantidade: 1 });
  await n.enviar('/carrinho/frete', { cep: COMPRADOR.cep });
  await n.abrir('/checkout');
  const dados = { ...COMPRADOR, forma: 'pix', acao: 'confirmar', chave: n.campo('chave'), total: n.campo('total'), frete: n.resposta.text.match(/value="(regra-\d+)"/)[1] };
  await q('UPDATE produtos SET preco = 15000 WHERE id = ?', [produto.id]);
  assert.equal((await n.enviar('/checkout', dados)).status, 409);
  assert.equal(await um('SELECT id FROM pedidos'), null);
});

test('enviar o mesmo formulário duas vezes gera um pedido só', async () => {
  const cfg = await Configuracao.carregar(), chaveEnvio = crypto.randomUUID();
  const { cep, rua, numero, bairro, cidade, uf, ...comprador } = COMPRADOR;
  const envio = () => pedidos.criarDoSite({ linhas: [{ variacao_id: produto.variacaoId, quantidade: 6 }], comprador, endereco: { cep, rua, numero, bairro, cidade, uf }, forma: 'credito', frete: { nome: 'E', valor: 0, prazo: '' }, clienteId: null, chaveEnvio, totalVisto: 60000, cfg });
  const [a, b] = await Promise.all([envio(), envio()]);
  assert.equal(a.id, b.id);
  assert.equal(await saldo(produto.variacaoId), 4);
});

test('duas compras simultâneas da última peça: só uma passa', async () => {
  const ultimo = await criarProduto({ estoque: 1 }), cfg = await Configuracao.carregar();
  const { cep, rua, numero, bairro, cidade, uf, ...comprador } = COMPRADOR;
  const r = await Promise.allSettled(Array.from({ length: 6 }, () => pedidos.criarDoSite({
    linhas: [{ variacao_id: ultimo.variacaoId, quantidade: 1 }], comprador, endereco: { cep, rua, numero, bairro, cidade, uf }, forma: 'credito', frete: { nome: 'E', valor: 0, prazo: '' }, clienteId: null, chaveEnvio: crypto.randomUUID(), totalVisto: 10000, cfg
  })));
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
  assert.ok(r.filter(x => x.status === 'rejected').every(x => /esgotou/.test(x.reason.message)));
  assert.equal(await saldo(ultimo.variacaoId), 0);
});

test('cupom: aplica, conta o uso, respeita o limite e volta no cancelamento', async () => {
  await q("INSERT INTO cupons (codigo, tipo, valor, limite_uso) VALUES ('DEZ', 'percentual', 10, 1)");
  const { pedido } = await comprar(new Navegador(), produto, { cupom: 'dez', forma: 'credito' });
  assert.deepEqual([pedido.desconto_cupom, pedido.total, pedido.cupom_codigo], [1000, 11000, 'DEZ']);
  assert.equal((await um('SELECT usos FROM cupons')).usos, 1);
  const outro = await comprar(new Navegador(), produto, { cupom: 'DEZ', forma: 'credito' });
  assert.equal(outro.pedido.desconto_cupom, 0);
  await pedidos.mudarStatus(pedido.id, 'cancelado', { autor: 'Teste' });
  assert.equal((await um('SELECT usos FROM cupons')).usos, 0);
});

test('promoção por categoria e preço promocional: vale o menor', async () => {
  const preco = async () => (await um('SELECT preco_final FROM vw_catalogo WHERE id = ?', [produto.id])).preco_final;
  assert.equal(await preco(), 10000);
  await q('UPDATE produtos SET preco_promocional = 8500 WHERE id = ?', [produto.id]);
  assert.equal(await preco(), 10000, 'só vale com a promoção ligada');
  await q('UPDATE produtos SET promocao = 1 WHERE id = ?', [produto.id]);
  assert.equal(await preco(), 8500);
  await q("INSERT INTO promocoes (nome, percentual, alvo, categoria_id) VALUES ('Camisas', 20, 'categoria', ?)", [produto.categoria_id]);
  assert.equal(await preco(), 8000);
  await q('UPDATE promocoes SET fim = UTC_TIMESTAMP() - INTERVAL 1 DAY');
  assert.equal(await preco(), 8500);
});

test('pedido não pago vence e devolve o estoque; pagamento atrasado reserva de novo', async () => {
  const { pedido } = await comprar(new Navegador(), produto, { quantidade: 4 });
  assert.equal(await pedidos.cancelarVencidos(), 0);
  await q('UPDATE pedidos SET reservado_ate = UTC_TIMESTAMP() - INTERVAL 1 MINUTE');
  assert.equal(await pedidos.cancelarVencidos(), 1);
  assert.equal(await saldo(produto.variacaoId), 10);
  await pagamentos.simular(await um('SELECT * FROM pedidos'), true);
  assert.equal((await um('SELECT status FROM pedidos')).status, 'pago');
  assert.equal(await saldo(produto.variacaoId), 6);
  await pedidos.mudarStatus(pedido.id, 'cancelado', { autor: 'Teste' });
  assert.equal(await saldo(produto.variacaoId), 10);
});

test('pagamento atrasado sem estoque marca alerta e não deixa saldo negativo', async () => {
  const { pedido } = await comprar(new Navegador(), produto, { quantidade: 4 });
  await pedidos.mudarStatus(pedido.id, 'cancelado', { autor: 'Teste' });
  await q('UPDATE produto_variacoes SET estoque = 3 WHERE id = ?', [produto.variacaoId]);
  await pagamentos.simular(pedido, true);
  const depois = await um('SELECT status, alerta FROM pedidos');
  assert.equal(depois.status, 'pago');
  assert.match(depois.alerta, /sem estoque/);
  assert.equal(await saldo(produto.variacaoId), 3);
});

test('webhook: só com assinatura válida, e o valor é conferido no provedor', async () => {
  const { pedido } = await comprar(new Navegador(), produto);
  Object.assign(env.mercadoPago, { token: 'TESTE', segredoWebhook: 'segredo' });
  let valor = pedido.total / 100 - 1;
  const consulta = mock.method(globalThis, 'fetch', async () => Response.json({ id: 987, status: 'approved', external_reference: pedido.codigo, currency_id: 'BRL', transaction_amount: valor, payment_type_id: 'bank_transfer' }));
  try {
    const avisar = v1 => {
      const ts = String(Date.now());
      return supertest(app).post('/webhooks/mercadopago?data.id=987&type=payment').set('x-request-id', 'r1').set('x-signature', `ts=${ts},v1=${v1 || createHmac('sha256', 'segredo').update(`id:987;request-id:r1;ts:${ts};`).digest('hex')}`).send({ type: 'payment' });
    };
    const status = async () => (await um('SELECT status FROM pedidos')).status;
    assert.equal((await avisar('00')).status, 401);
    assert.equal(consulta.mock.callCount(), 0);
    await avisar();
    assert.equal(await status(), 'aguardando_pagamento', 'valor diferente não paga o pedido');
    valor = pedido.total / 100;
    assert.equal((await avisar()).status, 200);
    assert.equal(await status(), 'pago');
    assert.equal((await avisar()).status, 200);
    assert.equal(await saldo(produto.variacaoId), 9);
    assert.equal((await um('SELECT alerta FROM pedidos')).alerta?.includes('mais de um') ?? false, false);
    await pagamentos.aplicar({ id: '988', status: 'approved', referencia: pedido.codigo, moeda: 'BRL', valor: pedido.total, tipo: 'pix' }, 'mercadopago');
    assert.match((await um('SELECT alerta FROM pedidos')).alerta, /mais de um pagamento/);
  } finally {
    consulta.mock.restore();
    Object.assign(env.mercadoPago, { token: '', segredoWebhook: '' });
  }
});

test('pedido só abre para o dono', async () => {
  const { codigo, pedido } = await comprar(new Navegador(), produto);
  const outro = new Navegador();
  assert.equal((await outro.abrir(`/pedido/${codigo}`)).status, 404);
  assert.equal((await outro.abrir(`/pedido/${codigo}?t=errado`)).status, 404);
  assert.equal((await outro.abrir(`/pedido/${codigo}?t=${pedido.token_acesso}`)).status, 302);
  assert.equal((await outro.abrir(`/pedido/${codigo}`)).status, 200);
});

test('avaliação só depois da entrega, uma vez, e passa por moderação', async () => {
  const n = await criarCliente(), { pedido } = await comprar(n, produto);
  const dados = { pedido_id: pedido.id, produto_id: produto.id, nota: 5, texto: 'Muito boa <script>alert(1)</script>' };
  assert.equal((await n.enviar('/conta/avaliar', dados)).status, 403);
  for (const s of ['pago', 'entregue']) await pedidos.mudarStatus(pedido.id, s, { autor: 'Teste' });
  assert.equal((await n.enviar('/conta/avaliar', dados)).status, 302);
  assert.equal((await n.enviar('/conta/avaliar', dados)).status, 403);
  assert.ok(!(await n.abrir('/avaliacoes')).text.includes('Muito boa'));
  await q("UPDATE avaliacoes SET status = 'aprovada'");
  const { text } = await n.abrir('/avaliacoes');
  assert.ok(text.includes('Muito boa &lt;script&gt;') && !text.includes('<script>alert'));
});

test('troca e devolução: repõe, baixa a peça nova e reembolsa sem passar do limite', async () => {
  const n = await criarCliente(), { pedido, codigo } = await comprar(n, produto, { quantidade: 3, forma: 'credito' });
  await n.enviar(`/pedido/${codigo}/simular`, { resultado: 'aprovar' });
  await pedidos.mudarStatus(pedido.id, 'entregue', { autor: 'Teste' });
  const item = await um('SELECT id FROM pedido_itens'), funcionario = { id: null, nome: 'Teste' };
  await n.abrir(`/pedido/${codigo}`);
  assert.equal((await n.enviar(`/pedido/${codigo}/devolucao`, { tipo: 'devolucao', motivo: 'Ficou grande', [`item_${item.id}`]: 4 })).status, 422);
  assert.equal((await n.enviar(`/pedido/${codigo}/devolucao`, { tipo: 'devolucao', motivo: 'Ficou grande', [`item_${item.id}`]: 2 })).status, 302);
  const d = await um('SELECT * FROM devolucoes');
  await pedidos.resolverDevolucao(d.id, { acao: 'aprovar', funcionario });
  await assert.rejects(pedidos.resolverDevolucao(d.id, { acao: 'concluir', reporEstoque: true, reembolso: 99999999, funcionario }), /maior/);
  assert.equal(await saldo(produto.variacaoId), 7, 'o erro desfaz a reposição');
  await pedidos.resolverDevolucao(d.id, { acao: 'concluir', reporEstoque: true, reembolso: 20000, funcionario });
  assert.equal(await saldo(produto.variacaoId), 9);
  assert.equal((await um('SELECT reembolsado FROM pagamentos')).reembolsado, 20000);
  await assert.rejects(pedidos.resolverDevolucao(d.id, { acao: 'concluir', reporEstoque: true, reembolso: 1, funcionario }), /já foi resolvida/);
  const ultima = await pedidos.solicitarDevolucao(pedido.id, { tipo: 'devolucao', motivo: 'x', itens: [{ itemId: item.id, quantidade: 1 }] });
  await pedidos.resolverDevolucao(ultima, { acao: 'aprovar', funcionario });
  await pedidos.resolverDevolucao(ultima, { acao: 'concluir', reporEstoque: false, reembolso: 0, funcionario });
  assert.equal((await um('SELECT status FROM pedidos')).status, 'devolvido');
});

test('status só muda na ordem permitida', async () => {
  const { pedido } = await comprar(new Navegador(), produto);
  await assert.rejects(pedidos.mudarStatus(pedido.id, 'entregue', { autor: 'T' }), /não pode passar/);
  await pedidos.mudarStatus(pedido.id, 'cancelado', { autor: 'T' });
  await assert.rejects(pedidos.mudarStatus(pedido.id, 'cancelado', { autor: 'T' }), /não pode passar/);
  assert.equal(await saldo(produto.variacaoId), 10);
});
