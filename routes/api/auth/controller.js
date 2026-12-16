const { randomUUID } = require('node:crypto');
const { createRemoteJWKSet, jwtVerify } = require('jose');
const jwt = require('jsonwebtoken');
const config = require('../../../config');
const keys = createRemoteJWKSet(new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
));

async function identity(body) {
  if (config.guest && body?.guest === true) {
    const id = randomUUID();
    return { uid: 'guest-' + id, name: 'Guest-' + id.slice(0, 6), url: '/favicon.ico' };
  }
  if (!config.project || typeof body?.idToken !== 'string') return null;
  const { payload } = await jwtVerify(body.idToken, keys, {
    issuer: 'https://securetoken.google.com/' + config.project,
    audience: config.project,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'sub', 'auth_time']
  });
  if (!payload.sub || payload.firebase?.sign_in_provider !== 'google.com' ||
      payload.email_verified !== true || payload.auth_time > Date.now() / 1000) return null;
  return { uid: payload.sub, name: payload.name || 'Google User', url: payload.picture || '/favicon.ico' };
}

exports.login = async (req, res) => {
  const user = await identity(req.body).catch(() => null);
  if (!user) return res.sendStatus(401);
  const token = jwt.sign(user, config.secret, { audience: 'videosconf', expiresIn: '1h' });
  res.set('Cache-Control', 'no-store').json({ token, user });
};
