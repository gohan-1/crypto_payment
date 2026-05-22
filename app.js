const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cors = require('cors');
const passport = require('passport');
const path = require('path');
const logger = require('./src/config/logger');

// ── Global Process Resilience Listeners ──────────────────────────────────────
process.on('uncaughtException', (err) => {
    logger.error('CRITICAL: Uncaught Exception caught at process level!', {
        message: err.message,
        stack: err.stack
    });
    // In production, keep running or rely on process managers (PM2/Docker) to handle restarts gracefully.
});

process.on('unhandledRejection', (reason, promise) => {
    logger.error('CRITICAL: Unhandled Promise Rejection caught at process level!', {
        reason: reason?.message || reason,
        stack: reason?.stack
    });
});

// Initialize provider registration
const registry = require('./src/registerProviders');
 
const config = require('./src/config/config');
const morgan = require('./src/config/morgan');
const { jwtStrategy } = require('./src/config/passport');
const { errorConverter, errorHandler } = require('./src/middlewares/error');
const ApiError = require('./src/utils/ApiError');

const app = express();

if (config.env !== 'test') {
  app.use(morgan.successHandler);
  app.use(morgan.errorHandler);
}

// set security HTTP headers
app.use(helmet());

// parse json request body
app.use(express.json());

// parse urlencoded request body
app.use(express.urlencoded({ extended: true }));

// gzip compression
app.use(compression());

// enable cors
app.use(cors());
app.options('/', cors());

// jwt authentication
app.use(passport.initialize());
passport.use('jwt', jwtStrategy);

app.use(express.static(path.join(__dirname, 'public')));

// Mount main routing hierarchy
const routes = require('./src/routes');
app.use('/api', routes);

// send back a 404 error for any unknown api request
app.use((req, res, next) => {
  next(new ApiError(404, 'API Route not found', true, '', 'server', 'NOT_FOUND'));
});

// convert error to ApiError, if needed
app.use(errorConverter);

// handle error (returns standardized JSON error envelope)
app.use(errorHandler);

module.exports = app;
