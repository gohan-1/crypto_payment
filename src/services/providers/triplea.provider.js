'use strict';

const axios  = require('axios');
const crypto = require('crypto');
const logger = require('../../config/logger');
const GatewayInterface = require('../gateway.interface');
const { da } = require('zod/locales');

// ── Status map: Triple-A raw → your PaymentStatus enum ───────────────────────
const STATUS_MAP = {
    paid:               'CONFIRMED',
    hold:                'HOLD',
    new:                'WAITING',
    pending:            'WAITING',
    unresolved:         'WAITING',
    expired:            'EXPIRED',
    refunded:           'FAILED',
    cancelled:          'FAILED',
    // payout statuses
    processing:         'CONFIRMING',
    processed:          'CONFIRMED',
    failed:             'FAILED',
    rejected:           'FAILED',
    good:                   'GOOD'
};

class TripleAProvider extends GatewayInterface {

    constructor() {
        super();

        this._baseURL      = 'https://api.triple-a.io/api/v2';
        this._clientId     = process.env.TRIPLEA_CLIENT_ID;
        this._clientSecret = process.env.TRIPLEA_CLIENT_SECRET;
        this._merchantKey  = process.env.TRIPLEA_MERCHANT_KEY;
        this._notifySecret = process.env.TRIPLEA_NOTIFY_SECRET;

        this._tokenCache = { token: null, expiresAt: 0 };

        this._http = axios.create({
            baseURL: this._baseURL,
            timeout: 30000,
            headers: { 'Content-Type': 'application/json' },
        });

        // ── Request interceptor: inject fresh Bearer token ──────────────────
        this._http.interceptors.request.use(async (config) => {
            const token = await this._getAccessToken();
            config.headers['Authorization'] = `Bearer ${token}`;
            logger.info(`[triplea] → ${config.method.toUpperCase()} ${config.url}`);
            return config;
        });

        // ── Response interceptor: retry 429, DO NOT swallow errors ──────────
        this._http.interceptors.response.use(
            (res) => {
                logger.info(`[triplea] ← ${res.status} ${res.config.url}`);
                return res;
            },
            async (error) => {
                const status = error.response?.status;

                // Retry 429
                const config = error.config || {};
                config._retryCount = config._retryCount || 0;
                if (status === 429 && config._retryCount < 3) {
                    config._retryCount += 1;
                    const delay = 1000 * config._retryCount;
                    logger.warn(`[triplea] 429 — retry ${config._retryCount} after ${delay}ms`);
                    await new Promise((r) => setTimeout(r, delay));
                    return this._http(config);
                }

                // 401 → clear cached token
                if (status === 401) {
                    this._tokenCache = { token: null, expiresAt: 0 };
                }

                // ⭐ IMPORTANT: return original Axios error (do NOT wrap)
                return Promise.reject(error);
            }
        );
    }

    get name()  { return 'triplea'; }
    get label() { return 'Triple-A'; }

    // ── OAuth token management ────────────────────────────────────────────────
    async _getAccessToken() {
        const now = Date.now();
        if (this._tokenCache.token && now < this._tokenCache.expiresAt) {
            return this._tokenCache.token;
        }

        const qs = new URLSearchParams();
        qs.append('client_id', this._clientId);
        qs.append('client_secret', this._clientSecret);
        qs.append('grant_type', 'client_credentials');

        const res = await axios.post(
        `${this._baseURL}/oauth/token`,
        qs.toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
);

        const { access_token, expires_in } = res.data;

        this._tokenCache = {
            token:     access_token,
            expiresAt: now + (expires_in - 60) * 1000,
        };

        logger.info('[triplea] OAuth token refreshed');
        return access_token;
    }

    // ── createPayment ─────────────────────────────────────────────────────────
    async createPayment({
        priceAmount,
        priceCurrency,
        payCurrency,
        orderId,
        description,
        title,
        callbackToken,

        payerName,
        payerEmail,
        cart,
        webhookData,
        notifyTxs,
        sandbox,
        successUrl,
        cancelUrl,
    }) {
        logger.info('[triplea] createPayment() called');


        const requestBody = {
            type: "triplea",
            merchant_key: this._merchantKey,

            order_currency: priceCurrency,
            order_amount: priceAmount,

            payer_id: orderId,
            payer_name: payerName,
            payer_email: payerEmail,

            success_url: successUrl,
            cancel_url: cancelUrl,

            notify_url: `${process.env.APP_URL}/api/webhooks/triplea`,
            notify_secret: this._notifySecret,
            notify_txs: notifyTxs ?? true,

            webhook_data: webhookData,
            cart,
            sandbox: sandbox ?? true,

            ...(payCurrency ? { crypto_currency: payCurrency } : {}),
            ...(description ? { description } : {}),
            ...(title ? { title } : {}),
        };

        logger.info('[triplea] Request body:', requestBody);

        try {
            const { data } = await this._http.post('/payment', requestBody);


            logger.info('[triplea] Payment created successfully');

            return {
                gatewayPaymentId: data.payment_reference,
                purchaseId: data.payment_reference,
                payAddress: data.crypto_address ?? null,
                payAmount: data.crypto_amount != null ? String(data.crypto_amount) : null,
                payCurrency: data.crypto_currency ?? payCurrency ?? null,
                expiresAt: data.expiry_date ?? null,
                hostedUrl: data.hosted_url ?? null,
                exchangeRate: data.exchange_rate ?? null,
                raw: data,
            };

        } catch (err) {
            const status = err.response?.status;
            const body   = err.response?.data;

            logger.error('[triplea] ERROR STATUS:', status);
            logger.error('[triplea] ERROR RESPONSE BODY:', body);
            logger.error('[triplea] RAW ERROR MESSAGE:', err.message);

            const gatewayMessage =
                body?.message ||
                body?.error ||
                body?.errors?.[0] ||
                body?.code ||
                JSON.stringify(body) ||
                err.message ||
                'Triple-A payment creation failed';

            const error = new Error(gatewayMessage);
            error.statusCode   = status || 502;
            error.gatewayCode  = body?.code || null;
            error.isGateway    = true;
            error.providerName = this.name;

            throw error;
        }
    }

    // ── getPaymentStatus ──────────────────────────────────────────────────────
    async getPaymentStatus(gatewayPaymentId) {
        const { data } = await this._http.get(`/payment/${gatewayPaymentId}`);

        return {
            gatewayPaymentId: data.payment_reference,
            status:           data.status,
            normalizedStatus: STATUS_MAP[data.status] ?? 'WAITING',
            actuallyPaid:     data.crypto_amount_paid != null
                                ? String(data.crypto_amount_paid)
                                : null,
            transactionHash:  data.txid ?? data.transaction_hash ?? null,
            raw:              data,
        };
    }

    // ── createFiatPayout ──────────────────────────────────────────────────────
    async createFiatPayout({
        transferCurrency,
        transferAmount,
        recipientName,
        recipientBankCode,
        recipientAccountNumber,
        recipientAccountType,
        recipientEmail,
        recipientAddress,
        recipientCountry,
        reference,
        remarks,
    }) {
        const { data } = await this._http.post('/payout/fiat/transfer', {
            merchant_key:             this._merchantKey,
            transfer_currency:        transferCurrency,
            transfer_amount:          transferAmount,
            recipient_name:           recipientName,
            recipient_bank_code:      recipientBankCode,
            recipient_account_number: recipientAccountNumber,
            ...(recipientAccountType ? { recipient_account_type: recipientAccountType } : {}),
            ...(recipientEmail       ? { recipient_email:        recipientEmail       } : {}),
            ...(recipientAddress     ? { recipient_address:      recipientAddress     } : {}),
            ...(recipientCountry     ? { recipient_country:      recipientCountry     } : {}),
            ...(reference            ? { reference }                                    : {}),
            ...(remarks              ? { remarks }                                      : {}),
            notify_url: `${process.env.APP_URL}/webhooks/triplea`,
        });

        return {
            transferId:       String(data.transfer_id ?? data.id),
            status:           data.status,
            normalizedStatus: STATUS_MAP[data.status] ?? 'WAITING',
            transferCurrency: data.transfer_currency ?? transferCurrency,
            transferAmount:   data.transfer_amount   ?? transferAmount,
            estimatedFee:     data.fee               ?? null,
            raw:              data,
        };
    }

    // ── createCryptoPayout ────────────────────────────────────────────────────
    async createCryptoPayout({ toAddress, payCurrency, amount, reference }) {
        const { data } = await this._http.post('/payout', {
            merchant_key:     this._merchantKey,
            crypto_currency:  payCurrency,
            crypto_amount:    amount,
            crypto_address:   toAddress,
            ...(reference ? { reference } : {}),
            notify_url: `${process.env.APP_URL}/webhooks/triplea`,
        });

        return {
            payoutId:         String(data.payout_reference ?? data.id),
            status:           data.status,
            normalizedStatus: STATUS_MAP[data.status] ?? 'WAITING',
            txid:             data.txid ?? null,
            raw:              data,
        };
    }

    // ── getPayoutStatus ───────────────────────────────────────────────────────
    async getPayoutStatus(payoutId) {
        const { data } = await this._http.get(`/payout/${payoutId}`);
        return {
            payoutId:         String(data.payout_reference ?? data.id ?? payoutId),
            status:           data.status,
            normalizedStatus: STATUS_MAP[data.status] ?? 'WAITING',
            txid:             data.txid ?? null,
            raw:              data,
        };
    }

verifyWebhookSignature(rawBody, headers) {
  const sigHeader = headers['triplea-signature'];
  if (!sigHeader) return false;


  

  let timestamp, signature;

  try {
    // Parse: "t=1234567890,v1=abcdef1234..."
    for (const part of sigHeader.split(',')) {
      const [key, value] = part.split('=');
      if (key === 't') timestamp = value;
      if (key === 'v1') signature = value;
    }

    if (!timestamp || !signature) return false;

    console.log(signature)
    //    // Convert raw body to string
    // const bodyStr = Buffer.isBuffer(rawBody)
    //   ? rawBody.toString('utf8')
    //   : rawBody;

    // Triple‑A signing format: `${timestamp}.${body}`
    const expected = crypto
      .createHmac('sha256', this._notifySecret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');

    console.log(expected)
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(signature, 'hex');

    // Must be equal length
    if (a.length !== b.length) return false;

    // Timing‑safe comparison
    const validSig = crypto.timingSafeEqual(a, b);

    // Timestamp tolerance (5 minutes)
    const now = Math.floor(Date.now() / 1000);
    const withinTolerance = Math.abs(now - Number(timestamp)) <= 300;

    return validSig && withinTolerance;
  } catch (err) {
    return false;
  }
}



    // ── normalizeWebhookPayload ───────────────────────────────────────────────
    normalizeWebhookPayload(raw) {
        const isPayment = raw.event


        console.log(raw.status)

        return {
            gatewayPaymentId: isPayment
                ? String(raw.payment_reference)
                : String(raw.payout_reference ?? raw.transfer_id ?? raw.id ?? ''),
            orderId:          raw.payer_id        ?? null,
            rawStatus:        raw.status,
            normalizedStatus: STATUS_MAP[raw.status] ?? 'WAITING',
            actuallyPaid:     raw.crypto_amount_paid != null
                                ? String(raw.crypto_amount_paid)
                                : null,
            outcomeAmount:    raw.receive_amount    != null ? String(raw.order_amount)    : null,
            outcomeCurrency:  raw.crypto_currency  ?? null,
            transactionHash:  raw.txid            ?? raw.transaction_hash ?? null,
            type:             isPayment ? 'payment' : 'payout',
        };
    }
}

module.exports = new TripleAProvider();
