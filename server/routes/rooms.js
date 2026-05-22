const express = require('express');
const db      = require('../db');
const { requireOperator, requireAuth } = require('../auth');
const bcrypt  = require('bcryptjs');

const router = express.Router();

// ─── Generar código único de sala ─────────────────────────────────────────────
function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// GET /api/rooms — listar todas las salas (operador)
router.get('/', requireOperator, async (req, res) => {
  try {
    const [rooms] = await db.query(`
      SELECT r.*, 
        (SELECT COUNT(*) FROM users u WHERE u.room_id = r.id AND u.role = 'admin' AND u.active = 1) AS admin_count,
        (SELECT COUNT(*) FROM api_keys k WHERE k.room_id = r.id AND k.active = 1) AS key_count
      FROM rooms r
      ORDER BY r.created_at DESC
    `);
    res.json(rooms);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// GET /api/rooms/join/:code — cliente entra a sala por código
router.get('/join/:code', async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT id, code, name FROM rooms WHERE code = ? AND active = 1',
      [req.params.code.toUpperCase()]
    );
    if (rows.length === 0)
      return res.status(404).json({ error: 'Sala no encontrada o inactiva' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// POST /api/rooms — crear sala (operador)
router.post('/', requireOperator, async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Nombre requerido' });

  try {
    // Generar código único
    let code, exists = true;
    while (exists) {
      code = generateCode();
      const [r] = await db.query('SELECT id FROM rooms WHERE code = ?', [code]);
      exists = r.length > 0;
    }

    const [result] = await db.query(
      'INSERT INTO rooms (code, name) VALUES (?, ?)',
      [code, name]
    );
    const roomId = result.insertId;

    // Crear estado inicial de la sala
    await db.query('INSERT INTO room_state (room_id) VALUES (?)', [roomId]);

    const [room] = await db.query('SELECT * FROM rooms WHERE id = ?', [roomId]);
    res.status(201).json(room[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// PUT /api/rooms/:id — editar sala (operador)
router.put('/:id', requireOperator, async (req, res) => {
  const { name, active } = req.body;
  try {
    await db.query(
      'UPDATE rooms SET name = COALESCE(?, name), active = COALESCE(?, active) WHERE id = ?',
      [name ?? null, active ?? null, req.params.id]
    );
    const [room] = await db.query('SELECT * FROM rooms WHERE id = ?', [req.params.id]);
    res.json(room[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// DELETE /api/rooms/:id — eliminar sala (operador)
router.delete('/:id', requireOperator, async (req, res) => {
  try {
    await db.query('DELETE FROM rooms WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// ─── Admins de sala ───────────────────────────────────────────────────────────

// GET /api/rooms/:id/admins — listar admins de una sala (operador)
router.get('/:id/admins', requireOperator, async (req, res) => {
  try {
    const [admins] = await db.query(
      'SELECT id, username, active, created_at FROM users WHERE room_id = ? AND role = "admin"',
      [req.params.id]
    );
    res.json(admins);
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// POST /api/rooms/:id/admins — crear admin para sala (operador)
router.post('/:id/admins', requireOperator, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: 'Usuario y contraseña requeridos' });
  if (password.length < 8)
    return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });

  try {
    const [exists] = await db.query('SELECT id FROM users WHERE username = ?', [username]);
    if (exists.length > 0)
      return res.status(409).json({ error: 'El usuario ya existe' });

    const hash = await bcrypt.hash(password, 10);
    const [result] = await db.query(
      'INSERT INTO users (username, password_hash, role, room_id) VALUES (?, ?, "admin", ?)',
      [username, hash, req.params.id]
    );
    res.status(201).json({ id: result.insertId, username, role: 'admin', room_id: parseInt(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// DELETE /api/rooms/:roomId/admins/:userId — eliminar admin (operador)
router.delete('/:roomId/admins/:userId', requireOperator, async (req, res) => {
  try {
    await db.query(
      'UPDATE users SET active = 0 WHERE id = ? AND room_id = ? AND role = "admin"',
      [req.params.userId, req.params.roomId]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error del servidor' });
  }
});

module.exports = router;
