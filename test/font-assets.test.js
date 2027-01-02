const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');

test('personal font requests serve WOFF2 bytes without a kiosk session', async t => {
    const app = express();
    const root = path.join(__dirname, '..');
    const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
    const mount = source.split('\n').find(line => line.startsWith("app.use('/fonts',"));
    assert.ok(mount);
    vm.runInNewContext(mount, { app, express, __dirname: root,
        sessionClassMW: require('../module/session/sessionClass') });
    app.get('/login', (req, res) => res.type('html').send('<!DOCTYPE html><title>Login</title>'));
    const server = app.listen(0, '127.0.0.1');
    t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const file of ['suezone-hebrew.woff2', 'suezone-latin.woff2']) {
        const response = await fetch(`${base}/fonts/hebrew/${file}`, { redirect: 'manual' });
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type'), /font\/woff2/);
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.equal(bytes.subarray(0, 4).toString('ascii'), 'wOF2');
        assert.deepEqual(bytes, fs.readFileSync(path.join(root, 'public/fonts/hebrew', file)));
    }
    assert.equal((await fetch(`${base}/fonts/hebrew/missing-font.woff2`, { redirect: 'manual' })).status, 404);
});
