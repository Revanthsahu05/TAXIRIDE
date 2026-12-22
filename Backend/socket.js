const socketio = require("socket.io");
const jwt = require("jsonwebtoken");
const redis = require("./db/redis");
const { corsOriginValidator } = require("./config/env");

let io;

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== "string") return cookies;
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

async function resolveSocketUserId(socket) {
  const cookies = parseCookies(socket.handshake.headers?.cookie);
  const accessToken = cookies.token || socket.handshake.auth?.token;

  if (accessToken) {
    try {
      const isBlacklisted = await redis.get(`blacklist:${accessToken}`);
      if (!isBlacklisted) {
        const decoded = jwt.verify(accessToken, process.env.JWT_SECRET);
        if (decoded?._id) return decoded._id.toString();
      }
    } catch {
      // Fall through to refreshToken check if access token expired
    }
  }

  const refreshToken = cookies.refreshToken;
  if (refreshToken) {
    try {
      const refreshSecret = process.env.JWT_REFRESH_SECRET || `${process.env.JWT_SECRET}_refresh`;
      const decoded = jwt.verify(refreshToken, refreshSecret);
      if (decoded?._id) {
        const savedToken = await redis.get(`refresh_token:${decoded._id}`);
        if (savedToken && savedToken === refreshToken) {
          return decoded._id.toString();
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}

function initializeSocket(server) {
  io = socketio(server, {
    cors: {
      origin: corsOriginValidator,
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  // Authenticate socket handshake via HTTP-only JWT cookie when available
  io.use(async (socket, next) => {
    try {
      socket.authUserId = await resolveSocketUserId(socket);
    } catch {
      socket.authUserId = null;
    }
    next();
  });

  io.on("connection", (socket) => {
    console.log(`[Socket] Client connected: ${socket.id} (auth: ${socket.authUserId || "guest"})`);

    // Join in-memory room for authenticated user or captain (zero database writes)
    socket.on("join", (data) => {
      const { userid, usertype } = data || {};
      if (!userid || (usertype !== "user" && usertype !== "captain")) {
        return;
      }

      const idStr = userid.toString();
      if (!socket.authUserId || socket.authUserId !== idStr) {
        return socket.emit("error", "Unauthorized socket room join");
      }

      const roomName = `${usertype}:${idStr}`;

      // Join both the namespaced room (user:<id> or captain:<id>) and raw id
      socket.join(roomName);
      socket.join(idStr);

      socket.userId = idStr;
      socket.userType = usertype;

      console.log(`[Socket] ${usertype} ${idStr} joined rooms: [${roomName}, ${idStr}] (socket: ${socket.id})`);
    });

    socket.on("update-location-captain", async (data) => {
      const { captainid, location } = data || {};
      const lat = Number(location?.ltd);
      const lng = Number(location?.lng);
      if (
        !captainid ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        return socket.emit("error", "invalid data for location update");
      }

      const idStr = captainid.toString();
      if (!socket.authUserId || socket.authUserId !== idStr) {
        return socket.emit("error", "Unauthorized location update");
      }

      try {
        // 1. In-memory Geospatial index update in Redis (zero MongoDB disk writes)
        await redis.geoadd("captains:locations", {
          longitude: lng,
          latitude: lat,
          member: idStr,
        });

        // 2. Refresh driver presence heartbeat (30-second TTL)
        await redis.set(`captain:${idStr}:online`, "true", { ex: 30 });
      } catch (err) {
        console.error("[Socket] Error updating captain location in Redis:", err.message);
      }
    });

    socket.on("disconnect", async (reason) => {
      console.log(`[Socket] Client disconnected: ${socket.id} (${socket.userType || 'guest'} ${socket.userId || ''}, reason: ${reason})`);
      if (socket.userType === "captain" && socket.userId) {
        try {
          const roomSockets = await io.in(`captain:${socket.userId}`).fetchSockets();
          const hasOtherActiveSocket = roomSockets.some((s) => s.id !== socket.id);
          if (!hasOtherActiveSocket) {
            await redis.del(`captain:${socket.userId}:online`);
            await redis.zrem("captains:locations", socket.userId);
          }
        } catch (_err) {
          // Non-blocking cleanup
        }
      }
    });
  });
}

/**
 * Send message to a target room (userId, captainId, or raw socket.id).
 * Socket.io handles rooms entirely in-memory with zero DB lookups.
 */
function sendmessagetosocketid(target, messageobject) {
  if (io && target) {
    const targetStr = target.toString();
    io.to(targetStr)
      .to(`user:${targetStr}`)
      .to(`captain:${targetStr}`)
      .emit(messageobject.event, messageobject.data);
  } else {
    console.warn("[Socket] Cannot send message: socket not initialized or target missing", { target });
  }
}

function sendMessageToUser(userId, messageobject) {
  if (io && userId) {
    const idStr = userId.toString();
    io.to(`user:${idStr}`).to(idStr).emit(messageobject.event, messageobject.data);
  }
}

function sendMessageToCaptain(captainId, messageobject) {
  if (io && captainId) {
    const idStr = captainId.toString();
    io.to(`captain:${idStr}`).to(idStr).emit(messageobject.event, messageobject.data);
  }
}

function closeSocket() {
  if (!io) return Promise.resolve();
  return new Promise((resolve) => {
    io.close(() => resolve());
  });
}

module.exports = {
  initializeSocket,
  closeSocket,
  sendmessagetosocketid,
  sendMessageToUser,
  sendMessageToCaptain,
  parseCookies,
  resolveSocketUserId,
};

