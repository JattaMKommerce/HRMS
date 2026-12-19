const fs = require('fs');
const path = require('path');
const knexLib = require('knex');
const { config } = require('../config');

/**
 * The module talks to the HRMS MySQL database through its own small Knex pool. Its tables all start
 * with aib_ so they never collide with HRMS tables; it reads HRMS candidates, users and organizations.
 */
/** Same connection rules as the HRMS pool (src/config/db.js): Unix socket on Linux hosting, UTC sessions. */
function connectionFor(dbConfig) {
  const conn = { user: dbConfig.user, password: dbConfig.password, database: dbConfig.database, charset: 'utf8mb4', timezone: 'Z' };
  const forceTcp = process.env.DB_FORCE_TCP === 'true' || process.env.DB_SOCKET === 'none';
  let socketPath = dbConfig.socketPath || null;
  const local = !dbConfig.host || dbConfig.host === 'localhost' || dbConfig.host === '127.0.0.1';
  if (!forceTcp && !socketPath && process.platform === 'linux' && local) {
    socketPath = ['/var/lib/mysql/mysql.sock', '/tmp/mysql.sock', '/var/run/mysqld/mysqld.sock', '/run/mysqld/mysqld.sock'].find((f) => fs.existsSync(f)) || null;
  }
  if (socketPath && !forceTcp) conn.socketPath = socketPath;
  else Object.assign(conn, { host: dbConfig.host || '127.0.0.1', port: dbConfig.port || 3306 });
  const remote = conn.host && !local;
  if (process.env.DB_SSL === 'true' || (process.env.NODE_ENV === 'production' && process.env.DB_SSL !== 'false' && remote)) {
    conn.ssl = { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true' };
  }
  return conn;
}

function buildKnexConfig(dbConfig = config.db) {
  return {
    client: 'mysql2',
    connection: connectionFor(dbConfig),
    pool: {
      min: 0,
      max: 5,
      // Dates are read and written as UTC, so the session must be in UTC too (as in the HRMS pool).
      afterCreate: (conn, done) => conn.query("SET time_zone = '+00:00'", (err) => done(err, conn)),
    },
    migrations: { directory: path.join(__dirname, '..', 'migrations'), tableName: 'aib_knex_migrations', lockTableName: 'aib_knex_migrations_lock' },
  };
}

const db = knexLib(buildKnexConfig());

async function migrateLatest() {
  await db.migrate.latest();
}

async function insertId(trx, table, row) {
  const result = await trx(table).insert(row);
  return result[0];
}

module.exports = { db, migrateLatest, buildKnexConfig, insertId };
