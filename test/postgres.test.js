const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const postgres = require('../model/postgres');

test('PostgreSQL preserves channel ownership, privacy and import consistency', {
  skip: !process.env.TEST_POSTGRES_URL
}, async t => {
  const uri = process.env.TEST_POSTGRES_URL;
  assert.equal(new URL(uri).hostname, '127.0.0.1');
  const db = postgres(uri);
  const id = () => randomBytes(12).toString('hex');
  const ownerId = id();
  const room = { _id: id(), title: id().slice(0, 10), userName: 'host', ownerId,
    roomPassword: 'hash', userSalt: 'salt', algorithm: 'scrypt' };
  const ids = [room._id];
  t.after(async () => {
    try { for (const key of ids) await db.remove(key, ownerId); }
    finally { await db.close(); }
  });
  await db.connect();
  assert.equal(await db.copy([room]), 1);
  assert.equal(await db.copy([room]), 1);
  assert.deepEqual(await db.find(room._id), room);
  assert.equal(await db.add(room), undefined);
  assert.equal(await db.remove(room._id, 'other'), false);
  const item = (await db.list()).find(row => row._id === room._id);
  assert.deepEqual(Object.keys(item).sort(), ['_id', 'ownerId', 'title', 'userName']);
  const next = { ...room, _id: id(), title: id().slice(0, 10) };
  ids.push(next._id);
  await assert.rejects(db.copy([next, { ...room, ownerId: 'other' }]), /conflict/);
  assert.equal(await db.find(next._id), undefined);
  assert.equal(await db.remove(room._id, ownerId), true);
});
