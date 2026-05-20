const express = require('express');
// const authRoute = require('./auth.route');
const webhookRoute = require('./webhook.route');
const healthRoute = require('./health.route');
const paymentRoute = require('./payments.route')
const walletconnectRoute = require('./walletconnect.route')
const docsRoute = require('./docs.route');
const config = require('../config/config');

const router = express.Router();

const defaultRoutes = [
  {
    path: '/payments',
    route: paymentRoute,
  },
  {
    path: '/',
    route: healthRoute,
  },
    {
    path: '/walletconnect',
    route: walletconnectRoute,
  },
   {
    path: '/webhooks',
    route: webhookRoute,
  },

];

const devRoutes = [
  // routes available only in development mode
  {
    path: '/docs',
    route: docsRoute,
  },
];

defaultRoutes.forEach((route) => {
  router.use(route.path, route.route);
});


 devRoutes.forEach((route) => {
    router.use(route.path, route.route);
  });

module.exports = router;
