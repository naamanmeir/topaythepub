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
const { createOutbox, reportCsv, reportFilename } = require('../module/tools/accountingExports');
const { visualRuns } = require('../module/tools/accountingPdf');
const { createAuditLog } = require('../module/tools/auditLog');
const time = { format: (value, pattern) => pattern === 'DD/MM/YY' ? '31/12/26' :
    pattern === 'YYYY-MM-DD' ? value.slice(0, 10) : value,
getTimeZone: () => 'UTC', iso: () => '2026-12-31T12:00:00Z' };
time.dayRange = () => [new Date('2026-12-31T00:00:00Z'), new Date('2027-01-01T00:00:00Z')];
time.date = value => value.getTime() < new Date('2026-12-31T00:00:00Z').getTime() ? '2026-12-30' : '2026-12-31';

function fixture() {
    const calls = [];
    const saved = new Map();
    const archives = new Map();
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
        if (sql.startsWith('SHOW TABLES')) return [...archives.keys()].map(name => ({ table: name }));
        if (sql.includes('information_schema.TABLES')) return values.map(name => ({ name, engine: flags.engine }));
        if (sql.includes('FROM `test_clients` ORDER')) return structuredClone(customers);
        if (sql.includes('FROM `test_orders` ORDER')) return structuredClone(orders);
        for (const [name, data] of archives) if (sql.includes('FROM `' + name + '`')) return structuredClone(data);
        if (sql.includes('SELECT id, payload')) return [...saved].filter(([id, row]) =>
            ['backup', 'closed'].includes(row.kind) && id > values[0]).sort(([a], [b]) => a.localeCompare(b))
            .slice(0, 25).map(([id, row]) => ({ id, payload: row.payload }));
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
        { clients: 'test_clients', orders: 'test_orders' }, { ...time, iso: () => flags.timestamp || time.iso() }),
    calls, flags, saved, archives, customers: () => customers, orders: () => orders };
}

test('reports distinguish balances from dated transactions and preserve account 50', async () => {
    const f = fixture();
    const open = await f.store.preview();
    assert.equal(open.total, 20);
    assert.equal(open.orderTotal, 20);
    assert.deepEqual(open.clients.map(row => row.account), [50]);
    assert.deepEqual(open.closeScope, { clients: 2, orders: 2 });
    // The test account below 50 is left out without any notice.
    assert.deepEqual(open.warnings, []);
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

test('current lists have full buyer activity and exact export columns', async () => {
    const f = fixture();
    f.orders()[0].sign = 1;
    const report = await f.store.preview({ mode: 'current' });
    assert.equal(report.orders.length, 1);
    assert.equal(report.clients[0].lastAction, '2026-12-31 12:00:00');
    const { parse } = require('csv-parse/sync');
    assert.deepEqual(parse(reportCsv(report, 'order-list'), { bom: true }),
        [['תאריך ושעה', 'שם מלא', 'סכום', 'מספר משתמש'], ['2026-12-31 12:00', "'=private", '20.00', '50']]);
    assert.deepEqual(parse(reportCsv(report, 'buyers'), { bom: true }),
        [['שם מלא', 'פעילות אחרונה', 'סך החוב', 'מספר משתמש'], ["'=private", '2026-12-31 12:00', '20.00', '50']]);
    const full = parse(reportCsv(report, 'order-details'), { bom: true });
    assert.equal(full[0].length, 8);
    assert.equal(full[1][5], "'@text");
    assert.equal(full[1][6], 'מדווחת');
    assert.equal(full[1][7], 'נוכחי');
    const buyers = parse(reportCsv({ ...report, clients: [report.clients[0],
        { ...report.clients[0], id: 3, name: 'Later buyer', lastAction: '2027-01-01 00:05:59', sum: 7 }] }, 'buyers'), { bom: true });
    assert.equal(buyers[1][0], 'Later buyer');
});

test('live open lists and their saved CSV exclude closed orders without filtering history', async () => {
    const f = fixture();
    f.orders()[0].sign = 1;
    f.orders().push({ orderid: 3, sign: 0, clientid: 1, client: '=private', info: 'Open', sum: 7, time: '2027-01-01 09:12:00' });
    const open = await f.store.preview({ mode: 'open' });
    assert.deepEqual(open.orders.map(row => row.orderid), [3]);
    const saved = await f.store.save(open.filters, open.token);
    assert.deepEqual(saved.orders.map(row => row.orderid), [3]);
    const { parse } = require('csv-parse/sync');
    assert.deepEqual(parse(reportCsv(saved, 'order-list'), { bom: true }).slice(1),
        [['2027-01-01 09:12', "'=private", '7.00', '50']]);
    const history = await f.store.preview({ mode: 'dates', from: '2026-12-31', to: '2027-01-01' });
    assert.deepEqual(history.orders.map(row => row.orderid), [1, 3]);
});

test('historical range deduplicates full backups, preserves missing customers and separates archived-only totals', async () => {
    const f = fixture();
    f.flags.timestamp = '2026-12-31T12:01:00Z';
    await f.store.backup();
    f.orders()[0].sum = 25;
    f.customers()[0].sum = 25;
    f.flags.timestamp = '2026-12-31T12:02:00Z';
    const latest = await f.store.backup();
    f.orders().splice(0, 1);
    f.customers().splice(0, 1);
    f.customers().push({ id: 3, account: 60, name: 'Current', sum: 7, last_action: '2027-01-01 09:12:00' });
    f.orders().push({ orderid: 3, sign: 0, clientid: 3, client: 'Current', info: 'Tea', sum: 7, time: '2027-01-01 09:12:00' });
    const report = await f.store.preview({ mode: 'history', from: '2026-12-31', to: '2027-01-01' });
    assert.equal(report.orders.length, 2);
    assert.equal(report.orders.find(row => row.orderid === 1).sum, 25);
    assert.equal(report.orders.find(row => row.orderid === 1).source, 'archive');
    assert.deepEqual(report.coverage, { backupCount: 2, currentOrders: 1, archivedOnlyOrders: 1, currentAmount: 7, archivedOnlyAmount: 25 });
    assert.equal(report.daily.length, 2);
    assert.equal(report.daily[0].archivedOnlyAmount, 25);
    const snapshot = await f.store.get(latest.id, false, true);
    assert.equal(snapshot.snapshotView, true);
    assert.equal(snapshot.orders.find(row => row.orderid === 1).sum, 25);
    assert.equal(snapshot.clients[0].sum, 25);
});

test('current order versions override backups even when moved outside the requested dates', async () => {
    const f = fixture();
    await f.store.backup();
    f.orders()[0].time = '2027-01-05 12:00:00';
    const report = await f.store.preview({ mode: 'history', from: '2026-12-31', to: '2026-12-31' });
    assert.equal(report.orders.length, 0);
    assert.equal(report.coverage.archivedOnlyAmount, 0);
});

test('unresolvable archived customers are surfaced as missing-order warnings', async () => {
    const f = fixture();
    f.customers().splice(0, 1);
    await f.store.backup();
    f.orders().splice(0, 1);
    const report = await f.store.preview({ mode: 'history', from: '2026-12-31', to: '2026-12-31' });
    assert.equal(report.orders.length, 0);
    assert.ok(report.warnings.some(warning => warning.includes('הזמנות ללא לקוח תואם')));
});

test('the latest archived version moved outside a range suppresses its older version', async () => {
    const f = fixture();
    f.flags.timestamp = '2026-12-31T12:01:00Z';
    await f.store.backup();
    f.flags.timestamp = '2026-12-31T12:02:00Z';
    f.orders()[0].time = '2027-01-05 12:00:00';
    await f.store.backup();
    f.orders().splice(0, 1);
    const report = await f.store.preview({ mode: 'history', from: '2026-12-31', to: '2026-12-31' });
    assert.equal(report.orders.length, 0);
});

test('range searches scan all backup batches, not just the history page', async () => {
    const f = fixture();
    for (let i = 0; i < 26; i++) await f.store.backup();
    const report = await f.store.preview({ mode: 'history', from: '2026-12-31', to: '2026-12-31' });
    assert.equal(report.orders.length, 1);
    assert.equal(report.coverage.backupCount, 26);
    assert.equal(f.calls.filter(call => call.sql?.includes('SELECT id, payload')).length, 2);
});

test('saving a changed list is refused and old customer archives can export buyers without invented orders', async () => {
    const f = fixture();
    const report = await f.store.preview({ mode: 'current' });
    f.orders()[0].sum = 22;
    await assert.rejects(f.store.save({ mode: 'current' }, report.token), /Data changed/);
    assert.equal(f.saved.size, 0);
    f.archives.set('test_clients_2026_12_31', [{ id: 1, account: 50, name: 'Archived', sum: 9, nick: 'A', last_action: '2026-12-31 12:05:00' }]);
    const archived = await f.store.legacy('test_clients_2026_12_31');
    assert.equal(archived.orders.length, 0);
    assert.equal(archived.clients[0].lastAction, '2026-12-31 12:05:00');
    assert.match(reportCsv(archived, 'buyers'), /Archived,2026-12-31 12:05,9.00/);
    assert.equal((await f.store.get(archived.id)).legacy, true);
    await assert.rejects(f.store.legacy('unknown'), /Unknown/);
});

test('two-day shortcut reports today and yesterday and simple export has exactly three fields', async () => {
    const f = fixture();
    f.orders()[0].client = 'Old name';
    const report = await f.store.recent();
    assert.deepEqual(report.filters, { mode: 'dates', from: '2026-12-30', to: '2026-12-31' });
    assert.equal(report.orders[0].accountName, '=private');
    const { parse } = require('csv-parse/sync');
    const rows = parse(reportCsv(report, 'simple'), { bom: true });
    assert.deepEqual(rows, [['סכום', 'תאריך', 'שם מלא'], ['20.00', '2026-12-31 12:00', "'=private"]]);
    const ordered = parse(reportCsv({ ...report, orders: [...report.orders,
        { ...report.orders[0], orderid: 3, sum: 7, date: '2027-01-01 00:05:59' }] }, 'simple'), { bom: true });
    assert.equal(ordered[1][1], '2027-01-01 00:05');
    assert.equal(ordered[2][1], '2026-12-31 12:00');
    assert.ok(ordered.every(row => row.length === 3));
    const detailed = parse(reportCsv({ ...report, orders: [...report.orders,
        { ...report.orders[0], orderid: 3, sum: 7, date: '2027-01-01 00:05:59' }] }, 'orders'), { bom: true });
    assert.equal(detailed[1][0], '3');
    assert.equal(detailed[2][0], '1');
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

test('export filenames end in the actual chronological order dates with short activity and empty fallbacks', () => {
    const report = { id: 'report-id', clients: [], orders: [
        { date: '2027-01-01 00:05:00' }, { date: '2026-12-31 23:59:00' }, { date: '2027-01-03 12:00:00' }
    ] };
    assert.equal(reportFilename(report, 'order-list'), 'pub_order-list_261231-270103.csv');
    assert.equal(reportFilename({ ...report, orders: [report.orders[1]] }, 'simple'), 'pub_simple_261231-261231.csv');
    assert.equal(reportFilename({ ...report, orders: [], clients: [{ lastAction: '2027-01-02 10:05:00' }] }, 'buyers'),
        'pub_buyers_270102-270102.csv');
    assert.equal(reportFilename({ ...report, orders: [] }, 'orders'), 'pub_orders_empty.csv');
    assert.throws(() => reportFilename({ ...report, orders: [{ date: '2027-02-30' }] }), /Invalid export date/);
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
        assert.match(exported.filename, /_261231-261231\.csv$/);
        assert.equal(await fs.readFile(path.join(directory, exported.filename), 'utf8'), csv);
        assert.equal((await fs.stat(path.join(directory, exported.filename))).mode & 0o077, 0);
        await createOutbox(directory).exportReport(report, 'clients');
        assert.deepEqual(await fs.readdir(directory), [exported.filename]);
        const simple = await createOutbox(directory).exportReport(report, 'simple');
        assert.match(simple.filename, /^pub_simple_/);
        assert.equal(await fs.readFile(path.join(directory, simple.filename), 'utf8'), reportCsv(report, 'simple'));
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
        for (const endpoint of ['/report/old.csv', '/accountant/reports/history', '/accountant/reports/preview', '/accountant/reports/recent']) {
            assert.equal((await fetch(base + endpoint)).status, 401);
            assert.equal((await fetch(base + endpoint, { headers: { 'x-role': '100' } })).status, 403);
            assert.equal((await fetch(base + endpoint, { headers: { 'x-role': '75', 'x-qr': '1' } })).status, 403);
            for (const role of ['50', '75', '0']) {
                assert.equal((await fetch(base + endpoint, { headers: { 'x-role': role } })).status, 200);
            }
        }
        assert.equal((await post('/accountant/reports/backup', {}, 100)).status, 403);
        const current = await fetch(base + '/accountant/reports/preview?mode=current', { headers: { 'x-role': '75' } });
        assert.equal((await current.json()).clients[0].lastAction, '2026-12-31 12:00:00');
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
        assert.match(downloaded.headers.get('content-disposition'), /_261231-261231\.csv/);
        assert.match(await downloaded.text(), /₪ 20\.00/);
        const exported = await post(`/accountant/reports/${saved.id}/export`, { type: 'clients', secret: 'private input' });
        assert.equal((await exported.json()).status, 'local-only');
        assert.equal((await post('/accountant/reports/close', { token: saved.token, confirm: false })).status, 400);
        const backupResponse = await post('/accountant/reports/backup', {});
        assert.equal(backupResponse.status, 201);
        const backup = await backupResponse.json();
        const snapshotView = await fetch(`${base}/accountant/reports/${backup.id}?snapshot=1`, { headers: { 'x-role': '75' } });
        assert.equal((await snapshotView.json()).snapshotView, true);
        const buyerCsv = await fetch(`${base}/accountant/reports/${backup.id}/download?type=buyers&snapshot=1`, { headers: { 'x-role': '75' } });
        assert.match(await buyerCsv.text(), /2026-12-31 12:00/);
        for (const type of ['order-list', 'order-details', 'buyers']) {
            const pdf = await fetch(`${base}/accountant/reports/${backup.id}/pdf?type=${type}&snapshot=1`, { headers: { 'x-role': '75' } });
            assert.equal(pdf.headers.get('content-type'), 'application/pdf');
            assert.match(pdf.headers.get('content-disposition'), /^attachment; filename="pub_[a-z-]+_\d{6}-\d{6}\.pdf"$/);
            assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
        }
        // Hebrew words are placed right to left; numbers and Latin words keep their own direction.
        assert.deepEqual(visualRuns('חוב 25.00 ₪'), ['₪', ' ', '25.00', ' ', 'חוב']);
        assert.deepEqual(visualRuns('John Doe (כהן)'), ['(', 'כהן', ')', ' ', 'John', ' ', 'Doe']);
        const rangeResponse = await fetch(base + '/accountant/reports/preview?mode=history&from=2026-12-31&to=2027-01-01', { headers: { 'x-role': '75' } });
        const range = await rangeResponse.json();
        assert.equal(range.coverage.backupCount, 1);
        assert.equal(range.coverage.currentOrders, 1);
        f.archives.set('test_clients_2026_12_31', [{ id: 1, account: 50, name: 'Archived', sum: 9, nick: 'A', last_action: '2026-12-31 12:05:00' }]);
        assert.equal((await post('/accountant/reports/legacy', { archive: 'test_clients_2026_12_31' })).status, 201);
        const backupDownload = await fetch(`${base}/accountant/reports/${backup.id}/backup`, { headers: { 'x-role': '75' } });
        assert.equal((await backupDownload.json()).snapshot.orders.length, 2);
        assert.equal((await post('/accountant/reports/close', { token: saved.token, confirm: true })).status, 201);
        assert.equal((await fetch(base + '/accountant/reports/close', { headers: { 'x-role': '75' } })).status, 400);
        const entries = (await audit.list()).entries;
        assert.ok(entries.some(entry => entry.action === '/accountant/reports/save' && entry.status === 201));
        assert.ok(entries.some(entry => entry.action === '/accountant/reports/export' && entry.status === 200));
        assert.ok(entries.some(entry => entry.action === '/accountant/reports/backup' && entry.status === 201));
        assert.ok(entries.some(entry => entry.action === '/accountant/reports/close' && entry.status === 201));
        assert.ok(entries.some(entry => entry.action === '/accountant/reports/legacy' && entry.status === 201));
        assert.doesNotMatch(JSON.stringify(entries), /test_clients_2026_12_31/);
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
    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, '../views'));
    app.use((req, res, next) => { req.session = { userid: 'accountant', userclass: Number(req.get('x-role') || 75) }; next(); });
    app.use(audit.middleware);
    app.use('/accountant', require('../routes/router_accountant'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/accountant`;
    try {
        const manager = await fetch(base + '/', { headers: { 'x-role': '50' }, redirect: 'manual' });
        assert.equal(manager.status, 302);
        assert.equal(manager.headers.get('location'), '/manage#accounting');
        const accountant = await fetch(base + '/');
        assert.equal(accountant.status, 200);
        assert.match(await accountant.text(), /id="accountingWorkspace"/);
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
