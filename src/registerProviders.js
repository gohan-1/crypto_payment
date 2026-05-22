'use strict';

const registry = require('./services/gateway.registry');
const config = require('./config/config');
const logger = require('./config/logger');

// Mapping of provider keys to their service file paths and credentials requirements
const PROVIDER_MAP = {
    triplea: {
        path: './services/providers/triplea.provider',
        requiredEnv: ['TRIPLEA_CLIENT_ID', 'TRIPLEA_CLIENT_SECRET', 'TRIPLEA_MERCHANT_KEY']
    },
    coingate: {
        path: './services/providers/coingate.provider',
        requiredEnv: ['COINGATE_API_TOKEN']
    },
    nowpayments: {
        path: './services/providers/nowpayments.provider',
        requiredEnv: ['NOWPAYMENTS_API_KEY', 'NOWPAYMENTS_IPN_SECRET']
    },
    bitgo: {
        path: './services/providers/bitgo.provider',
        // BitGo requires an access token, check environment
        requiredEnv: ['BITGO_ACCESS_TOKEN']
    },
    cryptocom: {
        path: './services/providers/cryptocom.provider',
        requiredEnv: ['CRYPTOCOM_SECRET_KEY', 'CRYPTOCOM_WEBHOOK_SECRET']
    }
};

logger.info('[plugin-registry] Initializing dynamic provider registry...');

// Retrieve enabled providers from the centralized configuration
const enabledList = config.enabledProviders || ['triplea'];

enabledList.forEach((providerKey) => {
    const providerMeta = PROVIDER_MAP[providerKey];
    if (!providerMeta) {
        logger.error(`[plugin-registry] ❌ Unknown provider key "${providerKey}" configured in ENABLED_PROVIDERS.`);
        return;
    }

    // 1. Check for missing environment variables
    const missingEnv = providerMeta.requiredEnv.filter(env => !process.env[env]);
    if (missingEnv.length > 0) {
        logger.warn(
            `[plugin-registry] ⚠️ Skipping registration of provider "${providerKey}". ` +
            `Missing required environment variables: [${missingEnv.join(', ')}]. ` +
            `This provider will not be available, but the server remains active.`
        );
        return;
    }

    // 2. Safely require and register the provider instance
    try {
        const providerInstance = require(providerMeta.path);
        registry.register(providerInstance);
        logger.info(`[plugin-registry] ✓ Loaded and enabled plugin: ${providerKey}`);
    } catch (err) {
        logger.error(
            `[plugin-registry] ❌ Failed to register provider "${providerKey}" due to internal error: ${err.message}`,
            { stack: err.stack }
        );
        // Do NOT halt the application, just log the failure.
    }
});

if (registry.list().length === 0) {
    logger.warn('[plugin-registry] ⚠️ Warning: No payment gateway providers were successfully registered! All payment requests will fail.');
}

module.exports = registry;