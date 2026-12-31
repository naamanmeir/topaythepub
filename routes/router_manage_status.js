const express = require('express');
const os = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../module/database/db');
const appPackage = require('../package.json');
const clientEvents = require('./router_client_events');
const routerClient = require('./router_client');
const sessionClass = require('../module/session/sessionClass');
const staffSession = require('../module/session/staffSession');
const auditLog = require('../module/tools/auditLog');
const audioClips = require('../module/tools/audioClips');
const audioLibrary = require('../module/tools/audioLibrary');
const liveActivity = require('../module/tools/liveActivity');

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
                    Number(session.sessionid) !== Number(record.sessionId) ||
                    !await staffSession.isCurrent(session)) return null;
                return {
                    username: record.userName,
                    userClass: Number(record.userClass),
                    loggedInAt: record.time
                };
            })),
            Promise.all(clientLogins.map(async login => {
                const session = await getStoredSession(store, login.sessionId);
                if (!session || !sessionClass.hasValidSession(session) || !await staffSession.isCurrent(session)) {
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

const LIVE_THROTTLE_MS = 250;
const LIVE_HEARTBEAT_MS = 10000;
const cache = new Map();

async function cached(key, ttl, load) {
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
    const value = await load();
    if (cache.size >= 1000) cache.clear();
    cache.set(key, { value, expires: Date.now() + ttl });
    return value;
}

const customerName = id => cached(`c${id}`, 60000, async () => {
    const [customer] = await db.dbGetClientDetailsById(id);
    return customer ? customer.nick || customer.name : `#${id}`;
});
const productName = id => cached(`p${id}`, 60000, async () =>
    (await db.dbGetProductDetailsById(id))[0]?.itemname || `#${id}`);
const visitDetails = id => cached(`v${id}`, 5000, async () => {
    const row = await db.dbGetQrVisitDetails(id);
    if (!row) return null;
    return {
        visitId: id, label: row.label, enteredAt: row.entered_at, deviceId: row.device_id,
        orders: Number(row.orders), total: Number(row.total),
        details: row.details ? JSON.parse(row.details) : {}
    };
});

async function liveClients() {
    const logins = new Map(routerClient.getCurrentLogins().map(login => [login.sessionId, login]));
    const rows = liveActivity.snapshot(clientEvents.getConnectedClients().filter(client => client.sessionId));
    const result = await Promise.all(rows.map(async ({ sessionId, personalId, visitId, actions, ...row }) => {
        const login = logins.get(sessionId);
        return {
            ...row,
            user: row.user || (personalId ? await customerName(personalId) : null),
            customer: login ? login.nick || login.name || null : null,
            qr: visitId ? await visitDetails(visitId) : null,
            actions: await Promise.all(actions.map(async ({ customerId, items, ...action }) => ({
                ...action,
                customer: customerId ? await customerName(customerId) : null,
                items: items ? await Promise.all(items.map(async item =>
                    `${await productName(item.id)} × ${item.quantity}`)) : []
            })))
        };
    }));
    return result.sort((a, b) => b.connected - a.connected || (a.firstSeen || 0) - (b.firstSeen || 0));
}

// Pushes the whole client list whenever something happens, so the manager's page stays current.
router.get('/live', (req, res) => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
    });
    const write = staffSession.streamWriter(req, res);
    let timer = null;
    let sending = false;
    let dirty = false;
    const schedule = () => {
        dirty = true;
        if (!timer && !sending) timer = setTimeout(send, LIVE_THROTTLE_MS);
    };
    async function send() {
        timer = null;
        dirty = false;
        sending = true;
        try {
            const data = { capturedAt: new Date().toISOString(), clients: await liveClients() };
            await write(`data: ${JSON.stringify(data)}\n\n`);
        } catch (error) {
            console.error('Unable to send live activity:', error.message);
            res.end();
        }
        sending = false;
        if (dirty && !res.writableEnded && !res.destroyed) schedule();
    }
    const unsubscribe = liveActivity.onChange(schedule);
    const heartbeat = setInterval(schedule, LIVE_HEARTBEAT_MS);
    res.once('close', () => {
        unsubscribe();
        clearInterval(heartbeat);
        clearTimeout(timer);
    });
    res.write('retry: 3000\n\n');
    send();
});

const MAX_MESSAGE_LENGTH = 2000;

async function getMessageRecipients(store) {
    if (!store || typeof store.get !== 'function') throw new Error('Session store is unavailable');
    const connections = clientEvents.getConnectedClients().filter(client => client.sessionId && client.shop);
    const sessions = new Map(await Promise.all(
        [...new Set(connections.map(client => client.sessionId))].map(async id => [id, await getStoredSession(store, id)])
    ));
    const staffValidity = new Map(await Promise.all(
        [...new Set(connections.filter(client => !client.personal).map(client => client.sessionId))].map(async id => {
            const session = sessions.get(id);
            return [id, Boolean(session && sessionClass.hasValidSession(session) && await staffSession.isCurrent(session))];
        })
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
        return staffValidity.get(client.sessionId) && session.userid === client.user &&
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
        res.json({ recipients: await getMessageRecipients(req.app.locals.sessionStore) });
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
        const recipients = await getMessageRecipients(req.app.locals.sessionStore);
        const selected = audience === 'selected' ? new Set(ids) : null;
        const wanted = new Set(recipients.filter(client => !selected || selected.has(client.id)).map(client => client.id));
        const sent = await clientEvents.sendEventTo({ type: 'message', text }, client => wanted.has(client.id));
        try {
            await require('../module/hardware/interactions').triggerEvent('manager_broadcast', { text, audience });
        } catch (error) {
            console.error('Unable to trigger broadcast interactions');
        }
        res.json({ sent });
    } catch (error) {
        console.error('Unable to send message:', error.message);
        res.status(503).json({ error: 'Unable to send message' });
    }
});

router.get('/audio/recipients', async (req, res) => {
    try {
        return res.json({ recipients: await getMessageRecipients(req.app.locals.sessionStore) });
    } catch (error) {
        console.error('Unable to load audio recipients:', error.message);
        return res.status(503).json({ error: 'Unable to load audio recipients' });
    }
});

function validAudioOrigin(req) {
    let origin;
    try {
        origin = new URL(req.get('origin'));
    } catch (error) {
        return false;
    }
    return origin.host === req.get('host') && origin.protocol === `${req.protocol}:` &&
        (!req.get('sec-fetch-site') || req.get('sec-fetch-site') === 'same-origin') && Boolean(req.is('application/json'));
}

router.get('/audio/users', async (req, res) => {
    try {
        const users = await db.dbPersonalDirectory();
        return res.json({ users: users.filter(user => Number(user.registered) === 1 && Number(user.blocked) !== 1)
            .map(user => ({ id: Number(user.id), name: user.name, nick: user.nick })) });
    } catch (error) {
        console.error('Unable to load personal audio recipients:', error.message);
        return res.status(503).json({ error: 'Unable to load personal audio recipients' });
    }
});

router.post('/audio/saved', async (req, res) => {
    if (!validAudioOrigin(req)) return res.status(403).json({ error: 'Invalid request origin' });
    const { audioId, ids, requestId } = req.body || {};
    if (!Array.isArray(ids) || !ids.length || ids.length > 1000 ||
        ids.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length ||
        typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return res.status(400).json({ error: 'Choose valid personal recipients' });
    }
    try {
        const audio = await audioLibrary.read(audioId);
        if (!audio) return res.status(400).json({ error: 'Invalid audio file' });
        const result = await db.dbSendPersonalAudioMessages(ids, audioId, requestId);
        let live = null;
        let liveError = false;
        if (!result.replayed) {
            for (const id of ids) clientEvents.sendPersonalEvent('messagesChanged', id);
            try {
                const selected = new Set(ids);
                const recipients = await getMessageRecipients(req.app.locals.sessionStore);
                const eligible = new Set(recipients.filter(client => client.personal).map(client => client.id));
                const connections = clientEvents.getConnectedClients().filter(client =>
                    client.personal && eligible.has(client.id) && selected.has(client.customerId));
                const wanted = new Set(connections.map(client => client.id));
                live = 0;
                if (connections.length) {
                    const clip = audioClips.store(audio, connections.map(client => `personal:${client.sessionId}`));
                    live = await clientEvents.sendEventTo({ type: 'sound', clip }, client => wanted.has(client.id));
                }
            } catch (error) {
                liveError = true;
                console.error('Unable to deliver saved audio live:', error.message);
            }
        }
        return res.json({ saved: Number(result.affectedRows), requested: ids.length,
            replayed: Boolean(result.replayed), live, liveError });
    } catch (error) {
        if (error.code === 'RECIPIENT_CHANGED' || error.code === 'AUDIO_REQUEST_CONFLICT') {
            return res.status(409).json({ error: 'Personal recipients or request changed' });
        }
        console.error('Unable to save personal audio messages:', error.message);
        return res.status(503).json({ error: 'Unable to save personal audio messages' });
    }
});

router.post('/audio', async (req, res) => {
    if (!validAudioOrigin(req)) {
        return res.status(403).json({ error: 'Invalid request origin' });
    }
    const { audience, ids, cue, wav, audioId } = req.body || {};
    if (audience !== 'loggedIn' && !(audience === 'selected' && Array.isArray(ids) &&
        ids.length && ids.length <= 1000 && ids.every(id => typeof id === 'string'))) {
        return res.status(400).json({ error: 'Choose recipients' });
    }
    if ([cue, wav, audioId].filter(value => value !== undefined).length !== 1 ||
        (cue !== undefined && !['interaction', 'order', 'message'].includes(cue))) {
        return res.status(400).json({ error: 'Choose a valid cue or audio clip' });
    }
    let data;
    if (wav !== undefined) {
        try {
            data = audioClips.decodeWav(wav);
        } catch (error) {
            if (!(error instanceof TypeError)) throw error;
            return res.status(400).json({ error: error.message });
        }
    }
    try {
        if (audioId !== undefined) {
            data = await audioLibrary.read(audioId);
            if (!data) return res.status(400).json({ error: 'Invalid audio file' });
        }
        const recipients = await getMessageRecipients(req.app.locals.sessionStore);
        const selected = audience === 'selected' ? new Set(ids) : null;
        const wanted = new Set(recipients.filter(client => !selected || selected.has(client.id)).map(client => client.id));
        if (!wanted.size) return res.json({ sent: 0 });
        const connections = clientEvents.getConnectedClients().filter(client => wanted.has(client.id));
        const recipientKeys = connections.map(client => `${client.personal ? 'personal' : 'staff'}:${client.sessionId}`);
        const event = data ? { type: 'sound', clip: audioClips.store(data, recipientKeys) } : { type: 'sound', cue };
        return res.json({ sent: await clientEvents.sendEventTo(event, client => wanted.has(client.id)) });
    } catch (error) {
        console.error('Unable to send audio:', error.message);
        return res.status(503).json({ error: 'Unable to send audio' });
    }
});

module.exports = router;
module.exports.getMessageRecipients = getMessageRecipients;
