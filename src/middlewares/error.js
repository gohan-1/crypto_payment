'use strict';

const httpStatus = require('http-status').default;
const config = require('../config/config');
const logger = require('../config/logger');
const ApiError = require('../utils/ApiError');

/**
 * Parses the error stack to extract the exact filename and line number where the error originated.
 */
function getErrorSource(stack) {
    if (!stack) return 'unknown';
    const lines = stack.split('\n');
    // The second line of stack trace usually contains the call site
    if (lines.length > 1) {
        const match = lines[1].match(/at\s+(.*)\s+\((.*):(\d+):(\d+)\)/) || lines[1].match(/at\s+()(.*):(\d+):(\d+)/);
        if (match) {
            const filepath = match[2];
            const filename = filepath.substring(filepath.lastIndexOf('/') + 1);
            const line = match[3];
            return `${filename}:${line}`;
        }
    }
    return 'unknown';
}

/**
 * Converts generic errors, Prisma database errors, Zod validation errors,
 * and Axios HTTP gateway errors into structured ApiError instances.
 */
const errorConverter = (err, req, res, next) => {
    let error = err;

    if (!(error instanceof ApiError)) {
        let statusCode = error.statusCode || 500;
        let message = error.message || 'Internal Server Error';
        let code = 'INTERNAL_SERVER_ERROR';
        let origin = 'server';
        let details = null;

        // 1. Zod Validation Errors
        if (error.name === 'ZodError' || (error.errors && Array.isArray(error.errors) && error.name === 'Error')) {
            statusCode = 400;
            message = 'Validation failed';
            code = 'VALIDATION_ERROR';
            origin = 'validation';
            details = error.errors ? error.errors.map(e => ({
                field: e.path.join('.'),
                issue: e.message
            })) : null;
        }
        // 2. Prisma Database Errors
        else if (error.code && typeof error.code === 'string' && error.code.startsWith('P')) {
            origin = 'database';
            if (error.code === 'P2002') {
                statusCode = 409;
                message = 'A resource with this unique field already exists (unique constraint violation)';
                code = 'DUPLICATE_RESOURCE';
                details = { target: error.meta?.target };
            } else if (error.code === 'P2025') {
                statusCode = 404;
                message = 'The requested database record was not found';
                code = 'NOT_FOUND';
            } else {
                statusCode = 500;
                message = `Database operation failed: [${error.code}]`;
                code = 'DATABASE_ERROR';
            }
        }
        // 3. Axios / Upstream Gateway Errors
        else if (error.isAxiosError || error.isGateway || error.response) {
            statusCode = error.response?.status || error.statusCode || 502;
            code = 'GATEWAY_ERROR';
            origin = 'gateway';

            // Attempt to determine the specific provider from request URL or context
            if (error.config?.url) {
                if (error.config.url.includes('triple-a')) origin = 'gateway:triplea';
                else if (error.config.url.includes('coingate')) origin = 'gateway:coingate';
                else if (error.config.url.includes('nowpayments')) origin = 'gateway:nowpayments';
                else if (error.config.url.includes('bitgo')) origin = 'gateway:bitgo';
            }

            const responseData = error.response?.data;
            message = responseData?.message || responseData?.error || error.message || 'Upstream gateway error';
            details = {
                status: error.response?.status,
                url: error.config?.url,
                method: error.config?.method?.toUpperCase(),
                rawResponse: responseData
            };
        }

        // Build the standardized ApiError
        error = new ApiError(
            statusCode,
            message,
            true, // isOperational
            error.stack,
            origin,
            code,
            details
        );
    }

    next(error);
};

/**
 * Central Global Error Handler
 * Standardizes failure JSON responses across all application routes.
 */
const errorHandler = (err, req, res, next) => {
    const statusCode = err.statusCode || 500;
    const message = err.message || 'Internal Server Error';

    const sourceFile = getErrorSource(err.stack);
    
    // Log the error in-depth for developers/operators
    logger.error(
        `[${err.origin.toUpperCase()}] ${req.method} ${req.originalUrl} - ` +
        `Code: ${err.code} | Status: ${statusCode} | Source: ${sourceFile} | ` +
        `Message: ${message}`,
        {
            stack: err.stack,
            details: err.details,
            code: err.code,
            origin: err.origin,
            source: sourceFile
        }
    );

    // Standardized failure JSON envelope
    res.status(statusCode).json({
        success: false,
        error: {
            code: err.code || 'INTERNAL_SERVER_ERROR',
            message: message,
            origin: err.origin || 'server',
            source: sourceFile,
            details: err.details || null,
            ...(config.env === 'development' && { stack: err.stack })
        }
    });
};

module.exports = {
    errorConverter,
    errorHandler,
};
