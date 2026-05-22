const express = require('express');
const db      = require('../db');
const { requireAdmin } = require('../auth');

const router = express.Router({ mergeParams: true });

// GET /api/rooms/:roomId/apikeys
router.get('/', requireAdmin, async (req, res) => {
  try {
    const [keys] = await db.query(
      'SELECT id, api_key, daily_used, last_reset, active FROM api_keys WHERE room_id = ? ORDER BY id',
      [req.params.roomId]
    );
    const masked = keys.map(k => ({
      ...k,
      api_key_masked: k.api_key.slice(0, 8) + '...' + k.api_key.slice(-4)
    }));
    res.json(masked);
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// POST /api/rooms/:roomId/apikeys
router.post('/', requireAdmin, async (req, res) => {
  const { api_key } = req.body;
  if (!api_key) return res.status(400).json({ error: 'API key requerida' });

  try {
    const [result] = await db.query(
      'INSERT INTO api_keys (room_id, api_key) VALUES (?, ?)',
      [req.params.roomId, api_key.trim()]
    );
    res.status(201).json({ id: result.insertId, ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// DELETE /api/rooms/:roomId/apikeys/:keyId
router.delete('/:keyId', requireAdmin, async (req, res) => {
  try {
    await db.query(
      'DELETE FROM api_keys WHERE id = ? AND room_id = ?',
      [req.params.keyId, req.params.roomId]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

module.exports = router;
