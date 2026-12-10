const express = require('express');
const os = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../module/database/db');
const appPackage = require('../package.json');
const clientEvents = require('./router_client_events');
const routerClient = require('./router_client');
const sessionClass = require('../module/session/sessionClass');
const auditLog = require('../module/tools/auditLog');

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

router.get('/audit', async (req, res) => {
    const before = req.query.before;
    if (before !== undefined && (typeof before !== 'string' || !/^\d+$/.test(before) || !Number.isSafeInteger(Number(before)))) {
        return res.status(400).json({ error: 'Invalid log position' });
    }
    try {
        return res.json(await auditLog.list(before === undefined ? undefined : Number(before)));
    } catch (error) {
        console.error('Unable to load audit log:', error);
        return res.status(500).json({ error: 'Unable to load audit log' });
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

function getStoredSession(store, sessionId) {
    return new Promise((resolve, reject) => {
        store.get(sessionId, (error, session) => error ? reject(error) : resolve(session));
    });
}

router.get('/current', async (req, res) => {
    try {
        const store = req.app.locals.sessionStore;
        if (!store || typeof store.get !== 'function') {
            throw new Error('Session store is unavailable');
        }
        const [sessions, clientLogins] = await Promise.all([
            db.dbGetActiveSessions(),
            Promise.resolve(routerClient.getCurrentLogins())
        ]);
        const [staff, customers] = await Promise.all([
            Promise.all(sessions.map(async record => {
                const session = await getStoredSession(store, record.session);
                if (!session || session.userid !== record.userName ||
                    Number(session.userclass) !== Number(record.userClass) ||
                    Number(session.sessionid) !== Number(record.sessionId)) return null;
                return {
                    username: record.userName,
                    userClass: Number(record.userClass),
                    loggedInAt: record.time
                };
            })),
            Promise.all(clientLogins.map(async login => {
                const session = await getStoredSession(store, login.sessionId);
                if (!session || typeof session.userid !== 'string') {
                    routerClient.removeCurrentLogin(login.sessionId);
                    return null;
                }
                const { sessionId, ...user } = login;
                return user;
            }))
        ]);
        res.json({
            capturedAt: new Date().toISOString(),
            staff: staff.filter(Boolean),
            customers: customers.filter(Boolean),
            apps: clientEvents.getConnectedClients().map(({ sessionId, customerId, ...app }) => {
                const login = clientLogins.find(item => item.sessionId === sessionId);
                return { ...app, user: app.personal ? app.customer : app.user,
                    loggedIn: Boolean(login || app.personal), customer: app.personal ? app.customer : login ? (login.nick || login.name || null) : null };
            })
        });
    } catch (error) {
        console.error('Unable to load current activity:', error.message);
        res.status(503).json({ error: 'Unable to load current activity' });
    }
});

const MAX_MESSAGE_LENGTH = 2000;

async function getMessageRecipients(req) {
    const store = req.app.locals.sessionStore;
    if (!store || typeof store.get !== 'function') throw new Error('Session store is unavailable');
    const connections = clientEvents.getConnectedClients().filter(client => client.shop && client.sessionId);
    const sessions = new Map(await Promise.all(
        [...new Set(connections.map(client => client.sessionId))].map(async id => [id, await getStoredSession(store, id)])
    ));
    const logins = new Map(routerClient.getCurrentLogins().map(login => [login.sessionId, login]));
    const personal = connections.filter(client => client.personal);
    const personalSettings = personal.length ? await db.dbPersonalSettings() : null;
    const personalProfiles = new Map(await Promise.all([...new Set(personal.map(client => client.customerId))].map(async id => {
        const [profile, directory, customer] = await Promise.all([
            db.dbPersonalProfile(id), db.dbPersonalDirectoryEntry(id), db.dbPersonalClient(id)
        ]);
        return [id, { profile, directory, customer }];
    })));
    return connections.filter(client => {
        const session = sessions.get(client.sessionId);
        if (client.personal) {
            const { profile, directory, customer } = personalProfiles.get(client.customerId);
            return Boolean(session && customer && personalSettings.settings.enabled && !session.personalPendingRegistration &&
                Number(session.personalClientId) === client.customerId && !directory.blocked &&
                (session.personalGlobalVersion || 0) === personalSettings.sessionVersion &&
                (session.personalUserVersion || 0) === profile.sessionVersion &&
                Date.now() - (session.personalLastActivity || 0) < personalSettings.settings.sessionDays * 86400000);
        }
        return sessionClass.hasValidSession(session) && session.userid === client.user &&
            Number(session.userclass) <= 100;
    }).map(client => {
        const login = logins.get(client.sessionId);
        return {
            id: client.id,
            user: client.personal ? 'Personal' : client.user,
            customer: client.personal ? client.customer : login ? (login.nick || login.name || null) : null,
            personal: Boolean(client.personal),
            connectedAt: client.connectedAt
        };
    });
}

router.get('/message/recipients', async (req, res) => {
    try {
        res.json({ recipients: await getMessageRecipients(req) });
    } catch (error) {
        console.error('Unable to load message recipients:', error.message);
        res.status(503).json({ error: 'Unable to load message recipients' });
    }
});

router.post('/message', async (req, res) => {
    try {
        if (new URL(req.get('origin')).host !== req.get('host') || !req.is('application/json')) throw new Error();
    } catch (error) {
        return res.status(403).json({ error: 'Invalid request origin' });
    }
    const { message, audience, ids } = req.body || {};
    const text = typeof message === 'string' ? message.trim() : '';
    if (!text || text.length > MAX_MESSAGE_LENGTH) {
        return res.status(400).json({ error: `Message must be 1-${MAX_MESSAGE_LENGTH} characters` });
    }
    if (audience !== 'loggedIn' && !(audience === 'selected' && Array.isArray(ids) &&
        ids.length && ids.length <= 1000 && ids.every(id => typeof id === 'string'))) {
        return res.status(400).json({ error: 'Choose recipients' });
    }
    try {
        const recipients = await getMessageRecipients(req);
        const selected = audience === 'selected' ? new Set(ids) : null;
        const wanted = new Set(recipients.filter(client => !selected || selected.has(client.id)).map(client => client.id));
        res.json({ sent: clientEvents.sendEventTo({ type: 'message', text }, client => wanted.has(client.id)) });
    } catch (error) {
        console.error('Unable to send message:', error.message);
        res.status(503).json({ error: 'Unable to send message' });
    }
});

module.exports = router;
