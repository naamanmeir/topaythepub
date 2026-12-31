'use strict';

const { randomUUID, createHash } = require('node:crypto');

function accountingError(message, status = 400) {
    return Object.assign(new Error(message), { status });
}

function normalizeFilters(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw accountingError('Invalid report filters');
    const mode = input.mode === undefined ? 'open' : input.mode;
    if (!['open', 'dates'].includes(mode)) throw accountingError('Invalid report type');
    const filters = { mode, from: '', to: '' };
    if (mode === 'dates') {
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
    let excludedOrders = 0;
    const orders = [];
    for (const order of snapshot.orders) {
        const date = time.format(order.time, 'YYYY-MM-DD');
        if (filters.mode === 'open' ? order.sign !== 0 : date < filters.from || date > filters.to) continue;
        const client = eligible.get(order.clientid);
        if (!client) {
            if (customerIds.has(order.clientid)) excludedOrders++;
            else missingOrders++;
            continue;
        }
        orders.push({ ...order, date: time.format(order.time, 'YYYY-MM-DD HH:mm:ss'), account: client.account });
    }
    const totals = new Map();
    for (const order of orders) totals.set(order.clientid, (totals.get(order.clientid) || 0) + order.sum);
    const clients = [...eligible.values()].filter(client =>
        filters.mode === 'open' ? client.sum > 0 : totals.has(client.id)).map(client => ({
        id: client.id, account: client.account, name: client.name,
        date: time.format(client.last_action, 'DD/MM/YY'),
        sum: filters.mode === 'open' ? client.sum : totals.get(client.id)
    })).sort((a, b) => a.account - b.account || a.id - b.id);
    const total = clients.reduce((sum, client) => sum + client.sum, 0);
    const orderTotal = orders.reduce((sum, order) => sum + order.sum, 0);
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(orderTotal)) throw accountingError('Report total is too large', 500);
    const warnings = [];
    if (missingOrders) warnings.push(`${missingOrders} הזמנות ללא לקוח תואם לא נכללו.`);
    if (excludedOrders) warnings.push(`${excludedOrders} הזמנות של חשבונות מתחת ל־50 לא נכללו.`);
    let balanceDifferences = 0;
    if (filters.mode === 'open') {
        const mismatches = [...eligible.values()].filter(client => client.sum !== (totals.get(client.id) || 0)).length;
        balanceDifferences = mismatches;
        if (mismatches) warnings.push(`${mismatches} יתרות לקוחות אינן תואמות להזמנות הפתוחות. יש לבדוק לפני סגירה.`);
    }
    const excludedBalance = snapshot.clients.filter(client => client.account < 50).reduce((sum, client) => sum + client.sum, 0);
    return {
        filters, timeZone: time.getTimeZone(), createdAt: time.iso(),
        clients, orders, total, orderTotal, warnings, balanceDifferences,
        closeScope: { clients: snapshot.clients.length, orders: snapshot.orders.filter(order => order.sign === 0).length, excludedBalance },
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
        if (kind !== 'preview') await initialize();
        const connection = await pool.getConnection();
        let started = false;
        try {
            const names = kind === 'preview' ? [tables.clients, tables.orders] : [tables.clients, tables.orders, reportsName];
            const engines = await connection.query(`SELECT TABLE_NAME AS name, ENGINE AS engine
                FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${names.map(() => '?').join(', ')})`,
            names);
            if (engines.length !== names.length || engines.some(row => row.engine !== 'InnoDB')) {
                throw accountingError('Reports and backups require InnoDB tables; no data was changed', 409);
            }
            await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            await connection.beginTransaction();
            started = true;
            const snapshot = await readSnapshot(connection, kind === 'closed');
            const report = buildReport(snapshot, filters, time);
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
    async function get(id, includeBackup = false) {
        if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw accountingError('Invalid report identifier');
        await initialize();
        const rows = await pool.query(`SELECT payload FROM ${reports} WHERE id = ?`, [id]);
        if (!rows.length) throw accountingError('Report not found', 404);
        const payload = JSON.parse(rows[0].payload);
        return includeBackup ? payload : payload.report;
    }
    async function list() {
        await initialize();
        const rows = await pool.query(`SELECT id, kind, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS createdAt
            FROM ${reports} ORDER BY created_at DESC, id DESC LIMIT 100`);
        return rows.map(row => ({ ...row, createdAt: time.iso(row.createdAt) }));
    }
    return { preview: input => run('preview', input), save: input => run('saved', input),
        backup: () => run('backup'), close: token => run('closed', {}, token), get, list };
}

module.exports = { createAccountingStore, normalizeFilters, buildReport };
