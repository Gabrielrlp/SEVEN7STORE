import * as Sessao from '../models/Sessao.js';
import * as AvisoEstoque from '../models/AvisoEstoque.js';
import { enviarFila } from './campanhas.js';
import { avisarReposicao } from './reposicao.js';
import { log } from '../utils/log.js';
import { cancelarVencidos } from './pedidos.js';

const seguro = (nome, fn) => async () => {
  try { await fn(); } catch (erro) { log.error({ erro: erro.message }, `Tarefa ${nome} falhou`); }
};

export function iniciarTarefas() {
  const pedidos = seguro('cancelar vencidos', async () => {
    const n = await cancelarVencidos();
    if (n) log.info({ pedidos: n }, 'Pedidos vencidos cancelados');
  });
  const timers = [setInterval(pedidos, 60_000), setInterval(seguro('enviar novidades', enviarFila), 15_000), setInterval(seguro('avisar reposição', avisarReposicao), 60_000),
    setInterval(seguro('limpar sessões', Sessao.limparVencidas), 3600_000), setInterval(seguro('limpar avisos antigos', AvisoEstoque.limparAntigos), 3600_000)];
  timers.forEach(t => t.unref());
  pedidos();
}
