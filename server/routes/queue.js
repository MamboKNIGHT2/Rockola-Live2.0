const express = require('express');
const https   = require('https');
const db      = require('../db');
const { requireAdmin } = require('../auth');
const { getAvailableKey, incrementKeyUsage } = require('../apiKeyManager');

const router = express.Router({ mergeParams: true });

// ─── Helper: buscar en YouTube ────────────────────────────────────────────────
function youtubeSearch(query, apiKey, maxResults = 10) {
  return new Promise((resolve, reject) => {
    const q   = encodeURIComponent(query);
    // Incluir status para detectar videos no embebibles
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&q=${q}&maxResults=${maxResults}&key=${apiKey}`;
    https.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.error) return reject(new Error(json.error.message));
          const items = (json.items || []).map(item => ({
            videoId:   item.id.videoId,
            title:     item.snippet.title,
            thumbnail: item.snippet.thumbnails?.medium?.url || item.snippet.thumbnails?.default?.url || '',
            channel:   item.snippet.channelTitle,
          }));
          resolve(items);
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

// GET /api/rooms/:roomId/queue — obtener cola actual
router.get('/', async (req, res) => {
  try {
    const [queue] = await db.query(
      `SELECT * FROM queue
       WHERE room_id = ? AND status = 'pending'
       ORDER BY position ASC, created_at ASC`,
      [req.params.roomId]
    );
    const [state] = await db.query(
      'SELECT * FROM room_state WHERE room_id = ?',
      [req.params.roomId]
    );
    res.json({ queue, state: state[0] || null });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// GET /api/rooms/:roomId/queue/search?q=... — buscar en YouTube
router.get('/search', async (req, res) => {
  const { q } = req.query;
  if (!q) return res.status(400).json({ error: 'Parámetro q requerido' });

  try {
    const keyRow = await getAvailableKey(req.params.roomId);
    if (!keyRow) return res.status(503).json({ error: 'Sin cuota de búsqueda disponible. Intenta más tarde.' });

    const results = await youtubeSearch(q, keyRow.api_key);
    await incrementKeyUsage(keyRow.id, 100); // búsqueda cuesta ~100 unidades
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Error al buscar' });
  }
});

// POST /api/rooms/:roomId/queue — agregar canción a la cola (cliente)
router.post('/', async (req, res) => {
  const { videoId, title, thumbnail, requested_by } = req.body;
  if (!videoId || !title) return res.status(400).json({ error: 'videoId y title requeridos' });

  try {
    // Verificar que la sala existe y está activa
    const [room] = await db.query('SELECT id FROM rooms WHERE id = ? AND active = 1', [req.params.roomId]);
    if (room.length === 0) return res.status(404).json({ error: 'Sala no encontrada' });

    // Obtener posición máxima actual
    const [maxPos] = await db.query(
      "SELECT COALESCE(MAX(position), 0) AS maxPos FROM queue WHERE room_id = ? AND status = 'pending'",
      [req.params.roomId]
    );
    const position = maxPos[0].maxPos + 1;

    const [result] = await db.query(
      'INSERT INTO queue (room_id, video_id, title, thumbnail, requested_by, position) VALUES (?, ?, ?, ?, ?, ?)',
      [req.params.roomId, videoId, title, thumbnail || '', requested_by || null, position]
    );

    const newItem = { id: result.insertId, room_id: parseInt(req.params.roomId), videoId, title, thumbnail, requested_by, position, status: 'pending' };

    // Emitir evento socket
    if (req.app.get('io')) {
      req.app.get('io').to(`room:${req.params.roomId}`).emit('queue:updated', { action: 'added', item: newItem });
    }

    res.status(201).json(newItem);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// DELETE /api/rooms/:roomId/queue/:itemId — eliminar item (admin/operador)
router.delete('/:itemId', requireAdmin, async (req, res) => {
  try {
    await db.query(
      "UPDATE queue SET status = 'skipped' WHERE id = ? AND room_id = ?",
      [req.params.itemId, req.params.roomId]
    );
    if (req.app.get('io')) {
      req.app.get('io').to(`room:${req.params.roomId}`).emit('queue:updated', { action: 'removed', itemId: parseInt(req.params.itemId) });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// POST /api/rooms/:roomId/queue/skip — saltar canción actual (admin/operador)
router.post('/skip', requireAdmin, async (req, res) => {
  try {
    // Marcar la que está playing como skipped
    await db.query(
      "UPDATE queue SET status = 'skipped' WHERE room_id = ? AND status = 'playing'",
      [req.params.roomId]
    );
    // Tomar la siguiente pending
    const [next] = await db.query(
      "SELECT * FROM queue WHERE room_id = ? AND status = 'pending' ORDER BY position ASC LIMIT 1",
      [req.params.roomId]
    );

    if (next.length > 0) {
      await db.query("UPDATE queue SET status = 'playing' WHERE id = ?", [next[0].id]);
      await db.query('UPDATE room_state SET current_queue_id = ? WHERE room_id = ?', [next[0].id, req.params.roomId]);
    } else {
      await db.query('UPDATE room_state SET current_queue_id = NULL WHERE room_id = ?', [req.params.roomId]);
    }

    if (req.app.get('io')) {
      req.app.get('io').to(`room:${req.params.roomId}`).emit('playback:skip', { next: next[0] || null });
    }
    res.json({ ok: true, next: next[0] || null });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// POST /api/rooms/:roomId/queue/reorder — reordenar cola (admin/operador)
router.post('/reorder', requireAdmin, async (req, res) => {
  const { ids } = req.body; // array de IDs en nuevo orden
  if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids debe ser un array' });

  try {
    for (let i = 0; i < ids.length; i++) {
      await db.query('UPDATE queue SET position = ? WHERE id = ? AND room_id = ?', [i + 1, ids[i], req.params.roomId]);
    }
    if (req.app.get('io')) {
      req.app.get('io').to(`room:${req.params.roomId}`).emit('queue:reordered', { ids });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// POST /api/rooms/:roomId/queue/next — avanzar al siguiente (llamado por screen cuando termina video)
router.post('/next', async (req, res) => {
  try {
    // Marcar actual como played
    await db.query(
      "UPDATE queue SET status = 'played' WHERE room_id = ? AND status = 'playing'",
      [req.params.roomId]
    );
    // Siguiente pending
    const [next] = await db.query(
      "SELECT * FROM queue WHERE room_id = ? AND status = 'pending' ORDER BY position ASC LIMIT 1",
      [req.params.roomId]
    );

    if (next.length > 0) {
      await db.query("UPDATE queue SET status = 'playing' WHERE id = ?", [next[0].id]);
      await db.query('UPDATE room_state SET current_queue_id = ?, active_station_id = NULL WHERE room_id = ?',
        [next[0].id, req.params.roomId]);
      if (req.app.get('io')) {
        req.app.get('io').to(`room:${req.params.roomId}`).emit('queue:next', { item: next[0] });
      }
      return res.json({ item: next[0] });
    }

    // Cola vacía — volver a estación activa si hay
    await db.query('UPDATE room_state SET current_queue_id = NULL WHERE room_id = ?', [req.params.roomId]);
    const [state] = await db.query('SELECT * FROM room_state WHERE room_id = ?', [req.params.roomId]);

    if (req.app.get('io')) {
      req.app.get('io').to(`room:${req.params.roomId}`).emit('queue:empty', { state: state[0] });
    }
    res.json({ item: null, state: state[0] });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// POST /api/rooms/:roomId/playback — pause/resume (admin/operador)
router.post('/playback', requireAdmin, async (req, res) => {
  const { action } = req.body; // 'pause' | 'resume'
  if (!['pause', 'resume'].includes(action))
    return res.status(400).json({ error: 'action debe ser pause o resume' });

  const state = action === 'pause' ? 'paused' : 'playing';
  try {
    await db.query('UPDATE room_state SET playback = ? WHERE room_id = ?', [state, req.params.roomId]);
    if (req.app.get('io')) {
      req.app.get('io').to(`room:${req.params.roomId}`).emit(`playback:${action}`);
    }
    res.json({ ok: true, playback: state });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

module.exports = router;
