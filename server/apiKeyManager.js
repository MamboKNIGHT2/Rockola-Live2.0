// apiKeyManager.js — Lógica de rotación de API keys (sin dependencias circulares)
const db = require('./db');

// Obtener key disponible para una sala (rota automáticamente)
async function getAvailableKey(roomId) {
  const today = new Date().toISOString().slice(0, 10);

  // Resetear contadores si cambió el día
  await db.query(
    'UPDATE api_keys SET daily_used = 0, last_reset = ? WHERE room_id = ? AND last_reset < ?',
    [today, roomId, today]
  );

  // Buscar key con menos de 9500 usos (margen antes de 10000)
  const [keys] = await db.query(
    'SELECT * FROM api_keys WHERE room_id = ? AND active = 1 AND daily_used < 9500 ORDER BY daily_used ASC LIMIT 1',
    [roomId]
  );

  if (keys.length === 0) return null;
  return keys[0];
}

// Incrementar uso de una key
async function incrementKeyUsage(keyId, units = 100) {
  await db.query(
    'UPDATE api_keys SET daily_used = daily_used + ? WHERE id = ?',
    [units, keyId]
  );
}

module.exports = { getAvailableKey, incrementKeyUsage };
