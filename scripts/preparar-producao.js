// Prepara o banco do site publicado (TiDB Cloud) a partir deste computador e escreve o arquivo com as variáveis
// que vão para a Vercel. Pode rodar de novo: o que já existe é mantido.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';
import mysql from 'mysql2/promise';
import { encerrarPerguntas, perguntar } from './perguntar.js';

const RAIZ = path.join(import.meta.dirname, '..'), ARQUIVO = path.join(RAIZ, '.env.vercel');
process.chdir(RAIZ);
const sim = async texto => /^s/i.test((await perguntar(`${texto} (s/n): `)).trim());
const chave = () => randomBytes(32).toString('base64url');

async function perguntarDados() {
  console.log('\nNo TiDB Cloud, clique em Connect e copie os dados da conexão.\n');
  const DB_HOST = (await perguntar('HOST (termina em tidbcloud.com): ')).trim();
  const DB_PORT = (await perguntar('PORT [4000]: ')).trim() || '4000';
  const DB_USER = (await perguntar('USERNAME (termina em .root): ')).trim();
  const DB_PASSWORD = (await perguntar('PASSWORD (não aparece ao digitar): ', { esconder: true })).trim();
  const endereco = (await perguntar('Domínio da loja, como sevenstore.com.br (Enter para usar o endereço da Vercel): ')).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return {
    ...(endereco && { APP_URL: `https://${endereco}` }), APP_KEY: chave(), SESSION_SECRET: chave(), CRON_SECRET: chave(),
    DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME: 'seven_store', DB_SSL: String(process.env.SEM_TLS !== '1'),
    // Desliga os atalhos da Vercel que têm os mesmos nomes dos do Express.
    NODEJS_HELPERS: '0'
  };
}

const COMENTARIOS = `
# Quando tiver as contas, crie estas variáveis na Vercel (Settings, Environment Variables) e publique de novo.
# Enquanto elas não existirem, o recurso fica desligado.
# MERCADOPAGO_ACCESS_TOKEN
# MERCADOPAGO_WEBHOOK_SECRET
# SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD
# MAIL_FROM, por exemplo: Seven Store <contato@seudominio.com.br>
# MELHORENVIO_TOKEN e MELHORENVIO_CONTATO
`;

async function conectar(v, banco) {
  return mysql.createConnection({ host: v.DB_HOST, port: Number(v.DB_PORT), user: v.DB_USER, password: v.DB_PASSWORD, database: banco,
    charset: 'utf8mb4_0900_ai_ci', timezone: 'Z', ssl: v.DB_SSL === 'true' ? { minVersion: 'TLSv1.2' } : undefined });
}

// Na ordem das ligações entre as tabelas. Clientes, pedidos, senhas e funcionários do computador não são copiados.
const CATALOGO = ['categorias', 'marcas', 'cores', 'tamanhos', 'produtos', 'produto_imagens', 'produto_variacoes', 'promocoes', 'cupons', 'frete_regras', 'banners', 'recompensas', 'configuracoes'];
async function copiarCatalogo(destino) {
  const local = parseEnv(readFileSync('.env', 'utf8'));
  const origem = await mysql.createConnection({ host: local.DB_HOST || '127.0.0.1', port: Number(local.DB_PORT) || 3306, user: local.DB_USER, password: local.DB_PASSWORD, database: local.DB_NAME || 'seven_store',
    charset: 'utf8mb4_0900_ai_ci', timezone: 'Z', allowPublicKeyRetrieval: true });
  try {
    await destino.beginTransaction();
    for (const tabela of [...CATALOGO].reverse()) await destino.query(`DELETE FROM ${tabela}${tabela === 'categorias' ? ' ORDER BY pai_id IS NULL' : ''}`);
    for (const tabela of CATALOGO) {
      const filtro = { cupons: 'WHERE cliente_id IS NULL', categorias: 'ORDER BY pai_id IS NOT NULL, id', configuracoes: '' }[tabela] || '';
      const [linhas] = await origem.query(`SELECT * FROM ${tabela} ${filtro}`);
      const [colunas] = await destino.query(`SHOW COLUMNS FROM ${tabela}`);
      const nomes = colunas.filter(c => !/GENERATED/i.test(c.Extra)).map(c => c.Field);
      for (const l of linhas) {
        if (tabela === 'produtos') l.vendidos = 0;
        if (tabela === 'cupons') l.usos = 0;
        await destino.query(`INSERT INTO ${tabela} (${nomes.map(n => `\`${n}\``).join(', ')}) VALUES (${nomes.map(() => '?').join(', ')})`,
          nomes.map(n => tabela === 'configuracoes' && n === 'valor' ? JSON.stringify(l[n]) : l[n]));
      }
      console.log(`  ${tabela}: ${linhas.length}`);
    }
    await destino.query("INSERT INTO estoque_movimentos (variacao_id, tipo, quantidade, saldo, motivo) SELECT id, 'entrada', estoque, estoque, 'Estoque trazido do computador' FROM produto_variacoes WHERE estoque > 0");
    await destino.commit();
  } catch (erro) {
    await destino.rollback();
    throw erro;
  } finally { await origem.end(); }

  // As fotos vão do disco para o banco, só as que o catálogo usa.
  const [usadas] = await destino.query('SELECT arquivo AS nome FROM produto_imagens UNION SELECT imagem FROM banners WHERE imagem IS NOT NULL UNION SELECT imagem_celular FROM banners WHERE imagem_celular IS NOT NULL UNION SELECT imagem FROM recompensas WHERE imagem IS NOT NULL');
  const pasta = path.join(path.resolve(local.STORAGE_DIR || './storage'), 'midia'), nomes = new Set(usadas.map(u => u.nome));
  const arquivos = (await readdir(pasta).catch(() => [])).filter(a => nomes.has(a.split('-')[0]));
  for (const [i, a] of arquivos.entries()) {
    await destino.query('INSERT IGNORE INTO midias (nome, dados) VALUES (?, ?)', [a, await readFile(path.join(pasta, a))]);
    process.stdout.write(`\r  fotos: ${i + 1} de ${arquivos.length}`);
  }
  console.log('');
}

const EXPLICACAO = {
  ENOTFOUND: 'O endereço do HOST não existe. Copie de novo no TiDB Cloud.', ETIMEDOUT: 'O banco não respondeu. Confira a internet e se o acesso público está liberado no TiDB Cloud.',
  ER_ACCESS_DENIED_ERROR: 'Usuário ou senha recusados. No TiDB Cloud, gere uma senha nova em Connect.'
};

let v, novo = false;
try {
  if (existsSync(ARQUIVO)) {
    v = parseEnv(readFileSync(ARQUIVO, 'utf8'));
    console.log(`Usando os dados de .env.vercel (${v.DB_HOST}). Para começar do zero, apague esse arquivo.`);
  } else { v = await perguntarDados(); novo = true; }

  console.log('\nConectando ao banco…');
  const servidor = await conectar(v);
  const [[{ versao }]] = await servidor.query('SELECT VERSION() AS versao');
  await servidor.query(`CREATE DATABASE IF NOT EXISTS \`${v.DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  await servidor.end();
  console.log(`Conectado: ${versao}`);
  // Só grava depois de a conexão funcionar. O arquivo tem senhas: o .gitignore impede que ele vá para o GitHub.
  if (novo) await writeFile(ARQUIVO, `${Object.entries(v).map(([k, x]) => `${k}=${x}`).join('\n')}\n${COMENTARIOS}`, { mode: 0o600, flag: 'wx' });

  // A partir daqui o código do site é carregado com os dados da produção, e não com os do .env deste computador.
  Object.assign(process.env, v, { NODE_ENV: 'production', APP_URL: v.APP_URL || 'https://loja.vercel.app' });
  const { migrar } = await import('./migrar.js');
  await migrar();

  const banco = await conectar(v, v.DB_NAME);
  const [[{ produtos }]] = await banco.query('SELECT COUNT(*) AS produtos FROM produtos'), [[{ pedidos }]] = await banco.query('SELECT COUNT(*) AS pedidos FROM pedidos');
  if (!produtos && !pedidos && existsSync('.env') && await sim('\nCopiar para a loja publicada os produtos, fotos, banners, frete e configurações deste computador?')) await copiarCatalogo(banco);
  const [donos] = await banco.query('SELECT f.id FROM funcionarios f JOIN perfis p ON p.id = f.perfil_id WHERE p.proprietario = 1 LIMIT 1');
  await banco.end();
  if (!donos.length) {
    console.log('\nCrie o seu acesso ao painel da loja publicada.');
    await import('./criar-admin.js');
  }
  if (!process.exitCode) console.log(`\nTudo pronto. Na Vercel, importe o arquivo:\n${ARQUIVO}\nEle tem senhas: não mande para ninguém nem coloque no GitHub.`);
} catch (erro) {
  console.error(`\n${EXPLICACAO[erro.code] || erro.message}`);
  process.exitCode = 1;
} finally {
  encerrarPerguntas();
}
