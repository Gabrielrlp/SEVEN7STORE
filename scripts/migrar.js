// Aplica, em ordem, os arquivos de database/migrations que ainda não rodaram.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from '../src/config/env.js';

const PASTA = path.join(import.meta.dirname, '../database/migrations');

export async function migrar(log = console.log) {
  const con = await mysql.createConnection({ ...env.db, charset: 'utf8mb4', multipleStatements: true });
  try {
    await con.query("SET time_zone = '+00:00'");
    await con.query('CREATE TABLE IF NOT EXISTS migracoes (arquivo VARCHAR(120) PRIMARY KEY, aplicada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    const [feitas] = await con.query('SELECT arquivo FROM migracoes');
    const nomes = new Set(feitas.map(f => f.arquivo));
    for (const arquivo of (await readdir(PASTA)).filter(a => a.endsWith('.sql')).sort()) {
      if (nomes.has(arquivo)) continue;
      await con.query(await readFile(path.join(PASTA, arquivo), 'utf8'));
      await con.execute('INSERT INTO migracoes (arquivo) VALUES (?)', [arquivo]);
      log(`Aplicada: ${arquivo}`);
    }
    log('Banco atualizado.');
  } finally {
    await con.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await migrar();
