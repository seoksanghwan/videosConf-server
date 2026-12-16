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

// Issue only temporary credentials, after the channel password is verified.
exports.iceServers = async (env = process.env, request = fetch) => {
  const { TURN_URL, TURN_SECRET, CF_TURN_KEY_ID, CF_TURN_API_TOKEN } = env;
  const stun = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (TURN_URL && TURN_SECRET) {
    const username = String(Math.floor(Date.now() / 1000) + 3600);
    const credential = require('crypto').createHmac('sha1', TURN_SECRET).update(username).digest('base64');
    return [{ urls: TURN_URL, username, credential }];
  }
  if (!CF_TURN_KEY_ID || !CF_TURN_API_TOKEN) return stun;
  try {
    const res = await request(
      'https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(CF_TURN_KEY_ID) + '/credentials/generate-ice-servers',
      {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + CF_TURN_API_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 3600 }),
        redirect: 'error',
        signal: AbortSignal.timeout(4000)
      }
    );
    if (!res.ok) throw new Error();
    const { iceServers } = await res.json();
    const relay = [];
    for (const server of [iceServers].flat()) {
      const { username, credential } = server;
      if (!username || !credential) continue;
      // Browsers can block port 53. Keep UDP, TCP and TLS on supported ports.
      const urls = [server.urls].flat().filter(url =>
        /^turns?:turn\.cloudflare\.com:(3478|5349|80|443)(\?transport=(udp|tcp))?$/i.test(url));
      if (urls.length) relay.push({ urls, username, credential });
    }
    if (relay.length) return [...stun, ...relay];
  } catch {
    // Never include the provider response or credentials in logs.
  }
  console.warn('TURN unavailable, falling back to STUN');
  return stun;
};
