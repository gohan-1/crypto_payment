'use strict';

const { expect } = require('chai');
const { errorConverter } = require('../src/middlewares/error');
const ApiError = require('../src/utils/ApiError');

describe('Error Middleware & Converter Suite', () => {

    it('should convert a generic Error into a structured ApiError', () => {
        const error = new Error('Database lookup timed out');
        let convertedError = null;

        const next = (err) => { convertedError = err; };

        errorConverter(error, {}, {}, next);

        expect(convertedError).to.be.instanceOf(ApiError);
        expect(convertedError.statusCode).to.equal(500);
        expect(convertedError.code).to.equal('INTERNAL_SERVER_ERROR');
        expect(convertedError.message).to.equal('Database lookup timed out');
        expect(convertedError.origin).to.equal('server');
    });

    it('should map Zod validation errors to VALIDATION_ERROR code', () => {
        const zodError = new Error('Schema validation failed');
        zodError.name = 'ZodError';
        zodError.errors = [
            { path: ['amount'], message: 'Must be a positive number' }
        ];

        let convertedError = null;
        const next = (err) => { convertedError = err; };

        errorConverter(zodError, {}, {}, next);

        expect(convertedError.statusCode).to.equal(400);
        expect(convertedError.code).to.equal('VALIDATION_ERROR');
        expect(convertedError.origin).to.equal('validation');
        expect(convertedError.details).to.be.an('array');
        expect(convertedError.details[0].field).to.equal('amount');
        expect(convertedError.details[0].issue).to.equal('Must be a positive number');
    });

    it('should map Prisma unique constraint (P2002) violations to DUPLICATE_RESOURCE code', () => {
        const prismaError = new Error('Unique constraint failed on the fields: (orderId)');
        prismaError.code = 'P2002';
        prismaError.meta = { target: ['orderId'] };

        let convertedError = null;
        const next = (err) => { convertedError = err; };

        errorConverter(prismaError, {}, {}, next);

        expect(convertedError.statusCode).to.equal(409);
        expect(convertedError.code).to.equal('DUPLICATE_RESOURCE');
        expect(convertedError.origin).to.equal('database');
        expect(convertedError.details).to.deep.equal({ target: ['orderId'] });
    });

    it('should convert upstream Axios/Gateway errors to GATEWAY_ERROR code with metadata details', () => {
        const axiosError = new Error('Unauthorized API token');
        axiosError.response = {
            status: 401,
            data: { error: 'Invalid API Key supplied' }
        };
        axiosError.config = {
            url: 'https://api.triple-a.io/api/v2/oauth/token',
            method: 'post'
        };

        let convertedError = null;
        const next = (err) => { convertedError = err; };

        errorConverter(axiosError, {}, {}, next);

        expect(convertedError.statusCode).to.equal(401);
        expect(convertedError.code).to.equal('GATEWAY_ERROR');
        expect(convertedError.origin).to.equal('gateway:triplea');
        expect(convertedError.message).to.equal('Invalid API Key supplied');
        expect(convertedError.details.status).to.equal(401);
        expect(convertedError.details.method).to.equal('POST');
    });
});