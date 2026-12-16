const jwt = require('jsonwebtoken');
const config = require('../config');

function verify(token) {
  return jwt.verify(token, config.secret, { algorithms: ['HS256'], audience: 'videosconf' });
}

exports.http = (req, res, next) => {
  try {
    req.user = verify((req.get('Authorization') || '').match(/^Bearer (.+)$/)?.[1]);
  } catch {
    return res.sendStatus(401);
  }
  next();
};

exports.socket = (socket, next) => {
  try {
    socket.user = verify(socket.handshake.auth.token);
  } catch {
    return next(new Error('Unauthorized'));
  }
  const timer = setTimeout(() => socket.disconnect(true), socket.user.exp * 1000 - Date.now());
  socket.once('disconnect', () => clearTimeout(timer));
  next();
};
