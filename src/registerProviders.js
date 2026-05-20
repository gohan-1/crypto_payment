'use strict';

/**
 * PROVIDER REGISTRATION — call this once at app startup (in app.js or bin/www)
 *
 * To add a new provider:
 *   1. Create services/payments/providers/<name>.provider.js
 *   2. Add one line below:  registry.register(require('./services/payments/providers/<name>.provider'))
 *
 * To remove a provider (without deleting the file):
 *   Just comment out or delete its register() line — or call registry.unregister('<name>') at runtime
 */

const registry           = require('./services/gateway.registry');
const nowpaymentsProvider = require('./services/providers/nowpayments.provider');
const coingateProvider  = require('./services/providers/coingate.provider');
const cryptocomProvider    = require('./services/providers/cryptocom.provider');

const tripleaProvider    = require('./services/providers/triplea.provider');


const bitgoProvider    = require('./services/providers/bitgo.provider');
// registry.register(nowpaymentsProvider);
// registry.register(coingateProvider);    // ← uncomment to enable
// registry.register(bitgoProvider);     // ← uncomment to enable
 registry.register(tripleaProvider); 


module.exports = registry;


/**
 * WEBHOOK ROUTE SETUP — paste into app.js
 *
 * The webhook route uses a single :provider param so adding a new gateway
 * requires zero route changes — just register the provider above.
 *
 * app.js additions:
 *
 *   const paymentsController = require('./controllers/payments.controller');
 *
 *   // ── Webhook routes — BEFORE express.json() ──────────────────────────
 *   app.post(
 *     '/webhooks/:provider',
 *     express.raw({ type: 'application/json' }),
 *     (req, res, next) => {
 *       // Preserve raw body for signature verification
 *       req.rawBody = req.body;
 *       // Parse body for the controller
 *       try { req.body = JSON.parse(req.body.toString()); } catch { req.body = {}; }
 *       next();
 *     },
 *     paymentsController.handleWebhook
 *   );
 *
 *   // ── API routes — AFTER express.json() ───────────────────────────────
 *   const paymentRoute = require('./routes/payment.route');
 *   app.use('/api/payments', auth, paymentRoute);
 *
 *
 * PAYMENT ROUTE additions (routes/payment.route.js):
 *
 *   router.get('/providers', paymentsController.listProviders);  // ← new
 *   router.post('/create',   paymentsController.createPayment);
 *   router.get('/estimate',  paymentsController.estimatePayment);
 *   router.get('/currencies',paymentsController.listCurrencies);
 *   router.get('/',          paymentsController.listPayments);
 *   router.get('/:id',       paymentsController.getPaymentById);
 *
 *
 * ENV VARIABLES to add:
 *
 *   DEFAULT_PAYMENT_PROVIDER=nowpayments   # used when ?provider= is not passed
 *   NOWPAYMENTS_API_KEY=...
 *   NOWPAYMENTS_IPN_SECRET=...
 *   NOWPAYMENTS_SANDBOX=true
 *
 *
 * PRISMA SCHEMA — add providerName field to Payment model:
 *
 *   model Payment {
 *     ...
 *     providerName  String  @default("nowpayments")
 *     @@index([providerName])
 *   }
 *
 *
 * TO ADD COINBASE COMMERCE as a second provider:
 *
 *   1. Create services/payments/providers/coinbase.provider.js
 *      — Extend GatewayInterface
 *      — Implement all 6 methods using Coinbase Commerce API
 *
 *   2. Uncomment registry.register(coingateProvider) above
 *
 *   3. Add env vars:
 *      COINBASE_API_KEY=...
 *      COINBASE_WEBHOOK_SECRET=...
 *
 *   That's it. No changes to controller, service, or routes.
 *
 *
 * TO REMOVE A PROVIDER at runtime (e.g. emergency disable):
 *
 *   const registry = require('./services/payments/gateway.registry');
 *   registry.unregister('nowpayments');
 *   // All new payment.create calls for that provider will return 400 INVALID_PROVIDER
 */