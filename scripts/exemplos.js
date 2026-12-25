// Catálogo de demonstração, para ver a loja funcionando antes do cadastro real. Não roda em produção.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pool, q, um } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import * as Estoque from '../src/models/Estoque.js';
import * as Produto from '../src/models/Produto.js';
import * as imagens from '../src/services/imagens.js';

if (env.producao) throw new Error('Os exemplos não podem ser instalados em produção.');
if (await um('SELECT id FROM produtos LIMIT 1')) throw new Error('Já existem produtos cadastrados. Nada foi alterado.');

const PASTA = path.join(import.meta.dirname, '../database/exemplos');
const imagem = async (nome, tipo) => imagens.salvar(await readFile(path.join(PASTA, `${nome}.jpg`)), tipo);

for (const [i, [nome, slug]] of [['Nike', 'nike'], ['Adidas', 'adidas'], ['Puma', 'puma']].entries()) {
  await q('INSERT IGNORE INTO marcas (nome, slug, no_menu, ordem) VALUES (?, ?, 1, ?)', [nome, slug, i + 1]);
}
const id = async (tabela, slug, pai = null) => slug && (await um(`SELECT id FROM ${tabela} WHERE slug = ? ${tabela === 'categorias' ? 'AND pai_id <=> ?' : ''}`, tabela === 'categorias' ? [slug, pai] : [slug])).id;

const ROUPA = ['p', 'm', 'g', 'gg'], CALCA = ['38', '40', '42', '44'], TENIS = ['38', '39', '40', '41', '42'];
const LISTA = [
  ['Camiseta oversize Seven (exemplo)', 'camisas', 'oversize', null, 9990, null, ['preto', 'branco'], ROUPA, ['camiseta', 'camiseta-branca'], { lancamento: 1, mostrar_estoque: 1, tabela_medidas: 'Tamanho | Largura (cm) | Comprimento (cm)\nP | 56 | 72\nM | 58 | 74\nG | 60 | 76\nGG | 62 | 78' }],
  ['Calça baggy jeans stone (exemplo)', 'calcas', 'baggy', null, 22990, 18990, ['azul'], CALCA, ['baggy'], { peso_g: 700 }],
  ['Calça cargo preta (exemplo)', 'calcas', 'cargo', null, 17990, null, ['preto'], CALCA, ['cargo'], { lancamento: 1, peso_g: 650 }],
  ['Tênis Nike (exemplo)', 'tenis', null, 'nike', 39990, null, ['branco'], TENIS, ['tenis-a'], { destaque: 1, peso_g: 1100, altura_cm: 13, largura_cm: 22, comprimento_cm: 34 }],
  ['Tênis Adidas (exemplo)', 'tenis', null, 'adidas', 44990, 37990, ['preto'], TENIS, ['tenis-b'], { peso_g: 1100, altura_cm: 13, largura_cm: 22, comprimento_cm: 34 }],
  ['Moletom canguru off white (exemplo)', 'moletons', 'canguru', null, 21990, null, ['off-white'], ROUPA, ['moletom'], { lancamento: 1, peso_g: 800 }],
  ['Jorts azul (exemplo)', 'bermudas', 'jorts', null, 14490, null, ['azul'], CALCA, ['jorts'], { lancamento: 1, peso_g: 450 }],
  ['Corrente cravejada (exemplo)', 'acessorios', 'correntes', null, 5990, null, ['prata'], ['unico'], ['corrente'], { peso_g: 100 }],
  ['Conjunto moletom cinza (exemplo)', 'conjuntos', null, null, 28990, null, ['cinza'], ROUPA, ['conjunto'], { destaque: 1, peso_g: 1300 }],
  ['Chinelo slide preto (exemplo)', 'chinelos', null, null, 7990, null, ['preto'], TENIS, ['chinelo'], { peso_g: 400 }],
  ['Kit 3 meias cano alto (exemplo)', 'outros', 'meias', null, 3990, null, ['branco'], ['unico'], ['meias'], { peso_g: 150 }]
];

for (const [nome, cat, sub, marca, preco, promo, cores, tamanhos, fotos, extra] of LISTA) {
  const categoria_id = await id('categorias', cat);
  const produtoId = await Produto.criar({
    nome, descricao: 'Produto de demonstração.\n\nEscreva aqui o tecido, o caimento e os cuidados com a peça.', categoria_id, subcategoria_id: sub ? await id('categorias', sub, categoria_id) : null,
    marca_id: marca ? await id('marcas', marca) : null, preco, preco_promocional: promo, promocao: promo ? 1 : 0, ativo: 1, ...extra
  });
  const arquivos = fotos.length > 1 ? fotos.flatMap(f => [`${f}-1`, `${f}-2`]) : [1, 2, 3].map(n => `${fotos[0]}-${n}`);
  for (const a of arquivos) await Produto.adicionarImagem(produtoId, await imagem(a, 'produto'), null);
  if (cores.length > 1) for (const [i, foto] of (await Produto.imagens(produtoId)).entries()) await Produto.definirCorImagem(produtoId, foto.id, await id('cores', cores[Math.floor(i / 2)]));
  for (const [c, cor] of cores.entries()) for (const [t, tamanho] of tamanhos.entries()) {
    const v = await Produto.criarVariacao(produtoId, { tamanho_id: await id('tamanhos', tamanho), cor_id: await id('cores', cor), estoque_minimo: 2 });
    const n = (t * 3 + c * 5 + produtoId) % 9;
    if (n) await Estoque.movimentar({ variacaoId: v, tipo: 'entrada', quantidade: n, motivo: 'Estoque de demonstração' });
  }
}

for (const [i, [titulo, nome, link]] of [['Lançamentos', 'lancamentos', '/lancamentos'], ['Promoções', 'promocoes', '/promocoes'], ['Tênis', 'tenis', '/categoria/tenis']].entries()) {
  await q('INSERT INTO banners (titulo, imagem, imagem_celular, link, ordem) VALUES (?, ?, ?, ?, ?)', [titulo, await imagem(`banner-${nome}`, 'banner'), await imagem(`banner-${nome}-celular`, 'bannerCelular'), link, i + 1]);
}
await q("INSERT INTO cupons (codigo, tipo, valor) VALUES ('SEVEN10', 'percentual', 10)");
for (const [i, [nome, ufs, valor, min, max]] of [['Entrega MG (exemplo)', 'MG', 1990, 3, 6], ['Entrega Sul, Sudeste e Centro-Oeste (exemplo)', 'SP,RJ,ES,PR,SC,RS,GO,DF,MS,MT', 2990, 5, 10], ['Entrega Norte e Nordeste (exemplo)', 'AC,AL,AM,AP,BA,CE,MA,PA,PB,PE,PI,RN,RO,RR,SE,TO', 4490, 8, 15]].entries()) {
  await q('INSERT INTO frete_regras (nome, ufs, valor, prazo_min, prazo_max, ordem) VALUES (?, ?, ?, ?, ?, ?)', [nome, ufs, valor, min, max, i + 1]);
}
console.log(`${LISTA.length} produtos, 3 banners, 1 cupom e 3 regras de frete de exemplo criados.`);
await pool.end();
