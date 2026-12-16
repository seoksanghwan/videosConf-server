const mongoose = require('mongoose');
const Room = require('./RoomList');
const config = require('../config');

module.exports = config.postgres ? require('./postgres')(config.postgres) : {
  async connect() {
    const railway = Boolean(process.env.RAILWAY_ENVIRONMENT_ID);
    if (railway) {
      await require('../atlas').prepareAtlas().catch(() =>
        console.warn('Atlas IP setup unavailable. Check the project access list and Railway variables.'));
    }
    await mongoose.connect(config.mongo, railway ? { serverSelectionTimeoutMS: 260000 } : {});
  },
  async health() {
    if (mongoose.connection.readyState !== 1) throw new Error('Disconnected');
    await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
    await Room.collection.findOne({}, { projection: { _id: 1 }, timeoutMS: 2000 });
  },
  list: () => Room.find({}, 'title userName ownerId').lean(),
  find: id => Room.findById(id),
  async add(room) {
    const result = await Room.updateOne({ title: room.title }, { $setOnInsert: room }, { upsert: true });
    return result.upsertedId;
  },
  remove: (id, ownerId) => Room.findOneAndDelete({ _id: id, ownerId })
};
