const { Pool } = require('pg');
const { randomBytes } = require('node:crypto');

function postgres(uri) {
  const url = new URL(uri);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname) && process.env.NODE_ENV !== 'production';
  if (!/^postgres(ql)?:$/.test(url.protocol) || url.search || url.hash) {
    throw new Error('Expected a PostgreSQL URI without query or fragment');
  }
  const pool = new Pool({
    host: url.hostname, port: Number(url.port || 5432),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    ssl: local ? false : {
      rejectUnauthorized: true,
      ...(url.hostname.endsWith(".pooler.supabase.com") && require("node:fs").existsSync("/app/supabase-ca.crt")
        ? { ca: require("node:fs").readFileSync("/app/supabase-ca.crt", "utf8") } : {})
    },
    max: 3, connectionTimeoutMillis: 8000, query_timeout: 15000
  });
  pool.on('error', error => console.error('Database connection failed', error.code));
  const safe = 'id AS "_id", title, user_name AS "userName", owner_id AS "ownerId"';
  const all = safe + ', password_hash AS "roomPassword", salt AS "userSalt", algorithm';
  const insert = `INSERT INTO videosconf.rooms
    (id,title,user_name,owner_id,password_hash,salt,algorithm)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`;
  const values = r => [String(r._id), r.title, r.userName, r.ownerId ?? null, r.roomPassword, r.userSalt, r.algorithm ?? null];
  return {
    async connect() {
      await pool.query(`
        CREATE SCHEMA IF NOT EXISTS videosconf;
        REVOKE ALL ON SCHEMA videosconf FROM PUBLIC;
        CREATE TABLE IF NOT EXISTS videosconf.rooms (
          id text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{24}$'),
          title text UNIQUE NOT NULL, user_name text NOT NULL, owner_id text,
          password_hash text NOT NULL, salt text NOT NULL, algorithm text
        );
        ALTER TABLE videosconf.rooms ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON videosconf.rooms FROM PUBLIC;
      `);
      await this.health();
      // Exercise RLS and CRUD permissions without publishing or persisting a test room.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const id = randomBytes(12).toString('hex');
        const added = await client.query(insert, [id, id, 'probe', id, 'probe', 'probe', 'scrypt']);
        const removed = await client.query('DELETE FROM videosconf.rooms WHERE id=$1 AND owner_id=$2', [id, id]);
        if (!added.rowCount || !removed.rowCount) throw new Error('Channel permissions check failed');
      } finally {
        try { await client.query('ROLLBACK'); }
        finally { client.release(); }
      }
      console.info('PostgreSQL channel read/write check passed');
    },
    health: () => pool.query('SELECT id FROM videosconf.rooms LIMIT 1'),
    async list() {
      return (await pool.query('SELECT ' + safe + ' FROM videosconf.rooms ORDER BY title')).rows;
    },
    async find(id) {
      return (await pool.query('SELECT ' + all + ' FROM videosconf.rooms WHERE id=$1', [id])).rows[0];
    },
    async add(room) {
      const result = await pool.query(insert, values({ ...room, _id: randomBytes(12).toString('hex') }));
      return result.rows[0]?.id;
    },
    async remove(id, uid) {
      return (await pool.query('DELETE FROM videosconf.rooms WHERE id=$1 AND owner_id=$2', [id, uid])).rowCount > 0;
    },
    async copy(rooms) {
      const client = await pool.connect();
      let count = 0;
      try {
        await client.query('BEGIN');
        for await (const room of rooms) {
          const params = values(room);
          const added = await client.query(insert, params);
          if (!added.rowCount) {
            const existing = await client.query('SELECT ' + all + ' FROM videosconf.rooms WHERE id=$1', [params[0]]);
            if (!existing.rowCount || values(existing.rows[0]).some((v, i) => v !== params[i])) {
              throw new Error('Room migration conflict');
            }
          }
          count++;
        }
        await client.query('COMMIT');
        return count;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end()
  };
}

module.exports = postgres;
