const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID, randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
const bcrypt = require('bcrypt');
const { WebSocketServer, WebSocket } = require('ws');
const auditLog = require('../tools/auditLog');
const { normalizeOutput, outputPins, outputCommand } = require('./outputActions');

const usernamePattern = /^[a-zA-Z0-9_-]{1,32}$/;
const passwordPattern = /^[\x20-\x7e]{4,64}$/;
const hashPattern = /^\$2[aby]\$10\$[./A-Za-z0-9]{53}$/;
const limit = 100;
const historyAction = '/hardware/connect';

class AccountError extends Error {
    constructor(code) {
        super(code);
        this.code = code;
    }
}

function readDevices(file, allowMissing) {
    if (!file) return { devices: [], migrated: false };
    let stat;
    try {
        stat = fs.lstatSync(file);
    } catch (error) {
        if (error.code === 'ENOENT' && allowMissing) return { devices: [], migrated: false };
        throw error;
    }
    if (!stat.isFile() || (stat.mode & 0o077) !== 0 ||
        (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
        throw new Error('Hardware device file must be owned by the application user and private (0600)');
    }
    let data;
    try {
        data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
        if (error instanceof SyntaxError) throw new Error('Invalid hardware device configuration');
        throw error;
    }
    if (!data || !Array.isArray(data.devices) || data.devices.length > limit) {
        throw new Error('Invalid hardware device configuration');
    }
    const ids = new Set();
    const references = new Set(data.devices.map(device => device?.reference).filter(value => value !== undefined));
    if ([...references].some(value => !Number.isSafeInteger(value) || value <= 0) ||
        references.size !== data.devices.filter(device => device?.reference !== undefined).length) {
        throw new Error('Invalid hardware device reference');
    }
    let migrated = false;
    const devices = data.devices.map(device => {
        const legacy = typeof device?.token === 'string' && /^[a-f0-9]{64}$/.test(device.token);
        const hash = device?.passwordHash;
        if (!device || typeof device.id !== 'string' || !usernamePattern.test(device.id) ||
            ids.has(device.id) || (!legacy && hash !== null &&
                (typeof hash !== 'string' || !hashPattern.test(hash)))) {
            throw new Error('Invalid or duplicate hardware device identity');
        }
        ids.add(device.id);
        let reference = device.reference;
        if (reference === undefined) {
            do { reference = randomBytes(6).readUIntBE(0, 6) + 1; } while (references.has(reference));
            references.add(reference);
            migrated = true;
        }
        for (const key of ['createdAt', 'lastSeen', 'lastConnectedAt', 'lastDisconnectedAt']) {
            if (device[key] != null && (typeof device[key] !== 'string' ||
                !Number.isFinite(Date.parse(device[key])) || new Date(device[key]).toISOString() !== device[key])) {
                throw new Error('Invalid hardware device timestamp');
            }
        }
        if (device.connectionCount !== undefined && (!Number.isSafeInteger(device.connectionCount) || device.connectionCount < 0)) {
            throw new Error('Invalid hardware device connection count');
        }
        if (device.passwordBox !== undefined && (!device.passwordBox || typeof device.passwordBox !== 'object' ||
            typeof device.passwordBox.iv !== 'string' || typeof device.passwordBox.tag !== 'string' ||
            typeof device.passwordBox.data !== 'string')) throw new Error('Invalid hardware password data');
        const { id, token, passwordHash, passwordBox, createdAt, lastSeen, lastConnectedAt,
            lastDisconnectedAt, connectionCount, reference: ignored, ...extra } = device;
        return { id, reference, extra, legacyToken: legacy ? token : undefined,
            passwordHash: legacy ? null : passwordHash, passwordBox,
            createdAt: createdAt || null, lastSeen: lastSeen || null, lastConnectedAt: lastConnectedAt || null,
            lastDisconnectedAt: lastDisconnectedAt || null, connectionCount: connectionCount || 0,
            socket: null, connectedAt: null, lastPersistAt: 0, attempts: [] };
    });
    return { devices, migrated };
}

function writeDevices(file, devices) {
    const directory = path.dirname(file);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temp = path.join(directory, `.hardware-${randomUUID()}.tmp`);
    try {
        const data = { devices: devices.map(({ id, reference, extra, legacyToken, passwordHash, passwordBox,
            createdAt, lastSeen, lastConnectedAt, lastDisconnectedAt, connectionCount }) => ({
            ...extra, id, reference, ...(legacyToken ? { token: legacyToken } : { passwordHash }),
            ...(passwordBox ? { passwordBox } : {}), createdAt, lastSeen, lastConnectedAt,
            lastDisconnectedAt, connectionCount
        })) };
        fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
        fs.renameSync(temp, file);
    } finally {
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
}

function createDeviceHub({ configPath, heartbeatMs = 20000, allowMissing = false, audit = auditLog } = {}) {
    const loaded = readDevices(configPath, allowMissing);
    const devices = loaded.devices;
    if (loaded.migrated) writeDevices(configPath, devices);
    const byId = new Map(devices.map(device => [device.id, device]));
    const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
    const attemptsByAddress = new Map();
    let timer;
    let pending = Promise.resolve();
    let persistenceError = false;

    function queue(operation) {
        const result = pending.then(operation, operation);
        pending = result;
        return result;
    }

    function persistMetadata() {
        queue(() => {
            writeDevices(configPath, devices);
            persistenceError = false;
        }).catch(() => {
            persistenceError = true;
            console.error('Unable to persist hardware connection information');
        });
    }

    function passwordKey(create) {
        const file = `${configPath}.key`;
        let stat;
        try {
            stat = fs.lstatSync(file);
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            if (!create || devices.some(device => device.passwordBox)) throw new AccountError('key-unavailable');
            fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
            try {
                fs.writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' });
            } catch (writeError) {
                if (writeError.code !== 'EEXIST') throw writeError;
            }
            stat = fs.lstatSync(file);
        }
        if (!stat.isFile() || (stat.mode & 0o077) !== 0 ||
            (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
            throw new Error('Hardware password key must be private');
        }
        const key = fs.readFileSync(file);
        if (key.length !== 32) throw new Error('Invalid hardware password key');
        return key;
    }

    function encryptPassword(password, reference) {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', passwordKey(true), iv);
        cipher.setAAD(Buffer.from(String(reference)));
        const data = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
        return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
    }

    function revealPassword(username) {
        const device = byId.get(username);
        if (!device) throw new AccountError('missing');
        if (!device.passwordBox) throw new AccountError('unavailable');
        const box = device.passwordBox;
        const decipher = createDecipheriv('aes-256-gcm', passwordKey(false), Buffer.from(box.iv, 'base64'));
        decipher.setAAD(Buffer.from(String(device.reference)));
        decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
        return Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8');
    }

    function list() {
        return {
            enabled: Boolean(configPath),
            persistenceError,
            devices: devices.map(({ id, reference, passwordHash, passwordBox, socket, connectedAt, lastSeen, firmware,
                createdAt, lastConnectedAt, lastDisconnectedAt, connectionCount }) => ({
                id, reference, needsPassword: !passwordHash, canRevealPassword: Boolean(passwordBox),
                connected: Boolean(socket && socket.readyState === WebSocket.OPEN), connectedAt, lastSeen,
                firmware: socket && socket.readyState === WebSocket.OPEN ? firmware || null : null,
                createdAt, lastConnectedAt, lastDisconnectedAt, connectionCount
            }))
        };
    }

    function outputId(device) {
        let id;
        do { id = randomBytes(4).readUInt32BE(); }
        while (!id || device.outputPending?.has(id) || device.stopPending?.id === id);
        return id;
    }

    function runOutput(reference, step) {
        const device = devices.find(item => item.reference === reference);
        if (!device || !device.socket || device.socket.readyState !== WebSocket.OPEN) {
            return Promise.reject(new Error('device-offline'));
        }
        const id = outputId(device);
        let command;
        let pins;
        try {
            const output = normalizeOutput(step);
            pins = outputPins(output);
            command = outputCommand(output, id);
        } catch (error) { return Promise.reject(error); }
        const required = { R1: 'analog-rgb', N1: 'addressable-rgb', L1: 'relay',
            C1: 'persistent-rgb', W1: 'persistent-rgb', X1: 'persistent-rgb' }[command.frame.slice(0, 2)];
        if (required && !device.firmware?.capabilities.includes(required)) {
            return Promise.reject(new Error('device-unsupported'));
        }
        const outputs = device.outputPending || (device.outputPending = new Map());
        if (device.stopPending || (outputs.size && !device.firmware?.capabilities.includes('parallel-outputs')) ||
            [...outputs.values()].some(pending => pending.pins.some(pin => pins.includes(pin)))) {
            return Promise.reject(new Error('device-busy'));
        }
        const socket = device.socket;
        return new Promise((resolve, reject) => {
            const pending = { id, socket, pins, started: false, timer: null,
                timeoutMs: command.duration + 5000, finish };
            function finish(error) {
                if (outputs.get(id) !== pending) return;
                clearTimeout(pending.timer);
                outputs.delete(id);
                if (error) reject(error); else resolve();
            }
            function timeout() {
                finish(new Error('device-timeout'));
                socket.terminate();
            }
            pending.timer = setTimeout(timeout, 3000);
            pending.timer.unref();
            outputs.set(id, pending);
            socket.send(command.frame, error => {
                if (error) finish(new Error('device-send-failed'));
            });
        });
    }

    function stopOutput(reference) {
        const device = devices.find(item => item.reference === reference);
        if (!device?.socket || device.socket.readyState !== WebSocket.OPEN) {
            return Promise.reject(new Error('device-offline'));
        }
        if (!device.firmware?.capabilities.includes('stop')) {
            return Promise.reject(new Error('device-unsupported'));
        }
        if (device.stopPending) return Promise.reject(new Error('device-busy'));
        const socket = device.socket;
        const id = outputId(device);
        return new Promise((resolve, reject) => {
            const pending = { id, socket, timer: null, finish };
            function finish(error) {
                if (device.stopPending !== pending) return;
                clearTimeout(pending.timer);
                device.stopPending = null;
                if (error) reject(error); else resolve();
            }
            pending.timer = setTimeout(() => {
                finish(new Error('device-timeout'));
                socket.terminate();
            }, 3000);
            pending.timer.unref();
            device.stopPending = pending;
            socket.send(`S1:${id}`, error => {
                if (error) finish(new Error('device-send-failed'));
            });
        });
    }

    function changeAccount(action, username, password, newUsername) {
        const operation = async () => {
            if (!configPath) throw new AccountError('disabled');
            if (typeof username !== 'string' || !usernamePattern.test(username)) throw new AccountError('invalid');
            const target = action === 'update' ? newUsername : username;
            if (typeof target !== 'string' || !usernamePattern.test(target)) throw new AccountError('invalid');
            const passwordChanged = action === 'create' || action === 'password' ||
                (action === 'update' && password !== undefined && password !== '');
            if (passwordChanged && (typeof password !== 'string' || !passwordPattern.test(password) ||
                !password.trim())) throw new AccountError('invalid');
            const existing = byId.get(username);
            if (action === 'create' && existing) throw new AccountError('exists');
            if (action !== 'create' && !existing) throw new AccountError('missing');
            if (target !== username && byId.has(target)) throw new AccountError('exists');
            if (action === 'create' && devices.length >= limit) throw new AccountError('limit');
            let reference = existing?.reference;
            if (action === 'create') {
                do { reference = randomBytes(6).readUIntBE(0, 6) + 1; }
                while (devices.some(device => device.reference === reference));
            }
            const passwordHash = passwordChanged ? await bcrypt.hash(password, 10) : existing?.passwordHash;
            const passwordBox = passwordChanged ? encryptPassword(password, reference) : existing?.passwordBox;
            const replacement = existing && action !== 'delete'
                ? { ...existing, id: target, passwordHash, passwordBox,
                    legacyToken: passwordChanged ? undefined : existing.legacyToken } : null;
            const candidate = devices.map(device => device === existing && replacement ? replacement : device)
                .filter(device => device !== existing || action !== 'delete');
            const added = action === 'create' ? { id: username, reference, extra: {}, passwordHash, passwordBox,
                socket: null, connectedAt: null, lastSeen: null, lastConnectedAt: null, lastDisconnectedAt: null,
                createdAt: new Date().toISOString(), connectionCount: 0, lastPersistAt: 0, attempts: [] } : null;
            if (added) candidate.push(added);
            writeDevices(configPath, candidate);
            persistenceError = false;
            if (existing?.socket && (action === 'delete' || passwordChanged || target !== username)) {
                existing.socket.terminate();
            }
            if (action === 'delete') {
                devices.splice(devices.indexOf(existing), 1);
                byId.delete(username);
            } else if (existing) {
                if (target !== username) {
                    byId.delete(username);
                    existing.id = target;
                    byId.set(target, existing);
                }
                existing.passwordHash = passwordHash;
                existing.passwordBox = passwordBox;
                existing.legacyToken = passwordChanged ? undefined : existing.legacyToken;
                if (passwordChanged || target !== username) existing.attempts = [];
            } else {
                devices.push(added);
                byId.set(username, added);
            }
        };
        return queue(operation);
    }

    function reject(socket, status) {
        if (!socket.destroyed) socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    }

    function secureRequest(req) {
        const remote = req.socket.remoteAddress;
        const loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
        return req.socket.encrypted || (loopback && req.headers['x-forwarded-proto'] === 'https');
    }

    function readCredentials(req) {
        const value = req.headers.authorization;
        const match = typeof value === 'string' && /^Basic ([A-Za-z0-9+/]+={0,2})$/.exec(value);
        if (!match || match[1].length > 132) return null;
        const bytes = Buffer.from(match[1], 'base64');
        if (bytes.toString('base64') !== match[1]) return null;
        const text = bytes.toString('latin1');
        const separator = text.indexOf(':');
        const username = text.slice(0, separator);
        const password = text.slice(separator + 1);
        if (separator < 1 || !usernamePattern.test(username) || !passwordPattern.test(password) ||
            !password.trim() || req.headers['x-device-id'] !== username) return null;
        return { username, password };
    }

    async function authenticate(req, socket, head) {
        if (!configPath) return reject(socket, '503 Service Unavailable');
        if (!secureRequest(req)) {
            await audit.recordAction({ action: '/hardware/connect', outcome: 'denied' });
            return reject(socket, '403 Forbidden');
        }
        const now = Date.now();
        const address = req.socket.remoteAddress || '';
        for (const [key, until] of attemptsByAddress) if (until.expires <= now) attemptsByAddress.delete(key);
        let addressLimit = attemptsByAddress.get(address);
        if (!addressLimit && attemptsByAddress.size < 512) {
            addressLimit = { count: 0, expires: now + 60000 };
            attemptsByAddress.set(address, addressLimit);
        }
        if (!addressLimit || ++addressLimit.count > 120) {
            await audit.recordAction({ action: '/hardware/connect', outcome: 'denied' });
            return reject(socket, '429 Too Many Requests');
        }
        const credentials = readCredentials(req);
        const device = credentials && byId.get(credentials.username);
        if (device) device.attempts = device.attempts.filter(time => now - time < 60000);
        if (device && device.attempts.length >= 5) {
            await audit.recordAction({ action: historyAction, outcome: 'denied', subjectId: device.reference });
            return reject(socket, '429 Too Many Requests');
        }
        if (device) device.attempts.push(now);
        const expected = device?.passwordHash;
        const valid = expected && await bcrypt.compare(credentials.password, expected);
        if (!valid || byId.get(device.id) !== device || device.passwordHash !== expected) {
            await audit.recordAction({ action: historyAction, outcome: 'denied',
                ...(device ? { subjectId: device.reference } : {}) });
            return reject(socket, '401 Unauthorized');
        }
        await audit.recordAction({ action: historyAction, outcome: 'authenticated', subjectId: device.reference });
        if (socket.destroyed || byId.get(device.id) !== device || device.passwordHash !== expected) {
            return reject(socket, '401 Unauthorized');
        }
        device.attempts = [];
        wss.handleUpgrade(req, socket, head, ws => {
            if (device.socket) device.socket.terminate();
            device.socket = ws;
            device.firmware = null;
            device.connectedAt = device.lastSeen = device.lastConnectedAt = new Date().toISOString();
            device.connectionCount++;
            device.lastPersistAt = Date.now();
            persistMetadata();
            ws.alive = true;
            ws.on('pong', () => {
                ws.alive = true;
                device.lastSeen = new Date().toISOString();
                if (Date.now() - device.lastPersistAt >= 60000) {
                    device.lastPersistAt = Date.now();
                    persistMetadata();
                }
            });
            ws.on('message', (message, binary) => {
                const text = message.toString();
                const version = !binary && /^V([12]):(\d{1,3}\.\d{1,3}\.\d{1,3}):(ESP32|ESP32S3)(?::(\d{1,2}))?$/.exec(text);
                if (version && device.socket === ws && !device.firmware) {
                    const flags = version[1] === '2' && version[4] !== undefined ? Number(version[4]) :
                        version[1] === '1' && version[4] === undefined ? (version[2] === '1.1.0' ? 1 : 0) : -1;
                    if (flags >= 0 && flags <= 63) {
                        const capabilities = ['stop', 'analog-rgb', 'addressable-rgb', 'relay', 'parallel-outputs', 'persistent-rgb']
                            .filter((_, bit) => flags & (1 << bit));
                        device.firmware = { version: version[2], board: version[3], capabilities };
                        return;
                    }
                }
                const match = !binary && /^A1:([1-9]\d{0,9}):(started|done|rejected|stopped)$/.exec(text);
                const stop = device.stopPending;
                if (match && match[2] === 'stopped' && stop?.socket === ws && Number(match[1]) === stop.id) {
                    for (const pending of device.outputPending?.values() || []) {
                        if (pending.socket === ws) pending.finish(new Error('device-stopped'));
                    }
                    return stop.finish();
                }
                const pending = match && device.outputPending?.get(Number(match[1]));
                if (!match || !pending || pending.socket !== ws) {
                    ws.close(1008, 'Unsupported message');
                    return;
                }
                if (match[2] === 'rejected') return pending.finish(new Error('device-rejected'));
                if (match[2] === 'started' && !pending.started) {
                    pending.started = true;
                    clearTimeout(pending.timer);
                    pending.timer = setTimeout(() => {
                        pending.finish(new Error('device-timeout'));
                        ws.terminate();
                    }, pending.timeoutMs);
                    pending.timer.unref();
                    return;
                }
                if (match[2] === 'done' && pending.started) return pending.finish();
                ws.close(1008, 'Invalid acknowledgement');
            });
            ws.on('error', () => console.error('Hardware connection error'));
            ws.on('close', () => {
                for (const pending of device.outputPending?.values() || []) {
                    if (pending.socket === ws) pending.finish(new Error('device-disconnected'));
                }
                if (device.stopPending?.socket === ws) device.stopPending.finish(new Error('device-disconnected'));
                if (device.socket === ws) {
                    device.socket = null;
                    device.firmware = null;
                    device.connectedAt = null;
                    if (byId.get(device.id) === device) {
                        device.lastDisconnectedAt = new Date().toISOString();
                        persistMetadata();
                    }
                }
                (async () => {
                    await audit.recordAction({ action: historyAction, outcome: 'connection_closed',
                        subjectId: device.reference });
                })().catch(() => console.error('Unable to audit hardware disconnection'));
            });
            ws.send('{"version":1,"type":"ready"}');
        });
    }

    function attach(server) {
        server.on('upgrade', (req, socket, head) => {
            if (req.url !== '/hardware/connect') return socket.destroy();
            socket.on('error', () => socket.destroy());
            authenticate(req, socket, head).catch(() => {
                console.error('Hardware authentication or audit failed');
                reject(socket, '503 Service Unavailable');
            });
        });
        timer = setInterval(() => {
            for (const device of devices) {
                const ws = device.socket;
                if (!ws || ws.readyState !== WebSocket.OPEN) continue;
                if (!ws.alive) {
                    ws.terminate();
                    continue;
                }
                ws.alive = false;
                ws.ping();
            }
        }, heartbeatMs);
        timer.unref();
        server.once('close', () => {
            clearInterval(timer);
            for (const device of devices) if (device.socket) device.socket.terminate();
            wss.close();
        });
    }

    async function activity(reference, before) {
        if (!Number.isSafeInteger(reference) || reference <= 0 ||
            (before !== undefined && (!Number.isSafeInteger(before) || before <= 0))) throw new AccountError('invalid');
        if (!devices.some(device => device.reference === reference)) throw new AccountError('missing');
        let nextBefore = before;
        let events = [];
        for (let i = 0; i < 10; i++) {
            const page = await audit.list(nextBefore);
            events = page.entries.filter(entry => entry.action === historyAction && entry.subjectId === reference)
                .map(({ time, outcome }) => ({ time, outcome }));
            nextBefore = page.nextBefore || null;
            if (events.length || !nextBefore) break;
        }
        return { events, nextBefore };
    }

    return {
        attach, list, revealPassword, activity, runOutput, stopOutput,
        createAccount: (username, password) => changeAccount('create', username, password),
        changePassword: (username, password) => changeAccount('password', username, password),
        updateAccount: (username, newUsername, password) => changeAccount('update', username, password, newUsername),
        deleteAccount: username => changeAccount('delete', username)
    };
}

const rootId = createHash('sha256').update(path.resolve(__dirname, '../..')).digest('hex').slice(0, 16);
const configuredPath = process.env.HARDWARE_DEVICES_FILE;
const hub = createDeviceHub({
    configPath: process.env.APP_PORT_ROLE === 'agent' ? undefined :
        (configuredPath || path.join(os.homedir(), '.config', 'topaythepub', rootId, 'hardware.json')),
    allowMissing: !configuredPath
});
module.exports = hub;
module.exports.createDeviceHub = createDeviceHub;
