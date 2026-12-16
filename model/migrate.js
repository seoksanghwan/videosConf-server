const mongoose = require('mongoose');
const Room = require('./RoomList');

async function migrate() {
  if (!process.env.MONGODB_URI || !process.env.SUPABASE_DB_URL) throw new Error('Missing DB settings');
  const pg = require('./postgres')(process.env.SUPABASE_DB_URL);
  try {
    await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
    await pg.connect();
    const count = await pg.copy(Room.find({}).lean().cursor());
    console.info('Verified channels:', count);
  } finally {
    await Promise.all([mongoose.disconnect(), pg.close()]);
  }
}
migrate().catch(error => {
  console.error('Migration stopped. Check credentials, access and duplicate rooms.', error.name, error.code);
  process.exitCode = 1;
});
