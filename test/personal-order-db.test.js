const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_TABLE_CLIENTS = 'clients_test';
process.env.DB_TABLE_ORDERS = 'orders_test';
process.env.DB_TABLE_PRODUCTS = 'products_test';
const calls = [];
let existingRequest = null;
let productPrice = 7;
let failBalance = false;
let engine = 'InnoDB';
let allowedProducts = null;
let orderingEnabled = true;
let blocked = false;
let lastOrderId = 42;
let balance = 20;
let orderRule = false;
let legacyOrderSign = 0;
let failDeleteBalance = false;
let supplyCounting = false;
let supplyConsumption = [];
let failSupply = false;
const connection = {
    beginTransaction: async () => calls.push('begin'),
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
    query: async (sql, values) => {
        calls.push({ sql, values });
        if (sql.includes('SELECT counting FROM `orders_test_supply_settings`')) return [{ counting: Number(supplyCounting) }];
        if (sql.includes('SELECT item_id, quantity FROM `orders_test_supply_recipes`')) return [{ item_id: 3, quantity: '0.500' }];
        if (sql.includes('SELECT item_id, quantity FROM `orders_test_supply_consumption`')) return supplyConsumption;
        if (failSupply && sql.includes('UPDATE `orders_test_supply_items`')) throw new Error('supply write failed');
        if (sql.includes('information_schema.TABLES')) return Array.from({ length: values.length }, () => ({ engine }));
        if (sql.includes('SELECT settings, session_version')) return [{ settings: JSON.stringify(require('../module/tools/personalSettings').defaults), session_version: 0 }];
        if (sql.includes('SELECT session_version FROM `orders_test_personal_profiles`')) return [];
        if (sql.includes('SELECT `sum` FROM `clients_test`')) return [{ sum: balance }];
        if (sql.includes('SELECT orderid, `sum`, info, sign')) return [{ orderid: 42, sum: 14, info: 'Tea', sign: legacyOrderSign }];
        if (sql.includes('SELECT orderid, `sum`, info FROM `orders_test`')) return [{ orderid: lastOrderId, sum: 14, info: 'Tea - 2, ' }];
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
        if (failBalance && sql.includes('SET last_action')) throw new Error('balance update failed');
        if (failDeleteBalance && sql.includes('SET `sum` = `sum` -')) throw new Error('delete balance failed');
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
    engine = 'InnoDB';
    allowedProducts = null;
    orderingEnabled = true;
    blocked = false;
    lastOrderId = 42;
    balance = 20;
    orderRule = false;
    legacyOrderSign = 0;
    failDeleteBalance = false;
    supplyCounting = false;
    supplyConsumption = [];
    failSupply = false;
});

test('enabled stock counting follows order commit and failures roll back', async () => {
    supplyCounting = true;
    await order();
    const update = calls.find(call => call.sql?.includes('SET quantity = quantity -'));
    assert.deepEqual(update.values, ['1.000', 3]);
    assert.ok(calls.find(call => call.sql?.includes('INSERT INTO `orders_test_supply_consumption`')));
    assert.ok(calls.includes('commit'));
    calls.length = 0;
    failSupply = true;
    await assert.rejects(order(), /supply write failed/);
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.includes('commit'), false);
});

test('deleting a counted order restores its recorded stock even when counting is off', async () => {
    supplyConsumption = [{ item_id: 3, quantity: '1.000' }];
    await db.dbDeleteLastOrderById(1);
    const update = calls.find(call => call.sql?.includes('SET quantity = quantity +'));
    assert.deepEqual(update.values, ['1.000', 3]);
    assert.ok(calls.find(call => call.sql?.startsWith('DELETE FROM `orders_test_supply_consumption`')));
    assert.ok(calls.includes('commit'));
});

test('order and balance are committed together with server-side prices', async () => {
    assert.deepEqual(await order(), { orderId: '42', total: 14 });
    const insert = calls.find(call => call.sql && call.sql.includes('INSERT INTO `orders_test`'));
    assert.deepEqual(insert.values, ['Tea - 2, ', 14, 1, 'Alice']);
    assert.ok(calls.find(call => call.sql && call.sql.includes('SET last_action')));
    assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('orders do not enqueue Spotify requests outside interactions', async () => {
    await order();
    assert.equal(calls.some(call => call.sql && call.sql.includes('spotify_requests')), false);
    assert.ok(calls.includes('commit'));
});

test('legacy deletion locks the customer before the order and notifies only after commit', async () => {
    const observed = [];
    const result = await db.dbDeleteLastOrderById(1, { unpaidOnly: true,
        onDeleted: row => observed.push([row.orderid, calls.includes('commit')]) });
    assert.match(result, /DELETE LAST ORDER/);
    const locked = calls.filter(call => call.sql?.includes('FOR UPDATE'));
    assert.match(locked[0].sql, /clients_test/);
    assert.match(locked[1].sql, /orders_test/);
    assert.deepEqual(observed, [[42, true]]);
    assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('legacy deletion rejects closed orders and rolls back failed balance updates', async () => {
    legacyOrderSign = 1;
    assert.equal(await db.dbDeleteLastOrderById(1, { unpaidOnly: true }), 'order already paid');
    assert.equal(calls.some(call => call.sql?.startsWith('DELETE')), false);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    calls.length = 0;
    legacyOrderSign = 0;
    failDeleteBalance = true;
    await assert.rejects(db.dbDeleteLastOrderById(1), /delete balance failed/);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    assert.equal(calls.includes('commit'), false);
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
    await submit(async (id, count) => { observed.push([id, count, calls.includes('commit')]); });
    assert.deepEqual(observed, [[42, 1, true]]);
    existingRequest = { client_id: 1, fingerprint: 'hash', order_id: 42n, total: 14 };
    await submit(async () => { observed.push('duplicate'); });
    assert.deepEqual(observed, [[42, 1, true]]);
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
    assert.deepEqual(await db.dbDeletePersonalLastOrder(1, 42, 0, 0), { orderId: 42, info: 'Tea - 2, ', total: 14 });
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
