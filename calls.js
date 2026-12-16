const jwt = require('jsonwebtoken');
const key = require('crypto').randomBytes(32);
const members = new Map();

exports.ticket = (room, uid) => jwt.sign({ uid, room: String(room._id) }, key, { expiresIn: '1h' });

exports.connect = socket => {
  socket.on('joinCall', data => {
    const { ticket } = data || {};
    const { name, url } = socket.user;
    if (typeof name !== 'string' || typeof url !== 'string') return socket.emit('callDenied');
    let room;
    try {
      const grant = jwt.verify(ticket, key);
      if (grant.uid !== socket.user.uid) return socket.emit("callDenied");
      room = grant.room;
    } catch (_) {
      return socket.emit('callDenied');
    }
    if (members.has(socket.id)) return;
    const profile = { id: socket.id, name, url };
    const peers = [];
    for (const member of members.values()) {
      if (member.room === room) peers.push(member.profile);
    }
    members.set(socket.id, { room, profile });
    socket.join('call:' + room);
    socket.emit('participants', peers);
  });

  socket.on('signal', data => {
    const { to, description, candidate } = data || {};
    const sender = members.get(socket.id);
    const target = members.get(to);
    if (sender && target && sender.room === target.room && to !== socket.id) {
      socket.to(to).emit('signal', { from: sender.profile, description, candidate });
    }
  });

  socket.on('disconnect', () => {
    const member = members.get(socket.id);
    if (!member) return;
    members.delete(socket.id);
    socket.to('call:' + member.room).emit('departed', socket.id);
  });
};

// coturn REST credentials expire with the admission ticket.
exports.iceServers = () => {
  const { TURN_URL, TURN_SECRET } = process.env;
  if (!TURN_URL || !TURN_SECRET) return [{ urls: 'stun:stun.l.google.com:19302' }];
  const username = String(Math.floor(Date.now() / 1000) + 3600);
  const credential = require('crypto').createHmac('sha1', TURN_SECRET).update(username).digest('base64');
  return [{ urls: TURN_URL, username, credential }];
};
