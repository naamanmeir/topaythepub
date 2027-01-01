const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const express = require('express');

process.env.APP_PORT_ROLE = 'agent';
require('../module/tools/systemTime').getTimeZone = () => 'Asia/Jerusalem';
const { createInteractions } = require('../module/hardware/interactions');
const { createAuditLog } = require('../module/tools/auditLog');
const { createRouter } = require('../routes/router_manage_interactions');

function rule() {
    return { name: 'Light', enabled: true, trigger: 'order', deviceRef: 7, filters: { customerId: 3, productId: 5 }, steps: [
        { type: 'digital-output', pin: 18, activeLevel: 1, duration: 3000, repeats: 4, pause: 1000 },
        { type: 'digital-output', pin: 19, activeLevel: 0, duration: 100, repeats: 1, pause: 0 }
    ] };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('configured RGB customer action uses customer color and rejects stale strip wiring', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rgb-interaction-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let strip = { id: 8, deviceRef: 7, name: 'bar', type: 'addressable-rgb', pin: 18, ledCount: 12, defaultColor: '#0000ff' };
    const calls = [];
    let finish;
    const hardware = {
        list: () => ({ devices: [{ reference: 7, firmware: { capabilities: ['parallel-outputs'] } }] }),
        runOutput: async (id, output) => {
            calls.push({ id, output: { ...output } });
            if (output.type === 'digital-output') await new Promise(resolve => { finish = resolve; });
        }
    };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        strips: { get: id => id === 8 && strip ? { ...strip } : null },
        database: { dbCustomerRgbColor: async id => id === 3 ? '#ff0000' : null },
        audit: { recordAction: async () => {} } });
    const rgb = { name: 'Customer color', enabled: true, trigger: 'order',
        filters: { customerId: null, productId: null }, groups: [[{ kind: 'customer-rgb', stripId: 8 }]] };
    const saved = engine.upsert(rgb);
    await engine.triggerOrder({ orderId: 1, customerId: 3, productIds: [] });
    await tick();
    assert.equal(calls[0].output.color, '#ff0000');
    await engine.triggerOrder({ orderId: 2, customerId: 4, productIds: [] });
    await tick();
    assert.equal(calls[1].output.color, '#0000ff');
    const blocker = engine.upsert({ ...rule(), enabled: false, filters: { customerId: null, productId: null }, steps: [rule().steps[0]] });
    await engine.testRule(blocker.id);
    await tick();
    await engine.triggerOrder({ orderId: 3, customerId: 3, productIds: [] });
    strip = { ...strip, pin: 19 };
    finish();
    await tick();
    await tick();
    assert.equal(calls.filter(item => item.output.mode === 'set').length, 2);
    assert.equal(engine.list().rules.find(item => item.id === saved.id).status.error, 'missing-strip');
    assert.throws(() => engine.upsert({ ...rgb, trigger: 'manager_board', triggerConfig: {} }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...rgb, groups: [[{ kind: 'customer-rgb', stripId: 8 },
        { kind: 'device', deviceRef: 7, output: rule().steps[0] }]] }), /invalid-rule/);
});

test('new interaction triggers match their event, filters and thresholds', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const actions = [];
    const auditEntries = [];
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }), runOutput: async () => { actions.push('run'); } };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async entry => auditEntries.push(entry) } });
    const base = { ...rule(), steps: [rule().steps[0]], filters: { customerId: null, productId: null } };
    for (const [type, event] of [
        ['kiosk_login', { customerId: 3 }], ['kiosk_logout', { customerId: 3 }],
        ['first_registration', { customerId: 3 }], ['manager_personal', { customerId: 3 }],
        ['manager_board', {}], ['manager_broadcast', {}]
    ]) {
        const saved = engine.upsert({ ...base, trigger: type });
        const before = actions.length;
        await engine.triggerEvent(type, event);
        await tick();
        assert.equal(actions.length, before + 1, type);
        engine.remove(saved.id);
    }
    const threshold = engine.upsert({ ...base, trigger: 'order_total', filters: { customerId: 3, productId: 5 },
        triggerConfig: { threshold: 20 } });
    await engine.triggerOrder({ orderId: 1, customerId: 3, productIds: [5], total: 19, orderCount: 2 });
    await tick();
    const before = actions.length;
    await engine.triggerOrder({ orderId: 2, customerId: 3, productIds: [5], total: 20, orderCount: 2 });
    await tick();
    assert.equal(actions.length, before + 1);
    engine.remove(threshold.id);
    const milestone = engine.upsert({ ...base, trigger: 'order_count', triggerConfig: { threshold: 3 } });
    await engine.triggerOrder({ orderId: 3, customerId: 3, productIds: [5], total: 20, orderCount: 2 });
    await engine.triggerOrder({ orderId: 4, customerId: 3, productIds: [5], total: 20, orderCount: 3 });
    await tick();
    assert.equal(actions.length, before + 2);
    engine.remove(milestone.id);
    const ordinary = engine.upsert({ ...base, trigger: 'order' });
    const whatsappMilestone = engine.upsert({ ...base, trigger: 'order_count', triggerConfig: { threshold: 3 } });
    await engine.triggerOrder({ orderId: 5, customerId: 3, productIds: [5], total: 20, orderCount: 3, source: 'whatsapp' });
    await tick();
    assert.equal(actions.length, before + 3);
    engine.remove(ordinary.id);
    engine.remove(whatsappMilestone.id);
    engine.upsert({ ...base, trigger: 'low_stock', filters: { customerId: null, productId: 5 },
        triggerConfig: { threshold: 2 } });
    await engine.triggerEvent('low_stock', { productId: 6, stock: 1 });
    await engine.triggerEvent('low_stock', { productId: 5, stock: 3 });
    await engine.triggerEvent('low_stock', { productId: 5, stock: 2 });
    await engine.triggerEvent('low_stock', { productId: 5, stock: 1 });
    await tick();
    assert.equal(actions.length, before + 5);
    assert.ok(auditEntries.some(entry => entry.action === '/jobs/interaction-finish' && entry.outcome === 'succeeded'));
    assert.throws(() => engine.upsert({ ...base, trigger: 'low_stock', triggerConfig: { threshold: -1 } }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...base, trigger: 'schedule', triggerConfig: { time: '99:00', days: [0] } }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...base, trigger: 'manager_board', groups: [[{
        kind: 'spotify', control: { action: 'customer-preference' }
    }]] }), /invalid-rule/);
});

test('scheduled interactions run at the configured Israel time and skip missed occurrences', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let time = Date.parse('2026-12-28T07:59:50Z');
    let runs = 0;
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }), runOutput: async () => { runs++; } };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware, now: () => time,
        audit: { recordAction: async () => {} } });
    engine.upsert({ ...rule(), trigger: 'schedule', filters: { customerId: null, productId: null },
        triggerConfig: { time: '10:00', days: [1] }, steps: [rule().steps[0]] });
    await engine.runSchedules();
    time += 10000;
    await engine.runSchedules();
    await tick();
    assert.equal(runs, 1);
    await engine.runSchedules();
    assert.equal(runs, 1);
    time += 7 * 86400000 + 61000;
    await engine.runSchedules();
    await tick();
    assert.equal(runs, 1);
});

test('scheduled interactions run only once when Israel time repeats at daylight saving end', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let time = Date.parse('2026-10-24T22:29:50Z');
    let runs = 0;
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), now: () => time,
        hardware: { list: () => ({ devices: [{ reference: 7 }] }), runOutput: async () => { runs++; } },
        audit: { recordAction: async () => {} } });
    engine.upsert({ ...rule(), trigger: 'schedule', filters: { customerId: null, productId: null },
        triggerConfig: { time: '01:30', days: [0] }, steps: [rule().steps[0]] });
    await engine.runSchedules();
    time += 10000;
    await engine.runSchedules();
    await tick();
    assert.equal(runs, 1);
    time += 3600000;
    await engine.runSchedules();
    await tick();
    assert.equal(runs, 1);
});

test('customer events queue the selected customer playlist without an order', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const calls = [];
    const engine = createInteractions({ file: path.join(dir, 'rules.json'),
        hardware: { list: () => ({ devices: [] }) },
        database: { dbSpotifyQueueCustomer: async (...args) => { calls.push(args); return true; } },
        audit: { recordAction: async () => {} } });
    engine.upsert({ ...rule(), trigger: 'kiosk_login', filters: { customerId: 3, productId: null },
        groups: [[{ kind: 'spotify', control: { action: 'customer-preference' } }]] });
    await engine.triggerEvent('kiosk_login', { customerId: 3 });
    await tick();
    assert.deepEqual(calls, [[3, 'customer']]);
});

test('message triggers match exact text, recipient and broadcast audience', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let runs = 0;
    const engine = createInteractions({ file: path.join(dir, 'rules.json'),
        hardware: { list: () => ({ devices: [{ reference: 7 }] }), runOutput: async () => { runs++; } },
        audit: { recordAction: async () => {} } });
    const base = { ...rule(), steps: [rule().steps[0]], filters: { customerId: null, productId: null } };
    const board = engine.upsert({ ...base, trigger: 'manager_board', triggerConfig: { text: 'Hello' } });
    await engine.triggerEvent('manager_board', { text: 'hello' });
    await engine.triggerEvent('manager_board', { text: 'Hello!' });
    await engine.triggerEvent('manager_board', { text: 'Hello' });
    await tick();
    assert.equal(runs, 1);
    engine.remove(board.id);
    const personal = engine.upsert({ ...base, trigger: 'manager_personal', filters: { customerId: 3, productId: null },
        triggerConfig: { text: 'Welcome' } });
    await engine.triggerEvent('manager_personal', { customerId: 4, text: 'Welcome' });
    await engine.triggerEvent('manager_personal', { customerId: 3, text: 'Welcome' });
    await tick();
    assert.equal(runs, 2);
    engine.remove(personal.id);
    engine.upsert({ ...base, trigger: 'manager_broadcast', triggerConfig: { text: '', audience: 'selected' } });
    await engine.triggerEvent('manager_broadcast', { text: 'Hi', audience: 'loggedIn' });
    await engine.triggerEvent('manager_broadcast', { text: 'Hi', audience: 'selected' });
    await tick();
    assert.equal(runs, 3);
    assert.throws(() => engine.upsert({ ...base, trigger: 'manager_broadcast',
        triggerConfig: { text: 'Hi', audience: 'invalid' } }), /invalid-rule/);
});

test('message actions send independently and audit outcomes without message text', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const messages = [];
    const audits = [];
    let fail = false;
    let auditFail = false;
    const engine = createInteractions({ file: path.join(dir, 'rules.json'),
        hardware: { list: () => ({ devices: [] }) },
        sendMessage: async action => { if (fail) throw new Error('delivery failed'); messages.push(action); },
        audit: { recordAction: async entry => {
            if (auditFail && entry.action === '/jobs/interaction-message') throw new Error('audit unavailable');
            audits.push(entry);
        } } });
    const saved = engine.upsert({ ...rule(), trigger: 'manager_board',
        filters: { customerId: null, productId: null }, groups: [[
            { kind: 'message', destination: 'board', text: 'Private board text' },
            { kind: 'message', destination: 'broadcast', text: 'Private display text' },
            { kind: 'message', destination: 'ticker', text: 'Private ticker text' }
        ]] });
    await engine.triggerEvent('manager_board', { text: 'Manual message' });
    await tick();
    assert.deepEqual(messages.map(item => item.destination).sort(), ['board', 'broadcast', 'ticker']);
    assert.equal(audits.filter(entry => entry.action === '/jobs/interaction-message' && entry.outcome === 'succeeded').length, 3);
    assert.doesNotMatch(JSON.stringify(audits), /Private|Manual message/);
    fail = true;
    await engine.testRule(saved.id);
    await tick();
    assert.equal(engine.list().rules[0].status.error, 'message-delivery-failed');
    assert.ok(audits.some(entry => entry.action === '/jobs/interaction-message' && entry.outcome === 'failed'));
    fail = false;
    auditFail = true;
    await engine.testRule(saved.id);
    await tick();
    assert.equal(engine.list().rules[0].status.error, 'audit-failed');
    assert.throws(() => engine.upsert({ ...rule(), groups: [[{ kind: 'message', destination: 'board', text: 'x'.repeat(401) }]] }), /invalid-rule/);
});

test('rules persist and matching order sequences queue per device in step order', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'rules.json');
    const actions = [];
    const releases = [];
    const hardware = {
        list: () => ({ devices: [{ reference: 7 }] }),
        runOutput: (ref, step) => {
            actions.push([ref, step.pin, step.duration, step.repeats, step.pause]);
            return new Promise(resolve => releases.push(resolve));
        }
    };
    const entries = [];
    const audit = { recordAction: async entry => { entries.push(entry); } };
    const engine = createInteractions({ file, hardware, audit });
    const saved = engine.upsert(rule());
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(createInteractions({ file, hardware, audit }).list().rules[0].steps, rule().steps);
    await engine.triggerOrder({ orderId: 1, customerId: 4, productIds: [5] });
    await engine.triggerOrder({ orderId: 2, customerId: 3, productIds: [6] });
    assert.equal(actions.length, 0);
    await engine.triggerOrder({ orderId: 3, customerId: 3, productIds: [5] });
    await engine.triggerOrder({ orderId: 4, customerId: 3, productIds: [5] });
    await tick();
    assert.deepEqual(actions, [[7, 18, 3000, 4, 1000]]);
    releases.shift()();
    await tick();
    assert.equal(actions[1][1], 19);
    releases.shift()();
    await tick();
    assert.equal(actions[2][1], 18);
    releases.shift()();
    await tick();
    releases.shift()();
    await tick();
    assert.equal(engine.list().rules[0].status.state, 'succeeded');
    assert.deepEqual(entries.map(entry => [entry.action, entry.orderId]), [
        ['/jobs/interaction-start', 3], ['/jobs/interaction-finish', 3],
        ['/jobs/interaction-start', 4], ['/jobs/interaction-finish', 4]
    ]);
    assert.throws(() => engine.upsert({ ...rule(), deviceRef: 999 }), /missing-device/);
    assert.throws(() => engine.upsert({ ...rule(), steps: [{ ...rule().steps[0], pin: 0 }] }), /invalid-rule/);
    const named = engine.upsert({ ...rule(), steps: [{ ...rule().steps[0], name: ' Bar light ' }] }, saved.id);
    assert.equal(named.steps[0].name, 'Bar light');
    engine.remove(saved.id);
    assert.equal(engine.list().rules.length, 0);
});

test('queued rules are skipped after disabling and failures are audited', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let release;
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }),
        runOutput: () => new Promise(resolve => { release = resolve; }) };
    const entries = [];
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async entry => entries.push(entry) } });
    const saved = engine.upsert(rule());
    await engine.triggerOrder({ orderId: 1, customerId: 3, productIds: [5] });
    await engine.triggerOrder({ orderId: 2, customerId: 3, productIds: [5] });
    await tick();
    engine.upsert({ ...rule(), enabled: false }, saved.id);
    release();
    await tick();
    assert.equal(entries.filter(entry => entry.outcome === 'failed').length, 2);
});

test('waiting jobs are bounded and expire before execution', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    let time = 0;
    let release;
    let runs = 0;
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }),
        runOutput: () => { runs++; return new Promise(resolve => { release = resolve; }); } };
    const entries = [];
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware, now: () => time,
        audit: { recordAction: async entry => entries.push(entry) } });
    engine.upsert({ ...rule(), steps: [rule().steps[0]] });
    await engine.triggerOrder({ orderId: 1, customerId: 3, productIds: [5] });
    await tick();
    for (let id = 2; id <= 22; id++) {
        await engine.triggerOrder({ orderId: id, customerId: 3, productIds: [5] });
    }
    assert.ok(entries.some(entry => entry.orderId === 22 && entry.outcome === 'failed'));
    time = 120001;
    release();
    await tick();
    assert.equal(runs, 1);
    assert.equal(entries.filter(entry => entry.outcome === 'failed').length, 21);
});

test('more than 100 saved rules survive reload', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'rules.json');
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }) };
    const engine = createInteractions({ file, hardware });
    for (let i = 0; i < 101; i++) engine.upsert({ ...rule(), name: `Rule ${i}` });
    assert.equal(createInteractions({ file, hardware }).list().rules.length, 101);
});

test('independent Spotify-only and hardware rules run concurrently', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let releaseHardware;
    let releaseSpotify;
    const calls = [];
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }),
        runOutput: () => { calls.push('hardware'); return new Promise(resolve => { releaseHardware = resolve; }); } };
    const database = { dbSpotifyQueueInteraction: () => {
        calls.push('spotify'); return new Promise(resolve => { releaseSpotify = resolve; });
    } };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware, database,
        audit: { recordAction: async () => {} } });
    engine.upsert({ ...rule(), steps: [rule().steps[0]] });
    engine.upsert({ ...rule(), name: 'Spotify', groups: [[{ kind: 'spotify', control: { action: 'customer-track' } }]] });
    await engine.triggerOrder({ orderId: 1, customerId: 3, productIds: [5] });
    await tick();
    assert.deepEqual(new Set(calls), new Set(['hardware', 'spotify']));
    releaseHardware();
    releaseSpotify(true);
    await tick();
});

test('parallel-capable controllers serialize shared pins and limit analog RGB capacity', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const calls = [];
    const releases = new Map();
    const hardware = {
        list: () => ({ devices: [{ reference: 7, firmware: { capabilities: ['parallel-outputs'] } }] }),
        runOutput: (ref, output) => { calls.push(output.pin); return new Promise(resolve => releases.set(output.pin, resolve)); }
    };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware, audit: { recordAction: async () => {} } });
    const rgb = (pin, greenPin, bluePin) => ({ type: 'analog-rgb', pin, greenPin, bluePin, activeLevel: 1,
        color: '#ff0000', fade: 0, duration: 1000, repeats: 1, pause: 0 });
    const saved = [
        rgb(18, 19, 21), rgb(22, 23, 25), rgb(26, 27, 32),
        { ...rule().steps[1], pin: 19 }, { ...rule().steps[1], pin: 33 }
    ].map((output, i) => engine.upsert({ ...rule(), name: `Rule ${i}`, steps: [output] }));
    for (const item of saved) await engine.testRule(item.id);
    await tick();
    assert.deepEqual(calls, [18, 22, 33]);
    releases.get(18)();
    await tick();
    assert.deepEqual(calls, [18, 22, 33, 26, 19]);
    for (const pin of [22, 33, 26, 19]) releases.get(pin)();
    await tick();
});

test('capability downgrade serializes waiting jobs against previously reserved pins', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let capabilities = ['parallel-outputs'];
    const calls = [];
    const releases = [];
    const hardware = {
        list: () => ({ devices: [{ reference: 7, firmware: { capabilities } }] }),
        runOutput: (ref, output) => { calls.push(output.pin); return new Promise(resolve => releases.push(resolve)); }
    };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware, audit: { recordAction: async () => {} } });
    const first = engine.upsert({ ...rule(), steps: [rule().steps[0]] });
    const second = engine.upsert({ ...rule(), name: 'Other', steps: [rule().steps[1]] });
    await engine.testRule(first.id);
    await tick();
    capabilities = [];
    await engine.testRule(second.id);
    await tick();
    assert.deepEqual(calls, [18]);
    releases.shift()();
    await tick();
    assert.deepEqual(calls, [18, 19]);
    releases.shift()();
    await tick();
});

test('controller stop cancels every parallel output and queued job with one physical stop', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    const pending = [];
    let stops = 0;
    const hardware = {
        list: () => ({ devices: [{ reference: 7, firmware: { capabilities: ['stop', 'parallel-outputs'] } }] }),
        runOutput: () => new Promise((resolve, reject) => pending.push(reject)),
        stopOutput: async () => { stops++; pending.forEach(reject => reject(new Error('device-stopped'))); }
    };
    const entries = [];
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async entry => entries.push(entry) } });
    const first = engine.upsert({ ...rule(), steps: [rule().steps[0]] });
    const second = engine.upsert({ ...rule(), name: 'Other', steps: [rule().steps[1]] });
    await engine.testRule(first.id);
    await engine.testRule(second.id);
    await engine.testRule(first.id);
    await tick();
    assert.equal(pending.length, 2);
    await engine.stop(7);
    assert.equal(stops, 1);
    assert.equal(engine.list().rules.find(item => item.id === first.id).queued, 0);
    assert.equal(entries.filter(entry => entry.action === '/jobs/interaction-finish' && entry.outcome === 'failed').length, 3);
});

test('a safety stop also cancels parallel jobs on the same controller', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    const pending = new Map();
    const entries = [];
    let stops = 0;
    const hardware = {
        list: () => ({ devices: [{ reference: 7, firmware: { capabilities: ['stop', 'parallel-outputs'] } }] }),
        runOutput: (ref, output) => new Promise((resolve, reject) => pending.set(output.pin, reject)),
        stopOutput: async () => { stops++; for (const reject of pending.values()) reject(new Error('device-stopped')); }
    };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async entry => entries.push(entry) } });
    const first = engine.upsert({ ...rule(), steps: [rule().steps[0]] });
    const second = engine.upsert({ ...rule(), name: 'Other', steps: [rule().steps[1]] });
    await engine.testRule(first.id);
    await engine.testRule(second.id);
    await tick();
    pending.get(18)(new Error('device-rejected'));
    await tick();
    assert.equal(stops, 1);
    assert.equal(engine.list().rules.find(item => item.id === first.id).status.error, 'device-rejected');
    assert.equal(engine.list().rules.find(item => item.id === second.id).status.error, 'device-stopped');
    assert.equal(entries.filter(entry => entry.action === '/jobs/interaction-safety-stop').length, 1);
});

test('a manager can test a disabled rule without enabling its order trigger', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let runs = 0;
    const entries = [];
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }),
        runOutput: async () => { runs++; } };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async entry => entries.push(entry) } });
    const saved = engine.upsert({ ...rule(), enabled: false });
    await engine.triggerOrder({ orderId: 1, customerId: 3, productIds: [5] });
    assert.equal(runs, 0);
    await engine.testRule(saved.id);
    await tick();
    assert.equal(runs, 2);
    assert.equal(entries.filter(entry => entry.outcome === 'succeeded').length, 2);
    assert.equal(entries[0].orderId, undefined);
});

test('customer playlist action queues matching orders and selected-customer tests and audits failures', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    const file = path.join(dir, 'rules.json');
    const entries = [];
    const calls = [];
    let result = true;
    let failAudit = false;
    const database = { dbSpotifyPlaylist: async id => id === 3 ? 'A'.repeat(22) : null,
        dbSpotifyQueueTest: async (id, timing) => { calls.push(['test', id, timing]); return true; },
        dbSpotifyQueueInteraction: async (...args) => {
        calls.push(args);
        if (result instanceof Error) throw result;
        return result;
    } };
    const hardware = { list: () => ({ devices: [] }) };
    const audit = { recordAction: async entry => {
        if (failAudit && entry.action === '/jobs/interaction-spotify') throw new Error('audit unavailable');
        entries.push(entry);
    } };
    const engine = createInteractions({ file, hardware, database, audit });
    const input = { ...rule(), groups: [[{ kind: 'spotify', control: { action: 'customer-track' } }]] };
    assert.deepEqual(engine.list().rules, []);
    const saved = engine.upsert(input);
    assert.deepEqual(createInteractions({ file, hardware, database, audit }).list().rules[0].groups, saved.groups);
    assert.throws(() => engine.upsert({ ...input, groups: [[{
        kind: 'spotify', control: { action: 'customer-track', deviceId: 'other' }
    }]] }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...input, groups: [[{
        kind: 'spotify', control: { action: 'customer-track', timing: 'invalid' }
    }]] }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...input, groups: [[{
        kind: 'spotify', control: { action: 'pause', timing: 'instant' }
    }]] }), /invalid-rule/);
    await assert.rejects(engine.testRule(saved.id), /customer-required/);
    await assert.rejects(engine.testRule(saved.id, 4), /playlist-required/);
    await engine.testRule(saved.id, 3);
    await tick();
    assert.deepEqual(calls, [['test', 3, 'next']]);
    calls.length = 0;
    await engine.triggerOrder({ orderId: 1, customerId: 4, productIds: [5] });
    await engine.triggerOrder({ orderId: 2, customerId: 3, productIds: [6] });
    assert.deepEqual(calls, []);
    await engine.triggerOrder({ orderId: 3, customerId: 3, productIds: [5] });
    await tick();
    assert.deepEqual(calls, [[3, 3, 'next']]);
    assert.ok(entries.some(entry => entry.action === '/jobs/interaction-spotify' &&
        entry.orderId === 3 && entry.outcome === 'succeeded'));
    result = false;
    await engine.triggerOrder({ orderId: 4, customerId: 3, productIds: [5] });
    await tick();
    assert.equal(engine.list().rules[0].status.error, 'spotify-order-or-playlist-missing');
    result = new Error('database unavailable');
    await engine.triggerOrder({ orderId: 5, customerId: 3, productIds: [5] });
    await tick();
    assert.equal(engine.list().rules[0].status.error, 'spotify-queue-failed');
    assert.ok(entries.some(entry => entry.action === '/jobs/interaction-spotify' &&
        entry.orderId === 5 && entry.outcome === 'failed'));
    result = true;
    failAudit = true;
    await engine.triggerOrder({ orderId: 6, customerId: 3, productIds: [5] });
    await tick();
    assert.equal(engine.list().rules[0].status.error, 'audit-failed');
    engine.upsert({ ...input, enabled: false }, saved.id);
    await engine.triggerOrder({ orderId: 7, customerId: 3, productIds: [5] });
    await tick();
    assert.equal(calls.length, 4);
    failAudit = false;
    engine.upsert({ ...input, groups: [[{ kind: 'spotify', control: { action: 'customer-track', timing: 'instant' } }]] }, saved.id);
    await engine.testRule(saved.id, 3);
    await tick();
    assert.deepEqual(calls.at(-1), ['test', 3, 'instant']);
    await engine.triggerOrder({ orderId: 8, customerId: 3, productIds: [5] });
    await tick();
    assert.deepEqual(calls.at(-1), [8, 3, 'instant']);
    engine.upsert({ ...input, groups: [[{ kind: 'spotify', control: { action: 'customer-preference' } }]] }, saved.id);
    assert.throws(() => engine.upsert({ ...input, groups: [[{
        kind: 'spotify', control: { action: 'customer-preference', timing: 'instant' }
    }]] }), /invalid-rule/);
    await assert.rejects(engine.testRule(saved.id), /customer-required/);
    await engine.testRule(saved.id, 3);
    await tick();
    assert.deepEqual(calls.at(-1), ['test', 3, 'customer']);
    await engine.triggerOrder({ orderId: 9, customerId: 3, productIds: [5] });
    await tick();
    assert.deepEqual(calls.at(-1), [9, 3, 'customer']);
});

test('RGB and relay actions persist, validate and dispatch in order', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const actions = [];
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }),
        runOutput: async (ref, step) => actions.push([ref, step]) };
    const audit = { recordAction: async () => {} };
    const file = path.join(dir, 'rules.json');
    const engine = createInteractions({ file, hardware, audit });
    const steps = [
        { type: 'analog-rgb', pin: 18, greenPin: 19, bluePin: 21, activeLevel: 1,
            color: '#FF8000', fade: 500, duration: 1000, repeats: 1, pause: 0 },
        { type: 'addressable-rgb', pin: 23, ledCount: 30, color: '#0000ff',
            fade: 0, duration: 500, repeats: 2, pause: 100 },
        { type: 'relay', pin: 32, activeLevel: 0, mode: 'on' },
        { type: 'relay', pin: 32, activeLevel: 0, mode: 'off' }
    ];
    engine.upsert({ ...rule(), steps });
    assert.equal(createInteractions({ file, hardware, audit }).list().rules[0].steps[0].color, '#ff8000');
    assert.throws(() => engine.upsert({ ...rule(), steps: [{ ...steps[0], greenPin: 18 }] }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...rule(), steps: [{ ...steps[0], fade: 501 }] }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...rule(), steps: [{ ...steps[1], ledCount: 121 }] }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...rule(), steps: [{ ...steps[2], mode: 'toggle' }] }), /invalid-rule/);
    await engine.triggerOrder({ orderId: 7, customerId: 3, productIds: [5] });
    await tick();
    assert.deepEqual(actions.map(([, step]) => step.type), ['analog-rgb', 'addressable-rgb', 'relay', 'relay']);
});

test('new timing values use 100 ms increments while saved legacy values remain editable', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'rules.json');
    const legacyStep = { ...rule().steps[0], duration: 1234, pause: 125 };
    const legacy = { id: 1, ...rule(), steps: [rule().steps[1], legacyStep] };
    fs.writeFileSync(file, JSON.stringify({ rules: [legacy] }), { mode: 0o600 });
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }) };
    const engine = createInteractions({ file, hardware });
    assert.equal(engine.upsert({ ...legacy, name: 'Updated' }, 1).steps[1].duration, 1234);
    assert.throws(() => engine.upsert(legacy), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...legacy, steps: [{ ...legacyStep, pause: 126 }] }, 1), /invalid-rule/);
    assert.equal(engine.upsert({ ...legacy, steps: [legacyStep] }, 1).steps[0].duration, 1234);
    assert.equal(engine.upsert({ ...legacy, steps: [{ ...legacyStep, duration: 1200, pause: 100 }] }, 1).steps[0].duration, 1200);
});

test('a later step failure stops latched outputs and audits the cleanup', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    let runs = 0;
    let stops = 0;
    const entries = [];
    const hardware = {
        list: () => ({ devices: [{ reference: 7, firmware: { capabilities: ['stop'] } }] }),
        runOutput: async () => { if (++runs === 2) throw new Error('device-rejected'); },
        stopOutput: async () => { stops++; }
    };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async entry => entries.push(entry) } });
    engine.upsert({ ...rule(), steps: [
        { type: 'relay', pin: 18, activeLevel: 1, mode: 'on' }, rule().steps[1]
    ] });
    await engine.triggerOrder({ orderId: 7, customerId: 3, productIds: [5] });
    await tick();
    assert.equal(stops, 1);
    assert.ok(entries.some(entry => entry.action === '/jobs/interaction-safety-stop' && entry.outcome === 'succeeded'));
    assert.equal(engine.list().rules[0].status.error, 'device-rejected');
});

test('a failed safety stop is visible and audited', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    const entries = [];
    const hardware = {
        list: () => ({ devices: [{ reference: 7, firmware: { capabilities: ['stop'] } }] }),
        runOutput: async () => { throw new Error('device-rejected'); },
        stopOutput: async () => { throw new Error('device-timeout'); }
    };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async entry => entries.push(entry) } });
    engine.upsert(rule());
    await engine.triggerOrder({ orderId: 7, customerId: 3, productIds: [5] });
    await tick();
    assert.equal(engine.list().rules[0].status.error, 'safety-stop-failed');
    assert.ok(entries.some(entry => entry.action === '/jobs/interaction-safety-stop' && entry.outcome === 'failed'));
});

test('stopping a controller cancels its running sequence and clears waiting jobs', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    let rejectOutput;
    let finishStop;
    let runs = 0;
    const entries = [];
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }),
        runOutput: () => { runs++; return new Promise((resolve, reject) => { rejectOutput = reject; }); },
        stopOutput: () => new Promise(resolve => { finishStop = () => {
            rejectOutput(new Error('device-stopped')); resolve();
        }; }) };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async entry => entries.push(entry) } });
    const saved = engine.upsert(rule());
    await engine.triggerOrder({ orderId: 1, customerId: 3, productIds: [5] });
    await tick();
    await engine.triggerOrder({ orderId: 2, customerId: 3, productIds: [5] });
    const stopping = engine.stop(7);
    await assert.rejects(engine.testRule(saved.id), /device-stopping/);
    finishStop();
    await stopping;
    await tick();
    assert.equal(runs, 1);
    assert.equal(engine.list().rules[0].queued, 0);
    assert.ok(entries.some(entry => entry.orderId === 2 && entry.outcome === 'failed'));
    assert.ok(entries.some(entry => entry.orderId === 1 && entry.outcome === 'failed'));
});

test('macros run groups in order, reserve all resources and allow unrelated work', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const calls = [];
    const pending = new Map();
    const hardware = {
        list: () => ({ devices: [7, 8, 9].map(reference => ({ reference })) }),
        runOutput: reference => {
            calls.push(`device:${reference}`);
            return new Promise(resolve => pending.set(`device:${reference}`, resolve));
        }
    };
    const database = { dbSpotifyWithLock: async callback => {
        await callback({ next: async () => null }); return true;
    } };
    const spotify = { status: async () => ({ configured: true, connected: true, expired: false }),
        request: () => { calls.push('spotify'); return new Promise(resolve => pending.set('spotify', resolve)); } };
    const entries = [];
    const file = path.join(dir, 'rules.json');
    const engine = createInteractions({ file, hardware, database, spotify,
        audit: { recordAction: async entry => entries.push(entry) } });
    const output = rule().steps[1];
    const macro = engine.upsert({ ...rule(), groups: [
        [{ kind: 'device', deviceRef: 7, output }, { kind: 'spotify', control: { action: 'pause' } }],
        [{ kind: 'device', deviceRef: 8, output }]
    ] });
    const next = engine.upsert({ ...rule(), name: 'Next', deviceRef: 8, steps: [output] });
    const independent = engine.upsert({ ...rule(), name: 'Independent', deviceRef: 9, steps: [output] });
    assert.deepEqual(createInteractions({ file, hardware }).list().rules[0].groups, macro.groups);
    await engine.testRule(macro.id);
    await engine.testRule(next.id);
    await engine.testRule(independent.id);
    await tick();
    assert.deepEqual(new Set(calls), new Set(['device:7', 'device:9', 'spotify']));
    assert.equal(engine.list().rules.find(item => item.id === next.id).queued, 1);
    pending.get('spotify')();
    await tick();
    assert.equal(calls.filter(item => item === 'device:8').length, 0);
    pending.get('device:7')();
    await tick();
    assert.equal(calls.filter(item => item === 'device:8').length, 1);
    pending.get('device:8')();
    pending.get('device:9')();
    await tick();
    assert.equal(calls.filter(item => item === 'device:8').length, 2);
    pending.get('device:8')();
    await tick();
    assert.equal(engine.list().rules.find(item => item.id === macro.id).status.state, 'succeeded');
    assert.ok(entries.some(entry => entry.action === '/jobs/interaction-spotify' && entry.outcome === 'succeeded'));
});

test('parallel failure stops every touched controller and prevents later groups', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    const calls = [];
    const rejectOutputs = new Map();
    let failSpotify;
    const hardware = {
        list: () => ({ devices: [7, 8].map(reference => ({ reference, firmware: { capabilities: ['stop'] } })) }),
        runOutput: reference => { calls.push(`run:${reference}`); return new Promise((resolve, reject) => rejectOutputs.set(reference, reject)); },
        stopOutput: async reference => { calls.push(`stop:${reference}`); rejectOutputs.get(reference)?.(new Error('device-stopped')); }
    };
    const database = { dbSpotifyWithLock: async callback => { await callback({ next: async () => null }); return true; } };
    const spotify = { status: async () => ({ configured: true, connected: true, expired: false }),
        request: () => new Promise((resolve, reject) => { failSpotify = reject; }) };
    const entries = [];
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware, database, spotify,
        audit: { recordAction: async entry => entries.push(entry) } });
    const output = rule().steps[1];
    const saved = engine.upsert({ ...rule(), groups: [
        [{ kind: 'device', deviceRef: 7, output }, { kind: 'device', deviceRef: 8, output },
            { kind: 'spotify', control: { action: 'play' } }],
        [{ kind: 'device', deviceRef: 7, output }]
    ] });
    await engine.testRule(saved.id);
    await tick();
    failSpotify(new Error('Spotify failed'));
    await tick();
    assert.deepEqual(calls, ['run:7', 'run:8', 'stop:7', 'stop:8']);
    assert.equal(engine.list().rules[0].status.state, 'failed');
    assert.equal(entries.filter(entry => entry.action === '/jobs/interaction-safety-stop').length, 2);
    assert.ok(entries.some(entry => entry.action === '/jobs/interaction-spotify' && entry.outcome === 'failed'));
});

test('stopping one controller cancels the macro, other controllers, and waiting work', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    const pending = new Map();
    const calls = [];
    let finishSpotify;
    const hardware = {
        list: () => ({ devices: [7, 8].map(reference => ({ reference, firmware: { capabilities: ['stop'] } })) }),
        runOutput: reference => { calls.push(`run:${reference}`); return new Promise((resolve, reject) => pending.set(reference, reject)); },
        stopOutput: async reference => { calls.push(`stop:${reference}`); pending.get(reference)?.(new Error('device-stopped')); }
    };
    const database = { dbSpotifyWithLock: async callback => { await callback({ next: async () => null }); return true; } };
    const spotify = { status: async () => ({ configured: true, connected: true, expired: false }),
        request: () => new Promise(resolve => { finishSpotify = resolve; }) };
    const entries = [];
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware, database, spotify,
        audit: { recordAction: async entry => entries.push(entry) } });
    const output = rule().steps[1];
    const saved = engine.upsert({ ...rule(), groups: [
        [{ kind: 'device', deviceRef: 7, output }, { kind: 'device', deviceRef: 8, output },
            { kind: 'spotify', control: { action: 'play' } }],
        [{ kind: 'device', deviceRef: 8, output }]
    ] });
    await engine.testRule(saved.id);
    await tick();
    await engine.testRule(saved.id);
    let finished = false;
    const stopping = engine.stop(7).then(() => { finished = true; });
    await tick();
    assert.equal(finished, false);
    assert.deepEqual(calls, ['run:7', 'run:8', 'stop:7', 'stop:8']);
    finishSpotify();
    await stopping;
    await tick();
    assert.equal(engine.list().rules[0].queued, 0);
    assert.equal(engine.list().rules[0].status.state, 'failed');
    assert.ok(entries.some(entry => entry.action === '/jobs/interaction-safety-stop' && entry.subjectId === 8));
});

test('macro validation rejects duplicate parallel targets and invalid Spotify controls', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }) };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware });
    const output = rule().steps[1];
    assert.throws(() => engine.upsert({ ...rule(), groups: [[
        { kind: 'device', deviceRef: 7, output }, { kind: 'device', deviceRef: 7, output }
    ]] }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...rule(), groups: [[
        { kind: 'spotify', control: { action: 'volume', value: 101 } }
    ]] }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...rule(), groups: [[
        { kind: 'spotify', control: { action: 'pause' } }, { kind: 'spotify', control: { action: 'play' } }
    ]] }), /invalid-rule/);
    assert.throws(() => engine.upsert({ ...rule(), groups: [[
        { kind: 'device', deviceRef: 8, output }
    ]] }), /missing-device/);
});

test('waiting multi-resource macros keep arrival order for overlapping resources', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const calls = [];
    const releases = [];
    const hardware = { list: () => ({ devices: [7, 8, 9].map(reference => ({ reference })) }),
        runOutput: reference => { calls.push(reference); return new Promise(resolve => releases.push(resolve)); } };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async () => {} } });
    const output = rule().steps[1];
    const first = engine.upsert({ ...rule(), steps: [output] });
    const waiting = engine.upsert({ ...rule(), name: 'Both', groups: [[
        { kind: 'device', deviceRef: 7, output }, { kind: 'device', deviceRef: 8, output }
    ]] });
    const later = engine.upsert({ ...rule(), name: 'Later', deviceRef: 8, steps: [output] });
    const independent = engine.upsert({ ...rule(), name: 'Other', deviceRef: 9, steps: [output] });
    for (const item of [first, waiting, later, independent]) await engine.testRule(item.id);
    await tick();
    assert.deepEqual(calls, [7, 9]);
    releases.shift()();
    await tick();
    assert.deepEqual(calls, [7, 9, 7, 8]);
    releases.shift()();
    releases.shift()();
    releases.shift()();
    await tick();
    assert.deepEqual(calls, [7, 9, 7, 8, 8]);
    releases.shift()();
    await tick();
});

test('Spotify macros respect the playback lock, volume limit and refresh auditing', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    let locked = false;
    let refreshed = 0;
    const requests = [];
    const entries = [];
    const database = {
        dbSpotifyWithLock: async callback => {
            if (!locked) return false;
            await callback({ next: async () => ({ status: 'playing' }),
                update: async () => { requests.push('skip'); return true; } });
            return true;
        },
        dbSpotifySettings: async () => ({ maxVolume: 40 })
    };
    const spotify = { status: async () => ({ configured: true, connected: true, expired: true }),
        refresh: async () => { refreshed++; },
        request: async endpoint => { requests.push(endpoint); } };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'),
        hardware: { list: () => ({ devices: [] }) }, database, spotify,
        audit: { recordAction: async entry => entries.push(entry) } });
    const saved = engine.upsert({ ...rule(), groups: [[{ kind: 'spotify', control: { action: 'play' } }]] });
    await engine.testRule(saved.id);
    await tick();
    assert.equal(engine.list().rules[0].status.error, 'spotify-busy');
    locked = true;
    await engine.testRule(saved.id);
    await tick();
    assert.equal(refreshed, 1);
    assert.deepEqual(requests, ['skip', '/me/player/play']);
    assert.ok(entries.some(entry => entry.action === '/jobs/spotify-refresh' && entry.outcome === 'succeeded'));
    assert.ok(entries.some(entry => entry.action === '/jobs/spotify-manual-change' && entry.outcome === 'succeeded'));
    const volume = engine.upsert({ ...rule(), name: 'Volume', groups: [[
        { kind: 'spotify', control: { action: 'volume', value: 41 } }
    ]] });
    await engine.testRule(volume.id);
    await tick();
    assert.equal(engine.list().rules.find(item => item.id === volume.id).status.error, 'spotify-volume-limit');
    assert.deepEqual(requests, ['skip', '/me/player/play']);
});

test('Spotify refresh audit failure stops the macro before playback', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    let requests = 0;
    const database = { dbSpotifyWithLock: async callback => { await callback({ next: async () => null }); return true; } };
    const spotify = { status: async () => ({ configured: true, connected: true, expired: true }),
        refresh: async () => {}, request: async () => { requests++; } };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'),
        hardware: { list: () => ({ devices: [] }) }, database, spotify,
        audit: { recordAction: async entry => {
            if (entry.action === '/jobs/spotify-refresh') throw new Error('audit unavailable');
        } } });
    const saved = engine.upsert({ ...rule(), groups: [[{ kind: 'spotify', control: { action: 'play' } }]] });
    await engine.testRule(saved.id);
    await tick();
    assert.equal(requests, 0);
    assert.equal(engine.list().rules[0].status.error, 'audit-failed');
});

test('failed controller stop returns without waiting for an uncancellable output', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    let finish;
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }),
        runOutput: () => new Promise(resolve => { finish = resolve; }),
        stopOutput: async () => { throw new Error('device-unsupported'); } };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware,
        audit: { recordAction: async () => {} } });
    const saved = engine.upsert({ ...rule(), steps: [rule().steps[0]] });
    await engine.testRule(saved.id);
    await tick();
    await assert.rejects(engine.stop(7), /device-unsupported/);
    finish();
    await tick();
    assert.equal(engine.list().rules[0].status.state, 'failed');
});

test('interaction routes require managers and audit changes without rule data', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interactions-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const hardware = { list: () => ({ devices: [{ reference: 7 }] }), runOutput: async () => {},
        stopOutput: async () => {} };
    const audit = createAuditLog(path.join(dir, 'audit.jsonl'));
    const testedCustomers = [];
    let resolveTest;
    const testQueued = new Promise(resolve => { resolveTest = resolve; });
    const database = {
        dbSpotifyTestCustomers: async () => [{ id: 3, name: 'Customer' }],
        dbSpotifyPlaylist: async id => id === 3 ? 'A'.repeat(22) : null,
        dbSpotifyQueueTest: async id => { testedCustomers.push(id); resolveTest(); return true; }
    };
    const engine = createInteractions({ file: path.join(dir, 'rules.json'), hardware, audit, database });
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.session = { userid: 'manager', userclass: Number(req.get('x-class')) }; next(); });
    app.use(audit.middleware);
    app.use('/manage/interactions', createRouter(engine, hardware));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (level, origin) => fetch(`${base}/manage/interactions/save`, {
        method: 'POST', headers: { origin, 'content-type': 'application/json', 'x-class': String(level) },
        body: JSON.stringify({ rule: rule() })
    });
    assert.equal((await post(75, base)).status, 403);
    assert.equal((await post(50, 'https://other.example')).status, 403);
    assert.equal((await post(50, base)).status, 204);
    const saved = engine.list().rules[0];
    const testRule = (level, origin) => fetch(`${base}/manage/interactions/test`, {
        method: 'POST', headers: { origin, 'content-type': 'application/json', 'x-class': String(level) },
        body: JSON.stringify({ id: saved.id })
    });
    assert.equal((await testRule(75, base)).status, 403);
    assert.equal((await testRule(50, 'https://other.example')).status, 403);
    assert.equal((await testRule(50, base)).status, 202);
    await tick();
    const customerRule = engine.upsert({ ...rule(), groups: [[{ kind: 'spotify', control: { action: 'customer-track' } }]] });
    const customerTest = await fetch(`${base}/manage/interactions/test`, {
        method: 'POST', headers: { origin: base, 'content-type': 'application/json', 'x-class': '50' },
        body: JSON.stringify({ id: customerRule.id })
    });
    assert.equal(customerTest.status, 400);
    assert.equal((await customerTest.json()).error, 'customer-required');
    const customers = level => fetch(`${base}/manage/interactions/test-customers`, { headers: { 'x-class': String(level) } });
    assert.equal((await customers(75)).status, 403);
    assert.deepEqual(await (await customers(50)).json(), [{ id: 3, name: 'Customer' }]);
    const runCustomerTest = customerId => fetch(`${base}/manage/interactions/test`, {
        method: 'POST', headers: { origin: base, 'content-type': 'application/json', 'x-class': '50' },
        body: JSON.stringify({ id: customerRule.id, customerId })
    });
    assert.equal((await runCustomerTest(4)).status, 409);
    assert.equal((await runCustomerTest(3)).status, 202);
    await testQueued;
    assert.deepEqual(testedCustomers, [3]);
    const stop = level => fetch(`${base}/manage/interactions/stop`, {
        method: 'POST', headers: { origin: base, 'content-type': 'application/json', 'x-class': String(level) },
        body: JSON.stringify({ id: 7 })
    });
    assert.equal((await stop(75)).status, 403);
    assert.equal((await stop(50)).status, 204);
    const entries = (await audit.list()).entries;
    assert.ok(entries.some(entry => entry.action === '/manage/interactions/save' && entry.outcome === 'succeeded'));
    assert.ok(entries.some(entry => entry.action === '/manage/interactions/test' && entry.outcome === 'succeeded'));
    assert.ok(entries.some(entry => entry.action === '/manage/interactions/test' && entry.outcome === 'failed'));
    assert.ok(entries.some(entry => entry.action === '/manage/interactions/stop' &&
        entry.subjectId === 7 && entry.outcome === 'succeeded'));
    assert.doesNotMatch(JSON.stringify(entries), /Light/);
});
