const path = require("path");
const fs = require("fs");
const dotenv = require("dotenv");
dotenv.config({ path: path.join(__dirname, ".env") });
const {
  validateEnv,
  getAllowedOrigins,
  corsOriginValidator,
  MAPS_BASE_URL,
} = require("./config/env");
validateEnv();

const express = require('express');
const helmet = require('helmet');
const mongoose = require('mongoose');
const cookieparser = require('cookie-parser');
const cors = require("cors");
const app = express();
const users = require('./routes/user-routes');
const connectdb = require('./db/db');
const redis = require('./db/redis');
const session = require("express-session");
const passport = require('passport');
require('./services/passport-google'); // Configure passport strategies
const captain = require('./routes/captain-routes');
const maps = require('./routes/maps-routes');
const ride = require('./routes/ride-routes');
const initializeCronJobs = require('./services/cron-service');
const { apiLimiter } = require('./middlewares/rate-limit-middleware');

// Trust first reverse proxy (Render, Railway, Cloud Run, Nginx) for accurate client IP & HTTPS detection
app.set("trust proxy", 1);

const isHttpsDeployment = Boolean(process.env.BASE_URL?.startsWith("https://"));
app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "blob:"],
        workerSrc: ["'self'", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        fontSrc: ["'self'", "data:", "https:"],
        connectSrc: [
          "'self'",
          MAPS_BASE_URL,
          "https://*.maptiler.com",
          "ws:",
          "wss:",
          ...getAllowedOrigins(),
        ],
        upgradeInsecureRequests: isHttpsDeployment ? [] : null,
      },
    },
  })
);

app.use(cookieparser());
app.use(passport.initialize());
initializeCronJobs();
connectdb();

app.use(
  cors({
    origin: corsOriginValidator,
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

// Health check endpoint for cloud load balancers and uptime monitors
app.get("/health", async (req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  let redisReady = false;
  try {
    const pong = await redis.ping();
    redisReady = pong === "PONG";
  } catch (err) {
    redisReady = false;
  }

  const healthy = dbReady && redisReady;
  res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    db: dbReady ? "up" : "down",
    redis: redisReady ? "up" : "down",
    uptime: Math.round(process.uptime()),
  });
});

// API Routes (protected by baseline IP rate limiter)
app.use('/users', apiLimiter, users);
app.use('/captain', apiLimiter, captain);
app.use('/maps', apiLimiter, maps);
app.use('/ride', apiLimiter, ride);

// Serve frontend static build (SPA)
const frontendDistPath = path.join(__dirname, "../Frontend/dist");
if (fs.existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath));

  // For all non-API GET routes, send index.html for React Router to handle client-side routing
  app.get("*", (req, res) => {
    res.sendFile(path.join(frontendDistPath, "index.html"));
  });
}

// Global error handler (prevents leaking stack traces in production)
app.use((err, req, res, next) => {
  const statusCode = err.statusCode || err.status || 500;
  if (statusCode >= 500) {
    console.error("[Express Error]", err);
  }
  res.status(statusCode).json({
    message:
      process.env.NODE_ENV === "production" && statusCode >= 500
        ? "Internal Server Error"
        : err.message || "Internal Server Error",
  });
});

module.exports = app;