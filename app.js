const express = require('express');
const { createServer } = require('node:http');
const { promisify } = require('node:util');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const { rateLimit } = require('express-rate-limit');
const config = require('./config');
const calls = require('./calls');
const auth = require('./middlewares/auth');
const Room = require('./model/RoomList');
const scrypt = promisify(crypto.scrypt);
const pbkdf2 = promisify(crypto.pbkdf2);

const app = express();
// Railway's edge proxy supplies the client address for rate limiting.
if (process.env.RAILWAY_ENVIRONMENT_ID) app.set('trust proxy', 1);
const server = createServer(app);
const io = new Server(server, { cors: { origin: config.origin } });
app.use(require('cors')({ origin: config.origin }));
app.use(express.json({ limit: '16kb' }));
app.use('/api', require('./routes/api'));
app.get('/healthz', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (mongoose.connection.readyState !== 1) return res.sendStatus(503);
    await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
    // Atlas permits ping even when this user cannot read the channel database.
    await Room.collection.findOne({}, { projection: { _id: 1 }, timeoutMS: 2000 });
    res.json({ status: 'ok' });
  } catch {
    res.sendStatus(503);
  }
});

app.get('/', (req, res) => res.send('<h3>Welcome</h3>'));

app.post('/passcheck', auth.http, rateLimit({ windowMs: 60000, limit: 30 }), async (req, res) => {
  const { password, roomid } = req.body || {};
  if (typeof password !== 'string' || password.length > 64 || !mongoose.isObjectIdOrHexString(roomid)) {
    return res.status(400).json({ message: false });
  }
  const room = await Room.findById(roomid);
  if (!room) return res.json({ message: false });
  const salt = Buffer.from(room.userSalt, 'base64');
  // Existing channels used pbkdf2-password's SHA-1 defaults.
  const actual = room.algorithm === 'scrypt'
    ? await scrypt(password, salt, 64)
    : await pbkdf2(password, salt, 10000, 128, 'sha1');
  const expected = Buffer.from(room.roomPassword, 'base64');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    return res.json({ message: false });
  }
  res.set('Cache-Control', 'no-store').json({
    message: true, ticket: calls.ticket(room, req.user.uid), iceServers: calls.iceServers()
  });
});

io.use(auth.socket);
io.on('connection', socket => {
  calls.connect(socket);
  Room.find({}, 'title userName ownerId').lean()
    .then(rooms => socket.emit('initialList', rooms))
    .catch(error => {
      console.error('Channel list failed', error.name, error.code);
      socket.emit('roomError');
    });

  let creating = false;
  socket.on('addItem', async (data, ack) => {
    const done = typeof ack === 'function' ? ack : () => {};
    const { title, roomPassword } = data || {};
    if (creating || typeof title !== 'string' || !title.trim() ||
        !/^[^/?#]{2,10}$/.test(title) || typeof roomPassword !== 'string' ||
        !/^(?=.*[a-zA-Z])(?=.*[!@#$%^*+=-])(?=.*[0-9]).{6,16}$/.test(roomPassword)) {
      return done(false);
    }
    creating = true;
    try {
      const salt = crypto.randomBytes(32);
      const hash = await scrypt(roomPassword, salt, 64);
      const fields = { title, userName: socket.user.name, ownerId: socket.user.uid };
      const result = await Room.updateOne({ title }, { $setOnInsert: {
        ...fields, algorithm: 'scrypt', roomPassword: hash.toString('base64'), userSalt: salt.toString('base64')
      } }, { upsert: true });
      if (!result.upsertedId) return done(false);
      io.emit('itemAdded', { ...fields, _id: result.upsertedId });
      done(true);
    } catch (error) {
      console.error('Channel operation failed', error.name, error.code);
      done(false);
    } finally {
      creating = false;
    }
  });

  socket.on('removeItem', async (id, ack) => {
    const done = typeof ack === 'function' ? ack : () => {};
    if (!mongoose.isObjectIdOrHexString(id)) return done(false);
    try {
      const room = await Room.findOneAndDelete({ _id: id, ownerId: socket.user.uid });
      if (room) io.emit('itemRemove', id);
      done(Boolean(room));
    } catch (error) {
      console.error('Channel operation failed', error.name, error.code);
      done(false);
    }
  });
});

async function start(port = process.env.PORT || 3100) {
  await mongoose.connect(config.mongo);
  return server.listen(port, config.guest ? '127.0.0.1' : '0.0.0.0');
}

if (require.main === module) {
  start().then(() => console.log('MongoDB connected, API listening')).catch(error => {
    // Keep connection strings, credentials and server names out of deployment logs.
    const servers = Array.from(error.reason?.servers?.values() || []);
    const reasons = servers.map(({ error: failure }) => ({
      name: failure?.name,
      code: failure?.cause?.code || failure?.code,
      syscall: failure?.cause?.syscall
    }));
    console.error('Startup failed:', error.name, error.code, error.syscall, JSON.stringify(reasons));
    process.exit(1);
  });
}
module.exports = { start, io };
