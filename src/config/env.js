import { existsSync } from 'node:fs';
import path from 'node:path';

if (process.env.NODE_ENV !== 'test' && existsSync('.env')) process.loadEnvFile('.env');

const e = process.env;
const producao = e.NODE_ENV === 'production';
const teste = e.NODE_ENV === 'test';
const semBarra = url => url.replace(/\/+$/, '');

function segredo(nome) {
  const valor = e[nome] || '';
  if (valor.length >= 32) return valor;
  if (producao || !teste) {
    throw new Error(`Defina ${nome} no .env com pelo menos 32 caracteres. O .env.example mostra como gerar.`);
  }
  return `somente-para-testes-${nome}`.padEnd(48, 'x');
}

export const env = {
  producao,
  teste,
  porta: Number(e.PORT) || 3000,
  url: semBarra(e.APP_URL || 'http://localhost:3000'),
  trustProxy: Number(e.TRUST_PROXY) || 0,
  chaveApp: segredo('APP_KEY'),
  segredoSessao: segredo('SESSION_SECRET'),
  storage: path.resolve(e.STORAGE_DIR || './storage'),
  db: {
    host: e.DB_HOST || '127.0.0.1',
    port: Number(e.DB_PORT) || 3306,
    user: e.DB_USER || 'seven',
    password: e.DB_PASSWORD || '',
    database: e.DB_NAME || 'seven_store',
    ssl: e.DB_SSL === 'true' ? { minVersion: 'TLSv1.2' } : undefined,
    // Só aceita receber a chave do servidor sem TLS quando o banco está na mesma máquina ou em rede interna.
    allowPublicKeyRetrieval: ['127.0.0.1', 'localhost', undefined, ''].includes(e.DB_HOST) || e.DB_REDE_PRIVADA === 'true'
  },
  smtp: { host: e.SMTP_HOST || '', port: Number(e.SMTP_PORT) || 587, user: e.SMTP_USER || '', pass: e.SMTP_PASSWORD || '' },
  remetente: e.MAIL_FROM || 'Seven Store <nao-responda@exemplo.com.br>',
  mercadoPago: { token: e.MERCADOPAGO_ACCESS_TOKEN || '', segredoWebhook: e.MERCADOPAGO_WEBHOOK_SECRET || '' },
  melhorEnvio: {
    token: e.MELHORENVIO_TOKEN || '',
    url: semBarra(e.MELHORENVIO_URL || 'https://melhorenvio.com.br'),
    contato: e.MELHORENVIO_CONTATO || ''
  }
};

if (producao) {
  if (!env.url.startsWith('https://')) throw new Error('Em produção, APP_URL precisa começar com https://');
  if (env.mercadoPago.token && !env.mercadoPago.segredoWebhook) {
    throw new Error('Defina MERCADOPAGO_WEBHOOK_SECRET: sem ele não há como confirmar que um aviso de pagamento é verdadeiro.');
  }
}
