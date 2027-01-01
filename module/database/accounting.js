'use strict';

const { randomUUID, createHash } = require('node:crypto');

function accountingError(message, status = 400) {
    return Object.assign(new Error(message), { status });
}

function normalizeFilters(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw accountingError('Invalid report filters');
    const mode = input.mode === undefined ? 'open' : input.mode;
    if (!['open', 'current', 'dates', 'history'].includes(mode)) throw accountingError('Invalid report type');
    const filters = { mode, from: '', to: '' };
    if (mode === 'dates' || mode === 'history') {
        for (const key of ['from', 'to']) {
            const value = input[key];
            if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
                !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
                throw accountingError('Choose valid start and end dates');
            }
            filters[key] = value;
        }
        if (filters.from > filters.to) throw accountingError('Start date must precede end date');
    }
    return filters;
}

function integer(value) {
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw accountingError('Invalid accounting amount or identifier', 500);
    return number;
}

function buildReport(snapshot, filters, time) {
    const customerIds = new Set(snapshot.clients.map(client => client.id));
    const eligible = new Map(snapshot.clients.filter(client => client.account >= 50).map(client => [client.id, client]));
    let missingOrders = 0;
    const orders = [];
    for (const order of snapshot.orders) {
        const date = time.format(order.time, 'YYYY-MM-DD');
        if (filters.mode === 'open' && order.sign !== 0) continue;
        if (['dates', 'history'].includes(filters.mode) && (date < filters.from || date > filters.to)) continue;
        const client = order.source === 'archive' && Number.isInteger(order.account)
            ? { account: order.account, name: order.accountName } : eligible.get(order.clientid);
        // Accounts below 50 are test accounts and are left out silently.
        if (client?.account < 50) continue;
        if (!client) {
            if (!customerIds.has(order.clientid)) missingOrders++;
            continue;
        }
        orders.push({ ...order, date: time.format(order.time, 'YYYY-MM-DD HH:mm:ss'),
            account: client.account, accountName: client.name });
    }
    const totals = new Map();
    for (const order of orders) totals.set(order.clientid, (totals.get(order.clientid) || 0) + order.sum);
    const historicalClients = new Map();
    if (filters.mode === 'history') for (const order of orders) {
        const existing = historicalClients.get(order.clientid);
        if (!existing || order.time > existing.last_action) historicalClients.set(order.clientid, {
            id: order.clientid, account: order.account, name: order.accountName, last_action: order.time
        });
    }
    const clients = [...(filters.mode === 'history' ? historicalClients : eligible).values()].filter(client =>
        ['open', 'current'].includes(filters.mode) ? client.sum > 0 : totals.has(client.id)).map(client => ({
        id: client.id, account: client.account, name: client.name,
        date: time.format(client.last_action, 'DD/MM/YY'),
        lastAction: time.format(client.last_action, 'YYYY-MM-DD HH:mm:ss'),
        sum: ['open', 'current'].includes(filters.mode) ? client.sum : totals.get(client.id)
    })).sort((a, b) => a.account - b.account || a.id - b.id);
    const total = clients.reduce((sum, client) => sum + client.sum, 0);
    const orderTotal = orders.reduce((sum, order) => sum + order.sum, 0);
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(orderTotal)) throw accountingError('Report total is too large', 500);
    const warnings = [];
    if (missingOrders) warnings.push(`${missingOrders} הזמנות ללא לקוח תואם לא נכללו.`);
    let balanceDifferences = 0;
    if (filters.mode === 'open') {
        const mismatches = [...eligible.values()].filter(client => client.sum !== (totals.get(client.id) || 0)).length;
        balanceDifferences = mismatches;
        if (mismatches) warnings.push(`${mismatches} יתרות לקוחות אינן תואמות להזמנות הפתוחות. יש לבדוק לפני סגירה.`);
    }
    return {
        filters, timeZone: time.getTimeZone(), createdAt: time.iso(),
        clients, orders, total, orderTotal, warnings, balanceDifferences,
        closeScope: { clients: snapshot.clients.length, orders: snapshot.orders.filter(order => order.sign === 0).length },
        token: createHash('sha256').update(JSON.stringify({ snapshot, filters, timeZone: time.getTimeZone() })).digest('hex')
    };
}

function createAccountingStore(pool, tables, time) {
    const quote = name => {
        if (typeof name !== 'string' || !/^[a-zA-Z0-9_]+$/.test(name) || name.length > 64) {
            throw accountingError('Invalid accounting table configuration', 500);
        }
        return '`' + name + '`';
    };
    const reportsName = tables.orders + '_accounting_reports';
    const clients = quote(tables.clients);
    const orders = quote(tables.orders);
    const reports = quote(reportsName);
    let initialization;
    function initialize() {
        if (!initialization) {
            initialization = pool.query(`CREATE TABLE IF NOT EXISTS ${reports} (
                id CHAR(36) NOT NULL PRIMARY KEY, kind VARCHAR(10) NOT NULL,
                created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
                payload LONGTEXT NOT NULL
            ) ENGINE=InnoDB`).catch(error => { initialization = undefined; throw error; });
        }
        return initialization;
    }
    async function readSnapshot(connection, lock) {
        // Match order placement's customer-before-order lock order.
        const customerRows = await connection.query(`SELECT id, account, name, nick, \`sum\`,
            DATE_FORMAT(last_action, '%Y-%m-%d %H:%i:%s') AS last_action
            FROM ${clients} ORDER BY id${lock ? ' FOR UPDATE' : ''}`);
        const orderRows = await connection.query(`SELECT orderid, sign, clientid, client, info, \`sum\`,
            DATE_FORMAT(\`time\`, '%Y-%m-%d %H:%i:%s') AS \`time\`
            FROM ${orders} ORDER BY orderid${lock ? ' FOR UPDATE' : ''}`);
        return {
            clients: customerRows.map(row => ({ ...row, id: integer(row.id), account: integer(row.account), sum: integer(row.sum) })),
            orders: orderRows.map(row => ({ ...row, orderid: integer(row.orderid), clientid: integer(row.clientid), sign: integer(row.sign), sum: integer(row.sum) }))
        };
    }
    async function run(kind, input = {}, token) {
        const filters = normalizeFilters(input);
        if (kind === 'closed' && (filters.mode !== 'open' || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))) {
            throw accountingError('Preview current charges before closing');
        }
        if (kind !== 'preview' || filters.mode === 'history') await initialize();
        const connection = await pool.getConnection();
        let started = false;
        try {
            const names = kind === 'preview' && filters.mode !== 'history' ? [tables.clients, tables.orders] : [tables.clients, tables.orders, reportsName];
            const engines = await connection.query(`SELECT TABLE_NAME AS name, ENGINE AS engine
                FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${names.map(() => '?').join(', ')})`,
            names);
            if (engines.length !== names.length || engines.some(row => row.engine !== 'InnoDB')) {
                throw accountingError('Reports and backups require InnoDB tables; no data was changed', 409);
            }
            await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            await connection.beginTransaction();
            started = true;
            let snapshot = await readSnapshot(connection, kind === 'closed');
            let backupCount = 0;
            if (filters.mode === 'history') {
                const combined = await historicalSnapshot(connection, snapshot, filters);
                snapshot = combined.snapshot;
                backupCount = combined.backupCount;
            }
            const report = buildReport(snapshot, filters, time);
            if (kind === 'saved' && token !== undefined && token !== report.token) {
                throw accountingError('Data changed. Refresh the list before saving or exporting.', 409);
            }
            if (filters.mode === 'history') {
                report.coverage = {
                    backupCount,
                    currentOrders: report.orders.filter(row => row.source === 'current').length,
                    archivedOnlyOrders: report.orders.filter(row => row.source === 'archive').length,
                    currentAmount: report.orders.filter(row => row.source === 'current').reduce((sum, row) => sum + row.sum, 0),
                    archivedOnlyAmount: report.orders.filter(row => row.source === 'archive').reduce((sum, row) => sum + row.sum, 0)
                };
                report.warnings.push('הארכיון כולל הזמנות שאינן קיימות כיום, ייתכן שנמחקו. סכומיהן מוצגים בנפרד ואינם אישור הכנסה או תשלום.');
                report.warnings.push('גיבויי לקוחות ישנים אינם מכילים פירוט הזמנות ולכן אינם יכולים להשלים עסקאות חסרות.');
                const daily = new Map();
                for (const row of report.orders) {
                    const day = row.date.slice(0, 10);
                    if (!daily.has(day)) daily.set(day, { date: day, orders: 0, currentAmount: 0, archivedOnlyAmount: 0 });
                    const bucket = daily.get(day);
                    bucket.orders++;
                    bucket[row.source === 'archive' ? 'archivedOnlyAmount' : 'currentAmount'] += row.sum;
                }
                report.daily = [...daily.values()].sort((a, b) => a.date.localeCompare(b.date));
            }
            if (kind === 'closed' && report.token !== token) throw accountingError('Data changed. Refresh the preview before closing.', 409);
            if (kind === 'closed' && report.balanceDifferences) {
                throw accountingError('Reconcile customer balances and open orders before closing', 409);
            }
            if (kind === 'closed' && !snapshot.orders.some(order => order.sign === 0) && !snapshot.clients.some(client => client.sum !== 0)) {
                throw accountingError('There are no open charges to close', 409);
            }
            if (kind !== 'preview') {
                report.id = randomUUID();
                report.kind = kind;
                const payload = JSON.stringify({ report, ...(kind === 'backup' || kind === 'closed' ? { snapshot } : {}) });
                await connection.query(`INSERT INTO ${reports} (id, kind, payload) VALUES (?, ?, ?)`, [report.id, kind, payload]);
                const saved = await connection.query(`SELECT payload FROM ${reports} WHERE id = ?`, [report.id]);
                if (saved.length !== 1 || saved[0].payload !== payload) throw accountingError('Backup verification failed; no balances were reset', 500);
                if (kind === 'closed') {
                    await connection.query(`UPDATE ${clients} SET \`sum\` = 0`);
                    await connection.query(`UPDATE ${orders} SET sign = 1 WHERE sign = 0`);
                }
            }
            await connection.commit();
            started = false;
            return report;
        } catch (error) {
            if (started) await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }
    async function historicalSnapshot(connection, current, filters) {
        const collected = new Map();
        const customers = new Map();
        let cursor = '';
        let backupCount = 0;
        // Read bounded batches; duplicate order IDs keep their latest backup version.
        while (true) {
            const rows = await connection.query(`SELECT id, payload FROM ${reports}
                WHERE kind IN ('backup', 'closed') AND id > ? ORDER BY id LIMIT 25`, [cursor]);
            for (const row of rows) {
                const payload = JSON.parse(row.payload);
                if (!payload.snapshot) throw accountingError('Incomplete accounting backup', 500);
                backupCount++;
                const version = Date.parse(payload.report.createdAt);
                if (!Number.isFinite(version)) throw accountingError('Invalid backup timestamp', 500);
                const identities = new Map(payload.snapshot.clients.map(client => [integer(client.id), client]));
                for (const raw of payload.snapshot.orders) {
                    const date = time.format(raw.time, 'YYYY-MM-DD');
                    const id = integer(raw.orderid);
                    const clientid = integer(raw.clientid);
                    const client = identities.get(clientid);
                    const previous = collected.get(id);
                    if (previous && (previous.version > version || previous.version === version && previous.backupId >= row.id)) continue;
                    if (date < filters.from || date > filters.to) {
                        collected.set(id, { outside: true, version, backupId: row.id });
                        continue;
                    }
                    if (!client) {
                        collected.set(id, { ...raw, orderid: id, clientid, sum: integer(raw.sum), sign: integer(raw.sign),
                            source: 'archive', version, backupId: row.id });
                        continue;
                    }
                    customers.set(clientid, { ...client, id: clientid, account: integer(client.account), sum: integer(client.sum) });
                    collected.set(id, { ...raw, orderid: id, clientid, sum: integer(raw.sum), sign: integer(raw.sign),
                        account: integer(client.account), accountName: client.name, source: 'archive', version, backupId: row.id });
                }
            }
            if (rows.length < 25) break;
            cursor = rows[rows.length - 1].id;
        }
        // Current records win even if their timestamp moved outside the selected range.
        for (const order of current.orders) collected.set(order.orderid, { ...order, source: 'current' });
        for (const client of current.clients) customers.set(client.id, client);
        return { snapshot: { clients: [...customers.values()], orders: [...collected.values()].filter(row => !row.outside) }, backupCount };
    }
    async function legacy(name) {
        const escaped = tables.clients.replace(/[\\%_]/g, value => '\\' + value);
        const archives = await pool.query('SHOW TABLES LIKE ?', [escaped + '\\_%']);
        if (typeof name !== 'string' || !archives.some(row => Object.values(row).includes(name))) {
            throw accountingError('Unknown customer archive');
        }
        await initialize();
        const connection = await pool.getConnection();
        let started = false;
        try {
            await connection.beginTransaction();
            started = true;
            const data = await connection.query(`SELECT id, account, name, nick, \`sum\`,
                DATE_FORMAT(last_action, '%Y-%m-%d %H:%i:%s') AS last_action FROM ${quote(name)} ORDER BY id`);
            const snapshot = { clients: data.map(row => ({ ...row, id: integer(row.id), account: integer(row.account), sum: integer(row.sum) })), orders: [] };
            const report = { ...buildReport(snapshot, normalizeFilters({ mode: 'current' }), time),
                id: randomUUID(), kind: 'saved', legacy: true, archiveName: name };
            report.warnings.push('ארכיון לקוחות ישן: מכיל יתרות ופעילות אחרונה בלבד, ללא פירוט הזמנות.');
            const payload = JSON.stringify({ report });
            await connection.query(`INSERT INTO ${reports} (id, kind, payload) VALUES (?, ?, ?)`, [report.id, report.kind, payload]);
            const saved = await connection.query(`SELECT payload FROM ${reports} WHERE id = ?`, [report.id]);
            if (saved.length !== 1 || saved[0].payload !== payload) throw accountingError('Archive report verification failed', 500);
            await connection.commit();
            started = false;
            return report;
        } catch (error) {
            if (started) await connection.rollback();
            throw error;
        } finally { connection.release(); }
    }
    async function get(id, includeBackup = false, viewSnapshot = false) {
        if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw accountingError('Invalid report identifier');
        await initialize();
        const rows = await pool.query(`SELECT payload FROM ${reports} WHERE id = ?`, [id]);
        if (!rows.length) throw accountingError('Report not found', 404);
        const payload = JSON.parse(rows[0].payload);
        if (viewSnapshot) {
            if (!payload.snapshot) throw accountingError('This record has no full backup', 400);
            const zone = payload.report.timeZone;
            const snapshotTime = { ...time, getTimeZone: () => zone, iso: () => payload.report.createdAt,
                format: (value, pattern) => {
                    if (zone === time.getTimeZone()) return time.format(value, pattern);
                    const p = time.parts(value, zone);
                    const tokens = { YYYY: p.year, YY: p.year.slice(-2), MM: p.month, DD: p.day, HH: p.hour, mm: p.minute, ss: p.second };
                    return pattern.replace(/YYYY|YY|MM|DD|HH|mm|ss/g, token => tokens[token]);
                } };
            return { ...buildReport(payload.snapshot, normalizeFilters({ mode: 'current' }), snapshotTime),
                id: payload.report.id, kind: payload.report.kind, snapshotView: true };
        }
        // Older saved reports still carry the test-account notice.
        payload.report.warnings = payload.report.warnings?.filter(warning => !warning.includes('חשבונות מתחת ל־50'));
        return includeBackup ? payload : payload.report;
    }
    async function list() {
        await initialize();
        const rows = await pool.query(`SELECT id, kind, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS createdAt
            FROM ${reports} ORDER BY created_at DESC, id DESC LIMIT 100`);
        return rows.map(row => ({ ...row, createdAt: time.iso(row.createdAt) }));
    }
    function recent() {
        const now = new Date();
        const [start] = time.dayRange(now);
        return run('preview', { mode: 'dates', from: time.date(new Date(start.getTime() - 1)), to: time.date(now) });
    }
    return { recent, preview: input => run('preview', input), save: (input, token) => run('saved', input, token),
        legacy, backup: () => run('backup'), close: token => run('closed', {}, token), get, list };
}

module.exports = { createAccountingStore, normalizeFilters, buildReport };
