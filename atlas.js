const https = require('node:https');
const { isIPv4 } = require('node:net');

function lookup(hostname) {
  return new Promise((resolve, reject) => {
    const req = https.get({ hostname, family: 4, signal: AbortSignal.timeout(5000) }, res => {
      let body = '';
      res.on('error', reject);
      res.on('data', chunk => { if (body.length < 64) body += chunk; });
      res.on('end', () => resolve(res.statusCode === 200 ? body.trim() : ''));
    });
    req.on('error', reject);
  });
}

// Only the two independent HTTPS lookups supply the address. Never use client headers.
async function prepareAtlas(env = process.env, resolve = lookup, request = fetch) {
  const { ATLAS_PROJECT_ID, ATLAS_CLIENT_ID, ATLAS_CLIENT_SECRET } = env;
  const [first, second] = await Promise.all(['checkip.amazonaws.com', 'api.ipify.org'].map(resolve));
  if (first !== second || !isIPv4(first) || first === '0.0.0.0') throw new Error('IP check failed');
  console.info('Outbound IPv4', first);
  if (env.ATLAS_AUTO_ALLOW !== 'true') return;
  if (!/^[a-f0-9]{24}$/i.test(ATLAS_PROJECT_ID || '') || !ATLAS_CLIENT_ID || !ATLAS_CLIENT_SECRET) {
    throw new Error('Incomplete Atlas configuration');
  }
  const client = Buffer.from(ATLAS_CLIENT_ID + ':' + ATLAS_CLIENT_SECRET).toString('base64');
  const auth = await request('https://cloud.mongodb.com/api/oauth/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { Authorization: 'Basic ' + client, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials'
  });
  if (!auth.ok) throw new Error('Atlas authentication failed');
  const { access_token } = await auth.json();
  if (!access_token) throw new Error('Missing Atlas token');
  const url = 'https://cloud.mongodb.com/api/atlas/v2/groups/' + ATLAS_PROJECT_ID + '/accessList';
  const headers = { Accept: 'application/vnd.atlas.2023-01-01+json', Authorization: 'Bearer ' + access_token };
  const existing = await request(url + '/' + first, { headers, redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (existing.ok) return;
  if (existing.status !== 404) throw new Error('Atlas lookup failed');
  const added = await request(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ ipAddress: first, comment: 'VideosConf Railway egress' }])
  });
  if (!added.ok) throw new Error('Atlas update failed');
  console.info('Atlas accepted Railway IPv4');
}

module.exports = { prepareAtlas };
