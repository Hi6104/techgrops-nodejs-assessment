// Simple in-memory queue backed by an EventEmitter. This queue sqentially process 
// the transaction jobs.

const EventEmitter = require('events');

class TransactionQueue extends EventEmitter {
  constructor() {
    super();
    this.queue = [];
    this.processing = false;
  }

  push(job) {
    this.queue.push(job);
    // wake up the worker if it is idle
    this.emit('job');
  }

  shift() {
    return this.queue.shift() || null;
  }

  get length() {
    return this.queue.length;
  }
}

// Singleton — shared between the route and the worker
const transactionQueue = new TransactionQueue();

module.exports = transactionQueue;
