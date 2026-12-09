const express = require('express');
const os = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../module/database/db');
const appPackage = require('../package.json');

const router = express.Router();
const appDir = path.join(__dirname, '..');

router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});

router.get('/usage', async (req, res) => {
    try {
        res.json({ capturedAt: new Date().toISOString(), statistics: await db.dbGetUsageStatistics() });
    } catch (error) {
        console.error('Unable to load usage statistics:', error.message);
        res.status(503).json({ error: 'Unable to load usage statistics' });
    }
});

router.get('/system', async (req, res) => {
    let database;
    let disk;
    try {
        const started = process.hrtime.bigint();
        const version = await db.dbGetServerVersion();
        database = { available: true, version, latencyMs: Number(process.hrtime.bigint() - started) / 1e6 };
    } catch (error) {
        console.error('Unable to check database status:', error.message);
        database = { available: false };
    }
    try {
        const stats = await fs.statfs(appDir);
        disk = { total: stats.blocks * stats.bsize, available: stats.bavail * stats.bsize };
    } catch (error) {
        console.error('Unable to check filesystem usage:', error.message);
        disk = null;
    }
    const cpus = os.cpus();
    res.json({
        capturedAt: new Date().toISOString(),
        app: { version: process.env.APP_VERSION || appPackage.version, uptime: process.uptime(), node: process.version },
        system: {
            type: os.type(), release: os.release(), arch: os.arch(), cpus: cpus.length,
            cpuModel: cpus.length ? cpus[0].model : null,
            uptime: os.uptime(), load: os.loadavg(), totalMemory: os.totalmem(), freeMemory: os.freemem()
        },
        process: process.memoryUsage(),
        database,
        disk
    });
});

module.exports = router;
