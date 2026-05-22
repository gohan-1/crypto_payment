'use strict';

const logger         = require('../config/logger');
const paymentService = require('../services/payments.service');
const registry       = require('../services/gateway.registry');
const prisma         = require('../config/database');
const ApiError       = require('../utils/ApiError');
const { generateOrderId } = require('../utils/orderId');

// ─────────────────────────────────────────────────────────────────────────────
//  POST /api/payments/payout/fiat
//  Create a fiat outbound payout (Triple-A)
// ─────────────────────────────────────────────────────────────────────────────
exports.createFiatPayout = async (req, res, next) => {
    try {
        const {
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
        } = req.body;
 
        const userId = req.user?.id || 'system';

        if (!transferCurrency || !transferAmount || !recipientName ||
            !recipientBankCode || !recipientAccountNumber) {
            throw new ApiError(
                400,
                'transferCurrency, transferAmount, recipientName, recipientBankCode and recipientAccountNumber are required',
                true,
                '',
                'controller:payments',
                'VALIDATION_ERROR'
            );
        }
 
        const result = await paymentService.createFiatPayout({
            transferCurrency,
            transferAmount:          Number(transferAmount),
            recipientName,
            recipientBankCode,
            recipientAccountNumber,
            recipientAccountType,
            recipientEmail,
            recipientAddress,
            recipientCountry,
            reference,
            remarks,
        });
 
        // Persist to DB as a payout record
        const payout = await prisma.payment.create({
            data: {
                userId:           userId,
                orderId:          reference ?? result.transferId,
                providerName:     'triplea',
                gatewayPaymentId: result.transferId,
                callbackToken:    null,
                priceAmount:      Number(transferAmount),
                priceCurrency:    transferCurrency,
                payAmount:        null,
                payCurrency:      null,
                payAddress:       null,
                status:           result.normalizedStatus,
                expiresAt:        null,
            },
        }).catch((err) => {
            logger.warn(`[triplea-ctrl] DB persist failed for fiat payout: ${err.message}`);
            return null;
        });
 
        return res.status(201).json({
            success: true,
            data: {
                payoutId:         result.transferId,
                internalId:       payout?.id ?? null,
                status:           result.status,
                normalizedStatus: result.normalizedStatus,
                transferCurrency: result.transferCurrency,
                transferAmount:   result.transferAmount,
                estimatedFee:     result.estimatedFee,
                provider:         'triplea',
            }
        });
    } catch (err) {
        next(err);
    }
};
 
// ─────────────────────────────────────────────────────────────────────────────
//  POST /api/payments/payout/crypto
//  Create a crypto on-chain payout (Triple-A)
// ─────────────────────────────────────────────────────────────────────────────
exports.createCryptoPayout = async (req, res, next) => {
    try {
        const {
            toAddress,
            payCurrency,
            amount,
            reference,
        } = req.body;
 
        const userId = req.user?.id || 'system';

        if (!toAddress || !payCurrency || !amount) {
            throw new ApiError(
                400,
                'toAddress, payCurrency and amount are required',
                true,
                '',
                'controller:payments',
                'VALIDATION_ERROR'
            );
        }
 
        const result = await paymentService.createCryptoPayout({
            toAddress,
            payCurrency,
            amount: Number(amount),
            reference,
        });
 
        // Persist to DB
        const payout = await prisma.payment.create({
            data: {
                userId:           userId,
                orderId:          reference ?? result.payoutId,
                providerName:     'triplea',
                gatewayPaymentId: result.payoutId,
                callbackToken:    null,
                priceAmount:      Number(amount),
                priceCurrency:    payCurrency,
                payAmount:        String(amount),
                payCurrency:      payCurrency,
                payAddress:       toAddress,
                status:           result.normalizedStatus,
                expiresAt:        null,
            },
        }).catch((err) => {
            logger.warn(`[triplea-ctrl] DB persist failed for crypto payout: ${err.message}`);
            return null;
        });
 
        const httpStatus = result.normalizedStatus === 'WAITING' ? 202 : 200;
        return res.status(httpStatus).json({
            success: true,
            data: {
                payoutId:         result.payoutId,
                internalId:       payout?.id ?? null,
                status:           result.status,
                normalizedStatus: result.normalizedStatus,
                txid:             result.txid,
                provider:         'triplea',
            }
        });
    } catch (err) {
        next(err);
    }
};
 
// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments/payout/:payoutId
//  Check the status of any payout (fiat or crypto)
// ─────────────────────────────────────────────────────────────────────────────
exports.getPayoutStatus = async (req, res, next) => {
    try {
        const { payoutId } = req.params;
        const providerName = 'triplea';

        const provider = registry.resolve(providerName);
        const result = await provider.getPayoutStatus(payoutId);
 
        // Sync DB if we have a matching record
        await prisma.payment.updateMany({
            where: { gatewayPaymentId: payoutId, providerName: providerName },
            data:  { status: result.normalizedStatus },
        }).catch(() => { });
 
        return res.status(200).json({
            success: true,
            data: result
        });
    } catch (err) {
        next(err);
    }
};
 
// ─────────────────────────────────────────────────────────────────────────────
//  POST /api/payments/send
//  Send a crypto transaction (BitGo)
// ─────────────────────────────────────────────────────────────────────────────
exports.transfer = async (req, res, next) => {
  try {
    const { toAddress, amount, payCurrency, tokenName, walletPassphrase, sequenceId, comment, feeRate } = req.body;
 
    if (!toAddress || !amount) {
      throw new ApiError(400, 'toAddress and amount are required', true, '', 'controller:payments', 'VALIDATION_ERROR');
    }
    
    const result = await paymentService.sendTransaction(
      toAddress,
      amount,
      payCurrency,
      tokenName,
      sequenceId,
      walletPassphrase,
      comment,
      feeRate,
    );
 
    const httpStatus = result.status === 'pending_approval' ? 202 : 200;
    return res.status(httpStatus).json({
        success: true,
        data: result
    });
  } catch (err) {
    next(err);
  }
};
 
// ─────────────────────────────────────────────────────────────────────────────
//  POST /api/payments/send-many
//  Send crypto to multiple recipients (BitGo)
// ─────────────────────────────────────────────────────────────────────────────
exports.sendMany = async (req, res, next) => {
  try {
    const { recipients, payCurrency, sequenceId, comment, feeRate } = req.body;
 
    if (!Array.isArray(recipients) || !recipients.length) {
      throw new ApiError(400, 'recipients must be a non-empty array', true, '', 'controller:payments', 'VALIDATION_ERROR');
    }
 
    const provider = registry.resolve('bitgo');
    const result = await provider.sendMany({
      recipients,
      payCurrency,
      sequenceId,
      comment,
      feeRate,
    });
 
    const httpStatus = result.status === 'pending_approval' ? 202 : 200;
    return res.status(httpStatus).json({
        success: true,
        data: result
    });
  } catch (err) {
    next(err);
  }
};
 
// ─────────────────────────────────────────────────────────────────────────────
//  POST /api/payments/create
//  Create a payment order/invoice
// ─────────────────────────────────────────────────────────────────────────────
exports.createPayment = async (req, res, next) => {
  try {
    const {
      amount,
      currency = 'AED',
      payCurrency,
      walletAddress,
      provider,
      // orderId,

      // Triple‑A specific
      payerName,
      payerEmail,
      cart,
      webhookData,
      notifyTxs,
      sandbox,
      successUrl,
      cancelUrl,
    } = req.body;

    const userId = req.user?.id || 'system';

    if (!amount || !payerEmail || !payerName) {
      throw new ApiError(
        400,
        'amount, payerName, and payerEmail are required',
        true,
        '',
        'controller:payments',
        'VALIDATION_ERROR'
      );
    }
  const orderId = generateOrderId();
    const result = await paymentService.createPayment({
      userId,
      amount,
      currency,
      payCurrency,
      walletAddress,
      provider,
      orderId,

      payerName,
      payerEmail,
      cart,
      webhookData,
      notifyTxs,
      sandbox,
      successUrl,
      cancelUrl,
    });

    return res.status(201).json({
        success: true,
        data: result
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments/:id
//  Get status of an individual payment
// ─────────────────────────────────────────────────────────────────────────────
exports.getPaymentById = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      throw new ApiError(401, 'Unauthorized access context', true, '', 'controller:payments', 'AUTHENTICATION_REQUIRED');
    }

    const payment = await paymentService.getPayment(req.params.id, userId);
    return res.status(200).json({
        success: true,
        data: payment
    });
  } catch (err) {
    if (err.name === 'NotFoundError' || err.code === 'P2025') {
      return next(new ApiError(404, 'Payment record not found', true, err.stack, 'controller:payments', 'NOT_FOUND'));
    }
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments
//  List all payments scoped to authenticated user
// ─────────────────────────────────────────────────────────────────────────────
exports.listPayments = async (req, res, next) => {
  try {
    const { status, provider, page, limit } = req.query;
    const userId = req.user?.id;
  
    if (!userId) {
      throw new ApiError(401, 'Unauthorized access context', true, '', 'controller:payments', 'AUTHENTICATION_REQUIRED');
    }

    const result = await paymentService.listPayments({
      userId,
      status,
      provider,
      page,
      limit,
    });

    return res.status(200).json({
        success: true,
        data: result
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments/estimate
//  Estimate cryptocurrency pricing based on fiat amount
// ─────────────────────────────────────────────────────────────────────────────
exports.estimatePayment = async (req, res, next) => {
  try {
    const { amount, currency = 'usd', payCurrency, provider } = req.query;

    if (!amount || !payCurrency) {
      throw new ApiError(400, 'amount and payCurrency are required', true, '', 'controller:payments', 'VALIDATION_ERROR');
    }

    const result = await paymentService.estimateAmount({
      amount:       Number(amount),
      fromCurrency: currency,
      toCurrency:   payCurrency,
      provider,
    });

    return res.status(200).json({
        success: true,
        data: result
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments/currencies
//  Lists all supported crypto currencies (from active CoinGate)
// ─────────────────────────────────────────────────────────────────────────────
exports.listCurrencies = async (req, res, next) => {
  try {
    const provider = 'coingate';
    const currencies = await paymentService.getSupportedCurrencies(provider);
    return res.status(200).json({
        success: true,
        data: { currencies }
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments/providers
//  Lists all currently registered providers + live health status
// ─────────────────────────────────────────────────────────────────────────────
exports.listProviders = async (req, res, next) => {
  try {
    const health = await registry.pingAll();
    return res.status(200).json({
        success: true,
        data: { providers: health }
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  POST /webhooks/:provider
//  Single generic webhook handler — provider name comes from the URL
// ─────────────────────────────────────────────────────────────────────────────
exports.handleWebhook = async (req, res, next) => {
  // ACK immediately — never let gateway retry due to slow fulfillment
  res.status(200).json({ success: true, message: 'Webhook event received' });

  try {
    const providerName = req.params.provider;

    if (!registry.has(providerName)) {
      logger.warn(`[webhook] Unknown provider in URL: ${providerName}`);
      return;
    }

    await paymentService.processWebhook(
      providerName,
      req.rawBody,      // Buffer preserved by express.raw() on this route
      req.headers,
      req.body,
    );

  } catch (err) {
    logger.error(`[webhook] Unhandled webhook processing error for provider ${req.params.provider}:`, err);
  }
};