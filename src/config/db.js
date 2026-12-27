import { AsyncLocalStorage } from 'node:async_hooks';
import mysql from 'mysql2/promise';
import { log } from '../utils/log.js';
import { env } from './env.js';

export const pool = mysql.createPool({
  ...env.db,
  connectionLimit: 10,
  charset: 'utf8mb4',
  timezone: 'Z',
  // Somas chegam como número. O dinheiro está em centavos inteiros, então não há perda de precisão.
  decimalNumbers: true,
  dateStrings: ['DATE'],
  multipleStatements: false
});
pool.on('connection', c => c.query("SET time_zone = '+00:00', sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO,ONLY_FULL_GROUP_BY'"));

const contexto = new AsyncLocalStorage();

/** Toda consulta passa por aqui como prepared statement: valores nunca são concatenados no SQL. */
export async function q(sql, params = []) {
  const [linhas] = await (contexto.getStore()?.conexao || pool).execute(sql, params.map(v => v === undefined ? null : v));
  return linhas;
}

export const um = async (sql, params) => (await q(sql, params))[0] || null;

async function tentar(fn) {
  const conexao = await pool.getConnection();
  const estado = { conexao, depois: [] };
  try {
    await conexao.beginTransaction();
    const resultado = await contexto.run(estado, fn);
    await conexao.commit();
    return { resultado, depois: estado.depois };
  } catch (erro) {
    await conexao.rollback();
    throw erro;
  } finally {
    conexao.release();
  }
}

/**
 * Executa fn em uma transação. As chamadas a q() dentro dela usam a mesma conexão. Aninhadas aproveitam a de fora.
 * Quando duas transações travam uma à outra, o MySQL desfaz uma delas inteira: ela é refeita aqui, sem erro para a pessoa.
 */
export async function transacao(fn) {
  if (contexto.getStore()) return fn();
  for (let vez = 1; ; vez++) {
    try {
      const { resultado, depois } = await tentar(fn);
      for (const acao of depois) await executarDepois(acao);
      return resultado;
    } catch (erro) {
      if (erro.code !== 'ER_LOCK_DEADLOCK' || vez === 3) throw erro;
    }
  }
}

const executarDepois = acao => Promise.resolve().then(acao).catch(erro => log.error({ erro: erro.message }, 'Falha em tarefa depois da transação'));
/** Roda a ação só depois que a transação atual for gravada (ou na hora, fora de transação). Se ela for desfeita, a ação não roda. */
export async function depoisDeGravar(acao) {
  const estado = contexto.getStore();
  if (estado) estado.depois.push(acao);
  else await executarDepois(acao);
}

/** Marcadores para IN (...): em(['a','b']) === '?,?' */
export const em = lista => lista.map(() => '?').join(',');

/** LIMIT/OFFSET preparados do MySQL 8 exigem texto numérico. */
export const paginar = (pagina, porPagina) => [String(porPagina), String((pagina - 1) * porPagina)];
