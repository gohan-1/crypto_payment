const morgan = require('morgan');
const config = require('./config');
const logger = require('./logger');

morgan.token('statusColor', (req, res) => {
  const status = res.statusCode;
  if (status >= 500) return '\x1b[31m' + status + '\x1b[0m';
  if (status >= 400) return '\x1b[33m' + status + '\x1b[0m';
  if (status >= 300) return '\x1b[36m' + status + '\x1b[0m';
  if (status >= 200) return '\x1b[32m' + status + '\x1b[0m';
  return status;
});

const getIpFormat = () =>
  config.env === 'production' ? ':remote-addr - ' : '';

const successFormat =
  `${getIpFormat()}:method :url :statusColor - :response-time ms`;

const errorFormat =
  `${getIpFormat()}:method :url :statusColor - :response-time ms`;

const successHandler = morgan(successFormat, {
  skip: (req, res) => res.statusCode >= 400,
  stream: { write: msg => logger.info(msg.trim()) },
});

const errorHandler = morgan(errorFormat, {
  skip: (req, res) => res.statusCode < 400,
  stream: { write: msg => logger.error(msg.trim()) },
});

module.exports = {
  successHandler,
  errorHandler,
};