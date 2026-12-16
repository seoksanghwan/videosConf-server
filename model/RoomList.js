const mongoose = require('mongoose');
const roomSchema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 10 },
  userName: { type: String, required: true },
  ownerId: String,
  roomPassword: { type: String, required: true },
  userSalt: { type: String, required: true },
  algorithm: String
});
module.exports = mongoose.model('rooms', roomSchema);
