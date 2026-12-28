const hub = require('./deviceHub');
const strips = require('./rgbStrips');
const audit = require('../tools/auditLog');
const sessionClass = require('../session/sessionClass');
const staffSession = require('../session/staffSession');
const { randomUUID } = require('node:crypto');

const positive = value => Number.isSafeInteger(value) && value > 0;
const safeError = error => error.code === 'AUDIT_FAILED' ? 'audit-failed' :
    ['device-offline', 'device-busy', 'device-unsupported', 'device-rejected',
        'device-timeout', 'device-disconnected', 'device-send-failed'].includes(error.message) ?
        error.message : 'internal-error';

function createRgbPresence({ hardware = hub, configurations = strips, database,
    auditLog = audit, staffValid = staffSession.isCurrent, clock = Date.now } = {}) {
    let store;
    let timer;
    let pending = Promise.resolve();
    let lastTimestamp = 0;
    let error = null;
    let reportedError = null;
    const kioskEpoch = randomUUID();
    const applied = new Map();
    const legacy = new Map();

    function timestamp() {
        lastTimestamp = Math.max(clock(), lastTimestamp + 1);
        return lastTimestamp;
    }

    function queue(work) {
        const next = pending.then(work, work);
        pending = next;
        return next;
    }

    function allSessions() {
        return new Promise((resolve, reject) => {
            if (!store || typeof store.all !== 'function') return reject(new Error('Session store unavailable'));
            const callback = (err, result) => err ? reject(err) : resolve(result);
            try {
                const result = store.all(callback);
                if (result && typeof result.then === 'function') result.then(resolve, reject);
            } catch (err) { reject(err); }
        });
    }

    async function winner() {
        const sessions = await allSessions();
        const db = database || require('../database/db');
        const personalSettings = await db.dbPersonalSettings();
        let current = null;
        const present = new Set();
        for (const [key, session] of Object.entries(sessions || {})) {
            if (!session) continue;
            let id;
            let at;
            if (session.personalClientId && !session.personalPendingRegistration) {
                id = Number(session.personalClientId);
                if (!positive(id) || !personalSettings.settings.enabled) continue;
                const [profile, directory, customer] = await Promise.all([
                    db.dbPersonalProfile(id), db.dbPersonalDirectoryEntry(id), db.dbPersonalClient(id)
                ]);
                if (!customer || directory.blocked ||
                    (session.personalGlobalVersion || 0) !== personalSettings.sessionVersion ||
                    (session.personalUserVersion || 0) !== profile.sessionVersion ||
                    clock() - (session.personalLastActivity || 0) >= personalSettings.settings.sessionDays * 86400000) continue;
                present.add(key);
                if (!legacy.has(key)) legacy.set(key, session.rgbLoginAt || session.personalLastActivity || clock());
                at = session.rgbLoginAt || legacy.get(key);
            } else if (session.kioskRgbLogin?.epoch === kioskEpoch &&
                sessionClass.hasValidSession(session) && await staffValid(session)) {
                id = Number(session.kioskRgbLogin.id);
                at = session.kioskRgbLogin.at;
                if (!positive(id) || !await db.dbPersonalClient(id)) continue;
            }
            if (positive(id) && Number.isSafeInteger(at) && at > 0 && (!current || at > current.at)) current = { id, at };
        }
        for (const key of legacy.keys()) if (!present.has(key)) legacy.delete(key);
        return current;
    }

    async function output(reference, step) {
        let failure;
        try { await hardware.runOutput(reference, step); } catch (err) { failure = err; }
        try {
            await auditLog.recordAction({ action: '/jobs/rgb-output', outcome: failure ? 'failed' : 'succeeded', subjectId: reference });
        } catch (err) {
            throw Object.assign(new Error('RGB audit failed', { cause: err }), { code: 'AUDIT_FAILED' });
        }
        if (failure) throw failure;
    }

    async function reconcile() {
        const configured = configurations.list();
        const ids = new Set(configured.map(strip => strip.id));
        for (const id of applied.keys()) if (!ids.has(id)) applied.delete(id);
        if (!configured.length) return;
        const selected = await winner();
        const color = selected ? await (database || require('../database/db')).dbCustomerRgbColor(selected.id) : null;
        const devices = hardware.list().devices;
        let failure;
        for (const strip of configured) {
            const device = devices.find(item => item.reference === strip.deviceRef);
            if (!device?.connected) {
                applied.delete(strip.id);
                failure ||= new Error('device-offline');
                continue;
            }
            if (!device.firmware?.capabilities?.includes('persistent-rgb')) {
                applied.delete(strip.id);
                failure ||= new Error('device-unsupported');
                continue;
            }
            const { id, deviceRef, defaultColor, name, ...wiring } = strip;
            const step = { ...wiring, mode: 'set', color: color || defaultColor };
            const key = JSON.stringify([device.connectionCount, selected?.at || null, step]);
            if (applied.get(id) === key) continue;
            try {
                await output(deviceRef, step);
                applied.set(id, key);
            } catch (err) {
                if (err.code === 'AUDIT_FAILED') throw err;
                failure ||= err;
            }
        }
        if (failure) throw failure;
    }

    function refresh() {
        return queue(async () => {
            try {
                await reconcile();
                error = null;
            } catch (err) {
                error = safeError(err);
                throw err;
            }
        });
    }

    function notify() {
        if (!store) return;
        refresh().then(() => { reportedError = null; }).catch(err => {
            const code = safeError(err);
            if (reportedError !== code) console.error('Unable to update RGB lighting:', code);
            reportedError = code;
        });
    }

    async function configure(change) {
        return queue(async () => {
            const previous = change.id === undefined ? null : configurations.get(change.id);
            if (change.action === 'delete' && !previous) throw new Error('missing-strip');
            const next = change.action === 'save' ? configurations.prepare(change.strip, change.id) : null;
            const wiringChanged = previous && (!next ||
                ['deviceRef', 'type', 'pin', 'greenPin', 'bluePin', 'activeLevel', 'ledCount']
                    .some(key => previous[key] !== next[key]));
            if (wiringChanged) {
                applied.delete(previous.id);
                await output(previous.deviceRef, { type: 'rgb-release', pin: previous.pin });
            }
            const result = change.action === 'save' ?
                configurations.upsert(next, change.id) : configurations.remove(change.id);
            try { await reconcile(); error = null; } catch (err) {
                error = safeError(err);
                console.error('Unable to update RGB lighting');
            }
            return { result, error };
        });
    }

    function start(sessionStore) {
        if (timer) return;
        store = sessionStore;
        notify();
        timer = setInterval(notify, 5000);
        timer.unref();
    }

    return { start, timestamp, kioskLogin: id => ({ id, at: timestamp(), epoch: kioskEpoch }),
        refresh, notify, configure, invalidate: id => applied.delete(id), status: () => ({ error }),
        stop: () => { if (timer) clearInterval(timer); timer = null; } };
}

module.exports = createRgbPresence();
module.exports.createRgbPresence = createRgbPresence;
