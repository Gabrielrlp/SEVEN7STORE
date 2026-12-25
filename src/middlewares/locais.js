import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import * as Catalogo from '../models/Catalogo.js';
import * as Configuracao from '../models/Configuracao.js';
import * as Produto from '../models/Produto.js';
import * as imagens from '../services/imagens.js';
import { parcela, precoPix } from '../services/precos.js';
import * as formatos from '../utils/formatos.js';

const PUBLICO = path.resolve(import.meta.dirname, '../../public');
const versoes = new Map();
/** Endereço do arquivo com a versão do conteúdo, para o navegador poder guardar por muito tempo. */
function asset(arquivo) {
  if (!env.producao) return `/${arquivo}?v=${Math.floor(statSync(path.join(PUBLICO, arquivo)).mtimeMs)}`;
  if (!versoes.has(arquivo)) versoes.set(arquivo, createHash('sha256').update(readFileSync(path.join(PUBLICO, arquivo))).digest('hex').slice(0, 10));
  return `/${arquivo}?v=${versoes.get(arquivo)}`;
}

const NOME_ICONE = /^[a-z-]+$/;
/** Funções disponíveis em todas as views. Só formatação: nenhuma regra de negócio. */
export const ajudantes = {
  ...formatos,
  asset,
  urlImagem: imagens.url,
  srcset: imagens.srcset,
  parcela,
  precoPix,
  MAX_IMAGENS: Produto.MAX_IMAGENS,
  icone: nome => NOME_ICONE.test(nome) ? `<svg class="ic" aria-hidden="true" focusable="false"><use href="${asset('icones.svg')}#${nome}"></use></svg>` : '',
  comPagina: (query, pagina) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...query, pagina })) for (const x of [v].flat()) if (typeof x !== 'object' && x !== '') p.append(k, x);
    return `?${p}`;
  }
};

const semNumero = '/contato';
export const linkWhatsapp = (cfg, texto = '') => cfg.whatsapp ? `https://wa.me/55${cfg.whatsapp}${texto ? `?text=${encodeURIComponent(texto)}` : ''}` : semNumero;

/** Mensagem que aparece uma vez, na página seguinte. */
export const avisarNaProxima = (req, texto, tipo = 'ok') => { req.session.aviso = { texto, tipo }; };
export function consumirAviso(req) {
  const aviso = req.session?.aviso || null;
  if (aviso) delete req.session.aviso;
  return aviso;
}

export async function locaisLoja(req, res, next) {
  const cfg = await Configuracao.carregar();
  const carrinho = req.session.carrinho || [];
  Object.assign(res.locals, {
    cfg,
    menu: await Catalogo.menu(),
    logado: Boolean(req.session.clienteId),
    qtdCarrinho: carrinho.reduce((s, i) => s + i.quantidade, 0),
    zap: texto => linkWhatsapp(cfg, texto),
    caminho: req.path,
    urlCanonica: env.url + req.path,
    urlSite: env.url,
    busca: '',
    aviso: req.method === 'GET' && req.accepts('html') ? consumirAviso(req) : null
  });
  next();
}
