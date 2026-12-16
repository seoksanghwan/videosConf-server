const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const controller = require('./controller');
const auth = require('../../../middlewares/auth');

router.post('/login', rateLimit({ windowMs: 60000, limit: 30 }), controller.login);
router.get('/check', auth.http, (req, res) => res.json({ uid: req.user.uid }));

module.exports = router;
