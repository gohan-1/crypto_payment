'use strict';

const express = require('express');
const router = express.Router();
const bodyParser = require('body-parser');
const webhookController = require('../controllers/webhook.controller');


router.post(
  '/:provider',bodyParser.raw({type: 'application/json'}), 
  (req, res, next) => {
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
