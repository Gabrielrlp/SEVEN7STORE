import { q, um } from '../config/db.js';

export const doPedido = pedidoId => q('SELECT * FROM pagamentos WHERE pedido_id = ? ORDER BY id DESC', [pedidoId]);
export const porProvedor = (provedor, id) => um('SELECT * FROM pagamentos WHERE provedor = ? AND provedor_id = ?', [provedor, id]);

export const gravar = ({ pedidoId, provedor, provedorId, tipo, status, valor, dados = null }) => q(
  `INSERT INTO pagamentos (pedido_id, provedor, provedor_id, tipo, status, valor, dados) VALUES (?, ?, ?, ?, ?, ?, ?) AS n
   ON DUPLICATE KEY UPDATE status = n.status, valor = n.valor, tipo = n.tipo, dados = COALESCE(n.dados, pagamentos.dados)`,
  [pedidoId, provedor, String(provedorId), tipo, status, valor, dados && JSON.stringify(dados)]);

export const somarReembolso = (id, valor) => q('UPDATE pagamentos SET reembolsado = reembolsado + ? WHERE id = ?', [valor, id]);
