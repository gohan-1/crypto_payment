'use strict';

const CryptoJS = require('crypto-js');
const axios = require('axios');
const logger = require('../../config/logger');
const GatewayInterface = require('../gateway.interface');
const { da } = require('zod/locales');

// ── Status map: NOWPayments raw → your PaymentStatus enum ────────────────────
const STATUS_MAP = {
    waiting: 'WAITING',
    confirming: 'CONFIRMING',
    confirmed: 'CONFIRMED',
    finished: 'CONFIRMED',    // NOWPayments terminal success state
    failed: 'FAILED',
    expired: 'EXPIRED',
    partially_paid: 'PARTIALLY_PAID',
};

class NowpaymentsProvider extends GatewayInterface {

    constructor() {
        super();

        const isSandbox = process.env.NOWPAYMENTS_SANDBOX === 'true';

        this._client = axios.create({
            baseURL: isSandbox
                ? 'https://api-sandbox.nowpayments.io/v1'
                : 'https://api.nowpayments.io/v1',
            timeout: 15000,
            headers: {
                'x-api-key': process.env.NOWPAYMENTS_API_KEY,
                'Content-Type': 'application/json',
            },
        });

        // ── Request interceptor ─────────────────────────────────────────────
        this._client.interceptors.request.use((config) => {
            logger.info(`[nowpayments] → ${config.method.toUpperCase()} ${config.url}`, {
                params: config.params ?? {},
            });
            return config;
        });

        // ── Response interceptor — retry 429, normalise errors ──────────────
        this._client.interceptors.response.use(
            (res) => {
                logger.info(`[nowpayments] ← ${res.status} ${res.config.url}`);
                return res;
            },
            async (error) => {
                const config = error.config || {};
                const status = error.response?.status;
                const errBody = error.response?.data;

                config._retryCount = config._retryCount || 0;
                if (status === 429 && config._retryCount < 3) {
                    config._retryCount += 1;
                    const delay = 1000 * config._retryCount;
                    logger.warn(`[nowpayments] 429 — retry ${config._retryCount} after ${delay}ms`);
                    await new Promise((r) => setTimeout(r, delay));
                    return this._client(config);
                }

                const err = new Error(errBody?.message || error.message || 'NOWPayments error');
                err.statusCode = status || 502;
                err.gatewayCode = errBody?.code || null;
                err.isGateway = true;
                err.providerName = this.name;
                return Promise.reject(err);
            }
        );
    }

    // ── Identity ──────────────────────────────────────────────────────────────

    get name() { return 'nowpayments'; }
    get label() { return 'NOWPayments'; }

    // ── ping ──────────────────────────────────────────────────────────────────

    async ping() {
        const start = Date.now();
        try {
            await this._client.get('/status');
            return { ok: true, latencyMs: Date.now() - start };
        } catch {
            return { ok: false, latencyMs: Date.now() - start };
        }
    }

    // ── getSupportedCurrencies ────────────────────────────────────────────────

    async getSupportedCurrencies() {
        const { data } = await this._client.get('/currencies');
        return data.currencies ?? [];
    }

    // ── estimateAmount ────────────────────────────────────────────────────────

    async estimateAmount({ amount, fromCurrency, toCurrency }) {
        const { data } = await this._client.get('/estimate', {
            params: {
                amount,
                currency_from: fromCurrency,
                currency_to: toCurrency,
            },
        });
        return {
            fromCurrency: data.currency_from,
            fromAmount: Number(amount),
            toCurrency: data.currency_to,
            toAmount: String(data.estimated_amount),
        };
    }

    // ── createPayment ─────────────────────────────────────────────────────────

    async createPayment({
        priceAmount,
        priceCurrency,
        payCurrency,
        orderId,
        description,
        ipnCallbackUrl,
        successUrl,
        cancelUrl,
    }) {
          logger.warn('----------------------------------------')
        logger.warn(this._client)
        const { data } = await this._client.post('/payment', {
            price_amount: priceAmount,
            price_currency: priceCurrency,
            pay_currency: payCurrency,
            order_id: orderId,
            order_description: description ?? `Order ${orderId}`,
            ipn_callback_url: ipnCallbackUrl ?? `${process.env.APP_URL}/webhooks/nowpayments`,
            success_url: successUrl ?? `${process.env.APP_URL}/payment/success`,
            cancel_url: cancelUrl ?? `${process.env.APP_URL}/payment/cancel`,
        });
        logger.warn('----------------------------------------')
        logger.warn(data)

        return {
            gatewayPaymentId: String(data.payment_id),
            purchaseId: data.purchase_id ? String(data.purchase_id) : null,
            payAddress: data.pay_address,
            payAmount: String(data.pay_amount),
            payCurrency: data.pay_currency,
            expiresAt: data.expiration_estimate_date ?? null,
            hostedUrl: null,    // NOWPayments standard flow has no hosted URL
            raw: data,
        };
    }c

    // ── getPaymentStatus ──────────────────────────────────────────────────────

    async getPaymentStatus(gatewayPaymentId) {
        const { data } = await this._client.get(`/payment/${gatewayPaymentId}`);
        return {
            gatewayPaymentId: String(data.payment_id),
            status: data.payment_status,
            normalizedStatus: STATUS_MAP[data.payment_status] ?? 'WAITING',
            actuallyPaid: data.actually_paid ? String(data.actually_paid) : null,
            transactionHash: data.payin_hash ?? null,
            raw: data,
        };
    }

    // ── verifyWebhookSignature ────────────────────────────────────────────────

    verifyWebhookSignature(rawBody, headers) {
        const receivedSig = headers['x-nowpayments-sig'];
        if (!receivedSig) return false;
        try {
            const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
            const parsed = JSON.parse(bodyStr);
            const sorted = JSON.stringify(parsed, Object.keys(parsed).sort());
            const expected = CryptoJS.HmacSHA512(
                sorted,
                process.env.NOWPAYMENTS_IPN_SECRET
            ).toString(CryptoJS.enc.Hex);

            // ⚠️ crypto-js doesn't have timingSafeEqual
            const isEqual =
                expected.length === receivedSig.length &&
                expected === receivedSig;

            return isEqual;

        } catch {
            return false;
        }
    }

    // ── normalizeWebhookPayload ───────────────────────────────────────────────

    normalizeWebhookPayload(raw) {
        return {
            gatewayPaymentId: String(raw.payment_id),
            orderId: raw.order_id ?? null,
            rawStatus: raw.payment_status,
            normalizedStatus: STATUS_MAP[raw.payment_status] ?? 'WAITING',
            actuallyPaid: raw.actually_paid ? String(raw.actually_paid) : null,
            outcomeAmount: raw.outcome_amount ? String(raw.outcome_amount) : null,
            outcomeCurrency: raw.outcome_currency ?? null,
            transactionHash: raw.payin_hash ?? null,
        };
    }
}

module.exports = new NowpaymentsProvider();