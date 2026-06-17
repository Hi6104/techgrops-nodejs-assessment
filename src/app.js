const express = require('express');
const { initDb } = require('./db');
const { startWorker } = require('./worker');
const transactionsRoute = require('./routes/transactions');
const analyticsRoute = require('./routes/analytics');

const app = express();

app.use(express.json());

// Trust the first proxy header — needed so req.ip reflects the real client IP
// rather than the load balancer's address.
app.set('trust proxy', 1);

app.use('/v1/transactions', transactionsRoute);
app.use('/v1/analytics', analyticsRoute);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

async function initApp() {
  try {
    await initDb();
    console.log('[app] Database initialised');

    startWorker();

    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => {
      console.log(`[app] Server listening on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('[app] Failed to start:', err);
    process.exit(1);
  }
}

initApp();

module.exports = app;
