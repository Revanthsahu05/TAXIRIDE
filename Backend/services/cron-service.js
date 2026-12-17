const cron = require('node-cron');
const captainModel = require('../models/captain-model');
const redis = require('../db/redis');

/**
 * Acquires a Redis distributed lock (SET NX EX) so scheduled tasks execute
 * on only one instance when running multiple backend replicas.
 */
async function runWithLock(lockKey, ttlSeconds, taskFn) {
    try {
        const acquired = await redis.set(lockKey, '1', { nx: true, ex: ttlSeconds });
        if (!acquired) {
            console.log(`[CRON] Skipping ${lockKey} (already claimed by another instance).`);
            return false;
        }
        await taskFn();
        return true;
    } catch (err) {
        console.error(`[CRON] Error executing ${lockKey}:`, err.message);
        return false;
    }
}

async function runDailyReset(now = new Date()) {
    const dayKey = `cron:daily-reset:${now.toISOString().slice(0, 10)}`;
    return runWithLock(dayKey, 3600, async () => {
        console.log('[CRON] Running Daily Reset for Captains...');
        await captainModel.updateMany({}, {
            $set: {
                'earnings.today': 0,
                'rides.today': 0,
            },
        });
        console.log('[CRON] Daily stats reset successfully.');
    });
}

async function runMonthlyReset(now = new Date()) {
    const monthKey = `cron:monthly-reset:${now.toISOString().slice(0, 7)}`;
    return runWithLock(monthKey, 3600, async () => {
        console.log('[CRON] Running Monthly Reset for Captains...');
        await captainModel.updateMany({}, {
            $set: {
                'earnings.monthly': 0,
                'rides.monthly': 0,
            },
        });
        console.log('[CRON] Monthly stats reset successfully.');
    });
}

const initializeCronJobs = () => {
    console.log('Initializing Cron Jobs...');

    // Daily Reset at Midnight (00:00)
    cron.schedule('0 0 * * *', () => runDailyReset());

    // Monthly Reset at Midnight on the 1st of every month
    cron.schedule('0 0 1 * *', () => runMonthlyReset());
};

initializeCronJobs.runWithLock = runWithLock;
initializeCronJobs.runDailyReset = runDailyReset;
initializeCronJobs.runMonthlyReset = runMonthlyReset;

module.exports = initializeCronJobs;
