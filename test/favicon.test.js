const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const sessions = require('express-session');
const signature = require('cookie-signature');

const root = path.join(__dirname, '..');
let sessionReads = 0;
const sqlStorePath = require.resolve('express-mysql-session');
require.cache[sqlStorePath] = {
    id: sqlStorePath,
    filename: sqlStorePath,
    loaded: true,
    exports: () => class extends sessions.Store {
        get(id, callback) {
            sessionReads++;
            callback(new Error('session store unavailable'));
        }
    }
};
for (const [modulePath, exports] of [
    ['../module/database/db.js', { dbInitSchema: async () => {}, dbRunNextPersonalSchedule: async () => false }],
    ['../module/tools/portConfig', { getConfig: () => ({ mainPort: 0, agentPort: 3091 }) }]
]) {
    const filename = require.resolve(modulePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

process.env.APP_PORT = '0';
process.env.APP_MODE = 'production';
process.env.ACCESS_TOKEN_SECRET = 'favicon-test-secret';
process.env.SESSION_NAME = 'favicon-test-session';
let server;
const listen = express.application.listen;
express.application.listen = function (...args) {
    server = listen.apply(this, args);
    return server;
};
try {
    require('../app');
} finally {
    express.application.listen = listen;
}

test('all full pages reference the root favicon', () => {
    for (const page of ['login', 'index', 'manage', 'infotables', 'accountant', 'admin']) {
        const html = fs.readFileSync(path.join(root, 'views', `${page}.ejs`), 'utf8');
        assert.match(html, /<link\s+rel="icon"\s+type="image\/x-icon"\s+href="\/favicon\.ico"\s*>/);
    }
});

test('favicon is served without a session, even with an existing session cookie', async () => {
    if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
    try {
        const url = `http://127.0.0.1:${server.address().port}/favicon.ico`;
        const cookie = `${process.env.SESSION_NAME}=${encodeURIComponent('s:' + signature.sign('session-id', process.env.ACCESS_TOKEN_SECRET))}`;
        for (const headers of [{}, { cookie }]) {
            const response = await fetch(url, { headers, redirect: 'manual' });
            assert.equal(response.status, 200);
            assert.match(response.headers.get('content-type'), /^image\/x-icon/);
            assert.deepEqual(Buffer.from(await response.arrayBuffer()), fs.readFileSync(path.join(root, 'public/favicon.ico')));
        }
        const head = await fetch(url, { method: 'HEAD', headers: { cookie } });
        assert.equal(head.status, 200);
        assert.equal(sessionReads, 0);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
});
