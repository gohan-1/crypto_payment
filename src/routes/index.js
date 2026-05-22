'use strict';

const express = require('express');
const auth = require('../middlewares/auth');
const webhookRoute = require('./webhook.route');
const healthRoute = require('./health.route');
const paymentRoute = require('./payments.route');
const walletconnectRoute = require('./walletconnect.route');
const authRoute =  require('./auth.route')
const docsRoute = require('./docs.route');
const config = require('../config/config');

const router = express.Router();

// Define routes with specific authentication requirements
router.use('/payments', auth, paymentRoute);
router.use('/walletconnect', auth, walletconnectRoute);
router.use('/webhooks', webhookRoute); // MUST remain public for payment provider callback callbacks
router.use('/', healthRoute); // Public health check endpoint
router.use('/user',authRoute);


// Dev-only routes
if (config.env === 'development') {
    router.use('/docs', docsRoute);
}

module.exports = router;
