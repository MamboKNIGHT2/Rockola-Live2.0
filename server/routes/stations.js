const express  = require('express');
const https    = require('https');
const db       = require('../db');
const { requireOperator, requireAdmin } = require('../auth');
const { getAvailableKey, incrementKeyUsage } = require('../apiKeyManager');

const router = express.Router();

// ─── Helper: extraer videoId de URL de YouTube ────────────────────────────────
function extractVideoId(url) {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

// ─── Helper: obtener info de video via YouTube API ────────────────────────────
function fetchVideoInfo(videoId, apiKey) {
  return new Promise((resolve, reject) => {
    // Pedir también status.embeddable para detectar videos bloqueados
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=${videoId}&key=${apiKey}`;
    https.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.items && json.items.length > 0) {
            const snippet  = json.items[0].snippet;
            const status   = json.items[0].status;
            const embeddable = status?.embeddable !== false; // true si se puede embeber
            resolve({
              title:       snippet.title,
              thumbnail:   snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || '',
              embeddable,
            });
          } else {
            reject(new Error('Video no encontrado o privado'));
          }
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

// ─── Helper: obtener API key disponible de CUALQUIER sala activa ──────────────
// Para agregar videos a estaciones globales, usamos cualquier key disponible
async function getAnyAvailableKey(roomId) {
  const { getAvailableKey } = require('./apikeys');
  return getAvailableKey(roomId);
}

// ─── GET /api/stations — listar todas las estaciones globales ─────────────────
router.get('/', async (req, res) => {
  try {
    const [stations] = await db.query(`
      SELECT s.*, COUNT(sv.id) AS video_count
      FROM stations s
      LEFT JOIN station_videos sv ON sv.station_id = s.id
      WHERE s.active = 1
      GROUP BY s.id
      ORDER BY s.name
    `);
    res.json(stations);
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// ─── POST /api/stations — crear estación global (solo operador) ───────────────
router.post('/', requireOperator, async (req, res) => {
  const { name, genre, icon } = req.body;
  if (!name || !genre) return res.status(400).json({ error: 'Nombre y género requeridos' });

  try {
    const [result] = await db.query(
      'INSERT INTO stations (name, genre, icon) VALUES (?, ?, ?)',
      [name, genre, icon || '🎵']
    );
    res.status(201).json({ id: result.insertId, name, genre, icon: icon || '🎵', video_count: 0 });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// ─── PUT /api/stations/:id — editar estación (solo operador) ──────────────────
router.put('/:id', requireOperator, async (req, res) => {
  const { name, genre, icon, active } = req.body;
  try {
    await db.query(
      `UPDATE stations SET
        name   = COALESCE(?, name),
        genre  = COALESCE(?, genre),
        icon   = COALESCE(?, icon),
        active = COALESCE(?, active)
       WHERE id = ?`,
      [name ?? null, genre ?? null, icon ?? null, active ?? null, req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// ─── DELETE /api/stations/:id — eliminar estación (solo operador) ─────────────
router.delete('/:id', requireOperator, async (req, res) => {
  try {
    await db.query('DELETE FROM stations WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// ─── GET /api/stations/:id/videos ─────────────────────────────────────────────
router.get('/:id/videos', async (req, res) => {
  try {
    const [videos] = await db.query(
      'SELECT * FROM station_videos WHERE station_id = ? ORDER BY created_at DESC',
      [req.params.id]
    );
    res.json(videos);
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// ─── POST /api/stations/:id/videos — agregar video (solo operador) ────────────
// Requiere room_id en el body para usar una API key de esa sala
router.post('/:id/videos', requireOperator, async (req, res) => {
  const { url, room_id } = req.body;
  if (!url)     return res.status(400).json({ error: 'URL requerida' });
  if (!room_id) return res.status(400).json({ error: 'room_id requerido para usar API key' });

  const videoId = extractVideoId(url);
  if (!videoId) return res.status(400).json({ error: 'URL de YouTube inválida' });

  try {
    const keyRow = await getAvailableKey(room_id);
    if (!keyRow) return res.status(503).json({ error: 'Sin API keys disponibles. Agrega una en el panel admin.' });

    const info = await fetchVideoInfo(videoId, keyRow.api_key);
    await incrementKeyUsage(keyRow.id, 1);

    // Advertir si el video no permite embedding, pero guardarlo igual
    // El operador decide si lo quiere agregar
    const [result] = await db.query(
      'INSERT INTO station_videos (station_id, video_id, title, thumbnail, added_by) VALUES (?, ?, ?, ?, ?)',
      [req.params.id, videoId, info.title, info.thumbnail, req.user.id]
    );

    // Pre-descargar en background para que esté listo cuando suene
    const { downloadStationVideo } = require('../downloader');
    downloadStationVideo(videoId).catch(err => {
      console.warn(`Pre-descarga fallida para ${videoId}:`, err.message);
    });

    res.status(201).json({
      id:         result.insertId,
      video_id:   videoId,
      title:      info.title,
      thumbnail:  info.thumbnail,
      embeddable: info.embeddable,
      warning:    info.embeddable ? null : '⚠️ Este video tiene restricciones de embedding — se reproducirá via descarga local.',
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Error al agregar video' });
  }
});

// ─── DELETE /api/stations/:id/videos/:videoDbId (solo operador) ───────────────
router.delete('/:id/videos/:videoDbId', requireOperator, async (req, res) => {
  try {
    await db.query('DELETE FROM station_videos WHERE id = ? AND station_id = ?',
      [req.params.videoDbId, req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// ─── POST /api/stations/:id/activate — activar en una sala específica ─────────
// Llamado por el admin de la sala
router.post('/:id/activate', requireAdmin, async (req, res) => {
  // El roomId viene del token del admin o del body
  const roomId = req.user.room_id || req.body.room_id;
  if (!roomId) return res.status(400).json({ error: 'room_id requerido' });

  try {
    await db.query(
      'UPDATE room_state SET active_station_id = ?, current_queue_id = NULL WHERE room_id = ?',
      [req.params.id, roomId]
    );

    if (req.app.get('io')) {
      const [videos] = await db.query(
        'SELECT * FROM station_videos WHERE station_id = ? ORDER BY RAND() LIMIT 50',
        [req.params.id]
      );
      req.app.get('io').to(`room:${roomId}`).emit('station:activated', {
        stationId: parseInt(req.params.id),
        videos
      });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

module.exports = router;
