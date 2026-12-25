import { q, um } from '../config/db.js';

const normalizar = codigo => String(codigo || '').trim().toUpperCase().slice(0, 30);
export const porCodigo = (codigo, { travar = false } = {}) => um(`SELECT * FROM cupons WHERE codigo = ? ${travar ? 'FOR UPDATE' : ''}`, [normalizar(codigo)]);
export const usar = id => q('UPDATE cupons SET usos = usos + 1 WHERE id = ?', [id]);
export const devolver = id => q('UPDATE cupons SET usos = IF(usos > 0, usos - 1, 0) WHERE id = ?', [id]);
