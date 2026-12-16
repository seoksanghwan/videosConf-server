const { test } = require('node:test');
const assert = require('node:assert/strict');
const { iceServers } = require('../calls');
const env = { CF_TURN_KEY_ID: 'example', CF_TURN_API_TOKEN: 'private-token' };

test('Cloudflare returns temporary credentials without disclosing the API token', async () => {
  const urls = ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'];
  const result = await iceServers(env, async (url, options) => {
    assert.equal(url, 'https://rtc.live.cloudflare.com/v1/turn/keys/example/credentials/generate-ice-servers');
    assert.equal(options.headers.Authorization, 'Bearer private-token');
    assert.equal(JSON.parse(options.body).ttl, 3600);
    return Response.json({ iceServers: { username: 'temp', credential: 'short',
      urls: [...urls, 'turn:turn.cloudflare.com:53', 'turn:other.test:443'] } });
  });
  assert.deepEqual(result[1], { username: 'temp', credential: 'short', urls });
  assert.ok(!JSON.stringify(result).includes(env.CF_TURN_API_TOKEN));
});

test('provider failure preserves direct calls', async () => {
  const fallback = await iceServers({});
  assert.deepEqual(await iceServers(env, async () => new Response(null, { status: 503 })), fallback);
  assert.deepEqual(await iceServers(env, async () => { throw new Error(); }), fallback);
});

test('local coturn issues signed credentials', async () => {
  const [relay] = await iceServers({ TURN_URL: 'turn:localhost:3478', TURN_SECRET: 'test' });
  assert.ok(Number(relay.username) > Date.now() / 1000);
  assert.equal(relay.credential, require('crypto').createHmac('sha1', 'test').update(relay.username).digest('base64'));
});
