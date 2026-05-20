'use strict';

const logger         = require('../config/logger');
const paymentService = require('../services/payments.service');
const registry       = require('../services/gateway.registry');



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
            userId,
        } = req.body;
 
        if (!transferCurrency || !transferAmount || !recipientName ||
            !recipientBankCode || !recipientAccountNumber) {
            return res.status(400).json({
                error:   'VALIDATION_ERROR',
                message: 'transferCurrency, transferAmount, recipientName, recipientBankCode and recipientAccountNumber are required',
            });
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
                userId:           userId ?? 'system',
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
            payoutId:         result.transferId,
            internalId:       payout?.id ?? null,
            status:           result.status,
            normalizedStatus: result.normalizedStatus,
            transferCurrency: result.transferCurrency,
            transferAmount:   result.transferAmount,
            estimatedFee:     result.estimatedFee,
            provider:         'triplea',
        });
    } catch (err) {
        if (err.isGateway) {
            return res.status(err.statusCode).json({ error: 'GATEWAY_ERROR', message: err.message });
        }
        next(err);
    }
};
 
// ─────────────────────────────────────────────────────────────────────────────
//  POST /api/triplea/payout/crypto
//  Create a crypto on-chain payout
// ─────────────────────────────────────────────────────────────────────────────
exports.createCryptoPayout = async (req, res, next) => {
    try {
        const {
            toAddress,
            payCurrency,
            amount,
            reference,
            userId,
        } = req.body;
 
        if (!toAddress || !payCurrency || !amount) {
            return res.status(400).json({
                error:   'VALIDATION_ERROR',
                message: 'toAddress, payCurrency and amount are required',
            });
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
                userId:           userId ?? 'system',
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
            payoutId:         result.payoutId,
            internalId:       payout?.id ?? null,
            status:           result.status,
            normalizedStatus: result.normalizedStatus,
            txid:             result.txid,
            provider:         'triplea',
        });
    } catch (err) {
        if (err.isGateway) {
            return res.status(err.statusCode).json({ error: 'GATEWAY_ERROR', message: err.message });
        }
        next(err);
    }
};
 
// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/triplea/payout/:payoutId
//  Check the status of any payout (fiat or crypto)
// ─────────────────────────────────────────────────────────────────────────────
exports.getPayoutStatus = async (req, res, next) => {
    try {
        const { payoutId } = req.params;
 
        const result = await provider().getPayoutStatus(payoutId);
 
        // Sync DB if we have a matching record
        await prisma.payment.updateMany({
            where: { gatewayPaymentId: payoutId, providerName: 'triplea' },
            data:  { status: result.normalizedStatus },
        }).catch(() => { });
 
        return res.status(200).json(result);
    } catch (err) {
        if (err.isGateway) {
            return res.status(err.statusCode).json({ error: 'GATEWAY_ERROR', message: err.message });
        }
        next(err);
    }
};



 
// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/triplea/currencies
//  List Triple-A supported currencies (crypto + fiat)
// ─────────────────────────────────────────────────────────────────────────────
exports.listCurrencies = async (req, res, next) => {
    try {
        const currencies = await provider().getSupportedCurrencies();
        return res.status(200).json({ currencies });
    } catch (err) {
        if (err.isGateway) {
            return res.status(err.statusCode).json({ error: 'GATEWAY_ERROR', message: err.message });
        }
        next(err);
    }
};
 


exports.transfer = async (req, res, next) => {
  try {
    const { toAddress, amount, payCurrency, tokenName,walletPassphrase, sequenceId, comment, feeRate } = req.body;
 
    if (!toAddress || !amount) {
      return res.status(400).json({ error: 'toAddress and amount are required' });
    }
    console.log(Number(amount))
    const result   = await paymentService.sendTransaction(
      toAddress,
      amount,
      payCurrency,
      tokenName,
      walletPassphrase,
      sequenceId,
      comment,
      feeRate,
    );
 

    // 200 = sent and broadcast, 202 = pending approval (wallet policy triggered)
    const httpStatus = result.status === 'pending_approval' ? 202 : 200;
    return res.status(httpStatus).json(result);
  } catch (err) {
    console.log(err)
    next(err);
  }
};
 

exports.sendMany =  async (req, res, next) => {
  try {
    const { recipients, payCurrency, sequenceId, comment, feeRate } = req.body;
 
    if (!Array.isArray(recipients) || !recipients.length) {
      return res.status(400).json({ error: 'recipients must be a non-empty array' });
    }
 
    const provider = registry.resolve('bitgo');
    const result   = await provider.sendMany({
      recipients,
      payCurrency,
      sequenceId,
      comment,
      feeRate,
    });
 
    const httpStatus = result.status === 'pending_approval' ? 202 : 200;
    return res.status(httpStatus).json(result);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  POST /api/payments/create
// ─────────────────────────────────────────────────────────────────────────────
// exports.createPayment = async (req, res, next) => {
//   try {
//     const {
//       amount,
//       currency    = 'usd',
//       payCurrency,
//       walletAddress,
//       provider,        // optional — defaults to DEFAULT_PAYMENT_PROVIDER env var
//       orderId,
//       userId
//     } = req.body;

//     if (!amount || !payCurrency || !walletAddress) {
//       return res.status(400).json({
//         error:   'VALIDATION_ERROR',
//         message: 'amount, payCurrency and walletAddress are required',
//       });
//     }
  

//     const result = await paymentService.createPayment({
//       userId,
//       amount,
//       currency,
//       payCurrency,
//       walletAddress,
//       provider,
//       orderId,
//     });

//     return res.status(201).json(result);

//   } catch (err) {
//     if (err.isGateway) {
//       return res.status(err.statusCode).json({ error: 'GATEWAY_ERROR', message: err.message });
//     }
//     if (err.message?.includes('not registered')) {
//       return res.status(400).json({ error: 'INVALID_PROVIDER', message: err.message });
//     }
//     next(err);
//   }
// };


exports.createPayment = async (req, res, next) => {
  try {
    const {
      amount,
      currency = 'AED',
      payCurrency,
      walletAddress,
      provider,
      orderId,
      userId,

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

    if (!amount || !payerEmail || !payerName) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'amount, payerName, payerEmail are required',
      });
    }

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

    return res.status(201).json(result);

  } catch (err) {
    if (err.isGateway) {
      return res.status(err.statusCode).json({ error: 'GATEWAY_ERROR', message: err.message });
    }
    if (err.message?.includes('not registered')) {
      return res.status(400).json({ error: 'INVALID_PROVIDER', message: err.message });
    }
    next(err);
  }
};



// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments/:id
// ─────────────────────────────────────────────────────────────────────────────
exports.getPaymentById = async (req, res, next) => {
  try {

    const payment = await paymentService.getPayment(req.params.id, '1234562');
    return res.status(200).json(payment);
  } catch (err) {
    if (err.name === 'NotFoundError' || err.code === 'P2025') {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Payment not found' });
    }
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments
// ─────────────────────────────────────────────────────────────────────────────
exports.listPayments = async (req, res, next) => {
  try {
    const { status, provider, page, limit } = req.query;
    const result = await paymentService.listPayments({
      userId: '1234562',
      status,
      provider,
      page,
      limit,
    });
    return res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments/estimate
// ─────────────────────────────────────────────────────────────────────────────
exports.estimatePayment = async (req, res, next) => {
  try {
    const { amount, currency = 'usd', payCurrency, provider } = req.query;

    if (!amount || !payCurrency) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR', message: 'amount and payCurrency are required',
      });
    }

    const result = await paymentService.estimateAmount({
      amount:       Number(amount),
      fromCurrency: currency,
      toCurrency:   payCurrency,
      provider,
    });

    return res.status(200).json(result);
  } catch (err) {
    if (err.isGateway) {
      return res.status(err.statusCode).json({ error: 'GATEWAY_ERROR', message: err.message });
    }
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments/currencies
// ─────────────────────────────────────────────────────────────────────────────
exports.listCurrencies = async (req, res, next) => {
  try {

     const  provider  = 'coingate';
    const currencies   = await paymentService.getSupportedCurrencies(provider);
    return res.status(200).json({ currencies });
  } catch (err) {
    if (err.isGateway) {
      return res.status(err.statusCode).json({ error: 'GATEWAY_ERROR', message: err.message });
    }
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/payments/providers
//  Lists all currently registered providers + live health ping
// ─────────────────────────────────────────────────────────────────────────────
exports.listProviders = async (req, res, next) => {
  try {
    const health = await registry.pingAll();
    return res.status(200).json({ providers: health });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  POST /webhooks/:provider
//  Single generic webhook handler — provider name comes from the URL
//  e.g. POST /webhooks/nowpayments
//       POST /webhooks/coinbase
// ─────────────────────────────────────────────────────────────────────────────
exports.handleWebhook = async (req, res, next) => {
  // ACK immediately — never let gateway retry due to slow fulfillment
  res.status(200).json({ received: true });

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
    logger.error('[webhook] Unhandled processing error:', err);
  }
};