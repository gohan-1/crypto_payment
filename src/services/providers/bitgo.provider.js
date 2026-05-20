'use strict';

const crypto           = require('crypto');
const { BitGo }        = require('bitgo');
const logger           = require('../../config/logger');
const GatewayInterface = require('../gateway.interface');

// ─────────────────────────────────────────────────────────────────────────────
//  Status map — BitGo transfer.state → internal normalized status
//
//  BitGo fires the webhook TWICE per deposit:
//    1st fire → state: 'unconfirmed'  (tx detected in mempool)
//    2nd fire → state: 'confirmed'    (block confirmations met)
//
//  Only act on 'confirmed'. Use 'unconfirmed' to show "payment detected".
// ─────────────────────────────────────────────────────────────────────────────
const STATUS_MAP = {
  unconfirmed: 'CONFIRMING',   // tx in mempool — show "detecting payment"
  confirmed:   'CONFIRMED',    // block confirmed ✓ — safe to fulfill
  failed:      'FAILED',       // rejected on-chain
  removed:     'FAILED',       // dropped from mempool (RBF or timeout)
};

// ─────────────────────────────────────────────────────────────────────────────
//  CoinGecko coin ID map (for price estimation — BitGo has no rate API)
// ─────────────────────────────────────────────────────────────────────────────
const COIN_GECKO_IDS = {
  BTC:   'bitcoin',   TBTC:  'bitcoin',
  ETH:   'ethereum',  HTETH: 'ethereum',
  LTC:   'litecoin',  TLTC:  'litecoin',
  XRP:   'ripple',    TXRP:  'ripple',
  DOGE:  'dogecoin',  TDOGE: 'dogecoin',
  SOL:   'solana',    TSOL:  'solana',
  TRX:   'tron',      TTRX:  'tron',
  USDT:  'tether',
  USDC:  'usd-coin',
};

const UTXO_COINS = new Set(['btc', 'tbtc', 'ltc', 'tltc', 'doge', 'tdoge', 'bch', 'tbch']);


// ─────────────────────────────────────────────────────────────────────────────
//  Supported coins — BitGo has no /currencies endpoint
// ─────────────────────────────────────────────────────────────────────────────
const SUPPORTED_COINS = [
  { symbol: 'BTC',  name: 'Bitcoin',         testCoin: 'tbtc',  decimals: 8  },
  { symbol: 'ETH',  name: 'Ethereum',         testCoin: 'hteth', decimals: 18 },
  { symbol: 'USDT', name: 'Tether (ERC-20)', testCoin: 'hteth', decimals: 6  },
  { symbol: 'USDC', name: 'USD Coin',         testCoin: 'hteth', decimals: 6  },
  { symbol: 'LTC',  name: 'Litecoin',         testCoin: 'tltc',  decimals: 8  },
  { symbol: 'XRP',  name: 'Ripple',           testCoin: 'txrp',  decimals: 6  },
  { symbol: 'DOGE', name: 'Dogecoin',         testCoin: 'tdoge', decimals: 8  },
  { symbol: 'SOL',  name: 'Solana',           testCoin: 'tsol',  decimals: 9  },
  { symbol: 'TRX',  name: 'Tron',             testCoin: 'ttrx',  decimals: 6  },
];

class BitGoProvider extends GatewayInterface {

  constructor() {
    super();

    const env = (process.env.BITGO_ENV ?? 'test') === 'prod' ? 'prod' : 'test';

    this._env           = env;
    this._walletId      = process.env.BITGO_WALLET_ID;        // your pre-created wallet
    this._coin          = process.env.BITGO_COIN ?? (env === 'prod' ? 'btc' : 'tbtc');
    this._webhookUrl    = process.env.BITGO_WEBHOOK_URL;
    this._webhookSecret = process.env.BITGO_WEBHOOK_SECRET ?? '';
    this._walletPassphrase = process.env.BITGO_WALLET_PASSPHRASE ?? 'test';
    this._paymentTtlMs  = parseInt(process.env.BITGO_PAYMENT_TTL_MS ?? String(30 * 60 * 1000)); // 30 min default

    // ── Initialize BitGo SDK ───────────────────────────────────────────────
    // npm install bitgo
    // Docs: https://developers.bitgo.com/docs/get-started-sdk-install
    this._sdk = new BitGo({ env });

    // Authenticate with a long-lived access token.
    // Create at: BitGo Dashboard → Settings → Developer Options → Access Tokens
    // No OTP required for read operations and address creation.
    // Docs: https://developers.bitgo.com/docs/get-started-access-tokens
    this._sdk.authenticateWithAccessToken({
      accessToken: process.env.BITGO_ACCESS_TOKEN,
    });

    // Cache wallet instances per coin — avoids repeated API calls
    this._walletCache = new Map();

    logger.info(`[bitgo] Initialized — env:${env} | coin:${this._coin} | wallet:${this._walletId}`);
  }

  // ── Identity ──────────────────────────────────────────────────────────────
  get name()  { return 'bitgo'; }
  get label() { return 'BitGo'; }

  // ── Health-check ──────────────────────────────────────────────────────────
  // SDK: bitgo.ping({})
  async ping() {
    const start = Date.now();
    try {
      await this._sdk.ping({});
      return { ok: true, latencyMs: Date.now() - start };
    } catch {
      return { ok: false, latencyMs: Date.now() - start };
    }
  }

  // ── Currencies ────────────────────────────────────────────────────────────
  // No API endpoint — return curated static list
  async getSupportedCurrencies() {
    return { currencies: SUPPORTED_COINS };
  }

  // ── Create payment ────────────────────────────────────────────────────────
  /**
   * HOW ACCEPTING PAYMENT WORKS WITH BITGO:
   *
   * BitGo has no "order" or "invoice" concept. To accept a payment you:
   *  1. Generate a unique deposit address on your wallet (one per order)
   *  2. Show that address + the expected crypto amount to the customer
   *  3. Customer sends crypto to that address manually
   *  4. BitGo fires a webhook when funds arrive
   *  5. You match the deposit address → order, validate amount, fulfill
   *
   * This is the address-generation step (step 1).
   *
   * SDK: wallet.createAddress({ label })
   * Docs: https://developers.bitgo.com/docs/wallets-create-addresses
   *
   * @param {{
   *   priceAmount:    number,   // fiat amount e.g. 49.99 (your display/reference price)
   *   priceCurrency:  string,   // fiat currency e.g. 'USD'
   *   payCurrency?:   string,   // crypto coin e.g. 'BTC' — falls back to BITGO_COIN env
   *   orderId:        string,   // your internal order ID (used as address label in BitGo)
   *   description?:   string,
   * }}
   */
  async createPayment({ priceAmount, priceCurrency, payCurrency, orderId, description }) {
    const coin   = (payCurrency ?? this._coin).toLowerCase();
    const wallet = await this._getWallet(coin);

    // Generate a unique deposit address labelled with the orderId.
    // This address belongs to your wallet — funds sent here are yours.
    // SDK: wallet.createAddress({ label })
    const addressObj = await wallet.createAddress({
      label: description ? `${orderId} | ${description}` : orderId,
    });

    // Estimate how much crypto the customer should send.
    // BitGo has no rate API — we use CoinGecko (free, no auth needed).
    let estimatedCryptoAmount = null;
    try {
      const est = await this.estimateAmount({
        amount:       priceAmount,
        fromCurrency: priceCurrency,
        toCurrency:   coin.toUpperCase(),
      });
      estimatedCryptoAmount = est.estimatedPayAmount;
    } catch (e) {
      logger.warn(`[bitgo] Could not estimate crypto amount: ${e.message}`);
      // Non-fatal — return address without amount; customer will need to know manually
    }

    
    return {
      gatewayPaymentId: addressObj.id ?? addressObj.address,  // BitGo address record ID
      hostedUrl:        null,           // BitGo has NO hosted checkout page — you build it
      payAmount:        estimatedCryptoAmount,  // estimated — you must validate on receipt
      payCurrency:      coin.toUpperCase(),
      payAddress:       addressObj.address,     // ← THE key field: show this to customer
      expiresAt:        new Date(Date.now() + this._paymentTtlMs).toISOString(), // you enforce this
      status:           'new',
      normalizedStatus: 'WAITING',
      raw:              addressObj,
    };
  }




  // ── Get payment status ────────────────────────────────────────────────────
  /**
   * Looks up the payment status by transfer ID (from webhook) or by address.
   *
   * SDK calls:
   *   wallet.getTransfer({ id })         — by BitGo transfer ID
   *   wallet.transfers({ address })      — by deposit address (before webhook fires)
   *
   * Docs: https://developers.bitgo.com/docs/wallets-view-transactions
   *
   * @param {string} gatewayPaymentId — BitGo transfer ID or deposit address
   */
  async getPaymentStatus(gatewayPaymentId) {
    const wallet = await this._getWallet();

    // First try as a transfer ID (populated after first webhook fires)
    try {
      const transfer = await wallet.getTransfer({ id: gatewayPaymentId });
      return this._normalizeTransfer(transfer);
    } catch {
      // Not a transfer ID yet — search by deposit address
      return this._getStatusByAddress(gatewayPaymentId);
    }
  }


  _toBaseUnits(amount, coin = '') {
    const c = coin.toLowerCase();
    if (c.includes('eth') || c.includes('erc') || c.includes('usdt') || c.includes('usdc')) {
      return Math.round(amount * 1e18);
    }
    if (c.includes('sol') || c.includes('tsol')) return Math.round(amount * 1e9);
    if (c.includes('trx') || c.includes('ttrx')) return Math.round(amount * 1e6);
    return Math.round(amount * 1e8); // BTC, LTC, DOGE, XRP family
  }


  async sendTransaction({
    toAddress,
    amount,
    payCurrency,
    tokenName,
    walletPassphrase,
    sequenceId,
    comment,
    feeRate,
  }) {
    const coin       = (payCurrency ?? this._coin).toLowerCase();
    const wallet     = await this._getWallet(coin);
    const passphrase = walletPassphrase ?? this._walletPassphrase;
 
    if (!passphrase) {
      throw new Error('[bitgo] walletPassphrase is required to send transactions');
    }
    if (!toAddress) {
      throw new Error('[bitgo] toAddress is required');
    }

    if (!amount || amount <= 0) {
      console.log(amount)
      throw new Error('[bitgo] amount must be a positive number');
    }
 
    // Convert decimal to base units
    const amountBaseUnits = String(this._toBaseUnits(amount, coin));
 
    // Build params for wallet.send()
    // SDK wraps POST /api/v2/{coin}/wallet/{walletId}/sendcoins
    const params = {
      address:          toAddress,
      amount:           amountBaseUnits,
      walletPassphrase: passphrase,
    };
 
    // sequenceId — highly recommended; allows safe retry without double-spend
    if (sequenceId)  params.sequenceId  = sequenceId;
    if (comment)     params.comment     = comment;
    if (feeRate)     params.feeRate     = feeRate;
 
    // tokenName — required when sending ERC-20 tokens on MPC wallets
    // e.g. 'hteth:usdt', 'hteth:usdc' for testnet; 'eth:usdt', 'eth:usdc' for prod
    if (tokenName)   params.tokenName   = tokenName;
 
    // type: 'transfer' for native coins; 'transfertoken' if tokenName is set
    params.type = tokenName ? 'transfertoken' : 'transfer';
 
    // txFormat: 'psbt' is required for UTXO coins (BTC, LTC, DOGE, etc.)
    if (UTXO_COINS.has(coin)) params.txFormat = 'psbt';
 
    logger.info(`[bitgo] Sending ${amount} ${coin.toUpperCase()} to ${toAddress} | sequenceId:${sequenceId ?? 'none'}`);
 
    // SDK: wallet.send(params)
    // Returns 200 (sent and broadcast) or 202 (pending approval)
    const result = await wallet.send(params);
 
    return {
      txid:        result.txid        ?? result.transfer?.txid    ?? null,
      transferId:  result.transfer?.id ?? null,
      status:      result.status      ?? (result.pendingApproval ? 'pending_approval' : 'sent'),
      pendingApproval: result.pendingApproval ?? null,
      amount:      amountBaseUnits,
      coin:        coin.toUpperCase(),
      toAddress,
      sequenceId:  sequenceId ?? null,
      raw:         result,
    };
  }
 
  // ── Send to many (batch) ──────────────────────────────────────────────────
  /**
   * Sends crypto to multiple recipients in a single transaction.
   * Saves fees compared to sending individually.
   *
   * API reference: POST /api/v2/{coin}/wallet/{walletId}/sendmany
   * Docs: https://developers.bitgo.com/reference/express.wallet.sendmany
   *
   * SDK: wallet.sendMany({ recipients, walletPassphrase, sequenceId, ... })
   *
   * @param {{
   *   recipients: Array<{
   *     address:   string,   // destination address
   *     amount:    number,   // decimal amount e.g. 0.001 — we convert to base units
   *     tokenName?: string,  // for ERC-20 tokens
   *   }>,
   *   payCurrency?:     string,
   *   walletPassphrase?: string,
   *   sequenceId?:      string,
   *   comment?:         string,
   *   feeRate?:         number,
   * }}
   */
  async sendMany({
    recipients,
    payCurrency,
    walletPassphrase,
    sequenceId,
    comment,
    feeRate,
  }) {
    if (!recipients?.length) {
      throw new Error('[bitgo] recipients array is required and must not be empty');
    }
 
    const coin       = (payCurrency ?? this._coin).toLowerCase();
    const wallet     = await this._getWallet(coin);
    const passphrase = walletPassphrase ?? this._walletPassphrase;
 
    if (!passphrase) {
      throw new Error('[bitgo] walletPassphrase is required to send transactions');
    }
 
    // Convert all amounts to base units
    const normalizedRecipients = recipients.map((r) => ({
      address:   r.address,
      amount:    String(this._toBaseUnits(r.amount, coin)),
      ...(r.tokenName ? { tokenName: r.tokenName } : {}),
    }));
 
    const params = {
      recipients:       normalizedRecipients,
      walletPassphrase: passphrase,
      type:             'transfer',
    };
 
    if (sequenceId) params.sequenceId = sequenceId;
    if (comment)    params.comment    = comment;
    if (feeRate)    params.feeRate    = feeRate;
    if (UTXO_COINS.has(coin)) params.txFormat = 'psbt';
 
    logger.info(`[bitgo] sendMany: ${recipients.length} recipients | coin:${coin.toUpperCase()} | sequenceId:${sequenceId ?? 'none'}`);
 
    const result = await wallet.sendMany(params);
 
    return {
      txid:            result.txid        ?? result.transfer?.txid  ?? null,
      transferId:      result.transfer?.id ?? null,
      status:          result.status      ?? (result.pendingApproval ? 'pending_approval' : 'sent'),
      pendingApproval: result.pendingApproval ?? null,
      recipientCount:  recipients.length,
      coin:            coin.toUpperCase(),
      sequenceId:      sequenceId ?? null,
      raw:             result,
    };
  }
 

  // ── Estimate amount ───────────────────────────────────────────────────────
  /**
   * BitGo SDK has no rate/price endpoint.
   * Uses CoinGecko public API — no API key required.
   * 
   */
  async estimateAmount({ amount, fromCurrency, toCurrency }) {
    const coinKey  = toCurrency.toUpperCase();
    const geckoId  = COIN_GECKO_IDS[coinKey];
    if (!geckoId) throw new Error(`No CoinGecko price feed for ${toCurrency}`);

    const vs    = fromCurrency.toLowerCase();
    const url   = `https://api.coingecko.com/api/v3/simple/price?ids=${geckoId}&vs_currencies=${vs}`;
    const res   = await fetch(url, { headers: { 'Accept': 'application/json' } });

    if (!res.ok) throw new Error(`CoinGecko API error: ${res.status}`);

    const data  = await res.json();
    const price = data?.[geckoId]?.[vs];
    if (!price || price <= 0) throw new Error(`No price returned for ${toCurrency}/${fromCurrency}`);

    const estimatedPayAmount = (amount / price).toFixed(8);

    return { amount, fromCurrency, toCurrency, rate: price, estimatedPayAmount };
  }

  // ── Register webhook ──────────────────────────────────────────────────────
  /**
   * CALL THIS ONCE during initial setup — NOT per payment.
   *
   * Registers a 'transfer' webhook on the wallet. BitGo will POST to your
   * BITGO_WEBHOOK_URL whenever ANY transfer arrives at your wallet.
   *
   * SDK: wallet.addWebhook({ type, url, numConfirmations, label, allToken })
   * Docs: https://developers.bitgo.com/docs/webhooks-wallet
   *
   * @param {{ type?: string, numConfirmations?: number }}
   *   numConfirmations: 0 = fire on mempool detect (fast but unconfirmed)
   *                     1 = fire after 1 block (recommended for fulfillment)
   */
  async registerWebhook({ type = 'transfer', numConfirmations = 1 } = {}) {
    if (!this._webhookUrl) throw new Error('BITGO_WEBHOOK_URL is not set in .env');

    const wallet  = await this._getWallet();
    const webhook = await wallet.addWebhook({
      type,
      url:              this._webhookUrl,
      numConfirmations,
      label:            'payment-service-webhook',
      allToken:         true,  // IMPORTANT: also fires for USDT/USDC on ETH wallets
    });

    logger.info(`[bitgo] Webhook registered: id=${webhook.id} type=${type} confirmations=${numConfirmations}`);
    return webhook;
  }

  // ── List webhooks ─────────────────────────────────────────────────────────
  async listWebhooks() {
    const wallet = await this._getWallet();
    return wallet.listWebhooks();
  }

  // ── Remove webhook ────────────────────────────────────────────────────────
  async removeWebhook() {
    const wallet = await this._getWallet();
    return wallet.removeWebhook({ url: this._webhookUrl, type: 'transfer' });
  }

  // ── List transfers ────────────────────────────────────────────────────────
  async listTransfers(params = {}) {
    const wallet = await this._getWallet();
    return wallet.transfers(params);
  }

  // ── Webhook signature verification ───────────────────────────────────────
  /**
   * IMPORTANT: BitGo puts the HMAC signature in the BODY as `hash` — NOT in a header.
   *
   * Algorithm: HMAC-SHA256( nonce + webhookUrl + JSON.stringify(fullBody) )
   *
   * The webhookUrl used in signing is the URL BitGo has registered —
   * i.e. your BITGO_WEBHOOK_URL env var.
   *
   * Docs: https://developers.bitgo.com/docs/policies-webhook-signing-keys
   *
   * @param {object} rawBody  — req.body (already-parsed JSON object)
   * @param {object} _headers — not used (signature is in body, not header)
   */
  verifyWebhookSignature(rawBody, _headers) {
    if (!this._webhookSecret) {
      logger.warn('[bitgo] BITGO_WEBHOOK_SECRET not set — skipping signature verification');
      return true; // skip in dev
    }

    const { hash: receivedHash, nonce } = rawBody ?? {};

    if (!receivedHash || !nonce) {
      logger.warn('[bitgo] Missing nonce or hash in webhook body');
      return false;
    }

    if (!this._webhookUrl) {
      logger.warn('[bitgo] BITGO_WEBHOOK_URL not set — cannot verify HMAC');
      return false;
    }

    const expected = crypto
      .createHmac('sha256', this._webhookSecret)
      .update(nonce + this._webhookUrl + JSON.stringify(rawBody))
      .digest('hex');

    try {
      return crypto.timingSafeEqual(
        Buffer.from(receivedHash),
        Buffer.from(expected),
      );
    } catch {
      return false; // buffer length mismatch = invalid
    }
  }

  /**
   * Normalize BitGo webhook payload → standard gateway shape.
   *
   * KEY POINT: BitGo fires ONE webhook for ALL wallet transfers.
   * There is NO orderId in the payload.
   *
   * To match a webhook to a specific order:
   *   transfer.outputs[0].address  →  Payment.payAddress in your DB
   *
   * Full payload shape:
   * {
   *   type:     'transfer',
   *   nonce:    'uuid',
   *   hash:     'hmac-sha256',        ← in body, NOT a header
   *   wallet:   'WALLET_ID',
   *   coin:     'tbtc',
   *   transfer: {
   *     id:       'TRANSFER_ID',
   *     coin:     'tbtc',
   *     state:    'confirmed',         ← unconfirmed | confirmed | failed | removed
   *     value:    115500,              ← satoshis (BTC) or wei (ETH)
   *     txid:     'abc123...',         ← blockchain tx hash
   *     outputs:  [{ address, value }] ← deposit address is here
   *   }
   * }
   */
  normalizeWebhookPayload(raw) {
    const transfer = raw?.transfer ?? {};
    const outputs  = transfer?.outputs ?? [];

    // The receiving output is the one with a positive value going TO your wallet
    const receivingOutput = outputs.find((o) => o.value > 0) ?? outputs[0] ?? {};

    return {
      gatewayPaymentId: transfer.id             ?? null, // BitGo transfer ID
      orderId:          null,                             // BitGo sends NO orderId — match via payAddress
      payAddress:       receivingOutput.address  ?? null, // ← look up Payment by this in DB
      rawStatus:        transfer.state,
      normalizedStatus: STATUS_MAP[transfer.state] ?? 'WAITING',
      payAmount:        transfer.value != null
        ? this._toDecimal(transfer.value, transfer.coin)
        : null,
      payCurrency:      transfer.coin?.toUpperCase()  ?? null,
      outcomeAmount:    null,   // same as payAmount for deposits
      outcomeCurrency:  null,
      transactionHash:  transfer.txid  ?? null,
      eventType:        raw.type       ?? null,
      walletId:         raw.wallet     ?? null,
      token:            null,   // BitGo uses no per-order token
      raw,
    };
  }

  // ── Private: lazy wallet loader per coin ──────────────────────────────────
  /**
   * SDK: bitgo.coin(coin).wallets().get({ id })
   * Docs: https://developers.bitgo.com/docs/wallets-overview
   *
   * NOTE: Each coin has its own wallet. BTC and ETH are different wallets
   * with different walletIds. If you only have one walletId, it only works
   * for one coin family.
   */
  async _getWallet(coin = null) {
    const c = (coin ?? this._coin).toLowerCase();

    if (this._walletCache.has(c)) return this._walletCache.get(c);

    logger.debug(`[bitgo] Loading wallet for coin: ${c}`);
    const wallet = await this._sdk
      .coin(c)
      .wallets()
      .get({ id: this._walletId });

    this._walletCache.set(c, wallet);
    return wallet;
  }

  // ── Private: build status object from a transfer ──────────────────────────
  _normalizeTransfer(transfer) {
    return {
      gatewayPaymentId: transfer.id,
      status:           transfer.state,
      normalizedStatus: STATUS_MAP[transfer.state] ?? 'WAITING',
      payAmount:        transfer.value != null
        ? this._toDecimal(transfer.value, transfer.coin)
        : null,
      payCurrency:      transfer.coin?.toUpperCase() ?? null,
      transactionHash:  transfer.txid ?? null,
      raw:              transfer,
    };
  }

  // ── Private: search transfers by deposit address ──────────────────────────
  /**
   * SDK: wallet.transfers({ address, limit })
   * Used when the webhook hasn't fired yet (status polling from frontend).
   */
  async _getStatusByAddress(address) {
    const wallet    = await this._getWallet();
    const result    = await wallet.transfers({ address, limit: 5 });
    const transfers = result?.transfers ?? [];
    const transfer  = transfers[0]; // most recent

    if (!transfer) {
      return {
        gatewayPaymentId: address,
        status:           'new',
        normalizedStatus: 'WAITING',
        payAmount:        null,
        payCurrency:      this._coin.toUpperCase(),
        raw:              null,
      };
    }

    return this._normalizeTransfer(transfer);
  }

  // ── Private: convert smallest unit to decimal ─────────────────────────────
  /**
   * BitGo ALWAYS returns amounts in the coin's smallest unit:
   *   BTC/LTC/DOGE/XRP → satoshis (integer) → divide by 1e8
   *   ETH/USDT/USDC    → wei (integer)      → divide by 1e18
   *   SOL/TRX          → lamports/sun       → divide by 1e9 / 1e6
   *
   * Getting this wrong is catastrophic — double-check the divisor for each coin.
   */
  _toDecimal(value, coin = '') {
    const c = coin.toLowerCase();
    if (c.includes('eth') || c.includes('erc') || c.includes('usdt') || c.includes('usdc')) {
      return (value / 1e18).toFixed(8);
    }
    if (c.includes('sol') || c.includes('tsol')) {
      return (value / 1e9).toFixed(8);
    }
    if (c.includes('trx') || c.includes('ttrx')) {
      return (value / 1e6).toFixed(8);
    }
    // BTC, LTC, DOGE, XRP family
    return (value / 1e8).toFixed(8);
  }
}

module.exports = new BitGoProvider();