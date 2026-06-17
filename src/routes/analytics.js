const express = require('express');
const { dbAll } = require('../db');
const { getCached } = require('../cache');

const router = express.Router();

const CACHE_KEY = 'analytics:summary';
const CACHE_TTL_MS = 30 * 1000; // 30 seconds

// Simulates a slow DB query (e.g. a full table scan, complex aggregation, etc.)
async function fetchSummaryFromDb() {
  console.log('[analytics] Cache miss — running DB query…');

  // Simulate the 2-second slow read mentioned in the spec
  await new Promise((resolve) => setTimeout(resolve, 2000));

  const [volumeRow, topUsers] = await Promise.all([
    // Total volume across all processed transactions
    dbAll(
      `SELECT COALESCE(SUM(amount), 0) AS total_volume
       FROM transactions
       WHERE status = 'processed'`
    ),

    // Top 5 users by total processed amount
    dbAll(
      `SELECT
         u.id AS userId,
         u.name,
         u.wallet_balance,
         COALESCE(SUM(t.amount), 0) AS total_spent
       FROM users u
       LEFT JOIN transactions t
         ON t.user_id = u.id AND t.status = 'processed'
       GROUP BY u.id
       ORDER BY total_spent DESC
       LIMIT 5`
    ),
  ]);

  return {
    totalProcessedVolume: volumeRow[0].total_volume,
    topUsersByVolume: topUsers.map((row) => ({
      userId: row.userId,
      name: row.name,
      walletBalance: row.wallet_balance,
      totalSpent: row.total_spent,
    })),
    generatedAt: new Date().toISOString(),
  };
}

router.get('/summary', async (req, res) => {
  const start = Date.now();

  try {
    const data = await getCached(CACHE_KEY, fetchSummaryFromDb, CACHE_TTL_MS);
    const elapsed = Date.now() - start;

    return res.json({
      ...data,
      meta: {
        servedFromCache: elapsed < 100, // anything under 100ms is almost certainly cached
        responseTimeMs: elapsed,
      },
    });
  } catch (err) {
    console.error('[analytics] Error fetching summary:', err.message);
    return res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

module.exports = router;
