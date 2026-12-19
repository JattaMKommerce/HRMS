const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config();
const app = require('./app');
const db = require('./config/db');
const insightScheduler = require('./services/ai/insightScheduler');
const autopilot = require('./services/automation/autopilot');

const PORT = process.env.PORT || 5001;

let server = null;
let isShuttingDown = false;

// Graceful shutdown handler
async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n[Server] Received ${signal}. Commencing graceful shutdown...`);

  // 1. Stop proactive scheduler if running
  try {
    insightScheduler.stopScheduler();
    autopilot.stop();
    console.log('[Server] Proactive insight scheduler stopped.');
  } catch (schedErr) {
    console.error('[Server] Error stopping scheduler:', schedErr.message);
  }

  // 2. Stop accepting new connections and finish in-flight HTTP requests
  if (server) {
    server.close(async () => {
      console.log('[Server] HTTP connections drained and server closed.');

      // 3. Close database connection pool
      try {
        await db.end();
        console.log('[Server] MySQL connection pool closed cleanly.');
      } catch (dbErr) {
        console.error('[Server] Error closing MySQL pool:', dbErr.message);
      }

      console.log('[Server] Graceful shutdown complete. Exiting.');
      process.exit(0);
    });
  } else {
    try {
      await db.end();
    } catch (e) {}
    process.exit(0);
  }

  // Force shutdown if cleanup hangs past 10 seconds
  setTimeout(() => {
    console.error('[Server] Graceful shutdown timed out (10s limit). Forcing exit.');
    process.exit(1);
  }, 10000).unref();
}

// Process-level exception & rejection handling
process.on('uncaughtException', (err) => {
  console.error('[Process] UNCAUGHT EXCEPTION:', err?.stack || err?.message || err);
  gracefulShutdown('uncaughtException');
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[Process] UNHANDLED PROMISE REJECTION at:', promise, 'reason:', reason);
});

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

const fs = require('fs');

function logStartup(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try {
    const logPath = path.resolve(__dirname, '../startup.log');
    fs.appendFileSync(logPath, `${line}\n`);
  } catch (e) {}
}

// Bind and start listening immediately so Phusion Passenger detects the process
server = app.listen(PORT, () => {
  logStartup(`Server running in ${process.env.NODE_ENV || 'production'} mode on port ${PORT}`);
  logStartup(`Runtime: Node ${process.version} (${process.platform} ${process.arch}), PID: ${process.pid}`);

  // Test DB connection asynchronously in background
  db.getConnection()
    .then(connection => {
      logStartup('Database connected successfully');
      connection.release();

      // In a PM2 cluster only the first instance changes the schema and runs the schedulers;
      // the others just serve requests. A single process (cPanel, nodemon) is always the primary.
      const isPrimary = !process.env.NODE_APP_INSTANCE || process.env.NODE_APP_INSTANCE === '0';
      if (!isPrimary) return;

      // Ensure required schema tables exist (self-healing tables)
      const { runAutoMigrations } = require('./database/autoMigrate');
      runAutoMigrations().catch(migErr => {
        logStartup(`[AutoMigrate Warning] ${migErr.message}`);
      });

      // AI Interviews: its own aib_* tables (Knex migrations), then its email/AI-rating/retention jobs.
      require('./modules/aiInterview').start().catch(aibErr => {
        logStartup(`[AI Interviews Warning] ${aibErr.message}`);
      });

      // Start proactive HR intelligence insight scheduler
      if (process.env.NODE_ENV !== 'test') {
        insightScheduler.startScheduler();
        autopilot.start();
      }
    })
    .catch(err => {
      logStartup(`[Server DB Warning] Database connection failed: ${err.message} (Code: ${err.code || 'N/A'}, Errno: ${err.errno || 'N/A'})`);
      // DO NOT call process.exit(1). Keep the process alive so Passenger remains running
      // and /api/health can report the exact diagnosis over HTTP.
    });
});


