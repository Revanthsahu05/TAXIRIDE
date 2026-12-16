const redis = require("../db/redis");

/**
 * Creates a Redis-backed fixed-window rate limiter middleware.
 * Fails open if Redis is temporarily unavailable so legitimate traffic is not blocked.
 */
function createRateLimiter({
  prefix,
  windowSeconds,
  maxRequests,
  message = "Too many requests, please try again later.",
  keyGenerator = (req) => req.ip || "unknown",
}) {
  return async (req, res, next) => {
    try {
      const identifier = keyGenerator(req);
      const key = `${prefix}:${identifier}`;

      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, windowSeconds);
      } else if (count > maxRequests) {
        const ttl = await redis.ttl(key);
        // Self-heal missing TTL if a prior process crashed between INCR and EXPIRE
        if (ttl === -1) {
          await redis.expire(key, windowSeconds);
        }
      }

      const remaining = Math.max(maxRequests - count, 0);
      res.setHeader("X-RateLimit-Limit", maxRequests);
      res.setHeader("X-RateLimit-Remaining", remaining);

      if (count > maxRequests) {
        const ttl = await redis.ttl(key);
        const retryAfter = ttl > 0 ? ttl : windowSeconds;
        res.setHeader("Retry-After", retryAfter);
        return res.status(429).json({
          message,
          retryAfterSeconds: retryAfter,
        });
      }

      return next();
    } catch (err) {
      console.error(`[RateLimiter:${prefix}] Redis error (failing open):`, err.message);
      return next();
    }
  };
}

// Strict limiter for OTP generation / verification (brute-force & email spam guard)
const otpLimiter = createRateLimiter({
  prefix: "rl:otp",
  windowSeconds: 15 * 60,
  maxRequests: 8,
  message: "Too many OTP requests. Please wait 15 minutes before trying again.",
});

// Auth limiter for login and refresh-token endpoints
const authLimiter = createRateLimiter({
  prefix: "rl:auth",
  windowSeconds: 15 * 60,
  maxRequests: 25,
  message: "Too many authentication attempts. Please try again later.",
});

// Quota guard for external Maps / OpenRouteService / ride creation endpoints
const mapsAndRideLimiter = createRateLimiter({
  prefix: "rl:maps_ride",
  windowSeconds: 60,
  maxRequests: 45,
  message: "Rate limit exceeded for location and ride requests. Please slow down.",
});

// Baseline DDoS / spam shield for all API endpoints
const apiLimiter = createRateLimiter({
  prefix: "rl:api",
  windowSeconds: 60,
  maxRequests: 150,
  message: "Too many requests from this IP. Please try again shortly.",
});

module.exports = {
  createRateLimiter,
  otpLimiter,
  authLimiter,
  mapsAndRideLimiter,
  apiLimiter,
};
