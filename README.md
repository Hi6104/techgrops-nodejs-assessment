# Transaction Processing & Analytics Service

A simple, fast, and reliable transaction processing backend built using Node.js, Express, and SQLite. 

This project simulates how a real-world payment application handles high volumes of incoming transactions, keeps account balances accurate, and serves database-heavy analytics requests instantly.

---

## What This App Does (The Core Features)

1. **Quick Transaction Ingestion (`POST /v1/transactions`)**
   * Receives incoming payments.
   * Instantly checks if the request is formatted correctly.
   * Makes sure users aren't spamming the API (Rate Limiting).
   * Pushes valid transactions into a waiting queue and immediately returns a response to the client. This keeps the application responsive even under heavy traffic.

2. **Smart Background Worker**
   * Grabs transactions from the queue one by one and processes them.
   * Deducts the amount from the user's wallet balance.
   * **Safe updates (Transactions):** It makes sure that deducting the balance and saving the transaction happen together. If one fails, everything rolls back so money doesn't disappear.
   * **No Double-Charging (Idempotency):** If a transaction is submitted twice, the worker detects it and ignores the duplicate.
   * **Auto-Retries:** If the database is busy or a network glitch occurs, the worker retries processing up to 3 times, waiting a bit longer between each try (exponential backoff).

3. **Cached Analytics (`GET /v1/analytics/summary`)**
   * Shows total processed money volume and lists the top 5 users.
   * **Pre-calculated answers (Caching):** Because calculating these stats directly from the database is slow (we simulated a 2-second delay), we save the result in temporary memory. For the next 30 seconds, anyone asking for stats gets them in under 10 milliseconds.
   * **No Crowd Crashing (Cache Stampede Protection):** If the cache expires and 100 people click "refresh" at the exact same moment, the application only runs *one* slow database query. The other 99 people wait for that single query to finish instead of crashing the database.

---

## How It Works Under the Hood (Simple Terms)

* **Express:** Acts as the receptionist. It takes incoming HTTP requests, validates them, and hands them off.
* **SQLite:** Our database. We preloaded it with a few dummy users so you don't have to start from scratch.
* **In-Memory Queue:** An assembly line. Instead of trying to process every transaction immediately (which would slow down the server), we queue them up. The worker handles them one-by-one.
* **Locking Cache:** A smart noticeboard. When the noticeboard is blank (cache miss), the first person goes to the database to fetch the new info. While they are gone, anyone else who comes looking is told to wait for the first person to get back instead of running to the database themselves.

---

## Pre-seeded Test Users

The database automatically starts with the following users and wallet balances:
* `user_001` (Alice Martin) — $5,000.00
* `user_002` (Bob Zhang) — $3,200.00
* `user_003` (Carol Singh) — $8,750.00
* `user_004` (David Kim) — $1,500.00
* `user_005` (Eva Lopez) — $6,300.00
* `user_006` (Frank Osei) — $2,100.00
* `user_007` (Grace Patel) — $9,400.00

---

## How to Set Up and Run

### 1. Install Dependencies
Make sure you have Node.js installed, then run:
```bash
npm install
```

### 2. Start the Server
Run the project in development mode (it will restart automatically if you change code):
```bash
npm run dev
```
The server will start at `http://localhost:3000`.

---

## Testing the API

You can use tools like Postman, Thunder Client, or the commands below in your terminal:

### A. Send a Transaction (Ingestion)
Send a POST request to add a transaction:
```bash
curl -X POST http://localhost:3000/v1/transactions \
  -H "Content-Type: application/json" \
  -d '{
    "id": "tx_unique_101",
    "userId": "user_001",
    "amount": 150.00,
    "currency": "USD",
    "timestamp": "2026-06-17T12:00:00Z"
  }'
```

* **Test Idempotency:** Send that exact command again. You will see a message saying the transaction has already been processed.
* **Test Insufficient Balance:** Send a transaction with an amount of `6000.00` for `user_001`. In your terminal console, you will see the worker fail and retry with backoff.

---

### B. View Analytics (Stats)
Send a GET request to fetch statistics:
```bash
curl http://localhost:3000/v1/analytics/summary
```
* **First request:** Takes about 2 seconds (reading from the database).
* **Subsequent requests:** Take less than 10 milliseconds because they are read directly from the memory cache!
