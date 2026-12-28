const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { spawnSync, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const bcrypt = require('bcrypt');
const express = require('express');
const WebSocket = require('ws');
const { createDeviceHub } = require('../module/hardware/deviceHub');
const { createAuditLog } = require('../module/tools/auditLog');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardware-test-'));
const config = path.join(dir, 'devices.json');
const tokenA = '0000';
const tokenB = 'pass word:2';
const oldToken = randomBytes(32).toString('hex');
const auditEntries = [];
const audit = { async recordAction(entry) { auditEntries.push(entry); } };
fs.writeFileSync(config, JSON.stringify({ devices: [
    { id: 'bar-1', passwordHash: bcrypt.hashSync(tokenA, 10) },
    { id: 'bar-2', passwordHash: bcrypt.hashSync(tokenB, 10) }
] }), { mode: 0o600 });

let server;
let hub;
let url;

function open(id, token, options = {}) {
    const ws = new WebSocket(url, 'arduino', {
        headers: {
            'x-device-id': id,
            authorization: `Basic ${Buffer.from(`${id}:${token}`).toString('base64')}`,
            ...(options.secure === false ? {} : { 'x-forwarded-proto': 'https' })
        },
        autoPong: options.autoPong !== false
    });
    ws.on('error', () => {});
    return ws;
}

async function rejected(ws) {
    const [, response] = await once(ws, 'unexpected-response');
    response.resume();
    return response.statusCode;
}

test.before(async () => {
    hub = createDeviceHub({ configPath: config, heartbeatMs: 100, audit });
    server = http.createServer();
    hub.attach(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = `ws://127.0.0.1:${server.address().port}/hardware/connect`;
});

test.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
});

test('requires a secure proxy and a valid unique device credential', async () => {
    assert.equal(await rejected(open('bar-1', tokenA, { secure: false })), 403);
    assert.equal(await rejected(open('bar-1', tokenB)), 401);
    assert.equal(await rejected(open('unknown', tokenA)), 401);
    const obsolete = new WebSocket(url, 'arduino', {
        headers: { 'x-device-id': 'bar-1', authorization: `Bearer ${oldToken}`, 'x-forwarded-proto': 'https' }
    });
    obsolete.on('error', () => {});
    assert.equal(await rejected(obsolete), 401);
    const ws = open('bar-1', tokenA);
    const ready = once(ws, 'message');
    await once(ws, 'open');
    assert.deepEqual(JSON.parse((await ready)[0].toString()), { version: 1, type: 'ready' });
    assert.deepEqual(hub.list().devices.map(item => [item.id, item.connected]), [['bar-1', true], ['bar-2', false]]);
    assert.doesNotMatch(JSON.stringify(hub.list()), /"0000"/);
    const closed = once(ws, 'close');
    ws.close();
    await closed;
    assert.equal(hub.list().devices[0].connected, false);
    assert.ok(hub.list().devices[0].lastSeen);
    await new Promise(resolve => setImmediate(resolve));
    const persisted = createDeviceHub({ configPath: config, audit }).list().devices[0];
    assert.equal(persisted.reference, hub.list().devices[0].reference);
    assert.equal(persisted.connectionCount, 1);
    assert.ok(persisted.lastConnectedAt);
    assert.ok(persisted.lastDisconnectedAt);
    assert.ok(persisted.lastSeen);
    assert.ok(auditEntries.some(entry => entry.outcome === 'authenticated'));
    assert.ok(auditEntries.some(entry => entry.outcome === 'denied'));
    assert.doesNotMatch(JSON.stringify(auditEntries), /"0000"|pass word|bar-1/);
});

test('reconnection replaces only the matching unit and unsupported messages are rejected', async () => {
    const first = open('bar-1', tokenA);
    const other = open('bar-2', tokenB);
    await Promise.all([once(first, 'open'), once(other, 'open')]);
    const firstClosed = once(first, 'close');
    const replacement = open('bar-1', tokenA);
    await once(replacement, 'open');
    await firstClosed;
    assert.deepEqual(hub.list().devices.map(item => item.connected), [true, true]);
    const closed = once(replacement, 'close');
    replacement.send('unsupported');
    assert.equal((await closed)[0], 1008);
    const otherClosed = once(other, 'close');
    other.close();
    await otherClosed;
});

test('legacy Spotify commands are rejected even with an old device configuration', async t => {
    const configWithControls = path.join(dir, 'music-devices.json');
    fs.writeFileSync(configWithControls, JSON.stringify({ devices: [
        { id: 'music', passwordHash: bcrypt.hashSync(tokenA, 10), spotifyActions: ['next'] }
    ] }), { mode: 0o600 });
    const musicHub = createDeviceHub({ configPath: configWithControls, audit });
    const musicServer = http.createServer();
    musicHub.attach(musicServer);
    musicServer.listen(0, '127.0.0.1');
    await once(musicServer, 'listening');
    t.after(() => new Promise(resolve => musicServer.close(resolve)));
    const ws = new WebSocket(`ws://127.0.0.1:${musicServer.address().port}/hardware/connect`, {
        headers: { 'x-device-id': 'music',
            authorization: `Basic ${Buffer.from(`music:${tokenA}`).toString('base64')}`, 'x-forwarded-proto': 'https' }
    });
    const ready = once(ws, 'message');
    await once(ws, 'open');
    await ready;
    const closed = once(ws, 'close');
    ws.send(JSON.stringify({ version: 1, type: 'spotify-control', action: 'next' }));
    assert.equal((await closed)[0], 1008);
});

test('a non-responsive device becomes disconnected', async () => {
    const ws = open('bar-1', tokenA, { autoPong: false });
    await once(ws, 'open');
    await once(ws, 'close');
    assert.equal(hub.list().devices[0].connected, false);
});

test('manager account changes persist, revoke connections and limit repeated failures', async () => {
    await hub.createAccount('unit-1', '1234');
    await assert.rejects(hub.createAccount('unit-1', 'other'), { code: 'exists' });
    await assert.rejects(hub.createAccount('invalid name', '1234'), { code: 'invalid' });
    await assert.rejects(hub.createAccount('another', '123'), { code: 'invalid' });
    const stored = fs.readFileSync(config, 'utf8');
    assert.doesNotMatch(stored, /"1234"|pass word/);
    assert.equal(fs.statSync(config).mode & 0o777, 0o600);
    const original = open('unit-1', '1234');
    await once(original, 'open');
    const closed = once(original, 'close');
    await hub.changePassword('unit-1', 'new password');
    await closed;
    for (let i = 0; i < 5; i++) assert.equal(await rejected(open('unit-1', '1234')), 401);
    assert.equal(await rejected(open('unit-1', 'new password')), 429);
    await hub.changePassword('unit-1', 'new password');
    const updated = open('unit-1', 'new password');
    await once(updated, 'open');
    const deleted = once(updated, 'close');
    await hub.deleteAccount('unit-1');
    await deleted;
    assert.equal(await rejected(open('unit-1', 'new password')), 401);
    await assert.rejects(hub.deleteAccount('unit-1'), { code: 'missing' });
    assert.ok(!createDeviceHub({ configPath: config, audit }).list().devices.some(device => device.id === 'unit-1'));
});

test('old device tokens are disabled until a manager assigns a password', async () => {
    const legacy = path.join(dir, 'legacy.json');
    fs.writeFileSync(legacy, JSON.stringify({ devices: [
        { id: 'legacy', token: oldToken, spotifyActions: ['next'] }
    ] }), { mode: 0o600 });
    const legacyHub = createDeviceHub({ configPath: legacy, audit });
    assert.equal(legacyHub.list().devices[0].needsPassword, true);
    const migrated = JSON.parse(fs.readFileSync(legacy, 'utf8')).devices[0];
    assert.equal(migrated.token, oldToken);
    assert.deepEqual(migrated.spotifyActions, ['next']);
    assert.ok(migrated.reference);
    assert.equal(fs.statSync(legacy).mode & 0o777, 0o600);
    const web = http.createServer();
    legacyHub.attach(web);
    web.listen(0, '127.0.0.1');
    await once(web, 'listening');
    const connect = password => {
        const ws = new WebSocket(`ws://127.0.0.1:${web.address().port}/hardware/connect`, {
            headers: { 'x-device-id': 'legacy',
                authorization: `Basic ${Buffer.from(`legacy:${password}`).toString('base64')}`,
                'x-forwarded-proto': 'https' }
        });
        ws.on('error', () => {});
        return ws;
    };
    try {
        assert.equal(await rejected(connect(oldToken)), 401);
        await legacyHub.changePassword('legacy', '0000');
        assert.equal(legacyHub.list().devices[0].needsPassword, false);
        assert.doesNotMatch(fs.readFileSync(legacy, 'utf8'), /"0000"|"token"/);
        assert.equal(createDeviceHub({ configPath: legacy, audit }).list().devices[0].needsPassword, false);
        const ws = connect('0000');
        await once(ws, 'open');
        const closed = once(ws, 'close');
        ws.close();
        await closed;
    } finally {
        await new Promise(resolve => web.close(resolve));
    }
});

test('renaming a connected account revokes its socket and keeps its password', async () => {
    await hub.createAccount('rename-1', '1234');
    const reference = hub.list().devices.find(device => device.id === 'rename-1').reference;
    const connected = open('rename-1', '1234');
    await once(connected, 'open');
    const closed = once(connected, 'close');
    await hub.updateAccount('rename-1', 'rename-2', '');
    await closed;
    assert.equal(await rejected(open('rename-1', '1234')), 401);
    const renamed = open('rename-2', '1234');
    await once(renamed, 'open');
    assert.equal(hub.list().devices.find(device => device.id === 'rename-2').reference, reference);
    assert.equal(hub.revealPassword('rename-2'), '1234');
    const closedAgain = once(renamed, 'close');
    await hub.deleteAccount('rename-2');
    await closedAgain;
});

test('timed output waits for matching acknowledgements and fails on disconnect', async () => {
    await hub.createAccount('output-1', '1234');
    const reference = hub.list().devices.find(device => device.id === 'output-1').reference;
    const ws = open('output-1', '1234');
    const ready = once(ws, 'message');
    await once(ws, 'open');
    await ready;
    const step = { pin: 18, activeLevel: 1, duration: 100, repeats: 2, pause: 100 };
    const message = once(ws, 'message');
    const running = hub.runOutput(reference, step);
    await assert.rejects(hub.runOutput(reference, step), /device-busy/);
    const command = (await message)[0].toString().split(':');
    assert.deepEqual([command[0], ...command.slice(2)], ['P1', '18', '1', '100', '2', '100']);
    ws.send(`A1:${command[1]}:started`);
    ws.send(`A1:${command[1]}:done`);
    await running;

    await assert.rejects(hub.runOutput(reference, { ...step, pin: 0 }), /invalid-output/);
    const nextMessage = once(ws, 'message');
    const interrupted = hub.runOutput(reference, step);
    const failure = assert.rejects(interrupted, /device-disconnected/);
    await nextMessage;
    const closed = once(ws, 'close');
    ws.close();
    await closed;
    await failure;
    await hub.deleteAccount('output-1');
});

test('connected firmware version is reported and cleared on disconnect', async () => {
    await hub.createAccount('version-1', '1234');
    const ws = open('version-1', '1234');
    const ready = once(ws, 'message');
    await once(ws, 'open');
    await ready;
    ws.send('V1:1.1.0:ESP32S3');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(hub.list().devices.find(device => device.id === 'version-1').firmware,
        { version: '1.1.0', board: 'ESP32S3', capabilities: ['stop'] });
    const reference = hub.list().devices.find(device => device.id === 'version-1').reference;
    await assert.rejects(hub.runOutput(reference, { type: 'analog-rgb', pin: 18, greenPin: 19, bluePin: 21,
        activeLevel: 1, color: '#ff8000', fade: 100, duration: 1000, repeats: 1, pause: 0 }), /device-unsupported/);
    const command = once(ws, 'message');
    const output = hub.runOutput(reference, { pin: 18, activeLevel: 1, duration: 1000, repeats: 1, pause: 0 });
    const outputFailed = assert.rejects(output, /device-stopped/);
    const outputId = (await command)[0].toString().split(':')[1];
    ws.send(`A1:${outputId}:started`);
    const stopMessage = once(ws, 'message');
    const stopped = hub.stopOutput(reference);
    const stopId = (await stopMessage)[0].toString().split(':')[1];
    ws.send(`A1:${stopId}:stopped`);
    await stopped;
    await outputFailed;
    const closed = once(ws, 'close');
    ws.close();
    await closed;
    assert.equal(hub.list().devices.find(device => device.id === 'version-1').firmware, null);
    await hub.deleteAccount('version-1');
});

test('capability-aware controller receives RGB and relay commands', async () => {
    await hub.createAccount('color-1', '1234');
    const reference = hub.list().devices.find(device => device.id === 'color-1').reference;
    const ws = open('color-1', '1234');
    const ready = once(ws, 'message');
    await once(ws, 'open');
    await ready;
    ws.send('V2:1.2.0:ESP32:15');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(hub.list().devices.find(device => device.id === 'color-1').firmware.capabilities,
        ['stop', 'analog-rgb', 'addressable-rgb', 'relay']);
    const cases = [
        [{ type: 'analog-rgb', pin: 18, greenPin: 19, bluePin: 21, activeLevel: 1, color: '#ff8000',
            fade: 100, duration: 1000, repeats: 1, pause: 0 }, ['R1', '18', '19', '21', '1', '255', '128', '0', '1000', '1', '0', '100']],
        [{ type: 'addressable-rgb', pin: 23, ledCount: 30, color: '#0000ff', fade: 0,
            duration: 1000, repeats: 2, pause: 200 }, ['N1', '23', '30', '0', '0', '255', '1000', '2', '200', '0']],
        [{ type: 'relay', pin: 32, activeLevel: 0, mode: 'on' }, ['L1', '32', '0', '1']],
        [{ type: 'relay', pin: 32, activeLevel: 0, mode: 'off' }, ['L1', '32', '0', '0']]
    ];
    for (const [step, expected] of cases) {
        const message = once(ws, 'message');
        const action = hub.runOutput(reference, step);
        const frame = (await message)[0].toString().split(':');
        assert.deepEqual([frame[0], ...frame.slice(2)], expected);
        ws.send(`A1:${frame[1]}:started`);
        ws.send(`A1:${frame[1]}:done`);
        await action;
    }
    await assert.rejects(hub.runOutput(reference, { ...cases[0][0], fade: 501 }), /invalid-output/);
    const closed = once(ws, 'close');
    ws.close();
    await closed;
    await hub.deleteAccount('color-1');
});

test('persistent RGB commands require firmware support and encode both strip types', async () => {
    await hub.createAccount('persistent-rgb', '1234');
    const reference = hub.list().devices.find(device => device.id === 'persistent-rgb').reference;
    const ws = open('persistent-rgb', '1234');
    const ready = once(ws, 'message');
    await once(ws, 'open');
    await ready;
    ws.send('V2:1.3.0:ESP32:31');
    await new Promise(resolve => setTimeout(resolve, 20));
    const analog = { type: 'analog-rgb', mode: 'set', pin: 18, greenPin: 19, bluePin: 21, activeLevel: 1, color: '#ff8000' };
    await assert.rejects(hub.runOutput(reference, analog), /device-unsupported/);
    const closed = once(ws, 'close');
    ws.close();
    await closed;
    const updated = open('persistent-rgb', '1234');
    const updatedReady = once(updated, 'message');
    await once(updated, 'open');
    await updatedReady;
    updated.send('V2:1.4.0:ESP32:63');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(hub.list().devices.find(device => device.id === 'persistent-rgb').firmware.capabilities.includes('persistent-rgb'));
    const cases = [
        [analog, ['C1', '18', '19', '21', '1', '255', '128', '0']],
        [{ type: 'addressable-rgb', mode: 'set', pin: 23, ledCount: 30, color: '#0000ff' },
            ['W1', '23', '30', '0', '0', '255']],
        [{ type: 'rgb-release', pin: 23 }, ['X1', '23']]
    ];
    for (const [step, expected] of cases) {
        const message = once(updated, 'message');
        const action = hub.runOutput(reference, step);
        const frame = (await message)[0].toString().split(':');
        assert.deepEqual([frame[0], ...frame.slice(2)], expected);
        updated.send(`A1:${frame[1]}:started`);
        updated.send(`A1:${frame[1]}:done`);
        await action;
    }
    const updatedClosed = once(updated, 'close');
    updated.close();
    await updatedClosed;
    await hub.deleteAccount('persistent-rgb');
});

test('parallel firmware independently acknowledges outputs and stops or disconnects all pending commands', async () => {
    await hub.createAccount('parallel-1', '1234');
    const reference = hub.list().devices.find(device => device.id === 'parallel-1').reference;
    const ws = open('parallel-1', '1234');
    const ready = once(ws, 'message');
    await once(ws, 'open');
    await ready;
    ws.send('V2:1.3.0:ESP32:31');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(hub.list().devices.find(device => device.id === 'parallel-1').firmware.capabilities.includes('parallel-outputs'));
    const step = { pin: 18, activeLevel: 1, duration: 1000, repeats: 1, pause: 0 };
    async function start(output) {
        const message = once(ws, 'message');
        const result = hub.runOutput(reference, output);
        const id = (await message)[0].toString().split(':')[1];
        return { result, id };
    }
    const first = await start(step);
    const second = await start({ ...step, pin: 19 });
    assert.notEqual(first.id, second.id);
    await assert.rejects(hub.runOutput(reference, step), /device-busy/);
    await assert.rejects(hub.runOutput(reference, { type: 'analog-rgb', pin: 21, greenPin: 19, bluePin: 22,
        activeLevel: 1, color: '#ffffff', fade: 0, duration: 1000, repeats: 1, pause: 0 }), /device-busy/);
    ws.send(`A1:${second.id}:started`);
    ws.send(`A1:${first.id}:started`);
    ws.send(`A1:${second.id}:done`);
    await second.result;
    ws.send(`A1:${first.id}:done`);
    await first.result;

    const third = await start(step);
    const fourth = await start({ ...step, pin: 19 });
    const thirdStopped = assert.rejects(third.result, /device-stopped/);
    const fourthStopped = assert.rejects(fourth.result, /device-stopped/);
    const message = once(ws, 'message');
    const stopped = hub.stopOutput(reference);
    await assert.rejects(hub.runOutput(reference, { ...step, pin: 21 }), /device-busy/);
    const stopId = (await message)[0].toString().split(':')[1];
    ws.send(`A1:${stopId}:stopped`);
    await Promise.all([stopped, thirdStopped, fourthStopped]);

    const fifth = await start(step);
    const sixth = await start({ ...step, pin: 19 });
    const failures = Promise.all([assert.rejects(fifth.result, /device-disconnected/),
        assert.rejects(sixth.result, /device-disconnected/)]);
    const closed = once(ws, 'close');
    ws.close();
    await closed;
    await failures;
    await hub.deleteAccount('parallel-1');
});

test('connection metadata write failures are reported and clear after a successful write', async () => {
    const directory = path.join(dir, 'metadata-store');
    const savedDirectory = path.join(dir, 'metadata-store-saved');
    const configPath = path.join(directory, 'devices.json');
    const isolatedHub = createDeviceHub({ configPath, allowMissing: true, audit });
    await isolatedHub.createAccount('unit', '1234');
    const web = http.createServer();
    isolatedHub.attach(web);
    web.listen(0, '127.0.0.1');
    await once(web, 'listening');
    fs.renameSync(directory, savedDirectory);
    fs.writeFileSync(directory, 'blocked');
    let restored = false;
    let ws;
    try {
        ws = new WebSocket(`ws://127.0.0.1:${web.address().port}/hardware/connect`, {
            headers: { 'x-device-id': 'unit',
                authorization: `Basic ${Buffer.from('unit:1234').toString('base64')}`,
                'x-forwarded-proto': 'https' }
        });
        await once(ws, 'open');
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(isolatedHub.list().persistenceError, true);
        fs.unlinkSync(directory);
        fs.renameSync(savedDirectory, directory);
        restored = true;
        const closed = once(ws, 'close');
        ws.close();
        await closed;
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(isolatedHub.list().persistenceError, false);
        assert.ok(createDeviceHub({ configPath, audit }).list().devices[0].lastDisconnectedAt);
    } finally {
        if (!restored) {
            fs.unlinkSync(directory);
            fs.renameSync(savedDirectory, directory);
        }
        if (ws && ws.readyState !== WebSocket.CLOSED) ws.terminate();
        await new Promise(resolve => web.close(resolve));
    }
});

test('device connection fails if its audit record cannot be written', async () => {
    const failingHub = createDeviceHub({ configPath: config, audit: {
        async recordAction() { throw new Error('test audit failure'); }
    } });
    const web = http.createServer();
    failingHub.attach(web);
    web.listen(0, '127.0.0.1');
    await once(web, 'listening');
    try {
        const ws = new WebSocket(`ws://127.0.0.1:${web.address().port}/hardware/connect`, {
            headers: { 'x-device-id': 'bar-1',
                authorization: `Basic ${Buffer.from(`bar-1:${tokenA}`).toString('base64')}`,
                'x-forwarded-proto': 'https' }
        });
        ws.on('error', () => {});
        assert.equal(await rejected(ws), 503);
        assert.equal(failingHub.list().devices[0].connected, false);
    } finally {
        await new Promise(resolve => web.close(resolve));
    }
});

test('account routes restrict and audit password reveal, updates and history', async () => {
    const accountFile = path.join(dir, 'managed.json');
    const routeAudit = createAuditLog(path.join(dir, 'account-audit.jsonl'));
    const routeHub = createDeviceHub({ configPath: accountFile, allowMissing: true, audit: routeAudit });
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.session = { userid: 'manager', userclass: Number(req.get('x-class')) };
        next();
    });

    app.use(routeAudit.middleware);
    app.use('/manage/hardware', require('../routes/router_manage_hardware').createRouter(routeHub));
    const web = app.listen(0, '127.0.0.1');
    routeHub.attach(web);
    await once(web, 'listening');
    const base = `http://127.0.0.1:${web.address().port}`;
    const endpoint = `${base}/manage/hardware/account-create`;
    const post = (origin, level) => fetch(endpoint, { method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'x-class': String(level) },
        body: JSON.stringify({ username: '1234', password: 'pass:1234' }) });
    try {
        assert.equal((await post(base, 75)).status, 403);
        assert.equal((await post('https://other.example', 50)).status, 403);
        assert.equal((await post(base, 50)).status, 204);
        assert.equal((await post(base, 50)).status, 409);
        const reveal = level => fetch(`${base}/manage/hardware/account-reveal`, {
            method: 'POST', headers: { origin: base, 'content-type': 'application/json', 'x-class': String(level) },
            body: JSON.stringify({ username: '1234' })
        });
        assert.equal((await reveal(75)).status, 403);
        assert.equal((await fetch(`${base}/manage/hardware/account-reveal`, {
            method: 'POST', headers: { origin: 'https://other.example', 'content-type': 'application/json', 'x-class': '50' },
            body: JSON.stringify({ username: '1234' })
        })).status, 403);
        const revealed = await reveal(50);
        assert.equal(revealed.headers.get('cache-control'), 'no-store');
        assert.equal((await revealed.json()).password, 'pass:1234');
        const reference = routeHub.list().devices[0].reference;
        const connect = password => {
            const ws = new WebSocket(`ws://127.0.0.1:${web.address().port}/hardware/connect`, {
                headers: { 'x-device-id': '1234',
                    authorization: `Basic ${Buffer.from(`1234:${password}`).toString('base64')}`,
                    'x-forwarded-proto': 'https' }
            });
            ws.on('error', () => {});
            return ws;
        };
        const connected = connect('pass:1234');
        await once(connected, 'open');
        const disconnected = once(connected, 'close');
        const change = await fetch(`${base}/manage/hardware/account-password`, {
            method: 'POST', headers: { origin: base, 'content-type': 'application/json', 'x-class': '50' },
            body: JSON.stringify({ username: '1234', password: '9999' })
        });
        assert.equal(change.status, 204);
        await disconnected;
        assert.equal(await rejected(connect('pass:1234')), 401);
        const reconnected = connect('9999');
        await once(reconnected, 'open');
        const history = await fetch(`${base}/manage/hardware/activity/${reference}`, { headers: { 'x-class': '50' } });
        assert.equal(history.status, 200);
        const outcomes = (await history.json()).events.map(event => event.outcome);
        assert.ok(outcomes.includes('authenticated'));
        assert.ok(outcomes.includes('denied'));
        assert.ok(outcomes.includes('connection_closed'));
        assert.equal((await fetch(`${base}/manage/hardware/activity/${reference}`, { headers: { 'x-class': '75' } })).status, 403);
        const removed = once(reconnected, 'close');
        const deletion = await fetch(`${base}/manage/hardware/account-delete`, {
            method: 'POST', headers: { origin: base, 'content-type': 'application/json', 'x-class': '50' },
            body: JSON.stringify({ username: '1234' })
        });
        assert.equal(deletion.status, 204);
        await removed;
        const response = await fetch(`${base}/manage/hardware/devices`);
        assert.doesNotMatch(await response.text(), /pass:1234|passwordHash/);
        assert.doesNotMatch(fs.readFileSync(accountFile, 'utf8'), /pass:1234/);
        const { entries } = await routeAudit.list();
        assert.equal(entries.filter(entry => entry.method === 'POST').length, 9);
        assert.ok(entries.some(entry => entry.action === '/manage/hardware/account-reveal' &&
            entry.status === 200 && entry.outcome === 'succeeded'));
        assert.doesNotMatch(JSON.stringify(entries), /pass:1234|"9999"|"subjectId":1234[,}]/);
    } finally {
        await new Promise(resolve => web.close(resolve));
    }
});

test('recoverable credentials and device references survive edits and reloads', async () => {
    const configPath = path.join(dir, 'recoverable.json');
    const hub = createDeviceHub({ configPath, allowMissing: true, audit });
    await hub.createAccount('unit-1', 'a longer password');

    const original = hub.list().devices[0];
    const stored = JSON.parse(fs.readFileSync(configPath, 'utf8')).devices[0];
    assert.ok(original.reference);
    assert.equal(original.canRevealPassword, true);
    assert.equal(hub.revealPassword('unit-1'), 'a longer password');
    assert.equal(fs.statSync(`${configPath}.key`).mode & 0o777, 0o600);
    assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);
    assert.ok(stored.passwordBox);
    assert.doesNotMatch(JSON.stringify(hub.list()), /a longer password|passwordBox|passwordHash/);
    assert.doesNotMatch(JSON.stringify(stored), /a longer password/);

    await hub.updateAccount('unit-1', 'unit-2', '');
    assert.equal(hub.list().devices[0].reference, original.reference);
    assert.equal(hub.revealPassword('unit-2'), 'a longer password');
    const reloaded = createDeviceHub({ configPath, audit });
    assert.equal(reloaded.list().devices[0].reference, original.reference);
    assert.equal(reloaded.revealPassword('unit-2'), 'a longer password');

    fs.renameSync(`${configPath}.key`, `${configPath}.key.saved`);
    try {
        assert.throws(() => reloaded.revealPassword('unit-2'), /key-unavailable/);
        await assert.rejects(reloaded.createAccount('another', '4321'), /key-unavailable/);
        assert.equal(fs.existsSync(`${configPath}.key`), false);
        assert.equal(JSON.parse(fs.readFileSync(configPath, 'utf8')).devices.length, 1);
    } finally {
        fs.renameSync(`${configPath}.key.saved`, `${configPath}.key`);
    }
    const key = fs.readFileSync(`${configPath}.key`);
    fs.writeFileSync(`${configPath}.key`, 'invalid');
    try {
        assert.throws(() => reloaded.revealPassword('unit-2'), /Invalid hardware password key/);
        await assert.rejects(reloaded.changePassword('unit-2', 'new password'), /Invalid hardware password key/);
    } finally {
        fs.writeFileSync(`${configPath}.key`, key);
    }
    assert.equal(reloaded.revealPassword('unit-2'), 'a longer password');
});

test('hash-only accounts require a reset for password reveal', async () => {
    const configPath = path.join(dir, 'hash-only.json');
    fs.writeFileSync(configPath, JSON.stringify({ devices: [
        { id: 'bar-1', passwordHash: bcrypt.hashSync(tokenA, 10) }
    ] }), { mode: 0o600 });
    const hub = createDeviceHub({ configPath, audit });
    assert.equal(hub.list().devices[0].canRevealPassword, false);
    assert.throws(() => hub.revealPassword('bar-1'), /unavailable/);
    await hub.changePassword('bar-1', '4321');
    assert.equal(hub.revealPassword('bar-1'), '4321');
});

test('connection history uses persisted references and paginates unrelated events', async () => {
    const configPath = path.join(dir, 'history.json');
    const historyAudit = createAuditLog(path.join(dir, 'history-audit.jsonl'));
    const first = createDeviceHub({ configPath, allowMissing: true, audit: historyAudit });
    await first.createAccount('unit-1', '1234');
    await first.createAccount('unit-2', '4321');
    const [unit, other] = first.list().devices;
    await historyAudit.recordAction({ action: '/hardware/connect', outcome: 'denied', subjectId: unit.reference });
    for (let i = 0; i < 55; i++) {
        await historyAudit.recordAction({ action: '/hardware/connect', outcome: 'authenticated', subjectId: other.reference });
    }
    await historyAudit.recordAction({ action: '/hardware/connect', outcome: 'connection_closed', subjectId: unit.reference });
    const reloaded = createDeviceHub({ configPath, audit: historyAudit });
    const newest = await reloaded.activity(unit.reference);
    assert.deepEqual(newest.events.map(event => event.outcome), ['connection_closed']);
    assert.ok(newest.nextBefore);
    const older = await reloaded.activity(unit.reference, newest.nextBefore);
    assert.deepEqual(older.events.map(event => event.outcome), ['denied']);
    assert.equal(older.nextBefore, null);
});

test('configuration rejects duplicate usernames and non-private files', () => {
    const invalid = path.join(dir, 'invalid.json');
    fs.writeFileSync(invalid, JSON.stringify({ devices: [
        { id: 'a', token: oldToken }, { id: 'a', token: oldToken }
    ] }), { mode: 0o600 });
    assert.throws(() => createDeviceHub({ configPath: invalid }), /duplicate/);
    fs.chmodSync(invalid, 0o644);
    assert.throws(() => createDeviceHub({ configPath: invalid }), /private/);
    fs.chmodSync(invalid, 0o600);
    fs.writeFileSync(invalid, `{"token":"${oldToken}" invalid}`);
    assert.throws(() => createDeviceHub({ configPath: invalid }), error =>
        error.message === 'Invalid hardware device configuration' && !error.message.includes(oldToken));
});

test('direct TLS requires a trusted server certificate', async t => {
    if (spawnSync('openssl', ['version'], { stdio: 'ignore' }).error) {
        return t.skip('openssl is unavailable');
    }
    const key = path.join(dir, 'test-key.pem');
    const cert = path.join(dir, 'test-cert.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost',
        '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
    const tlsHub = createDeviceHub({ configPath: config, audit });
    const tlsServer = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) });
    tlsHub.attach(tlsServer);
    tlsServer.listen(0, '127.0.0.1');
    await once(tlsServer, 'listening');
    const address = `wss://127.0.0.1:${tlsServer.address().port}/hardware/connect`;
    const headers = { 'x-device-id': 'bar-1', authorization: `Basic ${Buffer.from(`bar-1:${tokenA}`).toString('base64')}` };
    try {
        const untrusted = new WebSocket(address, { headers, servername: 'localhost' });
        const [error] = await once(untrusted, 'error');
        assert.match(error.message, /self-signed certificate/);
        const trusted = new WebSocket(address, {
            headers, servername: 'localhost', ca: fs.readFileSync(cert)
        });
        await once(trusted, 'open');
        assert.equal(tlsHub.list().devices[0].connected, true);
        const closed = once(trusted, 'close');
        trusted.close();
        await closed;
    } finally {
        await new Promise(resolve => tlsServer.close(resolve));
    }
});

test('hardware status is manager-only and not cached', async () => {
    const app = express();
    app.use((req, res, next) => {
        req.session = { userid: 'staff', userclass: Number(req.get('x-class')) };
        next();
    });
    app.use('/manage/hardware', require('../module/session/sessionClass')(50), require('../routes/router_manage_hardware'));
    const web = app.listen(0, '127.0.0.1');
    await once(web, 'listening');
    try {
        const endpoint = `http://127.0.0.1:${web.address().port}/manage/hardware/devices`;
        const denied = await fetch(endpoint, { headers: { 'x-class': '75' }, redirect: 'manual' });
        assert.equal(denied.status, 302);
        const allowed = await fetch(endpoint, { headers: { 'x-class': '50' } });
        assert.equal(allowed.status, 200);
        assert.equal(allowed.headers.get('cache-control'), 'no-store');
        assert.ok(Array.isArray((await allowed.json()).devices));
    } finally {
        await new Promise(resolve => web.close(resolve));
    }
});
