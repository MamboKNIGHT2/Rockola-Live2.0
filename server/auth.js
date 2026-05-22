const jwt = require('jsonwebtoken');
const SECRET = process.env.JWT_SECRET || 'rockola_secret';

// Middleware: verifica JWT en header Authorization: Bearer <token>
function requireAuth(req, res, next) {
  const header = req.headers['authorization'];
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  const token = header.slice(7);
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
}

// Middleware: solo operador global
function requireOperator(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'operator') {
      return res.status(403).json({ error: 'Solo el operador puede hacer esto' });
    }
    next();
  });
}

// Middleware: operador O admin de la sala indicada
function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    const { role, room_id } = req.user;
    if (role === 'operator') return next(); // operador puede todo
    const roomId = parseInt(req.params.roomId || req.body.room_id);
    if (role === 'admin' && room_id === roomId) return next();
    return res.status(403).json({ error: 'Sin permisos para esta sala' });
  });
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, room_id: user.room_id },
    SECRET,
    { expiresIn: '12h' }
  );
}

module.exports = { requireAuth, requireOperator, requireAdmin, signToken };
