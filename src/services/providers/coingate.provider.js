'use strict';

const axios          = require('axios');
const crypto         = require('crypto');
const logger         = require('../../config/logger');
const GatewayInterface = require('../gateway.interface');

// ─────────────────────────────────────────────────────────────────────────────
//  Status map — CoinGate raw status → your internal normalized status
// ─────────────────────────────────────────────────────────────────────────────
const STATUS_MAP = {
  new:        'WAITING',
  pending:    'WAITING',
  confirming: 'CONFIRMING',
  paid:       'CONFIRMED',
  completed:  'CONFIRMED',
  canceled:   'FAILED',
  expired:    'EXPIRED',
  underpaid:  'PARTIALLY_PAID',
  overpaid:   'CONFIRMED',
  invalid:    'FAILED',
  refunded:   'FAILED',
};

class CoingateProvider extends GatewayInterface {

  constructor() {
    super();

    const isSandbox = process.env.COINGATE_SANDBOX === 'true';

    this._isSandbox = isSandbox;

    this._client = axios.create({
      baseURL: isSandbox
        ? 'https://api-sandbox.coingate.com/v2'
        : 'https://api.coingate.com/v2',
      timeout: 15_000,
      headers: {
        'Authorization': `Token ${process.env.COINGATE_API_TOKEN}`,
        'Content-Type':  'application/json',
        'Accept':        'application/json',
      },
    });

    this._attachInterceptors();

    logger.info(`[coingate] Initialized — ${isSandbox ? 'SANDBOX' : 'PRODUCTION'}`);
  }

  // ── Identity ──────────────────────────────────────────────────────────────
  get name()  { return 'coingate'; }
  get label() { return 'CoinGate'; }

  // ── Health-check ──────────────────────────────────────────────────────────
  async ping() {
    const start = Date.now();
    try {
      await this._client.get('/currencies');
      return { ok: true, latencyMs: Date.now() - start };
    } catch {
      return { ok: false, latencyMs: Date.now() - start };
    }
  }

  // ── Currencies ────────────────────────────────────────────────────────────
  async getSupportedCurrencies(params = {}) {
    const { data } = await this._client.get('/currencies', { params });
    return data;
  }

  // ── Create order ──────────────────────────────────────────────────────────
  /**
   * @param {{
   *   priceAmount:    number,
   *   priceCurrency:  string,
   *   payCurrency?:   string,   // what customer pays in (optional pre-select)
   *   receiveCurrency?: string, // what you want to receive (default USDT)
   *   orderId:        string,
   *   description?:   string,
   *   title?:         string,
   *   callbackToken?: string,   // per-order validation token echoed back in callback
   *   ipnCallbackUrl?: string,
   *   successUrl?:    string,
   *   cancelUrl?:     string,
   *   shopper?:       object,
   * }}
   */
  async createPayment({
    priceAmount,
    priceCurrency,
    payCurrency,
    receiveCurrency,
    orderId,
    description,
    title,
    callbackToken,
    ipnCallbackUrl,
    successUrl,
    cancelUrl,
    shopper,
  }) {
    const payload = {
      order_id:         orderId,
      title:            title       ?? `Order ${orderId}`,
      description:      description ?? 'Payment',
      price_amount:     priceAmount,
      price_currency:   priceCurrency.toUpperCase(),
      receive_currency: receiveCurrency ?? payCurrency ?? process.env.COINGATE_RECEIVE_CURRENCY ?? 'USDT',
      callback_url:     ipnCallbackUrl  ?? process.env.COINGATE_CALLBACK_URL,
      success_url:      successUrl      ?? process.env.COINGATE_SUCCESS_URL,
      cancel_url:       cancelUrl       ?? process.env.COINGATE_CANCEL_URL,
      token:            callbackToken,   // CoinGate echoes this back in every callback
      ...flattenShopper(shopper),
    };

    // Remove undefined fields so CoinGate doesn't reject with 422
    Object.keys(payload).forEach((k) => payload[k] === undefined && delete payload[k]);

    const { data } = await this._client.post('/orders', payload);

    return {
      gatewayPaymentId: String(data.id),
      hostedUrl:        data.payment_url      ?? null,
      payAmount:        data.pay_amount        ? String(data.pay_amount) : null,
      payCurrency:      data.pay_currency      ?? null,
      payAddress:       data.payment_address   ?? null,
      expiresAt:        data.expire_at         ?? null,
      status:           data.status,
      normalizedStatus: STATUS_MAP[data.status] ?? 'WAITING',
      raw:              data,
    };
  }

  // ── Get order status (polling / manual sync) ──────────────────────────────
  async getPaymentStatus(gatewayPaymentId) {
    const { data } = await this._client.get(`/orders/${gatewayPaymentId}`);

    return {
      gatewayPaymentId: String(data.id),
      status:           data.status,
      normalizedStatus: STATUS_MAP[data.status] ?? 'WAITING',
      payAmount:        data.pay_amount ? String(data.pay_amount) : null,
      payCurrency:      data.pay_currency ?? null,
      raw:              data,
    };
  }

  // ── List orders ───────────────────────────────────────────────────────────
  async listOrders(params = {}) {
    const { data } = await this._client.get('/orders', { params });
    return data;
  }

  // ── Blockchain transactions ───────────────────────────────────────────────
  async listBlockchainTx(orderId, { page = 1, perPage = 100 } = {}) {
    const { data } = await this._client.get(
      `/orders/${orderId}/blockchain_transactions`,
      { params: { page, per_page: perPage } },
    );
    return data;
  }

  async getBlockchainTx(orderId, txId) {
    const { data } = await this._client.get(
      `/orders/${orderId}/blockchain_transactions/${txId}`,
    );
    return data;
  }

  // ── Estimate (exchange rate based) ───────────────────────────────────────
  async estimateAmount({ amount, fromCurrency, toCurrency }) {
    const { data } = await this._client.get('/rates/merchant', {
      params: { from: fromCurrency.toUpperCase(), to: toCurrency.toUpperCase() },
    });
    const rate        = parseFloat(data.rate ?? 0);
    const cryptoAmount = rate ? (amount / rate).toFixed(8) : null;
    return { amount, fromCurrency, toCurrency, rate, estimatedPayAmount: cryptoAmount };
  }

  // ── Callback / webhook validation ─────────────────────────────────────────
  /**
   * CoinGate does NOT send an HMAC signature header.
   * Validation is done via the `token` field in the body (checked in processWebhook).
   * This always returns true — token check happens in payments.service.js.
   */
  verifyWebhookSignature(_rawBody, _headers) {
    return true;
  }

  /**
   * Verify the per-order token echoed back by CoinGate in the callback body.
   * Call this from processWebhook BEFORE acting on the callback.
   *
   * @param {string} receivedToken  — token from req.body.token
   * @param {string} storedToken    — callbackToken stored in your DB for this payment
   * @returns {boolean}
   */
  verifyCallbackToken(receivedToken, storedToken) {
    if (!storedToken) return true; // token was not set — skip check
    if (!receivedToken) return false;
    try {
      return crypto.timingSafeEqual(
        Buffer.from(receivedToken),
        Buffer.from(storedToken),
      );
    } catch {
      return false; // buffers different length = mismatch
    }
  }

  /**
   * Normalize the raw callback POST body into a standard shape.
   * CoinGate sends: id, order_id, status, price_amount, price_currency,
   *   receive_currency, receive_amount, pay_amount, pay_currency,
   *   created_at, token
   */
  normalizeWebhookPayload(raw) {
    return {
      gatewayPaymentId: String(raw.id),
      orderId:          raw.order_id        ?? null,
      rawStatus:        raw.status,
      normalizedStatus: STATUS_MAP[raw.status] ?? 'WAITING',
      payAmount:        raw.pay_amount      ? String(raw.pay_amount)     : null,
      payCurrency:      raw.pay_currency    ?? null,
      outcomeAmount:    raw.receive_amount  ? String(raw.receive_amount) : null,
      outcomeCurrency:  raw.receive_currency ?? null,
      transactionHash:  null, // not in callback body — fetch via GET /orders/{id}/blockchain_transactions
      token:            raw.token ?? null,
      raw,
    };
  }

  // ── Private: axios interceptors ───────────────────────────────────────────
  _attachInterceptors() {
    this._client.interceptors.request.use((config) => {
      logger.debug(`[coingate] → ${config.method.toUpperCase()} ${config.url}`, {
        params: config.params ?? {},
      });

      return config;
    });

    this._client.interceptors.response.use(
      (res) => {
        logger.debug(`[coingate] ← ${res.status} ${res.config.url}`);
        return res;
      },
      async (error) => {
        const config  = error.config || {};
        const status  = error.response?.status;
        const errBody = error.response?.data;

        config._retryCount = config._retryCount || 0;

        // Retry on 429 (rate-limit) up to 3 times
        if (status === 429 && config._retryCount < 3) {
          config._retryCount += 1;
          const delay = 1000 * config._retryCount;
          logger.warn(`[coingate] 429 — retry ${config._retryCount} after ${delay}ms`);
          await new Promise((r) => setTimeout(r, delay));
          return this._client(config);
        }

        const err       = new Error(errBody?.message || error.message || 'CoinGate error');
        err.statusCode  = status || 502;
        err.gatewayCode = errBody?.code   || null;
        err.isGateway   = true;
        err.providerName = this.name;
        return Promise.reject(err);
      },
    );
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function flattenShopper(shopper = {}) {
  const out = {};
  for (const [k, v] of Object.entries(shopper)) {
    out[`shopper[${k}]`] = v;
  }
  return out;
}

// Export a singleton
module.exports = new CoingateProvider();