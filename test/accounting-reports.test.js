'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { once } = require('node:events');
const { createAccountingStore, normalizeFilters, buildReport } = require('../module/database/accounting');
const { createReportRouter, reportAccess } = require('../routes/accountingReports');
const { createOutbox, reportCsv } = require('../module/tools/accountingExports');
const { createAuditLog } = require('../module/tools/auditLog');
const time = { format: (value, pattern) => pattern === 'DD/MM/YY' ? '31/12/26' :
    pattern === 'YYYY-MM-DD' ? value.slice(0, 10) : value,
getTimeZone: () => 'UTC', iso: () => '2026-12-31T12:00:00Z' };

function fixture() {
    const calls = [];
    const saved = new Map();
    let customers = [
        { id: 1, account: 50, name: '=private', nick: 'A', sum: 20, last_action: '2026-12-31 12:00:00' },
        { id: 2, account: 10, name: 'Excluded', nick: 'B', sum: 5, last_action: '2026-12-31 12:00:00' }
    ];
    let orders = [
        { orderid: 1, sign: 0, clientid: 1, client: '=private', info: '@text', sum: 20, time: '2026-12-31 12:00:00' },
        { orderid: 2, sign: 0, clientid: 2, client: 'Excluded', info: 'Beer', sum: 5, time: '2026-12-30 12:00:00' }
    ];
    const flags = { corrupt: false, failReset: false, engine: 'InnoDB' };
    let before;
    const query = async (sql, values = []) => {
        calls.push({ sql, values });
        if (sql.includes('information_schema.TABLES')) return values.map(name => ({ name, engine: flags.engine }));
        if (sql.includes('FROM `test_clients` ORDER')) return structuredClone(customers);
        if (sql.includes('FROM `test_orders` ORDER')) return structuredClone(orders);
        if (sql.includes('INSERT INTO `test_orders_accounting_reports`')) {
            saved.set(values[0], { payload: values[2], kind: values[1] });
            return { affectedRows: 1 };
        }
        if (sql.includes('SELECT payload')) return saved.has(values[0])
            ? [{ payload: flags.corrupt ? '{}' : saved.get(values[0]).payload }] : [];
        if (sql.includes('UPDATE `test_clients`')) {
            customers.forEach(row => { row.sum = 0; });
            return { affectedRows: customers.length };
        }
        if (sql.includes('UPDATE `test_orders`')) {
            if (flags.failReset) throw new Error('reset failed');
            orders.forEach(row => { if (row.sign === 0) row.sign = 1; });
            return { affectedRows: orders.length };
        }
        if (sql.includes('SELECT id, kind')) return [...saved].map(([id, row]) => ({ id, kind: row.kind, createdAt: '2026-12-31 12:00:00' }));
        return {};
    };
    const connection = {
        query,
        beginTransaction: async () => {
            calls.push('begin');
            before = { customers: structuredClone(customers), orders: structuredClone(orders), saved: new Map(saved) };
        },
        commit: async () => calls.push('commit'),
        rollback: async () => {
            calls.push('rollback');
            customers = before.customers;
            orders = before.orders;
            saved.clear();
            for (const [id, row] of before.saved) saved.set(id, row);
        },
        release: () => calls.push('release')
    };
    return { store: createAccountingStore({ query, getConnection: async () => connection },
        { clients: 'test_clients', orders: 'test_orders' }, time),
    calls, flags, saved, customers: () => customers, orders: () => orders };
}

test('reports distinguish balances from dated transactions and preserve account 50', async () => {
    const f = fixture();
    const open = await f.store.preview();
    assert.equal(open.total, 20);
    assert.equal(open.orderTotal, 20);
    assert.deepEqual(open.clients.map(row => row.account), [50]);
    assert.deepEqual(open.closeScope, { clients: 2, orders: 2, excludedBalance: 5 });
    assert.ok(open.warnings.length);
    assert.equal(f.saved.size, 0);
    assert.equal(f.customers()[0].sum, 20);
    f.orders()[0].sign = 1;
    const dates = await f.store.preview({ mode: 'dates', from: '2026-12-31', to: '2026-12-31' });
    assert.equal(dates.orders.length, 1);
    assert.equal(dates.total, 20);
    const empty = await f.store.preview({ mode: 'dates', from: '2026-12-30', to: '2026-12-30' });
    assert.equal(empty.total, 0);
    assert.throws(() => normalizeFilters({ mode: 'dates', from: '2026-02-30', to: '2026-12-31' }), /valid/);
    assert.throws(() => normalizeFilters({ mode: 'dates', from: '2026-12-31', to: '2026-01-01' }), /precede/);
    assert.throws(() => normalizeFilters([]), /filters/);
    assert.throws(() => normalizeFilters({ mode: '' }), /type/);
});

test('a verified full backup survives later changes and has a downloadable snapshot', async () => {
    const f = fixture();
    const backup = await f.store.backup();
    assert.equal(f.customers()[0].sum, 20);
    f.customers()[0].name = 'Changed';
    f.orders()[0].sum = 30;
    const payload = await f.store.get(backup.id, true);
    assert.equal(payload.report.clients[0].name, '=private');
    assert.equal(payload.snapshot.clients.length, 2);
    assert.equal(payload.snapshot.orders.length, 2);
    assert.equal(payload.snapshot.orders[0].sum, 20);
    assert.equal((await f.store.list())[0].kind, 'backup');
    assert.equal(f.calls.some(call => call.sql?.startsWith('UPDATE')), false);
});

test('date boundaries include the selected local calendar day, not the UTC day', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-report-time-'));
    try {
        const localTime = require('../module/tools/systemTime').createSystemTime(path.join(directory, 'time.json'));
        localTime.setTimeZone('Asia/Jerusalem');
        const clients = [{ id: 1, account: 50, name: 'Test', sum: 30, last_action: '2026-12-31 12:00:00' }];
        const orders = ['2026-12-30 21:59:59', '2026-12-30 22:00:00', '2026-12-31 21:59:59', '2026-12-31 22:00:00']
            .map((time, index) => ({ orderid: index + 1, clientid: 1, sign: 1, sum: 10, time }));
        const report = buildReport({ clients, orders }, { mode: 'dates', from: '2026-12-31', to: '2026-12-31' }, localTime);
        assert.deepEqual(report.orders.map(row => row.orderid), [2, 3]);
        assert.equal(report.total, 20);
        assert.equal(report.timeZone, 'Asia/Jerusalem');
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
});

test('closing locks customers before orders, verifies backup before reset and commits all changes', async () => {
    const f = fixture();
    const preview = await f.store.preview();
    const closed = await f.store.close(preview.token);
    assert.equal(closed.kind, 'closed');
    assert.deepEqual(f.customers().map(row => row.sum), [0, 0]);
    assert.deepEqual(f.orders().map(row => row.sign), [1, 1]);
    const locked = f.calls.filter(call => call.sql?.includes('FOR UPDATE'));
    assert.match(locked[0].sql, /test_clients/);
    assert.match(locked[1].sql, /test_orders/);
    const verification = f.calls.findIndex(call => call.sql?.includes('SELECT payload'));
    assert.ok(verification < f.calls.findIndex(call => call.sql?.startsWith('UPDATE')));
    assert.deepEqual(f.calls.slice(-2), ['commit', 'release']);
    assert.equal((await f.store.get(closed.id, true)).snapshot.clients[0].sum, 20);
    await assert.rejects(f.store.close(preview.token), { status: 409 });
    assert.equal(f.saved.size, 1);
});

test('backup corruption and reset failures roll back reports and balances together', async () => {
    for (const flag of ['corrupt', 'failReset']) {
        const f = fixture();
        const preview = await f.store.preview();
        f.flags[flag] = true;
        await assert.rejects(f.store.close(preview.token), flag === 'corrupt' ? /verification/ : /reset failed/);
        assert.equal(f.saved.size, 0);
        assert.deepEqual(f.customers().map(row => row.sum), [20, 5]);
        assert.deepEqual(f.orders().map(row => row.sign), [0, 0]);
        assert.deepEqual(f.calls.slice(-2), ['rollback', 'release']);
    }
});

test('changed data, unreconciled balances and nontransactional engines prevent closing', async () => {
    const f = fixture();
    let preview = await f.store.preview();
    f.customers()[0].sum = 25;
    await assert.rejects(f.store.close(preview.token), /Data changed/);
    preview = await f.store.preview();
    await assert.rejects(f.store.close(preview.token), /Reconcile/);
    f.flags.engine = 'MyISAM';
    await assert.rejects(f.store.backup(), /InnoDB/);
    assert.equal(f.saved.size, 0);
    assert.equal(f.calls.some(call => call.sql?.startsWith('UPDATE')), false);
});

test('private CSV outbox preserves legacy client format and neutralizes spreadsheet formulas', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-report-outbox-'));
    try {
        const report = await fixture().store.save();
        const csv = reportCsv(report);
        assert.ok(csv.startsWith('\ufeff'));
        assert.match(csv, /מס. לקוח/);
        assert.match(csv, /'=private/);
        assert.match(csv, /₪ 20\.00/);
        const exported = await createOutbox(directory).exportReport(report, 'clients');
        assert.equal(exported.status, 'local-only');
        assert.equal(await fs.readFile(path.join(directory, exported.filename), 'utf8'), csv);
        assert.equal((await fs.stat(path.join(directory, exported.filename))).mode & 0o077, 0);
        await createOutbox(directory).exportReport(report, 'clients');
        assert.deepEqual(await fs.readdir(directory), [exported.filename]);
        assert.match(reportCsv(report, 'orders'), /'@text/);
        await fs.chmod(directory, 0o755);
        await assert.rejects(createOutbox(directory).exportReport(report), /0700/);
        assert.throws(() => reportCsv(report, 'bad'), /Invalid CSV/);
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
});

test('report APIs and historical files require accounting access; mutations are audited without contents', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-accounting-api-'));
    const f = fixture();
    const audit = createAuditLog(path.join(directory, 'audit.jsonl'));
    const app = express();
    app.use((req, res, next) => {
        if (req.get('x-role')) req.session = { userid: 'staff', userclass: Number(req.get('x-role')),
            ...(req.get('x-qr') ? { qrLoginId: 1 } : {}) };
        next();
    });
    app.use(audit.middleware);
    app.use('/report', reportAccess, (req, res) => res.send('old report'));
    app.use('/accountant/reports', createReportRouter(f.store, createOutbox(directory)));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (url, body, role = 75) => fetch(base + url, { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-role': String(role) }, body: JSON.stringify(body) });
    try {
        for (const endpoint of ['/report/old.csv', '/accountant/reports/history', '/accountant/reports/preview']) {
            assert.equal((await fetch(base + endpoint)).status, 401);
            assert.equal((await fetch(base + endpoint, { headers: { 'x-role': '100' } })).status, 403);
            assert.equal((await fetch(base + endpoint, { headers: { 'x-role': '75', 'x-qr': '1' } })).status, 403);
            for (const role of ['50', '75', '0']) {
                assert.equal((await fetch(base + endpoint, { headers: { 'x-role': role } })).status, 200);
            }
        }
        assert.equal((await post('/accountant/reports/backup', {}, 100)).status, 403);
        assert.equal((await fetch(base + '/accountant/reports/backup', {
            method: 'POST', headers: { 'x-role': '75' }
        })).status, 415);
        assert.equal((await fetch(base + '/accountant/reports/backup', {
            method: 'POST', headers: { 'x-role': '75', 'Content-Type': 'application/json', Origin: 'https://other.example' },
            body: '{}'
        })).status, 403);
        const savedResponse = await post('/accountant/reports/save', {});
        assert.equal(savedResponse.status, 201);
        const saved = await savedResponse.json();
        const downloaded = await fetch(`${base}/accountant/reports/${saved.id}/download`, { headers: { 'x-role': '75' } });
        assert.match(downloaded.headers.get('content-disposition'), /attachment/);
        assert.match(await downloaded.text(), /₪ 20\.00/);
        const exported = await post(`/accountant/reports/${saved.id}/export`, { type: 'clients', secret: 'private input' });
        assert.equal((await exported.json()).status, 'local-only');
        assert.equal((await post('/accountant/reports/close', { token: saved.token, confirm: false })).status, 400);
        const backupResponse = await post('/accountant/reports/backup', {});
        assert.equal(backupResponse.status, 201);
        const backup = await backupResponse.json();
        const backupDownload = await fetch(`${base}/accountant/reports/${backup.id}/backup`, { headers: { 'x-role': '75' } });
        assert.equal((await backupDownload.json()).snapshot.orders.length, 2);
        assert.equal((await post('/accountant/reports/close', { token: saved.token, confirm: true })).status, 201);
        assert.equal((await fetch(base + '/accountant/reports/close', { headers: { 'x-role': '75' } })).status, 400);
        const entries = (await audit.list()).entries;
        assert.ok(entries.some(entry => entry.action === '/accountant/reports/save' && entry.status === 201));
        assert.ok(entries.some(entry => entry.action === '/accountant/reports/export' && entry.status === 200));
        assert.ok(entries.some(entry => entry.action === '/accountant/reports/backup' && entry.status === 201));
        assert.ok(entries.some(entry => entry.action === '/accountant/reports/close' && entry.status === 201));
        assert.doesNotMatch(JSON.stringify(entries), /private input|=private|secret|token/);
    } finally {
        await new Promise(resolve => server.close(resolve));
        await fs.rm(directory, { recursive: true, force: true });
    }
});

test('mounted accounting legacy links cannot reset or delete, and backup uses the verified store', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-legacy-report-api-'));
    const audit = createAuditLog(path.join(directory, 'audit.jsonl'));
    let backups = 0;
    let resets = 0;
    const modulePath = require.resolve('../module/database/db');
    const previous = require.cache[modulePath];
    require.cache[modulePath] = { id: modulePath, filename: modulePath, loaded: true, exports: {
        accounting: { backup: async () => { backups++; return { id: 'verified' }; },
            save: async () => ({ id: 'saved-report' }) },
        dbResetClientOrders: async () => { resets++; },
        dbDeleteOldBackups: async () => { resets++; }
    } };
    const app = express();
    app.use((req, res, next) => { req.session = { userid: 'accountant', userclass: 75 }; next(); });
    app.use(audit.middleware);
    app.use('/accountant', require('../routes/router_accountant'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/accountant`;
    try {
        assert.equal((await fetch(base + '/resetClientsDataAfterRead/')).status, 405);
        assert.equal((await fetch(base + '/removeOldBackups/')).status, 405);
        const backup = await fetch(base + '/backupTable/', { method: 'POST' });
        assert.equal(backup.status, 200);
        assert.match(await backup.text(), /verified/);
        assert.equal(backups, 1);
        assert.equal(resets, 0);
        const legacy = await fetch(base + '/createFileReportClients/');
        assert.equal(await legacy.text(), '/accountant/reports/saved-report/download?type=clients');
        const legacyOrders = await fetch(base + '/createFileReportOrders/');
        assert.equal(await legacyOrders.text(), '/accountant/reports/saved-report/download?type=orders');
        const entries = (await audit.list()).entries;
        assert.ok(entries.some(entry => entry.action === '/accountant/createFileReportClients' && entry.status === 200));
        assert.ok(entries.some(entry => entry.action === '/accountant/createFileReportOrders' && entry.status === 200));
        assert.ok(entries.some(entry => entry.action === '/accountant/resetClientsDataAfterRead' && entry.status === 405));
    } finally {
        await new Promise(resolve => server.close(resolve));
        if (previous) require.cache[modulePath] = previous;
        else delete require.cache[modulePath];
        await fs.rm(directory, { recursive: true, force: true });
    }
});
