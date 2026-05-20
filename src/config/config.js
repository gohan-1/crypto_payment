const { z } = require('zod');
const dotenv = require('dotenv');
const path = require('path');
dotenv.config({ path: path.join(__dirname, '../../.env') });


const envSchema = z.object({
    NOWPAYMENTS_API_KEY: z.string().min(10),
    NOWPAYMENTS_IPN_SECRET: z.string().min(10),
    NOWPAYMENTS_SANDBOX: z.enum(['true', 'false']).transform(v => v === 'true'),
    WALLETCONNECT_PROJECT_ID: z.string().min(10),
    APP_URL: z.string().url(),
    NODE_ENV: z.enum(['development', 'production', 'test']),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    JWT_SECRET: z.string().min(32),
    PAYMENT_CREATION_RATE_LIMIT: z.coerce.number().default(10),
    UNDERPAYMENT_TOLERANCE_PCT: z.coerce.number().default(1),
});

exports.config = envSchema.parse(process.env);
// Throws ZodError at startup if anything is missing or invalid
module.exports = {
    jwt: {
        secret: envSchema.JWT_SECRET,
        accessExpirationMinutes: envSchema.JWT_ACCESS_EXPIRATION_MINUTES,
        refreshExpirationDays: envSchema.JWT_REFRESH_EXPIRATION_DAYS,
        resetPasswordExpirationMinutes: envSchema.JWT_RESET_PASSWORD_EXPIRATION_MINUTES,
        verifyEmailExpirationMinutes: envSchema.JWT_VERIFY_EMAIL_EXPIRATION_MINUTES,
    },
    port:3000
}