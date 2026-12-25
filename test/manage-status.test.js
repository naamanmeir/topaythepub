const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const dbPath = require.resolve('../module/database/db');
let failUsage = false;
let failDatabase = false;
let activeSessions = [];
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        dbGetUsageStatistics: async () => {
            if (failUsage) throw new Error('test failure');
            return { clients: 3, ordersToday: 2, balance: 12 };
        },
        dbGetServerVersion: async () => {
            if (failDatabase) throw new Error('test failure');
            return 'test-db';
        },
        dbGetActiveSessions: async () => activeSessions,
        getStaffSessionState: async () => ({ user: 'manager', class: 50, session_version: 0 })
    }
};

const app = express();
const storedSessions = new Map();
app.locals.sessionStore = {
    get: (id, callback) => callback(null, storedSessions.get(id) || null)
};
app.use((req, res, next) => {
    req.session = { userid: 'manager', userclass: Number(req.get('x-class')) };
    next();
});
app.use('/manage/status', require('../module/session/sessionClass')(50), require('../routes/router_manage_status'));
let server;
let base;

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}/manage/status`;
});
test.after(() => server.close());

test('management access is required and usage is not cached', async () => {
    const denied = await fetch(`${base}/usage`, { headers: { 'x-class': '75' }, redirect: 'manual' });
    assert.equal(denied.status, 302);
    const deniedMessage = await fetch(`${base}/message`, {
        method: 'POST',
        headers: { 'x-class': '75', origin: new URL(base).origin, 'content-type': 'application/json' },
        body: JSON.stringify({ audience: 'loggedIn', message: 'test' }),
        redirect: 'manual'
    });
    assert.equal(deniedMessage.status, 302);
    const response = await fetch(`${base}/usage`, { headers: { 'x-class': '50' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual((await response.json()).statistics, { clients: 3, ordersToday: 2, balance: 12 });
});

test('audit log is restricted to managers and validates pagination', async () => {
    const denied = await fetch(`${base}/audit`, { headers: { 'x-class': '75' }, redirect: 'manual' });
    assert.equal(denied.status, 302);
    const invalid = await fetch(`${base}/audit?before=-1`, { headers: { 'x-class': '50' } });
    assert.equal(invalid.status, 400);
    const response = await fetch(`${base}/audit`, { headers: { 'x-class': '50' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.ok(Array.isArray((await response.json()).entries));
});

test('usage failures are reported without exposing database errors', async () => {
    failUsage = true;
    const response = await fetch(`${base}/usage`, { headers: { 'x-class': '50' } });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Unable to load usage statistics' });
    failUsage = false;
});

test('system snapshot reports database availability without hiding a failure', async () => {
    const headers = { 'x-class': '50' };
    let response = await fetch(`${base}/system`, { headers });
    let body = await response.json();
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(body.database.available, true);
    assert.equal(body.database.version, 'test-db');
    assert.ok(body.database.latencyMs >= 0);
    assert.ok(body.app.node && body.system.totalMemory > 0 && body.process.rss > 0);
    assert.equal('env' in body, false);
    failDatabase = true;
    response = await fetch(`${base}/system`, { headers });
    body = await response.json();
    assert.deepEqual(body.database, { available: false });
    assert.ok(body.system.totalMemory > 0);
    failDatabase = false;
});

test('current activity lists only live staff sessions', async () => {
    activeSessions = [
        { session: 'live', sessionId: 7, time: '2026-12-09', userName: 'manager', userClass: 50 },
        { session: 'expired', sessionId: 8, time: '2026-12-09', userName: 'former', userClass: 50 }
    ];
    storedSessions.set('live', { userid: 'manager', userclass: 50, sessionid: 7, staffUserId: 1, staffSessionVersion: 0 });
    storedSessions.delete('expired');

    const response = await fetch(`${base}/current`, { headers: { 'x-class': '50' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = await response.json();
    assert.deepEqual(data.staff, [{ username: 'manager', userClass: 50, loggedInAt: '2026-12-09' }]);
    assert.deepEqual(data.customers, []);
    assert.deepEqual(data.apps, []);
});
