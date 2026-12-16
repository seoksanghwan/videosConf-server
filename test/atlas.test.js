const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prepareAtlas } = require('../atlas');
const config = { ATLAS_AUTO_ALLOW: 'true', ATLAS_PROJECT_ID: 'abc123'.repeat(4),
  ATLAS_CLIENT_ID: 'example', ATLAS_CLIENT_SECRET: 'test' };
const address = () => '192.0.2.10';

test('no Atlas calls without opt-in or matching addresses', async () => {
  let calls = 0;
  const request = () => { calls++; };
  await prepareAtlas({}, address, request);
  await assert.rejects(prepareAtlas(config, host => host.startsWith('api') ? '192.0.2.11' : address(), request));
  await assert.rejects(prepareAtlas(config, () => '0.0.0.0/0', request));
  assert.equal(calls, 0);
});

for (const status of [200, 403, 404]) {
  test('Atlas address lookup ' + status, async () => {
    const writes = [];
    const result = prepareAtlas(config, address, async (url, init) => {
      if (url.endsWith('/oauth/token')) return Response.json({ access_token: 'temporary' });
      assert.equal(init.headers.Authorization, 'Bearer temporary');
      if (url.endsWith('/' + address())) return new Response(null, { status });
      assert.equal(init.method, 'POST');
      writes.push(...JSON.parse(init.body));
      return new Response(null, { status: 201 });
    });
    if (status === 403) await assert.rejects(result);
    else await result;
    assert.deepEqual(writes, status === 404 ? [{ ipAddress: address(), comment: 'VideosConf Railway egress' }] : []);
  });
}
