const { z } = require('zod');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const envSchema = z.object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().default(3000),
    APP_URL: z.string().url().default('http://localhost:3000'),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url().optional(),
    JWT_SECRET: z.string().min(32).default('a_very_long_secure_jwt_secret_key_of_32_characters_minimum'),
    PAYMENT_CREATION_RATE_LIMIT: z.coerce.number().default(10),
    UNDERPAYMENT_TOLERANCE_PCT: z.coerce.number().default(1),
    ENABLED_PROVIDERS: z.string().default('triplea'),

    // Provider credentials (optional at startup, validated by providers dynamically)
    NOWPAYMENTS_API_KEY: z.string().optional(),
    NOWPAYMENTS_IPN_SECRET: z.string().optional(),
    NOWPAYMENTS_SANDBOX: z.string().default('false').transform(v => v === 'true'),
    WALLETCONNECT_PROJECT_ID: z.string().optional(),
});

let parsedEnv;
try {
    parsedEnv = envSchema.parse(process.env);
} catch (error) {
    console.error('❌ Configuration validation failed at startup:', error.errors || error);
    // Fallback to avoid complete halt if possible, but schema requires critical DATABASE_URL
    if (!process.env.DATABASE_URL) {
        console.error('CRITICAL: DATABASE_URL is missing in environment variables.');
        process.exit(1);
    }
    // Parse partially with non-strict if needed, but here we require a valid DATABASE_URL
    throw error;
}

module.exports = {
    env: parsedEnv.NODE_ENV,
    port: parsedEnv.PORT,
    appUrl: parsedEnv.APP_URL,
    databaseUrl: parsedEnv.DATABASE_URL,
    redisUrl: parsedEnv.REDIS_URL,
    enabledProviders: parsedEnv.ENABLED_PROVIDERS.split(',').map(p => p.trim().toLowerCase()),
    jwt: {
        secret: parsedEnv.JWT_SECRET,
        accessExpirationMinutes: 60,
        refreshExpirationDays: 30,
    },
    paymentCreationRateLimit: parsedEnv.PAYMENT_CREATION_RATE_LIMIT,
    underpaymentTolerancePct: parsedEnv.UNDERPAYMENT_TOLERANCE_PCT,
    nowpayments: {
        apiKey: parsedEnv.NOWPAYMENTS_API_KEY,
        ipnSecret: parsedEnv.NOWPAYMENTS_IPN_SECRET,
        sandbox: parsedEnv.NOWPAYMENTS_SANDBOX,
    },
    walletconnect: {
        projectId: parsedEnv.WALLETCONNECT_PROJECT_ID,
    }
};