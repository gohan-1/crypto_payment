const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cors = require('cors');
const passport = require('passport');
const httpStatus = require('http-status').default;
const path = require('path')
const registry = require('./src/registerProviders')
 
const config = require('./src/config/config');
const morgan = require('./src/config/morgan');
// const { jwtStrategy } = require('./config/passport');
const { authLimiter } = require('./src/middlewares/rateLimiter');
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
// passport.use('jwt', jwtStrategy);

app.use(express.static(path.join(__dirname, 'public')));
const routes = require('./src/routes');
app.use('/api', routes);
// send back a 404 error for any unknown api request
app.use((req, res, next) => {
  next(new ApiError(httpStatus.NOT_FOUND, 'Not found'));
});

app.use((err, _req, res, _next) => {
 
  if (err.isGateway) {
    return res.status(502).json({ error: 'Payment gateway error', detail: err.message });
  }
  if (err.status) {
    return res.status(err.status).json({ error: err.message });
  }
  return res.status(500).json({ error: 'Internal server error' });
});


// convert error to ApiError, if needed
app.use(errorConverter);

// handle error
app.use(errorHandler);


module.exports = app;
