const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const dbPath = require.resolve('../module/database/db');
let failUsage = false;
let failDatabase = false;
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
        }
    }
};

const app = express();
app.use((req, res, next) => {
    req.session = { userclass: Number(req.get('x-class')) };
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
    const response = await fetch(`${base}/usage`, { headers: { 'x-class': '50' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual((await response.json()).statistics, { clients: 3, ordersToday: 2, balance: 12 });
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
