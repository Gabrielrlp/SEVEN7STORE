import { em, paginar, q, transacao, um } from '../config/db.js';
import { slug as criarSlug } from '../utils/formatos.js';

export const POR_PAGINA = 24;
export const MAX_IMAGENS = 5;
const CARD = `v.id, v.nome, v.slug, v.preco, v.preco_final, v.lancamento, v.imagem, v.estoque_total, v.categoria_slug, v.categoria`;

const ORDENS = {
  vendidos: 'v.vendidos DESC, v.criado_em DESC, v.id DESC',
  menor: 'v.preco_final, v.id',
  maior: 'v.preco_final DESC, v.id',
  nome: 'v.nome, v.id',
  recentes: 'v.criado_em DESC, v.id DESC'
};
export const ORDENACOES = { vendidos: 'Mais vendidos', menor: 'Menor preço', maior: 'Maior preço', nome: 'Nome', recentes: 'Mais recentes' };

/** Condições do WHERE. `sem` deixa um filtro de fora, para contar as opções que ainda podem ser marcadas nele. */
function condicoes(f, sem) {
  const onde = ['1 = 1'], valores = [];
  const usar = (sql, ...v) => { onde.push(sql); valores.push(...v); };

  if (f.categoriaId) usar('v.categoria_id = ?', f.categoriaId);
  if (f.subcategoriaId) usar('v.subcategoria_id = ?', f.subcategoriaId);
  if (f.colecao === 'lancamentos') usar('v.lancamento = 1');
  if (f.colecao === 'mais-vendidos') usar('v.vendidos > 0');
  if (f.colecao === 'promocoes') usar('v.preco_final < v.preco');
  for (const palavra of (f.busca || '').split(/\s+/).filter(Boolean).slice(0, 6)) {
    const termo = `%${palavra.replace(/[\\%_]/g, '\\$&')}%`;
    usar("CONCAT_WS(' ', v.nome, v.categoria, v.subcategoria, v.marca) LIKE ?", termo);
  }
  if (f.categoria?.length && sem !== 'categoria') {
    usar(`(v.categoria_slug IN (${em(f.categoria)}) OR CONCAT(v.categoria_slug, '.', v.subcategoria_slug) IN (${em(f.categoria)}))`, ...f.categoria, ...f.categoria);
  }
  if (f.marca?.length && sem !== 'marca') usar(`v.marca_slug IN (${em(f.marca)})`, ...f.marca);

  // Cor e tamanho precisam existir na mesma variação: "preto, M" não pode trazer um M que só existe em branco.
  const cor = sem === 'cor' ? [] : f.cor || [], tamanho = sem === 'tamanho' ? [] : f.tamanho || [];
  if (cor.length || tamanho.length) {
    usar(`EXISTS (SELECT 1 FROM produto_variacoes pv JOIN cores co ON co.id = pv.cor_id JOIN tamanhos t ON t.id = pv.tamanho_id
      WHERE pv.produto_id = v.id AND pv.ativo = 1
      ${cor.length ? `AND co.slug IN (${em(cor)})` : ''} ${tamanho.length ? `AND t.slug IN (${em(tamanho)})` : ''})`, ...cor, ...tamanho);
  }
  if (f.min) usar('v.preco_final >= ?', f.min);
  if (f.max) usar('v.preco_final <= ?', f.max);
  return { onde: onde.join(' AND '), valores };
}

async function comTamanhos(produtos) {
  if (!produtos.length) return produtos;
  const linhas = await q(`SELECT DISTINCT pv.produto_id, t.nome, t.ordem FROM produto_variacoes pv JOIN tamanhos t ON t.id = pv.tamanho_id
    WHERE pv.ativo = 1 AND pv.estoque > 0 AND pv.produto_id IN (${em(produtos)}) ORDER BY t.ordem`, produtos.map(p => p.id));
  return produtos.map(p => ({ ...p, tamanhos: linhas.filter(l => l.produto_id === p.id).map(l => l.nome) }));
}

export async function listar(filtros, { ordem = 'vendidos', pagina = 1, porPagina = POR_PAGINA } = {}) {
  const { onde, valores } = condicoes(filtros);
  const [linhas, contagem] = await Promise.all([
    q(`SELECT ${CARD} FROM vw_catalogo v WHERE ${onde} ORDER BY v.estoque_total = 0, ${ORDENS[ordem] || ORDENS.vendidos} LIMIT ? OFFSET ?`,
      [...valores, ...paginar(pagina, porPagina)]),
    um(`SELECT COUNT(*) AS n FROM vw_catalogo v WHERE ${onde}`, valores)
  ]);
  return { produtos: await comTamanhos(linhas), total: contagem.n, paginas: Math.max(Math.ceil(contagem.n / porPagina), 1) };
}

/** Opções do filtro lateral com a contagem de produtos de cada uma. */
export async function facetas(filtros) {
  const variacao = (tabela, coluna, sem) => {
    const c = condicoes(filtros, sem);
    // Conta só as variações que também atendem ao outro filtro (cor x tamanho).
    const outro = sem === 'cor' ? ['tamanhos', 'tamanho_id', filtros.tamanho] : ['cores', 'cor_id', filtros.cor];
    const extra = outro[2]?.length ? `AND pv.${outro[1]} IN (SELECT id FROM ${outro[0]} WHERE slug IN (${em(outro[2])}))` : '';
    return q(`SELECT x.slug, x.nome, ${tabela === 'cores' ? 'x.hex,' : ''} COUNT(DISTINCT v.id) AS n
      FROM vw_catalogo v JOIN produto_variacoes pv ON pv.produto_id = v.id AND pv.ativo = 1 ${extra} JOIN ${tabela} x ON x.id = pv.${coluna}
      WHERE ${c.onde} GROUP BY x.id ORDER BY x.ordem, x.nome`, [...(outro[2] || []), ...c.valores]);
  };
  const cat = condicoes(filtros, 'categoria'), mar = condicoes(filtros, 'marca');
  const porSub = Boolean(filtros.categoriaId);
  const [categoria, cor, tamanho, marca] = await Promise.all([
    filtros.subcategoriaId ? [] : porSub
      ? q(`SELECT CONCAT(v.categoria_slug, '.', v.subcategoria_slug) AS slug, v.subcategoria AS nome, COUNT(*) AS n FROM vw_catalogo v
          WHERE v.subcategoria_id IS NOT NULL AND ${cat.onde} GROUP BY 1, 2 ORDER BY 2`, cat.valores)
      : q(`SELECT v.categoria_slug AS slug, v.categoria AS nome, COUNT(*) AS n FROM vw_catalogo v WHERE ${cat.onde} GROUP BY 1, 2 ORDER BY 2`, cat.valores),
    variacao('cores', 'cor_id', 'cor'),
    variacao('tamanhos', 'tamanho_id', 'tamanho'),
    q(`SELECT v.marca_slug AS slug, v.marca AS nome, COUNT(*) AS n FROM vw_catalogo v WHERE v.marca_id IS NOT NULL AND ${mar.onde} GROUP BY 1, 2 ORDER BY 2`, mar.valores)
  ]);
  return { categoria, cor, tamanho, marca };
}

export async function vitrine(colecao, limite = 8) {
  const { produtos } = await listar({ colecao }, { ordem: colecao === 'lancamentos' ? 'recentes' : 'vendidos', porPagina: limite });
  return produtos;
}

export async function destaques(limite = 8) {
  return comTamanhos(await q(`SELECT ${CARD} FROM vw_catalogo v WHERE v.destaque = 1 ORDER BY v.estoque_total = 0, v.atualizado_em DESC LIMIT ?`, [String(limite)]));
}

export const porSlug = slug => um('SELECT * FROM vw_catalogo WHERE slug = ?', [slug]);
export const imagens = produtoId => q('SELECT * FROM produto_imagens WHERE produto_id = ? ORDER BY ordem, id', [produtoId]);

export const variacoes = (produtoId, soAtivas = true) => q(`SELECT pv.*, t.nome AS tamanho, c.nome AS cor, c.hex
  FROM produto_variacoes pv JOIN tamanhos t ON t.id = pv.tamanho_id JOIN cores c ON c.id = pv.cor_id
  WHERE pv.produto_id = ? ${soAtivas ? 'AND pv.ativo = 1' : ''} ORDER BY t.ordem, t.nome, c.ordem, c.nome`, [produtoId]);

export async function similares(produto, limite = 8) {
  return comTamanhos(await q(`SELECT ${CARD} FROM vw_catalogo v WHERE v.id <> ?
    ORDER BY v.estoque_total = 0, v.categoria_id = ? DESC, (v.subcategoria_id <=> ?) DESC, v.vendidos DESC, v.id DESC LIMIT ?`,
    [produto.id, produto.categoria_id, produto.subcategoria_id, String(limite)]));
}

/** Itens do carrinho com preço, estoque e medidas atuais. Some o que saiu do catálogo. */
export async function itensPorVariacao(ids) {
  if (!ids.length) return [];
  return q(`SELECT pv.id AS variacao_id, pv.estoque, t.nome AS tamanho, c.nome AS cor,
      v.id AS produto_id, v.nome, v.slug, v.imagem, v.preco, v.preco_final, v.mostrar_estoque,
      v.peso_g, v.altura_cm, v.largura_cm, v.comprimento_cm
    FROM produto_variacoes pv JOIN vw_catalogo v ON v.id = pv.produto_id
    JOIN tamanhos t ON t.id = pv.tamanho_id JOIN cores c ON c.id = pv.cor_id
    WHERE pv.ativo = 1 AND pv.id IN (${em(ids)})`, ids);
}

/** Vendidos vem sempre dos pedidos confirmados; não existe campo para digitar. */
export function recalcularVendidos(produtoIds) {
  const ids = [...new Set(produtoIds)];
  return q(`UPDATE produtos p SET p.atualizado_em = p.atualizado_em, p.vendidos = (
      SELECT COALESCE(SUM(GREATEST(CAST(i.quantidade AS SIGNED) - CAST(i.em_estoque AS SIGNED), 0)), 0)
      FROM pedido_itens i JOIN pedidos o ON o.id = i.pedido_id
      WHERE i.produto_id = p.id AND o.status IN ('pago','em_separacao','enviado','entregue'))
    WHERE p.id IN (${em(ids)})`, ids);
}

export const paraSitemap = () => q('SELECT slug, atualizado_em FROM vw_catalogo ORDER BY id');

// Painel -------------------------------------------------------------------

export async function listarAdmin({ busca = '', categoria = null, situacao = '', pagina = 1 }) {
  const onde = ['p.excluido_em IS NULL'], valores = [];
  if (busca) { onde.push('p.nome LIKE ?'); valores.push(`%${busca.replace(/[\\%_]/g, '\\$&')}%`); }
  if (categoria) { onde.push('p.categoria_id = ?'); valores.push(categoria); }
  if (situacao === 'ativos') onde.push('p.ativo = 1');
  if (situacao === 'ocultos') onde.push('p.ativo = 0');
  if (situacao === 'sem-estoque') onde.push('(SELECT COALESCE(SUM(estoque), 0) FROM produto_variacoes WHERE produto_id = p.id AND ativo = 1) = 0');
  const sql = onde.join(' AND ');
  const [produtos, { n }] = await Promise.all([
    q(`SELECT p.id, p.nome, p.slug, p.ativo, p.lancamento, p.destaque, p.promocao, p.vendidos, v.preco, v.preco_final, c.nome AS categoria,
        (SELECT arquivo FROM produto_imagens WHERE produto_id = p.id ORDER BY ordem, id LIMIT 1) AS imagem,
        (SELECT COALESCE(SUM(estoque), 0) FROM produto_variacoes WHERE produto_id = p.id AND ativo = 1) AS estoque
      FROM produtos p JOIN vw_precos v ON v.id = p.id JOIN categorias c ON c.id = p.categoria_id
      WHERE ${sql} ORDER BY p.id DESC LIMIT ? OFFSET ?`, [...valores, ...paginar(pagina, 30)]),
    um(`SELECT COUNT(*) AS n FROM produtos p WHERE ${sql}`, valores)
  ]);
  return { produtos, total: n, paginas: Math.max(Math.ceil(n / 30), 1) };
}

export const porId = id => um('SELECT * FROM produtos WHERE id = ? AND excluido_em IS NULL', [id]);

async function slugLivre(nome, ignorarId = 0) {
  const base = criarSlug(nome) || 'produto';
  for (let n = 1; ; n++) {
    const tentativa = n === 1 ? base : `${base}-${n}`;
    if (!await um('SELECT id FROM produtos WHERE slug = ? AND id <> ?', [tentativa, ignorarId])) return tentativa;
  }
}

const CAMPOS = ['nome', 'descricao', 'tabela_medidas', 'categoria_id', 'subcategoria_id', 'marca_id', 'preco', 'preco_promocional', 'custo',
  'peso_g', 'altura_cm', 'largura_cm', 'comprimento_cm', 'mostrar_estoque', 'lancamento', 'destaque', 'promocao', 'ativo'];

export async function criar(dados) {
  const campos = CAMPOS.filter(c => dados[c] !== undefined);
  const { insertId } = await q(`INSERT INTO produtos (slug, ${campos.join(', ')}) VALUES (?, ${em(campos)})`,
    [await slugLivre(dados.nome), ...campos.map(c => dados[c])]);
  return insertId;
}

export async function atualizar(id, dados) {
  const campos = CAMPOS.filter(c => dados[c] !== undefined);
  await q(`UPDATE produtos SET ${campos.map(c => `${c} = ?`).join(', ')} WHERE id = ?`, [...campos.map(c => dados[c]), id]);
}

/** O endereço (slug) não muda ao editar o nome, para não quebrar links já compartilhados. */
export const duplicar = id => transacao(async () => {
  const original = await porId(id);
  const novo = await criar({ ...original, nome: `${original.nome} (cópia)`.slice(0, 140), ativo: 0 });
  await q(`INSERT INTO produto_variacoes (produto_id, tamanho_id, cor_id, estoque, estoque_minimo)
    SELECT ?, tamanho_id, cor_id, 0, estoque_minimo FROM produto_variacoes WHERE produto_id = ? AND ativo = 1`, [novo, id]);
  await q('INSERT INTO produto_imagens (produto_id, arquivo, alt, ordem) SELECT ?, arquivo, alt, ordem FROM produto_imagens WHERE produto_id = ?', [novo, id]);
  return novo;
});

export const definirAtivo = (id, ativo) => q('UPDATE produtos SET ativo = ? WHERE id = ?', [ativo ? 1 : 0, id]);

/** Exclusão lógica: pedidos antigos continuam apontando para o produto. */
export const excluir = id => q("UPDATE produtos SET ativo = 0, excluido_em = UTC_TIMESTAMP(), slug = CONCAT('excluido-', id) WHERE id = ?", [id]);

export const variacaoPorId = id => um('SELECT * FROM produto_variacoes WHERE id = ?', [id]);
export const criarVariacao = async (produtoId, { tamanho_id, cor_id, estoque_minimo }) => {
  await q(`INSERT INTO produto_variacoes (produto_id, tamanho_id, cor_id, estoque_minimo) VALUES (?, ?, ?, ?) AS n
    ON DUPLICATE KEY UPDATE ativo = 1, estoque_minimo = n.estoque_minimo`, [produtoId, tamanho_id, cor_id, estoque_minimo]);
  return (await um('SELECT id FROM produto_variacoes WHERE produto_id = ? AND tamanho_id = ? AND cor_id = ?', [produtoId, tamanho_id, cor_id])).id;
};
export const atualizarVariacao = (id, { ativo, estoque_minimo }) => q('UPDATE produto_variacoes SET ativo = ?, estoque_minimo = ? WHERE id = ?', [ativo ? 1 : 0, estoque_minimo, id]);

export const adicionarImagem = (produtoId, arquivo, alt) => q(`INSERT INTO produto_imagens (produto_id, arquivo, alt, ordem)
  SELECT ?, ?, ?, COALESCE(MAX(ordem), 0) + 1 FROM produto_imagens WHERE produto_id = ?`, [produtoId, arquivo, alt, produtoId]);
/** Remove a foto e devolve o nome do arquivo quando nenhum outro produto (cópia) ainda o usa. */
export async function removerImagem(produtoId, imagemId) {
  const imagem = await um('SELECT arquivo FROM produto_imagens WHERE id = ? AND produto_id = ?', [imagemId, produtoId]);
  if (!imagem) return null;
  await q('DELETE FROM produto_imagens WHERE id = ?', [imagemId]);
  return await um('SELECT id FROM produto_imagens WHERE arquivo = ? LIMIT 1', [imagem.arquivo]) ? null : imagem.arquivo;
}
export async function ordenarImagens(produtoId, ids) {
  for (const [i, id] of ids.entries()) await q('UPDATE produto_imagens SET ordem = ? WHERE id = ? AND produto_id = ?', [i + 1, id, produtoId]);
}

/** Busca usada ao registrar uma venda manual. */
export const buscarVariacoes = termo => q(`SELECT pv.id, p.nome, t.nome AS tamanho, c.nome AS cor, pv.estoque, v.preco_final
  FROM produto_variacoes pv JOIN produtos p ON p.id = pv.produto_id JOIN vw_precos v ON v.id = p.id
  JOIN tamanhos t ON t.id = pv.tamanho_id JOIN cores c ON c.id = pv.cor_id
  WHERE p.excluido_em IS NULL AND pv.ativo = 1 AND pv.estoque > 0 AND p.nome LIKE ? ORDER BY p.nome, t.ordem LIMIT 40`, [`%${termo.replace(/[\\%_]/g, '\\$&')}%`]);
