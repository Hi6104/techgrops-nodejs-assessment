const cache = new Map(); // key -> { value, expiresAt }
const locks = new Map(); // key -> Promise  (in-flight fetches)

const DEFAULT_TTL_MS = 30 * 1000; // 30 seconds

async function getCached(key, fetchFn, ttlMs = DEFAULT_TTL_MS) {
  // 1. Cache hit — return immediately
  const cached = cache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  // 2. Another request is already fetching this key — piggyback on it
  if (locks.has(key)) {
    return locks.get(key);
  }

  // 3. We are the first request — take the lock and do the fetch
  const fetchPromise = fetchFn()
    .then((value) => {
      cache.set(key, { value, expiresAt: Date.now() + ttlMs });
      locks.delete(key);
      return value;
    })
    .catch((err) => {
      // Release lock on error so the next request can try again
      locks.delete(key);
      throw err;
    });

  locks.set(key, fetchPromise);
  return fetchPromise;
}


module.exports = { getCached };
