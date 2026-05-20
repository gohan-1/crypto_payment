'use strict';

const path    = require('path');
const express = require('express');
const router  = express.Router();
const paymentsController = require('../controllers/payments.controller');


// Plug in your real middlewares here
// const auth = require('../middlewares/auth');          // JWT verification
// const verifyNowpaymentsSig = require('../middlewares/nowpaymentsSig'); // HMAC verification

// Controllers (stubs)


// POST /api/payments/create
router.post('/create', paymentsController.createPayment);



// GET /api/payments
router.get('/', paymentsController.listPayments);

// GET /api/payments/estimate
router.get('/estimate', paymentsController.estimatePayment);

// GET /api/payments/currencies
router.get('/currencies', paymentsController.listCurrencies); // public

// GET /api/payments/:id
router.get('/:id', paymentsController.getPaymentById);


// ── Fiat payout (outbound) ────────────────────────────────────────────────────
// POST /api/triplea/payout/fiat     → bank transfer payout
router.post('/payout/fiat', paymentsController.createFiatPayout);
 
// ── Crypto payout (outbound) ──────────────────────────────────────────────────
// POST /api/triplea/payout/crypto   → on-chain crypto transfer
router.post('/payout/crypto', paymentsController.createCryptoPayout);
 
// ── Payout status ─────────────────────────────────────────────────────────────
// GET  /api/triplea/payout/:payoutId
router.get('/payout/:payoutId', paymentsController.getPayoutStatus);
 

router.post('/send',paymentsController.transfer); 
/**
 * POST /api/bitgo/send-many
 *
 * Send crypto to multiple recipients in one transaction (lower fees).
 * Body: {
 *   recipients: [{ address, amount, tokenName? }],
 *   payCurrency?, sequenceId?, comment?, feeRate?
 * }
 */
router.post('/send-many', paymentsController.sendMany);
// POST /webhooks/nowpayments  (mounted separately or under /api if you prefer)
// router.post(
//   '/webhooks/nowpayments',
//   verifyNowpaymentsSig,
//   paymentsController.handleNowpaymentsWebhook
// );

// // WalletConnect session
// router.post('/walletconnect/session', auth, walletconnectController.storeSession);
// router.delete('/walletconnect/session', auth, walletconnectController.deleteSession);


module.exports = router;


'use strict';

/**
 * @swagger
 * tags:
 *   - name: Payments
 *     description: Crypto payment processing via CoinGate
 *   - name: Webhooks
 *     description: Incoming callbacks from payment providers (CoinGate)
 *   - name: WalletConnect
 *     description: Wallet session management
 */

/**
 * @swagger
 * /api/payments/create:
 *   post:
 *     summary: Create a crypto payment order (Triple-A or other providers)
 *     description: >
 *       Creates a crypto payment order using the selected provider.
 *       For Triple-A, this includes payer details, cart items, webhook data,
 *       and hosted payment URL generation.
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - amount
 *               - currency
 *               - payerName
 *               - payerEmail
 *               - userId
 *             properties:
 *               amount:
 *                 type: number
 *                 example: 8
 *               currency:
 *                 type: string
 *                 example: AED
 *               payCurrency:
 *                 type: string
 *                 example: BTC
 *               walletAddress:
 *                 type: string
 *                 example: "0xAbC..."
 *               provider:
 *                 type: string
 *                 example: triplea
 *               orderId:
 *                 type: string
 *                 example: "order_123"
 *               userId:
 *                 type: string
 *                 example: "483490639234"
 *
 *               # Triple-A specific fields
 *               payerName:
 *                 type: string
 *                 example: "Steven Chan"
 *               payerEmail:
 *                 type: string
 *                 example: "steven@gmail.com"
 *               successUrl:
 *                 type: string
 *                 example: "https://duckduckgo.com"
 *               cancelUrl:
 *                 type: string
 *                 example: "https://yahoo.com"
 *               notifyTxs:
 *                 type: boolean
 *                 example: true
 *               sandbox:
 *                 type: boolean
 *                 example: true
 *               webhookData:
 *                 type: object
 *                 example:
 *                   order_id: "ABC12345-2"
 *               cart:
 *                 type: object
 *                 properties:
 *                   items:
 *                     type: array
 *                     items:
 *                       type: object
 *                       properties:
 *                         amount:
 *                           type: number
 *                           example: 10.99
 *                         quantity:
 *                           type: number
 *                           example: 1
 *                         label:
 *                           type: string
 *                           example: "A tale of 2 cities"
 *                         sku:
 *                           type: string
 *                           example: "2736829"
 *                   shipping_cost:
 *                     type: number
 *                     example: 2.57
 *                   shipping_discount:
 *                     type: number
 *                     example: 0
 *                   tax_cost:
 *                     type: number
 *                     example: 0.73
 *
 *     responses:
 *       "201":
 *         description: Payment created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 paymentId:
 *                   type: string
 *                 orderId:
 *                   type: string
 *                 gatewayPaymentId:
 *                   type: string
 *                 payAddress:
 *                   type: string
 *                 payAmount:
 *                   type: string
 *                 payCurrency:
 *                   type: string
 *                 hostedUrl:
 *                   type: string
 *                 expiresAt:
 *                   type: string
 *                 provider:
 *                   type: string
 *                 status:
 *                   type: string
 *       "400":
 *         description: Validation error
 *       "502":
 *         description: Gateway error
 */




/**
 * @swagger
 * /api/payments/createOld:
 *   post:
 *     summary: Create a crypto payment order
 *     description: >
 *       Creates a CoinGate order for a fiat amount and returns the crypto amount,
 *       payment address, hosted payment URL, and expiration time.
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - amount
 *               - currency
 *               - payCurrency
 *               - walletAddress
 *               - userId
 *             properties:
 *               amount:
 *                 type: number
 *                 example: 25.00
 *               currency:
 *                 type: string
 *                 example: USD
 *               payCurrency:
 *                 type: string
 *                 example: ETH
 *               receiveCurrency:
 *                 type: string
 *                 example: USDT
 *               walletAddress:
 *                 type: string
 *                 example: "0xAbC..."
 *               orderId:
 *                 type: string
 *                 example: order_123
 *               userId:
 *                 type: string
 *                 example: "1234562"
 *               title:
 *                 type: string
 *                 example: "My Store Order #111"
 *               description:
 *                 type: string
 *                 example: "iPhone 16 Pro Max (256 GB)"
 *     responses:
 *       "201":
 *         description: Payment created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 paymentId:
 *                   type: string
 *                 orderId:
 *                   type: string
 *                 gatewayPaymentId:
 *                   type: string
 *                 payAddress:
 *                   type: string
 *                 payAmount:
 *                   type: string
 *                 payCurrency:
 *                   type: string
 *                 hostedUrl:
 *                   type: string
 *                 expiresAt:
 *                   type: string
 *                 provider:
 *                   type: string
 *                 status:
 *                   type: string
 *       "400":
 *         description: Validation error
 *       "502":
 *         description: Gateway error
 */

/**
 * @swagger
 * /api/payments/{id}:
 *   get:
 *     summary: Get payment by internal ID
 *     description: >
 *       Retrieves a payment and syncs status with CoinGate unless already terminal.
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Internal payment ID
 *     responses:
 *       "200":
 *         description: Payment details
 *       "404":
 *         description: Payment not found
 */

/**
 * @swagger
 * /api/payments:
 *   get:
 *     summary: List all payments for authenticated user
 *     description: Supports filtering by status and provider.
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, WAITING, CONFIRMING, CONFIRMED, FAILED, EXPIRED, PARTIALLY_PAID]
 *       - in: query
 *         name: provider
 *         schema:
 *           type: string
 *           example: coingate
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           example: 0
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           example: 20
 *     responses:
 *       "200":
 *         description: List of payments
 */

/**
 * @swagger
 * /api/payments/estimate:
 *   get:
 *     summary: Estimate crypto amount before creating order
 *     description: >
 *       Uses CoinGate merchant rates to estimate crypto amount and exchange rate.
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: amount
 *         required: true
 *         schema:
 *           type: number
 *       - in: query
 *         name: currency
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: payCurrency
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       "200":
 *         description: Estimate result
 */

/**
 * @swagger
 * /api/payout/fiat:
 *   post:
 *     summary: Create a fiat bank transfer payout
 *     description: >
 *       Sends local currency funds to a recipient bank account via Triple-A's
 *       Local Payout API (POST /payout/fiat/transfer).  
 *       Requires that your Triple-A merchant account has sufficient fiat balance.
 *     tags: [Triple-A]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - transferCurrency
 *               - transferAmount
 *               - recipientName
 *               - recipientBankCode
 *               - recipientAccountNumber
 *             properties:
 *               transferCurrency:
 *                 type: string
 *                 example: USD
 *               transferAmount:
 *                 type: number
 *                 example: 250.00
 *               recipientName:
 *                 type: string
 *                 example: "John Doe"
 *               recipientBankCode:
 *                 type: string
 *                 description: SWIFT/BIC or local bank code
 *                 example: BOFAUS3N
 *               recipientAccountNumber:
 *                 type: string
 *                 example: "000123456789"
 *               recipientAccountType:
 *                 type: string
 *                 enum: [checking, savings]
 *                 example: checking
 *               recipientEmail:
 *                 type: string
 *                 example: john@example.com
 *               recipientAddress:
 *                 type: string
 *                 example: "123 Main St, New York, NY"
 *               recipientCountry:
 *                 type: string
 *                 description: ISO 3166-1 alpha-2
 *                 example: US
 *               reference:
 *                 type: string
 *                 example: "payout_order_001"
 *               remarks:
 *                 type: string
 *                 example: "Freelancer payment Q1"
 *               userId:
 *                 type: string
 *                 example: "user_001"
 *     responses:
 *       "201":
 *         description: Fiat payout created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 payoutId:         { type: string }
 *                 internalId:       { type: string }
 *                 status:           { type: string }
 *                 normalizedStatus: { type: string }
 *                 transferCurrency: { type: string }
 *                 transferAmount:   { type: number }
 *                 estimatedFee:     { type: number }
 *                 provider:         { type: string, example: triplea }
 *       "400": { description: Validation error }
 *       "502": { description: Gateway error }
 */
 
/**
 * @swagger
 * /api/payout/crypto:
 *   post:
 *     summary: Create a crypto on-chain payout
 *     description: >
 *       Sends crypto directly to a blockchain address via Triple-A's
 *       payout API (POST /payout).
 *     tags: [Triple-A]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [toAddress, payCurrency, amount]
 *             properties:
 *               toAddress:
 *                 type: string
 *                 example: "0xAbC123..."
 *               payCurrency:
 *                 type: string
 *                 example: USDT
 *               amount:
 *                 type: number
 *                 example: 50.00
 *               reference:
 *                 type: string
 *                 example: "ref_user_007"
 *               userId:
 *                 type: string
 *                 example: "user_001"
 *     responses:
 *       "200":
 *         description: Payout sent (confirmed)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 payoutId:         { type: string }
 *                 internalId:       { type: string }
 *                 status:           { type: string }
 *                 normalizedStatus: { type: string }
 *                 txid:             { type: string }
 *                 provider:         { type: string, example: triplea }
 *       "202": { description: Payout queued / processing }
 *       "400": { description: Validation error }
 *       "502": { description: Gateway error }
 */
 
/**
 * @swagger
 * /api/payout/{payoutId}:
 *   get:
 *     summary: Get payout status (fiat or crypto)
 *     tags: [Triple-A]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: payoutId
 *         required: true
 *         schema: { type: string }
 *         description: Triple-A payout_reference or transfer_id
 *     responses:
 *       "200": { description: Payout details }
 *       "502": { description: Gateway error }
 */

/**
 * @swagger
 * /api/payments/currencies:
 *   get:
 *     summary: List supported currencies from CoinGate
 *     tags: [Payments]
 *     responses:
 *       "200":
 *         description: Supported currencies
 */

/**
 * @swagger
 * /webhooks/{provider}:
 *   post:
 *     summary: Provider webhook callback
 *     description: >
 *       Generic webhook endpoint for all providers.  
 *       For CoinGate, the body contains: id, order_id, status, pay_amount, pay_currency,
 *       receive_amount, receive_currency, token.
 *     tags: [Webhooks]
 *     parameters:
 *       - in: path
 *         name: provider
 *         required: true
 *         schema:
 *           type: string
 *           example: coingate
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             additionalProperties: true
 *         application/x-www-form-urlencoded:
 *           schema:
 *             type: object
 *             additionalProperties: true
 *     responses:
 *       "200":
 *         description: Acknowledged
 */

/**
 * @swagger
 * /api/walletconnect/session:
 *   post:
 *     summary: Store WalletConnect session
 *     tags: [WalletConnect]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             additionalProperties: true
 *     responses:
 *       "201":
 *         description: Session stored
 *   delete:
 *     summary: Delete WalletConnect session
 *     tags: [WalletConnect]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       "204":
 *         description: Session deleted
 */

/**
 * @swagger
 * /api/payments/send:
 *   post:
 *     summary: Send crypto to a single address
 *     description: >
 *       Sends cryptocurrency using BitGo to a single recipient address.
 *       Supports native coins (BTC, ETH, etc.) and tokens (USDT, USDC, etc.).
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - toAddress
 *               - amount
 *               - coin
 *             properties:
 *               toAddress:
 *                 type: string
 *                 example: "0xAbC123..."
 *               amount:
 *                 type: number
 *                 example: 0.01
 *               coin:
 *                 type: string
 *                 example: "tbtc"
 *               token:
 *                 type: string
 *                 example: "usdt"
 *               walletPassphrase:
 *                 type: string
 *                 example: "my-secure-passphrase"
 *               sequenceId:
 *                 type: string
 *                 example: "seq_12345"
 *               comment:
 *                 type: string
 *                 example: "Payout for user 123"
 *               feeRate:
 *                 type: number
 *                 example: 10
 *     responses:
 *       "200":
 *         description: Transfer result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 txid:
 *                   type: string
 *                 status:
 *                   type: string
 *                 raw:
 *                   type: object
 *       "400":
 *         description: Validation error
 *       "502":
 *         description: BitGo gateway error
 */
