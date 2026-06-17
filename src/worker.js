const { db, dbGet, dbRun } = require('./db');
const queue = require('./queue');

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 200; // first retry waits 200ms, second 400ms, third 800ms

// Simulates a slow external network call (e.g. fraud check, payment gateway)
function simulateNetworkCall() {
  return new Promise((resolve) => setTimeout(resolve, 500));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Core processing logic for a single transaction
async function processTransaction(job) {
  const { id, userId, amount, currency, timestamp } = job;

  // ---- Idempotency check ------------------------------------------------
  // Check if this transaction was already processed (or is being processed).
  // Using SELECT before INSERT lets us give a meaningful log vs. relying only
  // on a constraint error.
  const existing = await dbGet(
    'SELECT id, status FROM transactions WHERE id = ?',
    [id]
  );

  if (existing && existing.status === 'processed') {
    console.log(`[worker] Transaction ${id} already processed — skipping`);
    return;
  }

  // If it exists but is still pending (e.g. a crash mid-flight), we'll
  // try to complete it rather than reject it outright.

  // ---- Simulate network latency -----------------------------------------
  await simulateNetworkCall();

  // ---- Atomic DB transaction: deduct balance + mark processed -------------
  // We wrap everything in a BEGIN/COMMIT so that a mid-flight error doesn't
  // leave the wallet in an inconsistent state.
  await new Promise((resolve, reject) => {
    db.serialize(() => {
      db.run('BEGIN TRANSACTION', (err) => {
        if (err) return reject(err);
      });

      // 1. Check the user exists and has enough balance
      db.get(
        'SELECT id, wallet_balance FROM users WHERE id = ?',
        [userId],
        (err, user) => {
          if (err) {
            db.run('ROLLBACK');
            return reject(err);
          }

          if (!user) {
            db.run('ROLLBACK');
            return reject(new Error(`User ${userId} not found`));
          }

          if (user.wallet_balance < amount) {
            db.run('ROLLBACK');
            return reject(
              new Error(
                `Insufficient balance for user ${userId}: has ${user.wallet_balance}, needs ${amount}`
              )
            );
          }

          // 2. Deduct the amount from the wallet
          db.run(
            'UPDATE users SET wallet_balance = wallet_balance - ? WHERE id = ?',
            [amount, userId],
            (err) => {
              if (err) {
                db.run('ROLLBACK');
                return reject(err);
              }

              // 3. Insert transaction record (or update if it already exists as pending)
              const now = new Date().toISOString();
              db.run(
                `INSERT INTO transactions (id, user_id, amount, currency, timestamp, status, processed_at)
                 VALUES (?, ?, ?, ?, ?, 'processed', ?)
                 ON CONFLICT(id) DO UPDATE SET
                   status = 'processed',
                   processed_at = excluded.processed_at`,
                [id, userId, amount, currency, timestamp, now],
                (err) => {
                  if (err) {
                    db.run('ROLLBACK');
                    return reject(err);
                  }

                  db.run('COMMIT', (err) => {
                    if (err) return reject(err);
                    resolve();
                  });
                }
              );
            }
          );
        }
      );
    });
  });

  console.log(`[worker] Processed transaction ${id} for user ${userId} — amount: ${amount} ${currency}`);
}

// Retry wrapper with exponential backoff
async function processWithRetry(job, attempt = 1) {
  try {
    await processTransaction(job);
  } catch (err) {
    if (attempt >= MAX_RETRIES) {
      console.error(
        `[worker] Transaction ${job.id} failed after ${MAX_RETRIES} attempts: ${err.message}`
      );
      // Mark it as failed in the DB so we don't lose track of it
      await dbRun(
        `UPDATE transactions SET status = 'failed' WHERE id = ?`,
        [job.id]
      ).catch(() => { });
      return;
    }

    const delay = BASE_DELAY_MS * Math.pow(2, attempt - 1);
    console.warn(
      `[worker] Attempt ${attempt} failed for ${job.id}: ${err.message}. Retrying in ${delay}ms…`
    );
    await sleep(delay);
    await processWithRetry(job, attempt + 1);
  }
}

// Main worker loop — driven by queue events
async function startWorker() {
  console.log('[worker] Started, waiting for jobs…');

  const processNext = async () => {
    if (queue.processing) return; // already running

    const job = queue.shift();
    if (!job) return;

    queue.processing = true;
    try {
      await processWithRetry(job);
    } finally {
      queue.processing = false;
      // If more jobs arrived while we were busy, process them
      if (queue.length > 0) {
        setImmediate(processNext);
      }
    }
  };

  // Wake up whenever a new job is pushed
  queue.on('job', processNext);
}

module.exports = { startWorker };
