const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { createRgbStrips } = require('../module/hardware/rgbStrips');
const { createRouter } = require('../routes/router_manage_hardware');

test('RGB configuration is private, validates wiring and survives reload', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rgb-config-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'strips.json');
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }) };
    const configs = createRgbStrips({ file, hardware });
    const input = { name: 'Bar', deviceRef: 7, type: 'analog-rgb', pin: 18, greenPin: 19, bluePin: 21,
        activeLevel: 1, defaultColor: '#0000FF' };
    const saved = configs.upsert(input);
    assert.equal(saved.defaultColor, '#0000ff');
    assert.equal(fs.statSync(file).mode & 0o077, 0);
    assert.deepEqual(createRgbStrips({ file, hardware }).get(saved.id), saved);
    assert.throws(() => configs.upsert({ ...input, type: 'addressable-rgb', pin: 19, ledCount: 30 }), /strip-conflict/);
    assert.throws(() => configs.upsert({ ...input, deviceRef: 9 }), /missing-device/);
    assert.throws(() => configs.upsert({ ...input, bluePin: 18 }), /invalid-strip/);
    fs.chmodSync(file, 0o644);
    assert.throws(() => createRgbStrips({ file, hardware }), /private/);
});

test('RGB configuration routes require a manager and same-origin mutation', async t => {
    const hardware = { list: () => ({ devices: [] }) };
    const configs = { list: () => [] };
    const changes = [];
    const lighting = { status: () => ({ error: null }), configure: async change => {
        changes.push(change);
        return { result: { id: 8 }, error: null };
    } };
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.session = { userid: 'manager', userclass: Number(req.get('x-class') || 50) };
        next();
    });
    app.use('/hardware', createRouter(hardware, configs, lighting));
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(`${origin}/hardware/rgb-strips`, { headers: { 'x-class': '100' } })).status, 403);
    const post = source => fetch(`${origin}/hardware/rgb-strips-save`, { method: 'POST',
        headers: { 'content-type': 'application/json', origin: source }, body: JSON.stringify({ strip: {} }) });
    assert.equal((await post('http://example.test')).status, 403);
    assert.equal((await post(origin)).status, 200);
    assert.equal(changes.length, 1);
});
