const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_TABLE_CLIENTS = 'clients_test';
process.env.DB_TABLE_ORDERS = 'orders_test';
process.env.DB_TABLE_PRODUCTS = 'products_test';
const calls = [];
let existingRequest = null;
let productPrice = 7;
let failBalance = false;
let failSpotify = false;
let engine = 'InnoDB';
let allowedProducts = null;
let orderingEnabled = true;
let blocked = false;
let lastOrderId = 42;
let balance = 20;
let orderRule = false;
const connection = {
    beginTransaction: async () => calls.push('begin'),
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
    query: async (sql, values) => {
        calls.push({ sql, values });
        if (sql.includes('information_schema.TABLES')) return Array.from({ length: values.length }, () => ({ engine }));
        if (sql.includes('SELECT settings, session_version')) return [{ settings: JSON.stringify(require('../module/tools/personalSettings').defaults), session_version: 0 }];
        if (sql.includes('SELECT session_version FROM `orders_test_personal_profiles`')) return [];
        if (sql.includes('SELECT `sum` FROM `clients_test`')) return [{ sum: balance }];
        if (sql.includes('SELECT orderid, `sum` FROM `orders_test`')) return [{ orderid: lastOrderId, sum: 14 }];
        if (sql.includes('SELECT settings FROM `orders_test_personal_settings`')) return [{ settings: JSON.stringify({ ...require('../module/tools/personalSettings').defaults, orderingEnabled }) }];
        if (sql.includes('SELECT blocked FROM `orders_test_personal_directory`')) return [{ blocked: blocked ? 1 : 0 }];
        if (sql.includes('SELECT registered, blocked FROM `orders_test_personal_directory`')) return [{ registered: 1, blocked: blocked ? 1 : 0 }];
        if (sql.includes('SELECT login_count, order_count FROM')) return [{ login_count: 0, order_count: 1 }];
        if (sql.includes('SELECT trigger_key, threshold, message FROM')) return orderRule ?
            [{ trigger_key: 'order', message: 'Order {{order_id}} for {{order_total}}' }] : [];
        if (sql.includes('SELECT allowed_products FROM `orders_test_personal_profiles`')) return allowedProducts === null ? [] : [{ allowed_products: JSON.stringify(allowedProducts) }];
        if (sql.includes('SELECT client_id, fingerprint')) {
            return [existingRequest || { client_id: 1, fingerprint: 'hash', order_id: null }];
        }
        if (sql.includes('SELECT name, nick FROM')) return [{ name: 'Alice', nick: 'Ali' }];
        if (sql.includes('SELECT itemname, price')) return [{ itemname: 'Tea', price: productPrice }];
        if (sql.includes('INSERT INTO `orders_test`')) return { insertId: 42n };
        if (failSpotify && sql.includes('INSERT INTO `orders_test_spotify_requests`')) throw new Error('Spotify queue unavailable');
        if (failBalance && sql.includes('SET last_action')) throw new Error('balance update failed');
        return { affectedRows: 1 };
    }
};
const mariadbPath = require.resolve('mariadb');
require.cache[mariadbPath] = {
    id: mariadbPath, filename: mariadbPath, loaded: true,
    exports: { createPool: () => ({
        getConnection: async () => connection,
        query: async (sql, values) => {
            calls.push({ sql, values });
            if (sql.includes('SELECT client_id FROM')) return [{ client_id: 1 }];
            return { affectedRows: 1 };
        }
    }) }
};
const db = require('../module/database/db');
const order = () => db.dbPlacePersonalOrder(1, 'request', 'hash', [{ id: 5, quantity: 2, expectedPrice: 7 }], 14);

test.beforeEach(() => {
    calls.length = 0;
    existingRequest = null;
    productPrice = 7;
    failBalance = false;
    failSpotify = false;
    engine = 'InnoDB';
    allowedProducts = null;
    orderingEnabled = true;
    blocked = false;
    lastOrderId = 42;
    balance = 20;
    orderRule = false;
});

test('order and balance are committed together with server-side prices', async () => {
    assert.deepEqual(await order(), { orderId: '42', total: 14 });
    const insert = calls.find(call => call.sql && call.sql.includes('INSERT INTO `orders_test`'));
    assert.deepEqual(insert.values, ['Tea - 2, ', 14, 1, 'Alice']);
    assert.ok(calls.find(call => call.sql && call.sql.includes('SET last_action')));
    assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('Spotify requests are transactional and queue failures do not cancel the order', async () => {
    await order();
    assert.ok(calls.some(call => call.sql && call.sql.includes('INSERT INTO `orders_test_spotify_requests`')));
    assert.ok(calls.indexOf('commit') > calls.findIndex(call => call.sql && call.sql.includes('spotify_requests')));
    calls.length = 0;
    failSpotify = true;
    await order();
    assert.ok(calls.includes('ROLLBACK TO SAVEPOINT spotify_order') ||
        calls.some(call => call.sql === 'ROLLBACK TO SAVEPOINT spotify_order'));
    assert.ok(calls.includes('commit'));
    assert.equal(calls.includes('rollback'), false);
    calls.length = 0;
    existingRequest = { client_id: 1, fingerprint: 'hash', order_id: 42n, total: 14 };
    await order();
    assert.equal(calls.some(call => call.sql && call.sql.includes('spotify_requests')), false);
});

test('retries return the original order without inserting another', async () => {
    existingRequest = { client_id: 1, fingerprint: 'hash', order_id: 42n, total: 14 };
    assert.deepEqual(await order(), { orderId: '42', total: 14 });
    assert.equal(calls.some(call => call.sql && call.sql.includes('INSERT INTO `orders_test`')), false);
    existingRequest.fingerprint = 'different';
    await assert.rejects(order(), { code: 'ORDER_CONFLICT' });
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});

test('new personal orders notify interactions only after commit and never on retries', async () => {
    const observed = [];
    const submit = callback => db.dbPlacePersonalOrder(1, 'request', 'hash',
        [{ id: 5, quantity: 2, expectedPrice: 7 }], 14, callback);
    await submit(async id => { observed.push([id, calls.includes('commit')]); });
    assert.deepEqual(observed, [[42, true]]);
    existingRequest = { client_id: 1, fingerprint: 'hash', order_id: 42n, total: 14 };
    await submit(async () => { observed.push('duplicate'); });
    assert.deepEqual(observed, [[42, true]]);
});

test('a personal order sends its automation once and an idempotent retry sends nothing', async () => {
    orderRule = true;
    await order();
    const sent = calls.filter(call => call.sql && call.sql.includes('INSERT INTO `orders_test_personal_messages`'));
    assert.deepEqual(sent[0].values, [1, 'Order 42 for 14']);
    calls.length = 0;
    existingRequest = { client_id: 1, fingerprint: 'hash', order_id: 42, total: 14 };
    await order();
    assert.equal(calls.some(call => call.sql && call.sql.includes('personal_automation_counts')), false);
    assert.equal(calls.some(call => call.sql && call.sql.includes('personal_messages')), false);
});

test('changed prices and balance update failures roll back the transaction', async () => {
    productPrice = 8;
    await assert.rejects(order(), { code: 'ORDER_CHANGED' });
    assert.equal(calls.some(call => call.sql && call.sql.includes('INSERT INTO `orders_test`')), false);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    calls.length = 0;
    productPrice = 7;
    failBalance = true;
    await assert.rejects(order(), /balance update failed/);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    assert.equal(calls.includes('commit'), false);
});

test('non-transactional tables are rejected before writing an order', async () => {
    engine = 'MyISAM';
    await assert.rejects(order(), /requires InnoDB/);
    assert.equal(calls.includes('begin'), false);
    assert.equal(calls.some(call => call.sql && call.sql.includes('INSERT INTO')), false);
    assert.equal(calls.at(-1), 'release');
});

test('paused ordering and per-customer product restrictions are enforced on new orders', async () => {
    orderingEnabled = false;
    await assert.rejects(order(), { code: 'ORDER_PAUSED' });
    orderingEnabled = true;
    allowedProducts = [99];
    await assert.rejects(order(), { code: 'ORDER_CHANGED' });
    assert.equal(calls.some(call => call.sql && call.sql.includes('INSERT INTO `orders_test`')), false);
});

test('a block is checked inside the order transaction', async () => {
    blocked = true;
    await assert.rejects(order(), { code: 'PERSONAL_BLOCKED' });
    assert.equal(calls.some(call => call.sql && call.sql.includes('INSERT INTO `orders_test`')), false);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});

test('changing a personal block revokes sessions in the same transaction', async () => {
    await db.dbSetPersonalDetails(1, true, 'note');
    assert.ok(calls.some(call => call.sql && call.sql.includes('session_version = session_version + 1')));
    assert.deepEqual(calls.slice(-2), ['commit', 'release']);
    calls.length = 0;
    blocked = true;
    await db.dbSetPersonalDetails(1, true, 'updated note');
    assert.equal(calls.some(call => call.sql && call.sql.includes('session_version = session_version + 1')), false);
});

test('deleting the last personal order validates identity and commits the balance atomically', async () => {
    await db.dbDeletePersonalLastOrder(1, 42, 0, 0);
    assert.ok(calls.some(call => call.sql && call.sql.includes('DELETE FROM `orders_test`')));
    assert.deepEqual(calls.slice(-2), ['commit', 'release']);
    calls.length = 0;
    lastOrderId = 43;
    await assert.rejects(db.dbDeletePersonalLastOrder(1, 42, 0, 0), { code: 'ORDER_CHANGED' });
    assert.equal(calls.some(call => call.sql && call.sql.includes('DELETE FROM `orders_test`')), false);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    calls.length = 0;
    lastOrderId = 42;
    blocked = true;
    await assert.rejects(db.dbDeletePersonalLastOrder(1, 42, 0, 0), { code: 'SESSION_EXPIRED' });
    assert.equal(calls.some(call => call.sql && call.sql.includes('DELETE FROM `orders_test`')), false);
    calls.length = 0;
    blocked = false;
    balance = 0;
    await assert.rejects(db.dbDeletePersonalLastOrder(1, 42, 0, 0), { code: 'INVALID_BALANCE' });
});

test('invitations use the selected lifetime and can only be consumed while unused', async () => {
    await db.dbCreatePersonalInvite(1, 'hash', 24);
    assert.match(calls[0].sql, /NOW\(\) \+ INTERVAL \? HOUR/);
    assert.deepEqual(calls[0].values, ['hash', 1, 24]);
    assert.equal(await db.dbPersonalInvite('hash'), 1);
    assert.match(calls[1].sql, /used_at IS NULL AND expires_at > NOW\(\)/);
    assert.equal(await db.dbConsumePersonalInvite('hash', 1), true);
    assert.match(calls[2].sql, /used_at IS NULL AND expires_at > NOW\(\)/);
});

test('message history cursor remains scoped to the customer', async () => {
    await db.dbPersonalMessages(1, 50);
    assert.match(calls[0].sql, /client_id = \? AND \(\? IS NULL OR id < \?\)/);
    assert.deepEqual(calls[0].values, [1, 50, 50]);
});

test('unread retrieval and dismissal are scoped to the customer', async () => {
    await db.dbPersonalUnreadMessages(1);
    assert.match(calls[0].sql, /client_id = \? AND read_at IS NULL ORDER BY id ASC LIMIT 100/);
    assert.deepEqual(calls[0].values, [1]);
    await db.dbDismissPersonalMessage(1, 42);
    assert.match(calls[1].sql, /WHERE client_id = \? AND id = \?/);
    assert.deepEqual(calls[1].values, [1, 42]);
});
