class ApiError extends Error {
  constructor(statusCode, message, isOperational = true, stack = '', origin = 'unknown', code = 'INTERNAL_SERVER_ERROR', details = null) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    this.origin = origin;
    this.code = code;
    this.details = details;
    if (stack) {
      this.stack = stack;
    } else {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

module.exports = ApiError;

