const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'app.db');

const fs = require('fs');
const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    console.error('Failed to connect to SQLite:', err.message);
    process.exit(1);
  }
  console.log('Connected to SQLite database');
});

db.run('PRAGMA journal_mode=WAL');
db.run('PRAGMA foreign_keys = ON');

function initDb() {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      // Users table with wallet balance
      db.run(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          wallet_balance REAL NOT NULL DEFAULT 0
        )
      `);

      // Transactions table — idempotency key is the transaction id
      db.run(`
        CREATE TABLE IF NOT EXISTS transactions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          amount REAL NOT NULL,
          currency TEXT NOT NULL,
          timestamp TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          processed_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id)
        )
      `);

      // Index to speed up analytics queries
      db.run(`
        CREATE INDEX IF NOT EXISTS idx_transactions_user_id
        ON transactions (user_id)
      `);

      db.run(`
        CREATE INDEX IF NOT EXISTS idx_transactions_status
        ON transactions (status)
      `);

      // Seed some users with starting wallet balances
      const seedUsers = [
        ['user_001', 'Alice Martin', 5000],
        ['user_002', 'Bob Zhang', 3200],
        ['user_003', 'Carol Singh', 8750],
        ['user_004', 'David Kim', 1500],
        ['user_005', 'Eva Lopez', 6300],
        ['user_006', 'Frank Osei', 2100],
        ['user_007', 'Grace Patel', 9400],
      ];

      const stmt = db.prepare(
        `INSERT OR IGNORE INTO users (id, name, wallet_balance) VALUES (?, ?, ?)`
      );
      seedUsers.forEach(([id, name, balance]) => stmt.run(id, name, balance));
      stmt.finalize((err) => {
        if (err) return reject(err);
        resolve();
      });
    });
  });
}

// Simple promisified helpers so we don't scatter callbacks everywhere
function dbGet(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function dbAll(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function dbRun(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      // `this` gives lastID and changes
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

module.exports = { db, initDb, dbGet, dbAll, dbRun };
