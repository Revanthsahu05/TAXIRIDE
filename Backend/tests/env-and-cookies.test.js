const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const {
  validateEnv,
  getAllowedOrigins,
  corsOriginValidator,
} = require("../config/env");
const {
  getCookieOptions,
  setAuthCookies,
  clearAuthCookies,
} = require("../utils/cookies");

describe("Environment & CORS Configuration", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("validateEnv throws when required variables are missing", () => {
    delete process.env.DB_URI;
    delete process.env.JWT_SECRET;
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";

    assert.throws(() => validateEnv(), /DB_URI, JWT_SECRET/);
  });

  it("validateEnv passes when all required variables are present", () => {
    process.env.DB_URI = "mongodb://localhost:27017/test";
    process.env.JWT_SECRET = "secret";
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";

    assert.doesNotThrow(() => validateEnv());
  });

  it("getAllowedOrigins excludes localhost defaults in production and strips trailing slashes", () => {
    process.env.NODE_ENV = "production";
    process.env.BASE_URL = "https://quickride.example.com/";
    delete process.env.FRONTEND_URL;
    delete process.env.CLIENT_URL;
    delete process.env.ALLOWED_ORIGINS;

    const origins = getAllowedOrigins();
    assert.deepEqual(origins, ["https://quickride.example.com"]);
  });

  it("corsOriginValidator allows missing Origin (OAuth redirects) and rejects unknown origins with 403", () => {
    process.env.NODE_ENV = "production";
    process.env.BASE_URL = "https://quickride.example.com";

    corsOriginValidator(undefined, (err, allowed) => {
      assert.equal(err, null);
      assert.equal(allowed, true);
    });

    corsOriginValidator("https://quickride.example.com", (err, allowed) => {
      assert.equal(err, null);
      assert.equal(allowed, true);
    });

    corsOriginValidator("https://evil.example.net", (err) => {
      assert.ok(err instanceof Error);
      assert.equal(err.statusCode, 403);
    });
  });
});

describe("Auth Cookie Helper", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("disables secure flag for local HTTP even when NODE_ENV=production", () => {
    process.env.NODE_ENV = "production";
    process.env.BASE_URL = "http://localhost:4000";

    const opts = getCookieOptions(900000);
    assert.deepEqual(opts, {
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      path: "/",
      maxAge: 900000,
    });
  });

  it("enables secure flag for HTTPS cloud deployments", () => {
    process.env.NODE_ENV = "production";
    process.env.BASE_URL = "https://quickride.onrender.com";

    const opts = getCookieOptions(900000);
    assert.equal(opts.secure, true);
    assert.equal(opts.httpOnly, true);
    assert.equal(opts.sameSite, "lax");
  });

  it("setAuthCookies and clearAuthCookies use matching security attributes", () => {
    process.env.NODE_ENV = "production";
    process.env.BASE_URL = "https://quickride.onrender.com";

    const setCalls = [];
    const clearCalls = [];
    const mockRes = {
      cookie: (name, value, opts) => setCalls.push({ name, value, opts }),
      clearCookie: (name, opts) => clearCalls.push({ name, opts }),
    };

    setAuthCookies(mockRes, "access-123", "refresh-456");
    clearAuthCookies(mockRes);

    assert.equal(setCalls.length, 2);
    assert.equal(clearCalls.length, 2);
    assert.equal(clearCalls[0].opts.secure, setCalls[0].opts.secure);
    assert.equal(clearCalls[0].opts.sameSite, setCalls[0].opts.sameSite);
    assert.equal(clearCalls[0].opts.httpOnly, setCalls[0].opts.httpOnly);
    assert.equal(clearCalls[0].opts.path, setCalls[0].opts.path);
  });
});
