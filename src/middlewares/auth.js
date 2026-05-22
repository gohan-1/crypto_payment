'use strict';

const jwt = require('jsonwebtoken');
const config = require('../config/config');
const prisma = require('../config/database');
const ApiError = require('../utils/ApiError');
const logger = require('../config/logger');

/**
 * Ensures a default system/demo user exists in the database for resilience.
 * This prevents relational foreign key errors if the database is unseeded.
 */
async function getOrCreateDemoUser() {
    try {
        let user = await prisma.user.findFirst();
        if (!user) {
            user = await prisma.user.create({
                data: {
                    id: '1234562', // Using original hardcoded ID as the default developer demo user
                    email: 'merchant@example.com',
                    name: 'Demo Merchant',
                    isActive: true,
                },
            });
            logger.info('[auth] Created default demo merchant user in DB.');
        }
        return user;
    } catch (err) {
        logger.error(`[auth] Database connection or seeding failed: ${err.message}`);
        // Return a mock user object to keep the application resilient
        return {
            id: '1234562',
            email: 'merchant@example.com',
            name: 'Demo Merchant',
            isActive: true,
        };
    }
}

/**
 * Centralized Authentication Middleware
 * Supports:
 *   1. Authorization: Bearer <JWT>
 *   2. x-api-key: <API_KEY>
 */
module.exports = async (req, res, next) => {
    try {
        let user = null;

        // 1. API Key Authentication (Common for server-to-server gateway integrations)
        const apiKey = req.headers['x-api-key'];
        if (apiKey) {
            // In production, you would validate this against a database of hashed merchant API keys.
            // For now, we support a development/demo API key prefix or matching key.
            if (apiKey.startsWith('sk_') || apiKey === 'demo-api-key') {
                user = await getOrCreateDemoUser();
                logger.info(`[auth] Authenticated merchant via API Key: ${user.email}`);
            } else {
                return next(new ApiError(401, 'Invalid API Key', true, '', 'middleware:auth', 'INVALID_API_KEY'));
            }
        }

        // 2. JWT Bearer Token Authentication (Common for client dashboard actions)
        const authHeader = req.headers['authorization'];
        if (!user && authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.substring(7);
            try {
                const payload = jwt.verify(token, config.jwt.secret);
                
                // Fetch the user from the database
                user = await prisma.user.findUnique({
                    where: { id: payload.sub || payload.id }
                });

                if (!user) {
                    return next(new ApiError(401, 'User associated with this token not found', true, '', 'middleware:auth', 'USER_NOT_FOUND'));
                }

                if (!user.isActive) {
                    return next(new ApiError(401, 'User account is deactivated', true, '', 'middleware:auth', 'USER_DEACTIVATED'));
                }

                logger.info(`[auth] Authenticated user via JWT: ${user.email}`);
            } catch (err) {
                return next(new ApiError(401, `Invalid or expired token: ${err.message}`, true, err.stack, 'middleware:auth', 'INVALID_TOKEN'));
            }
        }

        // 3. Fallback for Local Development / Sandbox Mode
        // If no auth is provided, and we are not in production, we can fall back to the demo merchant
        // to prevent complete halt of testing, but log a warning.
        if (!user) {
            if (config.env !== 'production') {
                user = await getOrCreateDemoUser();
                logger.warn(`[auth] No auth headers provided. Falling back to Demo User in ${config.env} mode.`);
            } else {
                return next(new ApiError(401, 'Authentication required. Please provide a Bearer Token or x-api-key header.', true, '', 'middleware:auth', 'UNAUTHORIZED'));
            }
        }

        // Attach authenticated user to the request context
        req.user = user;
        next();
    } catch (err) {
        next(err);
    }
};
