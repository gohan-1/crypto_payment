'use strict';

const path    = require('path');
const express = require('express');
const router  = express.Router();

const { name, version } = require('../../package.json');

// ── GET /  →  serve the static health page ──────────────────────────────────
router.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/health.html'));
});

// ── GET /health  →  JSON health payload (consumed by the page + uptime bots) ─
router.get('/health', (req, res) => {
  const mem = process.memoryUsage();

  res.status(200).json({
    status:    'OK',
    service:   name    ?? 'api',
    version:   version ?? '0.0.0',
    env:       process.env.NODE_ENV ?? 'development',
    node:      process.version,
    pid:       process.pid,
    uptime:    Math.floor(process.uptime()),   // seconds
    memory: {
      rss:          mem.rss,
      heapUsed:     mem.heapUsed,
      heapTotal:    mem.heapTotal,
      external:     mem.external,
    },
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;