  'use strict';

  const { v4: uuidv4 } = require('uuid');
  const crypto = require('crypto');
  const logger = require('../config/logger');
  const registry = require('./gateway.registry');
  const prisma = require('../config/database');

  const TERMINAL_STATUSES = new Set(['CONFIRMED', 'FAILED', 'EXPIRED']);

  // ─────────────────────────────────────────────────────────────────────────────
  //  createPayment
  // ─────────────────────────────────────────────────────────────────────────────
  // async function createPayment({
  //   userId,
  //   amount,
  //   currency = 'usd',
  //   payCurrency,
  //   receiveCurrency,
  //   walletAddress,
  //   provider: providerName = process.env.DEFAULT_PAYMENT_PROVIDER ?? 'coingate',
  //   orderId: customOrderId,
  //   description,
  //   title,
  //   successUrl,
  //   cancelUrl,
  // }) {
  //   const provider = registry.resolve(providerName);
  //   const orderId = customOrderId || `order_${Date.now()}_${uuidv4().slice(0, 8)}`;

  //   // Generate a unique per-order token — CoinGate echoes it back in every callback
  //   const callbackToken = crypto.randomBytes(20).toString('hex');

  //   const gw = await provider.createPayment({
  //     priceAmount: amount,
  //     priceCurrency: currency,
  //     payCurrency,
  //     receiveCurrency,
  //     orderId,
  //     description,
  //     title,
  //     callbackToken,
  //     successUrl,
  //     cancelUrl,
  //   });

  //   console.log(gw)



  //   const payment = await prisma.payment.create({
  //     data: {
  //       userId,
  //       orderId: gw.raw.label,
  //       providerName,                               // ← track which gateway
  //       gatewayPaymentId: gw.gatewayPaymentId,
  //       callbackToken,                              // ← stored for callback verification
  //       priceAmount: amount,
  //       priceCurrency: currency,
  //       payAmount: gw.payAmount ? parseFloat(gw.payAmount) : null,
  //       payCurrency: gw.payCurrency ?? null,
  //       payAddress: gw.payAddress ?? null,
  //       userWalletAddress: walletAddress ?? null,
  //       status: 'WAITING',
  //       expiresAt: gw.expiresAt ? new Date(gw.expiresAt) : null,
  //     },
  //   });

  //   //   const payment = await prisma.payment.create({
  //   //   data: {
  //   //     userId,
  //   //     orderId: gw.raw.order_id,
  //   //     providerName,                               // ← track which gateway
  //   //     gatewayPaymentId:  gw.gatewayPaymentId,
  //   //     callbackToken,                              // ← stored for callback verification
  //   //     priceAmount:       amount,
  //   //     priceCurrency:     currency,
  //   //     payAmount:         gw.payAmount     ? parseFloat(gw.payAmount)     : null,
  //   //     payCurrency:       gw.payCurrency   ?? null,
  //   //     payAddress:        gw.payAddress    ?? null,
  //   //     userWalletAddress: walletAddress    ?? null,
  //   //     status:            'WAITING',
  //   //     expiresAt:         gw.expiresAt ? new Date(gw.expiresAt) : null,
  //   //   },
  //   // });


  //   logger.info(`[payment-service] Created ${payment.id} via ${providerName}`);

  //   return {
  //     paymentId: payment.id,
  //     orderId: payment.orderId,
  //     gatewayPaymentId: gw.gatewayPaymentId,
  //     payAddress: gw.payAddress,
  //     payAmount: gw.payAmount,
  //     payCurrency: gw.payCurrency,
  //     hostedUrl: gw.hostedUrl,
  //     expiresAt: gw.expiresAt,
  //     provider: providerName,
  //     status: 'WAITING',
  //   };
  // }


async function createPayment({
  userId,
  amount,
  currency = 'AED',
  payCurrency,
  walletAddress,
  provider: providerName = process.env.DEFAULT_PAYMENT_PROVIDER ?? 'triplea',
  orderId: customOrderId,
  description,
  title,

  // Triple‑A fields
  payerName,
  payerEmail,
  cart,
  webhookData,
  notifyTxs,
  sandbox,
  successUrl,
  cancelUrl,
}) {
  const provider = registry.resolve(providerName);
  const orderId = customOrderId || `order_${Date.now()}_${uuidv4().slice(0, 8)}`;

  const callbackToken = crypto.randomBytes(20).toString('hex');

  const gw = await provider.createPayment({
    priceAmount: amount,
    priceCurrency: currency,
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
  });
  console.log(gw)

  const temp = {
      userId,
      orderId: gw.raw.order_id ?? orderId,
      providerName,
      gatewayPaymentId: gw.gatewayPaymentId,
      callbackToken,
      priceAmount: amount,
      priceCurrency: currency,
      payAmount: gw.payAmount ? parseFloat(gw.payAmount) : null,
      payCurrency: gw.payCurrency ?? null,
      payAddress: gw.payAddress ?? null,
      userWalletAddress: walletAddress ?? null,
      status: 'WAITING',
      expiresAt: gw.expiresAt ? new Date(gw.expiresAt) : null,
    }

  console.log(temp)
  const payment = await prisma.payment.create({
    data: {
      userId:"1234562",
      orderId: gw.raw.order_id ?? orderId,
      providerName,
      gatewayPaymentId: gw.gatewayPaymentId,
      callbackToken,
      priceAmount: amount,
      priceCurrency: currency,
      payAmount: gw.payAmount ? parseFloat(gw.payAmount) : null,
      payCurrency: gw.payCurrency ?? null,
      payAddress: gw.payAddress ?? null,
      userWalletAddress: walletAddress ?? null,
      status: 'WAITING',
      expiresAt: gw.expiresAt ? new Date(gw.expiresAt) : null,
    },
  });

  return {
    paymentId: payment.id,
    orderId: payment.orderId,
    gatewayPaymentId: gw.gatewayPaymentId,
    payAddress: gw.payAddress,
    payAmount: gw.payAmount,
    payCurrency: gw.payCurrency,
    hostedUrl: gw.hostedUrl,
    expiresAt: gw.expiresAt,
    provider: providerName,
    status: 'WAITING',
  };
}


  async function sendTransaction(toAddress,amount, payCurrency,tokenName,sequenceId,walletPassphrase,comment,feeRate) {


  console.log(toAddress)
  console.log(amount)
    const providerName = process.env.DEFAULT_PAYMENT_PROVIDER ?? 'coingate'
      const provider = registry.resolve(providerName);
    const orderId =    `sequenceId${Date.now()}_${uuidv4().slice(0, 8)}`;

    // Generate a unique per-order token — CoinGate echoes it back in every callback
    const callbackToken = crypto.randomBytes(20).toString('hex');

    console.log(amount)

    const gw = await provider.sendTransaction({
    toAddress,
      amount,
      payCurrency,
      tokenName,
      walletPassphrase,
      sequenceId,
      comment,
      feeRate,
    });

    console.log(gw)

    return gw



  }
  // ─────────────────────────────────────────────────────────────────────────────
  //  getPayment — fetches from DB, syncs status from gateway if non-terminal
  // ─────────────────────────────────────────────────────────────────────────────
  async function getPayment(id, userId) {
    const payment = await prisma.payment.findFirstOrThrow({
      where: { id, userId },
    });

    // If already in a terminal state, skip gateway sync
    if (TERMINAL_STATUSES.has(payment.status)) return payment;

    try {
      const provider = registry.resolve(payment.providerName);
      const gw = await provider.getPaymentStatus(payment.gatewayPaymentId);

      if (gw.normalizedStatus !== payment.status) {
        await prisma.payment.update({
          where: { id },
          data: {
            status: gw.normalizedStatus,
            transactionHash: gw.transactionHash ?? undefined,
            confirmedAt: gw.normalizedStatus === 'CONFIRMED' ? new Date() : undefined,
          },
        });
        payment.status = gw.normalizedStatus;
      }
    } catch (err) {
      logger.warn(`[payment-service] Status sync failed for ${id}: ${err.message}`);
    }

    return payment;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  //  listPayments
  // ─────────────────────────────────────────────────────────────────────────────
  async function listPayments({ userId, status, provider, page = 0, limit = 20 }) {
    const where = { userId };
    if (status) where.status = status.toUpperCase();
    if (provider) where.providerName = provider;

    const [items, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: Number(page) * Number(limit),
        take: Number(limit),
      }),
      prisma.payment.count({ where }),
    ]);

    return { items, total, page: Number(page), limit: Number(limit) };
  }

  // ─────────────────────────────────────────────────────────────────────────────
  //  estimateAmount
  // ─────────────────────────────────────────────────────────────────────────────
  async function estimateAmount({
    amount,
    fromCurrency,
    toCurrency,
    provider: providerName = process.env.DEFAULT_PAYMENT_PROVIDER ?? 'coingate',
  }) {
    const provider = registry.resolve(providerName);
    return provider.estimateAmount({ amount, fromCurrency, toCurrency });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  //  getSupportedCurrencies
  // ─────────────────────────────────────────────────────────────────────────────
  async function getSupportedCurrencies(
    providerName = process.env.DEFAULT_PAYMENT_PROVIDER ?? 'coingate',
  ) {
    const provider = registry.resolve(providerName);
    return provider.getSupportedCurrencies();
  }

  // ─────────────────────────────────────────────────────────────────────────────
  //  processWebhook — called from webhook controller
  // ─────────────────────────────────────────────────────────────────────────────
  async function processWebhook(providerName, rawBody, headers, rawPayload) {
    const provider = registry.resolve(providerName);

    // Step 1 — Provider-level signature check (CoinGate always returns true here)
    const sigValid = provider.verifyWebhookSignature(rawBody, headers);
    if (!sigValid) {
      logger.warn(`[payment-service] Invalid signature from ${providerName}`);
      return { ok: false, reason: 'invalid_signature' };
    }

    // Step 2 — Normalize the body into a standard shape
    const normalized = provider.normalizeWebhookPayload(rawPayload);

    // Step 3 — Log the raw event to DB (fire-and-forget safe to fail)
    await prisma.webhookEvent.create({
      data: {
        paymentId: normalized.gatewayPaymentId,
        gateway: providerName,
        rawPayload: rawPayload,
        signature: headers['x-nowpayments-sig']
          ?? headers['x-cc-webhook-signature']
          ?? null,
        sigValid: true,
        processed: false,
      },
    }).catch((err) =>
      logger.warn(`[payment-service] WebhookEvent log failed: ${err.message}`),
    );

    // Step 4 — Look up the payment record
    const payment = await prisma.payment.findUnique({
      where: { gatewayPaymentId: normalized.gatewayPaymentId },
    });

    if (!payment) {
      logger.warn(`[payment-service] Callback for unknown gatewayPaymentId: ${normalized.gatewayPaymentId}`);
      return { ok: true, reason: 'unknown_payment' };
    }

    // Step 5 — Verify the per-order token (CoinGate-specific)
    if (provider.verifyCallbackToken) {
      const tokenValid = provider.verifyCallbackToken(normalized.token, payment.callbackToken);
      if (!tokenValid) {
        logger.warn(`[payment-service] Callback token mismatch for payment ${payment.id}`);
        return { ok: false, reason: 'invalid_token' };
      }
    }

    // Step 6 — Skip if already terminal
    if (TERMINAL_STATUSES.has(payment.status)) {
      return { ok: true, reason: 'already_terminal' };
    }

    // Step 7 — Persist status change
    await prisma.payment.update({
      where: { gatewayPaymentId: normalized.gatewayPaymentId },
      data: {
        status: normalized.normalizedStatus,
        actuallyPaid: normalized.payAmount ? parseFloat(normalized.payAmount) : undefined,
        outcomeAmount: normalized.outcomeAmount ? parseFloat(normalized.outcomeAmount) : undefined,
        outcomeCurrency: normalized.outcomeCurrency ?? undefined,
        transactionHash: normalized.transactionHash ?? undefined,
        confirmedAt: normalized.normalizedStatus === 'CONFIRMED' ? new Date() : undefined,
      },
    });

    // Step 8 — Mark webhook event as processed
    await prisma.webhookEvent.updateMany({
      where: { paymentId: normalized.gatewayPaymentId, processed: false },
      data: { processed: true },
    }).catch(() => { });

    // Step 9 — Fulfill if confirmed
    if (normalized.normalizedStatus === 'CONFIRMED') {
      await fulfillOrder(payment).catch((err) =>
        logger.error(`[payment-service] fulfillOrder error for ${payment.id}: ${err.message}`),
      );
    }

    logger.info(`[payment-service] Callback processed: ${payment.id} → ${normalized.normalizedStatus}`);
    return { ok: true };
  }

  // ─────────────────────────────────────────────────────────────────────────────
  //  fulfillOrder — idempotent business-logic hook
  // ─────────────────────────────────────────────────────────────────────────────
  async function fulfillOrder(payment) {
    // DB-level guard against double-fulfillment
    const updated = await prisma.payment.updateMany({
      where: { id: payment.id, status: 'CONFIRMED' },
      data: { status: 'CONFIRMED' }, // no-op — just a lock check
    });
    if (updated.count === 0) return; // already processed

    // ── Add your business logic here ─────────────────────────────────────────
    // await accessService.grant(payment.userId, payment.orderId);
    // await emailService.sendConfirmation(payment.userId, payment);
    // await notificationService.push(payment.userId, 'Payment confirmed');

    logger.info(`[payment-service] Order fulfilled: ${payment.orderId} / user ${payment.userId}`);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  module.exports = {
    createPayment,
    getPayment,
    listPayments,
    estimateAmount,
    getSupportedCurrencies,
    processWebhook,
    sendTransaction
  };