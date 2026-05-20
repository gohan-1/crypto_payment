'use strict';

/**
 * GATEWAY INTERFACE
 * Every payment provider plugin MUST implement all methods below.
 * Throw a descriptive error for any method the provider doesn't support.
 *
 * To add a new provider:
 *   1. Create services/payments/providers/<name>.provider.js
 *   2. Implement every method in this interface
 *   3. Register it in app startup:  registry.register(require('./providers/<name>.provider'))
 *
 * To remove a provider:
 *   registry.unregister('<name>')
 */

class GatewayInterface {
  /**
   * Unique machine-readable name for this provider.
   * Used as the registry key.  e.g. 'nowpayments' | 'coinbase' | 'bitpay'
   * @returns {string}
   */
  get name() {
    throw new Error(`${this.constructor.name} must implement get name()`);
  }

  /**
   * Human-readable display label.
   * @returns {string}
   */
  get label() {
    throw new Error(`${this.constructor.name} must implement get label()`);
  }

  /**
   * Check whether this provider's API is reachable and healthy.
   * @returns {Promise<{ ok: boolean, latencyMs: number }>}
   */
  async ping() {
    throw new Error(`${this.constructor.name} must implement ping()`);
  }

  /**
   * Return all cryptocurrencies this provider can accept payments in.
   * @returns {Promise<string[]>}  e.g. ['btc', 'eth', 'usdttrc20']
   */
  async getSupportedCurrencies() {
    throw new Error(`${this.constructor.name} must implement getSupportedCurrencies()`);
  }

  /**
   * Estimate how much crypto the user will need to send for a given fiat amount.
   *
   * @param {object} params
   * @param {number} params.amount          - Fiat amount  (e.g. 25.00)
   * @param {string} params.fromCurrency    - Fiat code    (e.g. 'usd')
   * @param {string} params.toCurrency      - Crypto code  (e.g. 'eth')
   *
   * @returns {Promise<{
   *   fromCurrency: string,
   *   fromAmount:   number,
   *   toCurrency:   string,
   *   toAmount:     string,   // exact quoted amount as string to preserve precision
   * }>}
   */
  async estimateAmount(params) {
    throw new Error(`${this.constructor.name} must implement estimateAmount()`);
  }

  /**
   * Create a payment invoice on the provider's platform.
   *
   * @param {object} params
   * @param {number} params.priceAmount      - Amount in fiat
   * @param {string} params.priceCurrency    - Fiat currency code  (e.g. 'usd')
   * @param {string} params.payCurrency      - Crypto currency code (e.g. 'eth')
   * @param {string} params.orderId          - Your internal order ID
   * @param {string} [params.description]    - Optional order description
   * @param {string} [params.ipnCallbackUrl] - Webhook URL override
   * @param {string} [params.successUrl]
   * @param {string} [params.cancelUrl]
   *
   * @returns {Promise<{
   *   gatewayPaymentId: string,   // provider's own payment ID
   *   purchaseId:       string | null,
   *   payAddress:       string,   // destination wallet address
   *   payAmount:        string,   // exact crypto amount as string
   *   payCurrency:      string,
   *   expiresAt:        string | null,  // ISO timestamp
   *   hostedUrl:        string | null,  // redirect URL for hosted checkout
   *   raw:              object,         // full raw provider response (for debugging)
   * }>}
   */
  async createPayment(params) {
    throw new Error(`${this.constructor.name} must implement createPayment()`);
  }

  /**
   * Fetch the current status of a payment from the provider.
   *
   * @param {string} gatewayPaymentId
   *
   * @returns {Promise<{
   *   gatewayPaymentId: string,
   *   status:           string,   // provider's raw status string
   *   normalizedStatus: string,   // your PaymentStatus enum value
   *   actuallyPaid:     string | null,
   *   transactionHash:  string | null,
   *   raw:              object,
   * }>}
   */
  async getPaymentStatus(gatewayPaymentId) {
    throw new Error(`${this.constructor.name} must implement getPaymentStatus()`);
  }

  /**
   * Verify an incoming webhook signature.
   * Called by the webhook middleware before the controller processes the payload.
   *
   * @param {Buffer|string} rawBody  - Raw request body (Buffer from express.raw())
   * @param {object}        headers  - Request headers
   *
   * @returns {boolean}
   */
  verifyWebhookSignature(rawBody, headers) {
    throw new Error(`${this.constructor.name} must implement verifyWebhookSignature()`);
  }

  /**
   * Normalise a raw webhook payload into a standard shape
   * so your webhook controller doesn't need provider-specific parsing.
   *
   * @param {object} rawPayload
   *
   * @returns {{
   *   gatewayPaymentId: string,
   *   orderId:          string | null,
   *   rawStatus:        string,
   *   normalizedStatus: string,
   *   actuallyPaid:     string | null,
   *   outcomeAmount:    string | null,
   *   outcomeCurrency:  string | null,
   *   transactionHash:  string | null,
   * }}
   */
  normalizeWebhookPayload(rawPayload) {
    throw new Error(`${this.constructor.name} must implement normalizeWebhookPayload()`);
  }
}

module.exports = GatewayInterface;