const path = require("path");
require('dotenv').config({ path: path.join(__dirname, '.env') });
const http = require("http");
const mongoose = require("mongoose");
const app = require("./app");
const { initializeSocket, closeSocket } = require('./socket');

const server = http.createServer(app);
initializeSocket(server);
const port = process.env.PORT || 3000;

server.listen(port, () => {
    console.log(`running on port ${port}`);
});

let isShuttingDown = false;
async function shutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[Server] ${signal} received. Starting graceful shutdown...`);

    const forceExitTimer = setTimeout(() => {
        console.error("[Server] Forced exit after shutdown timeout.");
        process.exit(1);
    }, 10000);
    forceExitTimer.unref();

    try {
        await closeSocket();
        await new Promise((resolve) => server.close(resolve));
        if (mongoose.connection.readyState !== 0) {
            await mongoose.connection.close();
        }
        console.log("[Server] Graceful shutdown complete.");
        process.exit(0);
    } catch (err) {
        console.error("[Server] Error during shutdown:", err);
        process.exit(1);
    }
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));