#!/usr/bin/env node

'use strict';

const cluster = require('cluster');
const os      = require('os');
const http    = require('http');
const app     = require('../app');

// ── Config ────────────────────────────────────────────────────────────────────
const PORT        = normalizePort(process.env.PORT || '9000');
const NUM_WORKERS = process.env.WEB_CONCURRENCY
  ? parseInt(process.env.WEB_CONCURRENCY, 10)
  : os.cpus().length;


// ── Port normalizer ───────────────────────────────────────────────────────────
function normalizePort(val) {
  const port = parseInt(val, 10);
  if (isNaN(port)) return val;   // named pipe
  if (port >= 0)   return port;  // port number
  return false;
}

// ═════════════════════════════════════════════════════════════════════════════
//  PRIMARY PROCESS  (cluster master)
// ═════════════════════════════════════════════════════════════════════════════
if (cluster.isPrimary) {

  console.log(`[primary] PID ${process.pid} — forking ${NUM_WORKERS} worker(s)`);

  // Fork one worker per CPU (or WEB_CONCURRENCY)
  for (let i = 0; i < NUM_WORKERS; i++) {
    cluster.fork();
  }

  // Auto-restart a worker if it dies unexpectedly
  cluster.on('exit', (worker, code, signal) => {
    if (worker.exitedAfterDisconnect) {
      console.log(`[primary] Worker ${worker.process.pid} exited cleanly`);
      return;
    }
    console.warn(
      `[primary] Worker ${worker.process.pid} died (code=${code}, signal=${signal}) — restarting`
    );
    cluster.fork();
  });

  cluster.on('online', (worker) => {
    console.log(`[primary] Worker ${worker.process.pid} is online`);
  });

  // ── Primary graceful shutdown ──────────────────────────────────────────────
  const shutdownPrimary = (signal) => {
    console.log(`[primary] ${signal} received — shutting down workers`);

    for (const id in cluster.workers) {
      cluster.workers[id].send('shutdown');
      cluster.workers[id].disconnect();

      // Force-kill any worker that takes > 10 s
      const killTimer = setTimeout(() => {
        if (cluster.workers[id]) {
          console.warn(`[primary] Force-killing worker ${id}`);
          cluster.workers[id].kill();
        }
      }, 10_000);
      killTimer.unref();
    }

    // Exit primary once all workers are gone
    cluster.on('exit', () => {
      if (Object.keys(cluster.workers).length === 0) {
        console.log('[primary] All workers stopped — exiting');
        process.exit(0);
      }
    });
  };

  process.on('SIGTERM', () => shutdownPrimary('SIGTERM'));
  process.on('SIGINT',  () => shutdownPrimary('SIGINT'));

} else {

// ═════════════════════════════════════════════════════════════════════════════
//  WORKER PROCESS
// ═════════════════════════════════════════════════════════════════════════════

  const server = http.createServer(app);
  app.set('port', PORT);

  // ── Listen ─────────────────────────────────────────────────────────────────
  server.listen(PORT);

  server.on('listening', () => {
    const addr = server.address();
    const bind = typeof addr === 'string'
      ? `pipe ${addr}`
      : `port ${addr.port}`;
    console.log(`[worker ${process.pid}] Listening on ${bind}`);
  });

  server.on('error', (error) => {
    if (error.syscall !== 'listen') throw error;

    const bind = typeof PORT === 'string' ? `Pipe ${PORT}` : `Port ${PORT}`;

    switch (error.code) {
      case 'EACCES':
        console.error(`[worker ${process.pid}] ${bind} requires elevated privileges`);
        process.exit(1);
        break;
      case 'EADDRINUSE':
        console.error(`[worker ${process.pid}] ${bind} is already in use`);
        process.exit(1);
        break;
      default:
        throw error;
    }
  });

  // ── Worker graceful shutdown ───────────────────────────────────────────────
  let isShuttingDown = false;

  const gracefulShutdown = (reason) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.log(`[worker ${process.pid}] ${reason} — closing server`);

    server.close(async () => {
      console.log(`[worker ${process.pid}] HTTP server closed`);

      try {
        // ── Teardown hooks ─────────────────────────────────────────────────
        // Place any async cleanup here, e.g.:
        // await db.disconnect();
        // await redisClient.quit();
        // ──────────────────────────────────────────────────────────────────
        console.log(`[worker ${process.pid}] Cleanup complete — exiting`);
        process.exit(0);
      } catch (err) {
        console.error(`[worker ${process.pid}] Cleanup error:`, err);
        process.exit(1);
      }
    });

    // Force-exit if server hasn't closed after 10 s
    const forceExit = setTimeout(() => {
      console.error(`[worker ${process.pid}] Force exit after timeout`);
      process.exit(1);
    }, 10_000);
    forceExit.unref();
  };

  // Primary tells workers to shut down
  process.on('message', (msg) => {
    if (msg === 'shutdown') gracefulShutdown('IPC shutdown message');
  });

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT',  () => gracefulShutdown('SIGINT'));

  // ── Unhandled errors in worker ─────────────────────────────────────────────
  process.on('uncaughtException', (err) => {
     console.error(`[worker ${process.pid}] Uncaught Exception:`, err);

  // Only shutdown for truly fatal errors
  if (err.name === 'MongoNetworkError' ||
      err.code === 'ECONNREFUSED') {
    gracefulShutdown('fatal uncaughtException');
  }
  });

  process.on('unhandledRejection', (reason) => {
    console.error(`[worker ${process.pid}] Unhandled rejection:`, reason);
    gracefulShutdown('unhandledRejection');
  });

  // Export for testing (single-worker mode)
  module.exports = { server };
}