'use strict';

const { expect } = require('chai');
const authMiddleware = require('../src/middlewares/auth');
const config = require('../src/config/config');

describe('Authentication Middleware Suite', () => {

    it('should authenticate request with a valid x-api-key', async () => {
        const req = {
            headers: { 'x-api-key': 'sk_live_merchant_test_12345' }
        };
        const res = {};
        let nextCalled = false;
        let nextError = null;

        const next = (err) => {
            nextCalled = true;
            nextError = err;
        };

        await authMiddleware(req, res, next);

        expect(nextCalled).to.be.true;
        expect(nextError).to.be.undefined;
        expect(req.user).to.exist;
        expect(req.user.id).to.equal('1234562');
    });

    it('should reject invalid x-api-key', async () => {
        const req = {
            headers: { 'x-api-key': 'invalid_key' }
        };
        const res = {};
        let nextCalled = false;
        let nextError = null;

        const next = (err) => {
            nextCalled = true;
            nextError = err;
        };

        await authMiddleware(req, res, next);

        expect(nextCalled).to.be.true;
        expect(nextError).to.exist;
        expect(nextError.statusCode).to.equal(401);
        expect(nextError.code).to.equal('INVALID_API_KEY');
    });

    describe('Environment-based fallback behavior', () => {

        let originalEnv;

        beforeEach(() => {
            originalEnv = config.env;
        });

        afterEach(() => {
            config.env = originalEnv;
        });

        it('should fall back to demo user in non-production environments when no auth headers are provided', async () => {
            config.env = 'development';

            const req = { headers: {} };
            const res = {};
            let nextCalled = false;
            let nextError = null;

            const next = (err) => {
                nextCalled = true;
                nextError = err;
            };

            await authMiddleware(req, res, next);

            expect(nextCalled).to.be.true;
            expect(nextError).to.be.undefined;
            expect(req.user).to.exist;
            expect(req.user.id).to.equal('1234562');
        });

        it('should block unauthorized requests in production mode when no auth is provided', async () => {
            config.env = 'production';

            const req = { headers: {} };
            const res = {};
            let nextCalled = false;
            let nextError = null;

            const next = (err) => {
                nextCalled = true;
                nextError = err;
            };

            await authMiddleware(req, res, next);

            expect(nextCalled).to.be.true;
            expect(nextError).to.exist;
            expect(nextError.statusCode).to.equal(401);
            expect(nextError.code).to.equal('UNAUTHORIZED');
        });
    });
});