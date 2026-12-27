// Roda na Vercel a cada publicação: atualiza a estrutura do banco antes de o site novo entrar no ar.
// Nas prévias (outras branches) o banco não é tocado.
if (process.env.VERCEL_ENV === 'production') {
  const faltam = ['APP_KEY', 'SESSION_SECRET', 'CRON_SECRET', 'DB_HOST', 'DB_USER', 'DB_PASSWORD'].filter(n => !process.env[n]);
  if (faltam.length) {
    console.error(`Faltam variáveis na Vercel: ${faltam.join(', ')}. Rode "npm run preparar:producao" no computador e importe o arquivo .env.vercel em Settings, Environment Variables.`);
    process.exit(1);
  }
  const { migrar } = await import('./migrar.js');
  await migrar();
} else console.log('Prévia: a estrutura do banco não foi alterada.');
