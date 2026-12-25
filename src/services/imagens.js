import { randomBytes } from 'node:crypto';
import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { env } from '../config/env.js';
import { ErroNegocio } from '../utils/erros.js';

export const PASTA = path.join(env.storage, 'midia');
export const LARGURAS = { produto: [480, 1000, 1600], banner: [960, 1920], bannerCelular: [480, 900] };
export const TAMANHO_MAXIMO = 8 * 1024 * 1024;

// Confere os primeiros bytes do arquivo. A extensão e o tipo informados pelo navegador não valem como prova.
function formato(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/**
 * Regrava a imagem em WebP nos tamanhos usados pelo site. Como o arquivo original é descartado, qualquer código
 * escondido nele e os metadados (local da foto, aparelho) não chegam ao site.
 */
export async function salvar(buffer, tipo) {
  const recusado = new ErroNegocio('Envie uma imagem JPG, PNG ou WebP válida.', { campos: { imagem: 'Arquivo inválido.' } });
  if (!formato(buffer)) throw recusado;
  const nome = randomBytes(12).toString('hex');
  await mkdir(PASTA, { recursive: true });
  try {
    const base = sharp(buffer, { limitInputPixels: 50_000_000, failOn: 'error' }).rotate();
    await Promise.all(LARGURAS[tipo].map(w => base.clone().resize({ width: w, withoutEnlargement: true }).webp({ quality: 82 }).toFile(path.join(PASTA, `${nome}-${w}.webp`))));
  } catch {
    await remover(nome);
    throw recusado;
  }
  return nome;
}

export async function remover(nome) {
  if (!/^[a-f0-9]{24}$/.test(nome || '')) return;
  const arquivos = await readdir(PASTA).catch(() => []);
  await Promise.all(arquivos.filter(a => a.startsWith(`${nome}-`)).map(a => rm(path.join(PASTA, a), { force: true })));
}

export const url = (nome, largura) => `/midia/${nome}-${largura}.webp`;
export const srcset = (nome, tipo) => LARGURAS[tipo].map(w => `${url(nome, w)} ${w}w`).join(', ');
