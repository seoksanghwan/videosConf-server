const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { io: client } = require('socket.io-client');
const mongoose = require('mongoose');

process.env.NODE_ENV = 'test';
delete process.env.SUPABASE_DB_URL;
process.env.LOCAL_GUEST = 'true';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/test_' + randomUUID();
const { start, io } = require('../app');
let origin;

before(async () => {
  const server = await start(0);
  if (!server.listening) await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  await io.close();
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

function post(path, body, token) {
  return fetch(origin + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body)
  });
}

test('health check requires a responsive database', async t => {
  const response = await fetch(origin + '/healthz');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
  t.mock.method(mongoose.connection.db, 'command', async () => { throw new Error('offline'); });
  const offline = await fetch(origin + '/healthz');
  assert.equal(offline.status, 503);
  assert.equal(offline.headers.get('cache-control'), 'no-store');
});

test('health check fails if ping works but Atlas denies channel reads', async t => {
  const Room = require('../model/RoomList');
  t.mock.method(Room.collection, 'findOne', async () => {
    throw Object.assign(new Error('Unauthorized'), { code: 13 });
  });
  assert.equal((await fetch(origin + '/healthz')).status, 503);
});

test('rejects unverified profiles and anonymous API requests', async () => {
  assert.equal((await post('/api/auth/login', { uid: 'example' })).status, 401);
  assert.equal((await post('/passcheck', {})).status, 401);
  assert.equal((await fetch(origin + '/api/auth/user')).status, 404);
});

test('rejects anonymous sockets', async t => {
  const socket = client(origin, { reconnection: false });
  t.after(() => socket.close());
  const [error] = await once(socket, 'connect_error');
  assert.equal(error.message, 'Unauthorized');
});

async function guest(t) {
  const { token, user } = await (await post('/api/auth/login', { guest: true })).json();
  const socket = client(origin, { auth: { token }, reconnection: false });
  t.after(() => socket.close());
  await once(socket, 'initialList', { signal: AbortSignal.timeout(5000) });
  return { socket, token, user };
}

test('room ownership, privacy and call grants', { timeout: 10000 }, async t => {
  const host = await guest(t);
  const other = await guest(t);
  const added = once(other.socket, 'itemAdded');
  const password = 'Room123!';
  assert.equal(await host.socket.emitWithAck('addItem', { title: '테스트', roomPassword: password }), true);
  const [room] = await added;
  assert.equal(room.ownerId, host.user.uid);
  assert.equal(room.roomPassword, undefined);
  assert.equal(room.userSalt, undefined);
  assert.equal(await other.socket.emitWithAck('removeItem', room._id), false);
  const grant = await (await post('/passcheck', { roomid: room._id, password }, host.token)).json();
  assert.ok(grant.ticket);
  const denied = once(other.socket, 'callDenied');
  other.socket.emit('joinCall', { ticket: grant.ticket });
  await denied;
  assert.equal(await host.socket.emitWithAck('removeItem', room._id), true);
});
