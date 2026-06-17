// POST /v1/transactions
// Validates the payload, applies rate limiting, and enqueues the job.

const express = require('express');
const { dbGet, dbRun } = require('../db');
const queue = require('../queue');

const router = express.Router();

// ---- Simple in-memory rate limiter ----------------------------------------
// Tracks how many requests each IP has made in the current window.

const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 50;

const rateLimitStore = new Map(); // ip -> { count, windowStart }

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateLimitStore.get(ip);

  if (!entry || now - entry.windowStart > WINDOW_MS) {
    rateLimitStore.set(ip, { count: 1, windowStart: now });
    return false;
  }

  entry.count += 1;
  if (entry.count > MAX_REQUESTS_PER_WINDOW) {
    return true;
  }

  return false;
}

// Clean up old entries every few minutes to avoid unbounded memory growth
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of rateLimitStore.entries()) {
    if (now - entry.windowStart > WINDOW_MS) {
      rateLimitStore.delete(ip);
    }
  }
}, 5 * 60 * 1000);

// ---- Validation -----------------------------------------------------------

function validatePayload(body) {
  const { id, userId, amount, currency, timestamp } = body;
  const errors = [];

  if (!id || typeof id !== 'string' || id.trim() === '') {
    errors.push('id must be a non-empty string');
  }
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    errors.push('userId must be a non-empty string');
  }
  if (typeof amount !== 'number' || amount <= 0) {
    errors.push('amount must be a positive number');
  }
  if (!currency || typeof currency !== 'string' || currency.trim() === '') {
    errors.push('currency must be a non-empty string');
  }
  if (!timestamp || isNaN(Date.parse(timestamp))) {
    errors.push('timestamp must be a valid ISO 8601 date string');
  }

  return errors;
}

// ---- Route ----------------------------------------------------------------

router.post('/', async (req, res) => {
  // Rate limit by IP
  const clientIp = req.ip || req.connection.remoteAddress;
  if (isRateLimited(clientIp)) {
    return res.status(429).json({
      error: 'Too many requests. Please slow down.',
    });
  }

  // Validate payload
  const errors = validatePayload(req.body);
  if (errors.length > 0) {
    return res.status(400).json({ error: 'Invalid payload', details: errors });
  }

  const { id, userId, amount, currency, timestamp } = req.body;

  // Quick duplicate check — if the transaction id is already in the DB and
  // processed, we can return early without even touching the queue.
  // This is a fast read that avoids unnecessary queue growth.
  try {
    const existing = await dbGet(
      'SELECT id, status FROM transactions WHERE id = ?',
      [id.trim()]
    );

    if (existing && existing.status === 'processed') {
      return res.status(200).json({
        message: 'Transaction already processed',
        transactionId: id,
      });
    }

    // Insert a "pending" record so we have a record even before the worker runs
    await dbRun(
      `INSERT OR IGNORE INTO transactions (id, user_id, amount, currency, timestamp, status)
       VALUES (?, ?, ?, ?, ?, 'pending')`,
      [id.trim(), userId.trim(), amount, currency.trim(), timestamp]
    );
  } catch (err) {
    console.error('[transactions] DB error during pre-check:', err.message);
    return res.status(500).json({ error: 'Internal server error' });
  }

  // Push to queue for async processing
  queue.push({
    id: id.trim(),
    userId: userId.trim(),
    amount,
    currency: currency.trim(),
    timestamp,
  });

  return res.status(202).json({
    message: 'Transaction accepted and queued for processing',
    transactionId: id,
    queueDepth: queue.length,
  });
});

module.exports = router;
