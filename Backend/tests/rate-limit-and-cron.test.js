const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");

// Mock Redis and Mongoose models before loading modules under test
const kvStore = new Map();
const locks = new Set();
let shouldRedisFail = false;
let ttlOverride = 45;
let expireCalls = 0;

const mockRedis = {
  async incr(key) {
    if (shouldRedisFail) throw new Error("Redis connection refused");
    const nextVal = (kvStore.get(key) || 0) + 1;
    kvStore.set(key, nextVal);
    return nextVal;
  },
  async expire() {
    if (shouldRedisFail) throw new Error("Redis connection refused");
    expireCalls += 1;
    return 1;
  },
  async ttl() {
    if (shouldRedisFail) throw new Error("Redis connection refused");
    return ttlOverride;
  },
  async set(key, value, opts) {
    if (shouldRedisFail) throw new Error("Redis connection refused");
    if (opts?.nx && locks.has(key)) return null;
    locks.add(key);
    return "OK";
  },
};

let dbUpdates = [];
const mockCaptainModel = {
  async updateMany(filter, update) {
    dbUpdates.push({ filter, update });
  },
};

require.cache[require.resolve("../db/redis")] = {
  id: require.resolve("../db/redis"),
  filename: require.resolve("../db/redis"),
  loaded: true,
  exports: mockRedis,
};

require.cache[require.resolve("../models/captain-model")] = {
  id: require.resolve("../models/captain-model"),
  filename: require.resolve("../models/captain-model"),
  loaded: true,
  exports: mockCaptainModel,
};

const { createRateLimiter } = require("../middlewares/rate-limit-middleware");
const cronService = require("../services/cron-service");

function makeMockRes() {
  const headers = {};
  let statusCode = 200;
  let jsonBody = null;
  return {
    headers,
    setHeader(key, val) {
      headers[key] = val;
    },
    status(code) {
      statusCode = code;
      return {
        json(body) {
          jsonBody = body;
          return { statusCode, jsonBody };
        },
      };
    },
    get result() {
      return { statusCode, jsonBody };
    },
  };
}

describe("Redis Rate Limiter Middleware", () => {
  beforeEach(() => {
    kvStore.clear();
    shouldRedisFail = false;
    ttlOverride = 45;
    expireCalls = 0;
  });

  it("allows requests within quota and returns 429 with Retry-After once exceeded", async () => {
    const limiter = createRateLimiter({
      prefix: "test",
      windowSeconds: 60,
      maxRequests: 2,
    });

    let nextCount = 0;
    const req = { ip: "10.0.0.1" };

    const res1 = makeMockRes();
    await limiter(req, res1, () => { nextCount += 1; });
    assert.equal(nextCount, 1);
    assert.equal(res1.headers["X-RateLimit-Remaining"], 1);

    const res2 = makeMockRes();
    await limiter(req, res2, () => { nextCount += 1; });
    assert.equal(nextCount, 2);
    assert.equal(res2.headers["X-RateLimit-Remaining"], 0);

    const res3 = makeMockRes();
    await limiter(req, res3, () => { nextCount += 1; });
    assert.equal(nextCount, 2);
    assert.equal(res3.result.statusCode, 429);
    assert.equal(res3.headers["Retry-After"], 45);
  });

  it("self-heals missing TTL when key has no expiration", async () => {
    ttlOverride = -1;
    const limiter = createRateLimiter({
      prefix: "heal",
      windowSeconds: 60,
      maxRequests: 1,
    });

    const req = { ip: "10.0.0.2" };
    await limiter(req, makeMockRes(), () => {});
    await limiter(req, makeMockRes(), () => {});

    // 1st hit sets expire, 2nd hit over max sees ttl === -1 and calls expire again
    assert.equal(expireCalls, 2);
  });

  it("fails open when Redis is unreachable", async () => {
    shouldRedisFail = true;
    const limiter = createRateLimiter({
      prefix: "failopen",
      windowSeconds: 60,
      maxRequests: 1,
    });

    let nextCalled = false;
    await limiter({ ip: "10.0.0.3" }, makeMockRes(), () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
  });
});

describe("Cron Distributed Lock", () => {
  beforeEach(() => {
    locks.clear();
    dbUpdates = [];
    shouldRedisFail = false;
  });

  it("runs daily reset only once across concurrent replicas", async () => {
    const fixedDate = new Date("2026-12-16T00:00:00Z");

    const first = await cronService.runDailyReset(fixedDate);
    const second = await cronService.runDailyReset(fixedDate);

    assert.equal(first, true);
    assert.equal(second, false);
    assert.equal(dbUpdates.length, 1);
    assert.equal(locks.has("cron:daily-reset:2026-12-16"), true);
  });

  it("runs monthly reset with an isolated monthly lock key", async () => {
    const fixedDate = new Date("2026-12-01T00:00:00Z");

    const first = await cronService.runMonthlyReset(fixedDate);
    const second = await cronService.runMonthlyReset(fixedDate);

    assert.equal(first, true);
    assert.equal(second, false);
    assert.equal(dbUpdates.length, 1);
    assert.equal(locks.has("cron:monthly-reset:2026-12"), true);
  });
});
