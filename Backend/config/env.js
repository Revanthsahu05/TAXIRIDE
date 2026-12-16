/**
 * Centralized environment validation, CORS origin allowlist, and external API base URLs.
 */

const REQUIRED_ENV_VARS = [
  "DB_URI",
  "JWT_SECRET",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
];

function stripTrailingSlash(url) {
  return typeof url === "string" ? url.trim().replace(/\/+$/, "") : "";
}

/**
 * Validates that critical environment variables exist at startup.
 */
function validateEnv() {
  const missing = REQUIRED_ENV_VARS.filter((key) => !process.env[key] || !process.env[key].trim());
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
}

/**
 * Builds the allowed origin list from environment configuration.
 * Local dev origins are included automatically outside production.
 */
function getAllowedOrigins() {
  const envOrigins = [
    process.env.BASE_URL,
    process.env.FRONTEND_URL,
    process.env.CLIENT_URL,
    ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(",") : []),
  ]
    .map(stripTrailingSlash)
    .filter(Boolean);

  if (process.env.NODE_ENV !== "production") {
    envOrigins.push("http://localhost:5173", "http://localhost:4000");
  }

  return [...new Set(envOrigins)];
}

/**
 * Shared CORS origin validator for Express and Socket.io.
 * Permits requests without an Origin header (OAuth redirects, health checks, server-to-server).
 */
function corsOriginValidator(origin, callback) {
  if (!origin) {
    return callback(null, true);
  }

  const normalizedOrigin = stripTrailingSlash(origin);
  const allowed = getAllowedOrigins();

  if (allowed.includes(normalizedOrigin)) {
    return callback(null, true);
  }

  const err = new Error(`Origin ${origin} not allowed by CORS`);
  err.statusCode = 403;
  return callback(err);
}

const ORS_BASE_URL = stripTrailingSlash(
  process.env.ORS_BASE_URL || "https://api.heigit.org/openrouteservice"
);

const MAPS_BASE_URL = stripTrailingSlash(
  process.env.MAPS_BASE_URL || "https://api.maptiler.com"
);

module.exports = {
  validateEnv,
  getAllowedOrigins,
  corsOriginValidator,
  ORS_BASE_URL,
  MAPS_BASE_URL,
};
