'use strict';

const express = require('express');
const router = express.Router();

// Controllers (stubs)
const walletconnectController = require('../controllers/walletConnect.controller');


// WalletConnect session
router.post('/session', walletconnectController.storeSession);
router.delete('/session', walletconnectController.deleteSession);

module.exports = router;
