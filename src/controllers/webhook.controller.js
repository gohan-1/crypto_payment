'use strict';

const paymentsService = require('../services/payments.service');
const registry        = require('../services/gateway.registry');
const logger          = require('../config/logger');

// ─────────────────────────────────────────────────────────────────────────────
//  POST /webhooks/:provider
//
//  Generic handler — the provider name comes from the URL param.
//  e.g.  POST /webhooks/coingate
//        POST /webhooks/bitpay
//
//  Always responds 200 immediately, then processes in the background.
//  This prevents CoinGate from retrying due to slow fulfillment logic.
// ─────────────────────────────────────────────────────────────────────────────
exports.handleWebhook = async (req, res) => {
  // ACK immediately — never block on processing
  res.status(200).send('OK');

  const providerName = req.params.provider;

  if (!registry.has(providerName)) {
    logger.warn(`[webhook-controller] Unknown provider: "${providerName}"`);
    return;
  }

  // req.body is already parsed by the route-level middleware (see webhooks.routes.js)
  paymentsService
    .processWebhook(providerName, req.body, req.headers, req.body)
    .then((result) => {
      if (!result.ok) {
        logger.warn(`[webhook-controller] ${providerName} callback rejected: ${result.reason}`);
      }
    })
    .catch((err) => {
      logger.error(`[webhook-controller] ${providerName} processing error: ${err.message}`);
    });
};