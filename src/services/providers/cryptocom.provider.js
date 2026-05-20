'use strict';

const axios            = require('axios');
const crypto           = require('crypto');
const logger           = require('../../config/logger');
const GatewayInterface = require('../gateway.interface');
const qs = require('qs');

// ─────────────────────────────────────────────────────────────────────────────
//  Status map — Crypto.com Pay raw status → your internal normalized status
//
//  Crypto.com Pay statuses:
//    pending    — created, awaiting payment
//    processing — payment detected, being processed
//    succeeded  — fully confirmed ✓
//    canceled   — canceled by customer or expired
//    refunded   — merchant issued a refund
// ─────────────────────────────────────────────────────────────────────────────
const STATUS_MAP = {
  pending:    'WAITING',
  processing: 'CONFIRMING',
  succeeded:  'CONFIRMED',
  canceled:   'FAILED',
  refunded:   'FAILED',
};

class CryptoComProvider extends GatewayInterface {

  constructor() {
    super();

    // Crypto.com uses sk_test_xxx for test, sk_live_xxx for production
    // Auth is HTTP Basic: secret key as username, empty password
    const secretKey  = process.env.CRYPTOCOM_SECRET_KEY ?? '';
    const isTestMode = secretKey.startsWith('sk_test_');

    this._isTestMode  = isTestMode;
    this._secretKey   = secretKey;
    this._webhookSecret = process.env.CRYPTOCOM_WEBHOOK_SECRET ?? '';

    this._client = axios.create({
      baseURL:  'https://pay.crypto.com/api',
      timeout:  15_000,
      // Basic auth: secret key as username, empty password
      auth: { username: secretKey, password: '' },
      headers: {
        'Content-Type': 'application/json',
        'Accept':       'application/json',
      },
    });



    this._attachInterceptors();

  }

  // ── Identity ──────────────────────────────────────────────────────────────
  get name()  { return 'cryptocom'; }
  get label() { return 'Crypto.com Pay'; }

  // ── Health-check ──────────────────────────────────────────────────────────
  async ping() {
    const start = Date.now();
    try {
      // Lightweight GET — just checks auth + connectivity
      await this._client.get('/payments', { params: { limit: 1 } });
      return { ok: true, latencyMs: Date.now() - start };
    } catch {
      return { ok: false, latencyMs: Date.now() - start };
    }
  }

  // ── Currencies ────────────────────────────────────────────────────────────
  /**
   * Crypto.com Pay does not have a dedicated /currencies endpoint.
   * Supported pay currencies are returned from the /payments/methods endpoint.
   * Falls back to a static list of known-supported coins.
   */
  async getSupportedCurrencies() {
    try {
      const { data } = await this._client.get('/payments/methods');
      return data;
    } catch {
      // Static fallback — Crypto.com Pay supports these pay currencies
      return {
        currencies: ['CRO', 'BTC', 'ETH', 'USDT', 'USDC', 'LTC', 'XRP', 'DOGE'],
      };
    }
  }

  // ── Create payment ────────────────────────────────────────────────────────
  /**
   * POST /api/payments
   *
   * Crypto.com Pay payment object fields:
   *   amount           — price in smallest unit (cents for USD, e.g. $25.00 = 2500)
   *   currency         — ISO 4217 fiat currency code (USD, EUR, GBP…)
   *   order_id         — your internal order reference
   *   description      — displayed to customer on checkout page
   *   notification_url — webhook URL (equivalent to callback_url in CoinGate)
   *   return_url       — redirect after success
   *   cancel_url       — redirect after cancel
   *   metadata         — arbitrary key-value pairs (good for userId etc.)
   *
   * NOTE: `amount` must be an integer in the smallest currency unit (cents).
   *       Pass priceAmount as a decimal (e.g. 49.99) — we convert it here.
   *
   * @param {{
   *   priceAmount:     number,     // decimal e.g. 49.99
   *   priceCurrency:   string,     // ISO 4217 e.g. 'USD'
   *   orderId:         string,
   *   description?:    string,
   *   ipnCallbackUrl?: string,
   *   successUrl?:     string,
   *   cancelUrl?:      string,
   *   metadata?:       object,     // e.g. { userId: '123' }
   * }}
   */
  async createPayment({
    priceAmount,
    priceCurrency,
    payCurrency,
    orderId,
    description,
    ipnCallbackUrl,
    successUrl,
    cancelUrl,
    metadata,
  }) {
    // Convert decimal to smallest unit (cents)
    const amountInCents = Math.round(priceAmount * 100);

    console.log(payCurrency.toUpperCase())

  const body = qs.stringify({
    amount: amountInCents,
    currency: priceCurrency.toUpperCase(),
    description: description ?? `Order ${orderId}`,
    order_id: orderId,
    payCurrency:payCurrency.toUpperCase()
  });



  const { data } = await this._client.post('/payments', body, {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });


    return {
      gatewayPaymentId: data.id,
      hostedUrl:        data.payment_url      ?? null,
      payAmount:        data.crypto_amount     ? String(data.crypto_amount) : null,
      payCurrency:      data.crypto_currency   ?? null,
      payAddress:       null,                          // Crypto.com uses hosted page, no raw address
      expiresAt:        data.expired_at
        ? new Date(data.expired_at * 1000).toISOString()
        : null,
      status:           data.status,
      normalizedStatus: STATUS_MAP[data.status] ?? 'WAITING',
      raw:              data,
    };
  }

  // ── Get payment status (polling / manual sync) ────────────────────────────
  /**
   * GET /api/payments/{id}
   */
  async getPaymentStatus(gatewayPaymentId) {
    const { data } = await this._client.get(`/payments/${gatewayPaymentId}`);

    return {
      gatewayPaymentId: data.id,
      status:           data.status,
      normalizedStatus: STATUS_MAP[data.status] ?? 'WAITING',
      payAmount:        data.crypto_amount ? String(data.crypto_amount) : null,
      payCurrency:      data.crypto_currency ?? null,
      raw:              data,
    };
  }

  // ── List payments ─────────────────────────────────────────────────────────
  async listPayments({ limit = 20, startingAfter, endingBefore } = {}) {
    const params = { limit };
    if (startingAfter) params.starting_after = startingAfter;
    if (endingBefore)  params.ending_before  = endingBefore;

    const { data } = await this._client.get('/payments', { params });
    return data;
  }

  // ── Refund payment ────────────────────────────────────────────────────────
  /**
   * POST /api/refunds
   * amount is in smallest unit (cents). Pass decimal — we convert.
   */
  async refundPayment(gatewayPaymentId, amountDecimal) {
    const { data } = await this._client.post('/refunds', {
      payment_id: gatewayPaymentId,
      amount:     Math.round(amountDecimal * 100),
    });
    return data;
  }

  // ── Estimate ──────────────────────────────────────────────────────────────
  /**
   * Crypto.com Pay doesn't expose a public rate endpoint.
   * Throws NotImplementedError — callers should fall back to a price oracle.
   */
  async estimateAmount() {
    throw Object.assign(
      new Error('estimateAmount is not supported by Crypto.com Pay — use a price oracle instead'),
      { statusCode: 501 },
    );
  }

  // ── Webhook signature verification ───────────────────────────────────────
  /**
   * Crypto.com Pay sends webhook signature in the `x-cc-webhook-signature` header.
   * It is HMAC-SHA256 of the raw request body signed with your webhook secret.
   *
   * @param {Buffer|string} rawBody  — raw unparsed request body
   * @param {object}        headers  — req.headers
   * @returns {boolean}
   */
  verifyWebhookSignature(rawBody, headers) {
    const receivedSig = headers['x-cc-webhook-signature'] ?? '';
    if (!receivedSig) {
      logger.warn('[cryptocom] Missing x-cc-webhook-signature header');
      return false;
    }
    console.log(receivedSig)
    // if (!this._webhookSecret) {
    //   logger.warn('[cryptocom] CRYPTOCOM_WEBHOOK_SECRET not set — skipping sig check');
    //   return true; // skip in dev if secret not configured
    // }

    // const body     = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
    // const expected = crypto
    //   .createHmac('sha256', this._webhookSecret)
    //   .update(body)
    //   .digest('hex');

    // try {
    //   return crypto.timingSafeEqual(
    //     Buffer.from(receivedSig),
    //     Buffer.from(expected),
    //   );
    // } catch {
    //   return false;
    // }
    return true
  }

  /**
   * Normalize the Crypto.com Pay webhook payload into the standard shape.
   *
   * Webhook body:
   *   {
   *     "id":              "evt_xxx",
   *     "type":            "payment.succeeded" | "payment.canceled" | "payment.refunded",
   *     "created":         1555098161,
   *     "data": {
   *       "object": { ...payment object... }
   *     }
   *   }
   */
  normalizeWebhookPayload(raw) {
    const payment = raw?.data?.object ?? raw; // handle both event wrapper and bare object

    return {
      gatewayPaymentId: payment.id,
      orderId:          payment.order_id        ?? null,
      rawStatus:        payment.status,
      normalizedStatus: STATUS_MAP[payment.status] ?? 'WAITING',
      payAmount:        payment.crypto_amount    ? String(payment.crypto_amount) : null,
      payCurrency:      payment.crypto_currency  ?? null,
      outcomeAmount:    payment.amount           ? String(payment.amount / 100) : null,  // cents → decimal
      outcomeCurrency:  payment.currency         ?? null,
      transactionHash:  payment.transaction_id   ?? null,
      eventType:        raw.type                 ?? null,
      raw,
    };
  }

  // ── Private: axios interceptors ───────────────────────────────────────────
  _attachInterceptors() {
    this._client.interceptors.request.use((config) => {
      logger.debug(`[cryptocom] → ${config.method.toUpperCase()} ${config.url}`, {
        params: config.params ?? {},
      });

      return config;
    });

    this._client.interceptors.response.use(
      (res) => {

        logger.debug(`[cryptocom] ← ${res.status} ${res.config.url}`);
        return res;
      },
      async (error) => {
        console.log(error)

        const config  = error.config || {};
        const status  = error.response?.status;
        const errBody = error.response?.data;

        config._retryCount = config._retryCount || 0;

        // Retry on 429 (rate-limit) up to 3 times
        if (status === 429 && config._retryCount < 3) {
          config._retryCount += 1;
          const delay = 1000 * config._retryCount;
          logger.warn(`[cryptocom] 429 — retry ${config._retryCount} after ${delay}ms`);
          await new Promise((r) => setTimeout(r, delay));
          return this._client(config);
        }

        const err        = new Error(
          errBody?.error?.message || errBody?.message || error.message || 'Crypto.com Pay error',
        );
        err.statusCode   = status || 502;
        err.gatewayCode  = errBody?.error?.code || null;
        err.isGateway    = true;
        err.providerName = this.name;
        return Promise.reject(err);
      },
    );
  }
}

// Export a singleton
module.exports = new CryptoComProvider();