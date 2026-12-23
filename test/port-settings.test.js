const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const express = require('express');
const { createPortConfig } = require('../module/tools/portConfig');

test('port settings preserve environment defaults, validate and persist', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-ports-'));
    const file = path.join(dir, 'ports.json');
    try {
        const store = createPortConfig(file, { APP_PORT: '3090', APP_AGENT_PORT: '3091' });
        assert.deepEqual(store.getConfig(), { mainPort: 3090, agentPort: 3091 });
        assert.throws(() => store.setConfig({ mainPort: 3090, agentPort: 3090 }), /distinct/);
        assert.throws(() => store.setConfig({ mainPort: 0, agentPort: 3091 }), /distinct/);
        assert.throws(() => createPortConfig(file, { APP_PORT: '3090bad' }).getConfig(), /APP_PORT/);
        store.setConfig({ mainPort: 4000, agentPort: 4001 });
        assert.deepEqual(createPortConfig(file, {}).getConfig(), { mainPort: 4000, agentPort: 4001 });
        await fs.writeFile(file, '{invalid');
        assert.throws(() => store.getConfig(), SyntaxError);
    } finally {
        await fs.rm(file, { force: true });
        await fs.rmdir(dir);
    }
});

test('admin port changes require authorization, validate and are audited', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-port-admin-'));
    const configDir = path.join(dir, 'config');
    await fs.mkdir(configDir);
    const file = path.join(configDir, 'ports.json');
    const store = createPortConfig(file, { APP_PORT: '3090' });
    const audit = require('../module/tools/auditLog').createAuditLog(path.join(dir, 'audit.jsonl'));
    for (const [modulePath, exports] of [
        ['../module/tools/portConfig', store],
        ['../module/database/db', {}],
        ['../routes/router_client_events', {}]
    ]) {
        const filename = require.resolve(modulePath);
        require.cache[filename] = { id: filename, filename, loaded: true, exports };
    }
    const app = express();
    app.locals.portRole = 'main';
    app.locals.configuredPort = 3090;
    app.use(express.json());
    app.use((req, res, next) => {
        req.session = { userid: 'tester', userclass: Number(req.get('x-class') || 0) };
        next();
    });
    app.use(audit.middleware);
    app.use('/secretadminpanel', require('../module/session/sessionClass')(0), require('../routes/router_admin'));
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (body, headers = {}) => fetch(base + '/secretadminpanel/port-settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
        body: JSON.stringify(body), redirect: 'manual'
    });
    try {
        const settings = await fetch(base + '/secretadminpanel/port-settings');
        assert.match(settings.headers.get('cache-control'), /no-store/);
        assert.deepEqual(await settings.json(), {
            ok: true, mainPort: 3090, agentPort: 3091, activeRole: 'main', activePort: 3090
        });
        assert.equal((await post({ mainPort: 4000, agentPort: 4001 }, { 'x-class': '50' })).status, 302);
        assert.equal((await post({ mainPort: 4000, agentPort: 4001 }, { Origin: 'https://other.invalid' })).status, 403);
        for (const body of [
            { mainPort: 4000, agentPort: 4000 }, { mainPort: 0, agentPort: 1 },
            { mainPort: 1, agentPort: 65536 }, { mainPort: '4000', agentPort: 4001 }
        ]) assert.equal((await post(body)).status, 400);
        assert.equal((await post({ mainPort: 4000, agentPort: 4001 })).status, 200);
        assert.deepEqual(store.getConfig(), { mainPort: 4000, agentPort: 4001 });
        await fs.unlink(file);
        await fs.rmdir(configDir);
        assert.equal((await post({ mainPort: 4000, agentPort: 4001 })).status, 500);
        const entries = (await audit.list()).entries;
        assert.ok(entries.some(entry => entry.action === '/secretadminpanel/port-settings' &&
            entry.method === 'POST' && entry.status === 200));
        assert.ok(entries.every(entry => !Object.hasOwn(entry, 'body')));
    } finally {
        await new Promise(resolve => server.close(resolve));
        await fs.rm(path.join(dir, 'audit.jsonl'), { force: true });
        await fs.rm(file, { force: true });
        await fs.rmdir(configDir).catch(error => { if (error.code !== 'ENOENT') throw error; });
        await fs.rmdir(dir);
    }
});

test('agent startup selects its port and binds only to localhost', async () => {
    const script = `
        const sessions = require('express-session');
        const express = require('express');
        const mocks = [
            ['express-mysql-session', () => class extends sessions.MemoryStore {}],
            ['./module/database/db.js', { dbInitSchema: async () => {} }],
            ['./module/tools/personalAutomationScheduler', { start() {} }],
            ['./module/tools/portConfig', { getConfig: () => ({ mainPort: 3090, agentPort: 0 }) }]
        ];
        for (const [name, value] of mocks) {
            const filename = require.resolve(name);
            require.cache[filename] = { id: filename, filename, loaded: true, exports: value };
        }
        const listen = express.application.listen;
        express.application.listen = function (...args) {
            const server = listen.apply(this, args);
            server.once('listening', async () => {
                const address = server.address();
                const response = await fetch('http://127.0.0.1:' + address.port + '/favicon.ico');
                console.log('TEST_RESULT ' + JSON.stringify({ address: address.address, status: response.status }));
                server.close(() => process.exit(0));
            });
            return server;
        };
        process.env.APP_PORT_ROLE = 'agent';
        process.env.ACCESS_TOKEN_SECRET = 'test-secret';
        require('./app');
    `;
    const child = spawn(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..') });
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { output += data; });
    const code = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
    });
    assert.equal(code, 0, output);
    assert.match(output, /\(agent\)/);
    assert.match(output, /TEST_RESULT {"address":"127\.0\.0\.1","status":200}/);
});

test('an occupied agent port fails before starting database initialization', async () => {
    const occupied = require('node:net').createServer();
    await new Promise(resolve => occupied.listen(0, '127.0.0.1', resolve));
    const port = occupied.address().port;
    const script = `
        const sessions = require('express-session');
        const mocks = [
            ['express-mysql-session', () => class extends sessions.MemoryStore {}],
            ['./module/database/db.js', { dbInitSchema: async () => console.log('DB_INITIALIZED') }],
            ['./module/tools/personalAutomationScheduler', { start() {} }],
            ['./module/tools/portConfig', { getConfig: () => ({ mainPort: 3090, agentPort: ${port} }) }]
        ];
        for (const [name, value] of mocks) {
            const filename = require.resolve(name);
            require.cache[filename] = { id: filename, filename, loaded: true, exports: value };
        }
        process.env.APP_PORT_ROLE = 'agent';
        process.env.ACCESS_TOKEN_SECRET = 'test-secret';
        require('./app');
    `;
    try {
        const child = spawn(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..') });
        let output = '';
        child.stdout.on('data', data => { output += data; });
        child.stderr.on('data', data => { output += data; });
        const code = await new Promise((resolve, reject) => {
            child.once('error', reject);
            child.once('close', resolve);
        });
        assert.equal(code, 1);
        assert.match(output, /already in use/);
        assert.doesNotMatch(output, /DB_INITIALIZED/);
    } finally {
        await new Promise(resolve => occupied.close(resolve));
    }
});
