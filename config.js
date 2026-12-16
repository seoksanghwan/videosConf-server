const crypto = require('node:crypto');
const production = process.env.NODE_ENV === 'production';
if (production) {
  for (const name of ['MONGODB_URI', 'JWT_SECRET', 'CLIENT_ORIGIN', 'FIREBASE_PROJECT_ID']) {
    if (!process.env[name]) throw new Error('Missing environment variable ' + name);
  }
  if (process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
}

module.exports = {
  secret: process.env.JWT_SECRET || crypto.randomBytes(32),
  origin: process.env.CLIENT_ORIGIN || 'http://127.0.0.1:3000',
  mongo: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/videosconf',
  project: process.env.FIREBASE_PROJECT_ID,
  guest: !production && process.env.LOCAL_GUEST === 'true'
};
