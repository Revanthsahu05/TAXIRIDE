const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

const blacklistSet = new Set();
const refreshMap = new Map();

require.cache[require.resolve("../db/redis")] = {
  id: require.resolve("../db/redis"),
  filename: require.resolve("../db/redis"),
  loaded: true,
  exports: {
    async get(key) {
      if (key.startsWith("blacklist:")) {
        return blacklistSet.has(key.slice("blacklist:".length)) ? "1" : null;
      }
      if (key.startsWith("refresh_token:")) {
        return refreshMap.get(key.slice("refresh_token:".length)) || null;
      }
      return null;
    },
  },
};

const { parseCookies, resolveSocketUserId } = require("../socket");

describe("Socket Auth Helpers", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-jwt-secret";
    process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
    blacklistSet.clear();
    refreshMap.clear();
  });

  it("parseCookies handles valid, URL-encoded, and empty headers", () => {
    assert.deepEqual(parseCookies(undefined), {});
    assert.deepEqual(parseCookies("token=abc%20123; refreshToken=xyz"), {
      token: "abc 123",
      refreshToken: "xyz",
    });
  });

  it("resolveSocketUserId authenticates a valid non-blacklisted access token", async () => {
    const token = jwt.sign({ _id: "user123" }, process.env.JWT_SECRET, { expiresIn: "15m" });
    const uid = await resolveSocketUserId({
      handshake: { headers: { cookie: `token=${token}` } },
    });
    assert.equal(uid, "user123");
  });

  it("rejects blacklisted access token and falls back to valid refreshToken", async () => {
    const accessToken = jwt.sign({ _id: "user123" }, process.env.JWT_SECRET, { expiresIn: "15m" });
    const refreshToken = jwt.sign({ _id: "user123" }, process.env.JWT_REFRESH_SECRET, { expiresIn: "7d" });

    blacklistSet.add(accessToken);

    // Without refreshToken in Redis -> returns null
    const blockedUid = await resolveSocketUserId({
      handshake: { headers: { cookie: `token=${accessToken}` } },
    });
    assert.equal(blockedUid, null);

    // With valid refreshToken stored in Redis -> resolves user123
    refreshMap.set("user123", refreshToken);
    const recoveredUid = await resolveSocketUserId({
      handshake: { headers: { cookie: `token=${accessToken}; refreshToken=${refreshToken}` } },
    });
    assert.equal(recoveredUid, "user123");
  });

  it("returns null for tampered tokens", async () => {
    const uid = await resolveSocketUserId({
      handshake: { headers: { cookie: "token=not.a.valid.jwt" } },
    });
    assert.equal(uid, null);
  });
});
