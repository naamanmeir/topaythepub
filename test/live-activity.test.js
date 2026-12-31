const test = require('node:test');
const assert = require('node:assert/strict');
const { once, EventEmitter } = require('node:events');
const express = require('express');
const realIp = require('../module/middleware/realIp');

test('X-Real-IP sets the client address only when sent by the local proxy', () => {
    const forwarded = (remoteAddress, address) => {
        const req = { socket: { remoteAddress }, headers: { 'x-forwarded-for': 'client-value' } };
        if (address) req.headers['x-real-ip'] = address;
        realIp(req, {}, () => {});
        return req.headers['x-forwarded-for'];
    };
    assert.equal(forwarded('127.0.0.1', '203.0.113.7'), '203.0.113.7');
    assert.equal(forwarded('::ffff:127.0.0.1', '2001:db8::1'), '2001:db8::1');
    assert.equal(forwarded('198.51.100.2', '203.0.113.7'), 'client-value');
    assert.equal(forwarded('127.0.0.1', 'not-an-ip'), 'client-value');
    assert.equal(forwarded('127.0.0.1'), 'client-value');
});

const dbPath = require.resolve('../module/database/db');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true, exports: {
        dbGetClientDetailsById: async () => [{ name: 'Alice' }],
        dbGetProductDetailsById: async () => [{ itemname: 'Beer' }],
        getStaffSessionState: async () => null
    }
};
const liveActivity = require('../module/tools/liveActivity');

function request(activity, { url, method = 'POST', session, sessionID = 's1', body }) {
    const res = Object.assign(new EventEmitter(), { statusCode: 200 });
    activity.middleware({ originalUrl: url, method, session, sessionID, body, ip: '10.0.0.5',
        get: name => name === 'user-agent' ? 'Android Chrome' : undefined }, res, () => {});
    res.emit('finish');
}

test('tracks what each session does, without background reads or private input', () => {
    let time = 1000;
    let changes = 0;
    const activity = liveActivity.createLiveActivity(() => time);
    activity.onChange(() => changes++);
    const session = { userid: 'public', userclass: 100, qrVisitId: 7 };

    request(activity, { url: '/client/placeOrder/', session, body: { id: 3, order: { 2: 4 }, note: 'private' } });
    request(activity, { url: '/client/searchName?q=private', session, body: { name: 'private' } });
    const before = changes;
    request(activity, { url: '/app/header', method: 'GET', session });
    request(activity, { url: '/manage/status/current', method: 'GET', session });
    request(activity, { url: '/client/placeOrder', session: {}, sessionID: 'anonymous' });
    assert.equal(changes, before);

    const [row, ...others] = activity.snapshot([]);
    assert.equal(others.length, 0);
    assert.deepEqual(row.actions.map(action => action.path), ['/client/searchName', '/client/placeOrder']);
    assert.deepEqual(row.actions[1].items, [{ id: 2, quantity: 4 }]);
    assert.equal(row.requests, 3);
    assert.equal(row.ip, '10.0.0.5');
    assert.equal(row.device, 'Android · Chrome');
    assert.equal(row.connected, false);
    assert.doesNotMatch(JSON.stringify(row), /private/);

    time += 3 * 60 * 1000;
    assert.deepEqual(activity.snapshot([]), []);
    const connected = activity.snapshot([{ sessionId: 's1', page: '/app', shop: true, connectedAt: 'now' }]);
    assert.equal(connected[0].connected, true);
    assert.equal(connected[0].user, 'public');

    request(activity, { url: '/logout', method: 'GET', session });
    assert.deepEqual(activity.snapshot([]), []);
});

test('the live stream pushes new activity to managers with names and no session IDs', async t => {
    const app = express();
    app.use((req, res, next) => {
        req.session = {};
        next();
    });
    app.use('/manage/status', require('../routes/router_manage_status'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const abort = new AbortController();
    t.after(() => {
        abort.abort();
        server.close();
    });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/manage/status/live`,
        { signal: abort.signal });
    const reader = response.body.getReader();
    let buffer = '';
    async function next() {
        for (;;) {
            const match = /data: (.*)\n\n/.exec(buffer);
            if (match) {
                buffer = buffer.slice(match.index + match[0].length);
                return JSON.parse(match[1]);
            }
            const { value, done } = await reader.read();
            assert.ok(!done);
            buffer += Buffer.from(value).toString();
        }
    }
    assert.deepEqual((await next()).clients, []);
    request(liveActivity, { url: '/client/placeOrder', sessionID: 'secret-session',
        session: { userid: 'shop', userclass: 100 }, body: { id: 3, order: { 2: 4 } } });
    const { clients } = await next();
    assert.equal(clients[0].user, 'shop');
    assert.equal(clients[0].actions[0].customer, 'Alice');
    assert.deepEqual(clients[0].actions[0].items, ['Beer × 4']);
    assert.doesNotMatch(JSON.stringify(clients), /secret-session/);
});
