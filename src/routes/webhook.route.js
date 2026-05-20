'use strict';

const express = require('express');
const router = express.Router();
const webhookController = require('../controllers/webhook.controller');


router.post(
  '/:provider',
  (req, res, next) => {
    console.log(req)
    const contentType = req.headers['content-type'] ?? '';
 
    if (contentType.includes('application/json')) {
      // Dashboard set to JSON format
      return express.json()(req, res, next);
    }
 
    // Default: CoinGate sends form-urlencoded
    return express.urlencoded({ extended: true })(req, res, next);
  },
  webhookController.handleWebhook,
);

module.exports = router;
