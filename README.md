# QuickRide — Real-Time Ride-Hailing & Telemetry Platform

**Live Deployment:** [https://quickride.duckdns.org](https://quickride.duckdns.org)

QuickRide is a full-stack, production-hardened ride-hailing platform built with the **MERN stack, Redis Geospatial, Socket.io, Docker, and GitHub Actions**, deployed on **AWS EC2** behind Nginx + HTTPS. It supports dual Rider and Captain workflows, live GPS tracking, dynamic multi-tier fare calculation, OTP trip verification, Google OAuth 2.0, and crash-resilient active ride recovery.

---

## Architecture & Scalability Highlights

- **Zero-Disk Driver Telemetry (Redis Geospatial):** Live captain coordinates stream over Socket.io into Redis (`GEOADD`) with a 30-second TTL presence key (`captain:<id>:online`). Nearby driver matching uses sub-millisecond `GEOSEARCH` queries instead of hammering MongoDB with GPS writes.
- **Authenticated In-Memory Socket.io Rooms:** Socket connections authenticate via HTTP-only JWT cookies during handshake (with Redis blacklist checks and refresh-token fallback), enforce strict room ownership (`user:<id>` / `captain:<id>`), and validate coordinate bounds.
- **Resilient Ride State Machine:** Enforces `pending` ➔ `accepted` ➔ `ongoing` ➔ `completed` / `cancelled` transitions with atomic updates and client hydration endpoints (`/ride/active-ride`, `/ride/active-ride-captain`) so browser refreshes never lose an active ride.
- **Compound B-Tree Indexing:** MongoDB indexes (`{ user: 1, status: 1 }`, `{ captain: 1, status: 1 }`, `{ createdAt: -1 }`, `{ status: 1, "vechile.vechiletype": 1 }`) ensure fast index-covered queries.
- **Tiered Redis Rate Limiting:** Protects OTP/auth routes (`otpLimiter`, `authLimiter`), external MapTiler/OpenRouteService quotas (`mapsAndRideLimiter`), and general API routes (`apiLimiter`) behind reverse-proxy-aware IP detection (`trust proxy`).
- **Dual-Token Security & Google OAuth 2.0:** 15-minute access JWTs + 7-day Redis-stored refresh tokens rotated silently via Axios interceptors, delivered in `HttpOnly`, `SameSite: Lax`, HTTPS-aware cookies (`secure: true` in production) with matching logout cookie clearing.
- **Distributed Cron Locking:** Daily and monthly captain stats resets use atomic Redis `SET ... NX EX` locks so scheduled tasks execute once even across multiple backend replicas.
- **Unified Single-Server Production Build:** Express serves the compiled Vite React SPA (`Frontend/dist`) alongside REST APIs and Socket.io from a single port, eliminating CORS and third-party cookie issues.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite, Tailwind CSS, React Router, Axios, GSAP, Socket.io Client, MapTiler SDK |
| **Backend** | Node.js 22, Express.js, Socket.io, Mongoose, Passport.js (Google OAuth 2.0), Nodemailer, Helmet, `node-cron` |
| **Databases & Cache** | MongoDB Atlas, Upstash Redis (`@upstash/redis` — Geospatial, Rate Limiting, Token Blacklist/Refresh, Cron Locks) |
| **External APIs** | MapTiler Geocoding & Vector Maps, OpenRouteService (`api.heigit.org` Directions API), Google OAuth 2.0 |
| **DevOps & Cloud** | Multi-stage Docker (`node:22-slim`), GitHub Actions CI/CD, GitHub Container Registry (`ghcr.io`), AWS EC2 (Ubuntu 24.04), Nginx, Let's Encrypt Certbot, AWS SSM Parameter Store |

---

## Project Structure

```text
ADVANCEDTAXIRIDE/
├── .github/workflows/
│   └── ci-cd.yml                  # Parallel Lint/Tests/Build -> Docker -> GHCR -> EC2 deploy
├── Backend/
│   ├── config/env.js              # Startup env validation, CORS allowlist, external API URLs
│   ├── controllers/               # User, Captain, Maps, Ride route handlers
│   ├── db/                        # MongoDB connection & Upstash Redis client
│   ├── middlewares/               # JWT/Redis auth & tiered Redis rate limiters
│   ├── models/                    # Mongoose schemas & compound indexes
│   ├── routes/                    # /users, /captain, /maps, /ride routers
│   ├── services/                  # Business logic, MapTiler/ORS integration, OAuth, cron locks
│   ├── tests/                     # Automated Node test suite (node --test)
│   ├── utils/                     # Cookie security helper & OTP generator
│   ├── app.js                     # Express app, Helmet CSP, CORS, /health, SPA static serving
│   ├── server.js                  # HTTP + Socket.io bootstrap & graceful SIGTERM shutdown
│   └── socket.js                  # Socket.io JWT handshake auth, rooms & Redis geo ingestion
├── Frontend/
│   ├── src/
│   │   ├── Pages/                 # Rider, Captain, Auth, Verification & Ride views
│   │   ├── components/            # Map tracking, vehicle selection, ride popups
│   │   └── context/               # User, Captain & Socket contexts
│   ├── eslint.config.js           # Frontend ESLint config
│   └── vite.config.js             # Adaptive dev/prod VITE_BASE_URL injection
├── Dockerfile                     # Multi-stage build (Frontend builder + slim Node runtime)
├── .dockerignore                  # Excludes secrets, node_modules & test files from image
└── package.json                   # Root workspace scripts (install-all, build, lint, start)
```

---

## API Overview

| Prefix | Key Endpoints |
| :--- | :--- |
| **`/health`** | `GET /health` — MongoDB & Redis readiness probe |
| **`/users`** | `POST /register`, `/verify-otp`, `/login`, `/refresh-token`; `GET /profile`, `/logout`, `/auth/google`, `/auth/google/callback` |
| **`/captain`** | `POST /register`, `/verify-otp`, `/login`, `/refresh-token`, `/vehicle-info`; `GET /profile`, `/logout`, `/auth/google`, `/auth/google/callback` |
| **`/maps`** | `GET /get-coordinates`, `/get-distance-time`, `/get-suggestions` |
| **`/ride`** | `GET /fare`, `/active-ride`, `/active-ride-captain`, `/startride`; `POST /create`, `/confirmride`, `/completeride`, `/cancelride`, `/updatecancel`, `/rate-captain` |

---

## Local Development Setup

### 1. Install Dependencies
```bash
npm run install-all
```

### 2. Configure Environment Variables

**`Backend/.env`**
```env
PORT=4000
BASE_URL=http://localhost:4000
DB_URI=mongodb://localhost:27017/TAXIRIDE
JWT_SECRET=your_jwt_secret
JWT_REFRESH_SECRET=your_refresh_secret
SESSION_SECRET=your_session_secret
UPSTASH_REDIS_REST_URL=your_upstash_redis_url
UPSTASH_REDIS_REST_TOKEN=your_upstash_redis_token
MAPS_API_KEY=your_maptiler_key
ORS_API_KEY=your_openrouteservice_key
EMAIL_USER=your_smtp_email
EMAIL_PASS=your_smtp_app_password
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
```

**`Frontend/.env`**
```env
VITE_BASE_URL=http://localhost:4000
VITE_MAPS_API_KEY=your_maptiler_key
```

### 3. Run in Development Mode (Hot Reload)
Run Backend (`:4000`) and Frontend (`:5173`) in separate terminals:
```bash
npm run dev:backend
npm run dev:frontend
```

### 4. Run Unified Production Build Locally
```bash
npm run build
npm start
```
Then open `http://localhost:4000` (Express serves both `Frontend/dist` and all backend APIs on port `4000`).

---

## Quality Checks & Docker

```bash
# Run Backend + Frontend ESLint
npm run lint

# Run Backend unit tests (no live DB/Redis required)
npm --prefix Backend test

# Build & run multi-stage Docker container locally (use unquoted env values and Atlas or host.docker.internal for DB_URI)
docker build --build-arg VITE_MAPS_API_KEY=your_maptiler_key -t quickride:local .
docker run -d --name quickride-test -p 4000:4000 --env-file Backend/.env quickride:local
```

---

## CI/CD & AWS Production Architecture

```text
Push to `main`
  ├── Parallel CI: Backend (ESLint + Tests) ∥ Frontend (ESLint + Vite Build)
  ├── Docker Build & Push ──▶ ghcr.io/revanthsahu05/taxiride
  └── SSH Deploy to AWS EC2 (Ubuntu 24.04)
        ├── Pulls encrypted runtime env from AWS SSM Parameter Store (/quickride/prod/env)
        ├── Restarts container bound to 127.0.0.1:4000 behind Nginx + Certbot HTTPS
        └── Verifies GET http://127.0.0.1:4000/health
```
