const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_TABLE_CLIENTS = 'clients_test';
process.env.DB_TABLE_ORDERS = 'orders_test';
const registered = new Set();
const messages = [];
const counters = new Map();
let rules = [];
let failInsert = false;
let engine = 'InnoDB';
let blocked = false;
let nextOrderId = 40;
let lock = Promise.resolve();

function connection() {
    let releaseLock;
    let clientId;
    let pendingMessages = [];
    let markRegistered = false;
    let loginDelta = 0;
    let orderDelta = 0;
    return {
        beginTransaction: async () => {},
        query: async (sql, values) => {
            if (sql.includes('SELECT counting FROM `orders_test_supply_settings`')) return [{ counting: 0 }];
            if (sql.includes('information_schema.TABLES')) return values.map(() => ({ engine }));
            if (sql.includes('INSERT INTO `orders_test_personal_directory`')) {
                const previous = lock;
                lock = new Promise(resolve => { releaseLock = resolve; });
                await previous;
                clientId = values[0];
                return {};
            }
            if (sql.includes('SELECT registered, blocked FROM')) return [{ registered: registered.has(clientId), blocked }];
            if (sql.includes('SELECT message FROM')) return rules.filter(rule => rule.enabled && (!rule.trigger_key || rule.trigger_key === 'first_login'));
            if (sql.includes('INSERT INTO `orders_test_personal_automation_counts`')) {
                loginDelta += values[1]; orderDelta += values[2]; return {};
            }
            if (sql.includes('SELECT login_count, order_count FROM')) {
                const current = counters.get(clientId) || { login_count: 0, order_count: 0 };
                return [{ login_count: current.login_count + loginDelta, order_count: current.order_count + orderDelta }];
            }
            if (sql.includes('SELECT trigger_key, threshold, message FROM')) {
                return rules.filter(rule => rule.enabled && values.includes(rule.trigger_key));
            }
            if (sql.includes('SELECT name, nick FROM')) return [{ name: 'Alice', nick: 'Ali' }];
            if (sql.includes('INSERT INTO `orders_test`')) return { insertId: ++nextOrderId };
            if (sql.includes('UPDATE `clients_test`')) return {};
            if (sql.includes('INSERT INTO `orders_test_personal_messages`')) {
                if (failInsert) throw new Error('message storage unavailable');
                pendingMessages.push({ clientId: values[0], message: values[1] });
                return {};
            }
            if (sql.includes('UPDATE `orders_test_personal_directory`')) { markRegistered = true; return {}; }
            throw new Error('Unexpected query');
        },
        commit: async () => {
            if (markRegistered) registered.add(clientId);
            const current = counters.get(clientId) || { login_count: 0, order_count: 0 };
            counters.set(clientId, { login_count: current.login_count + loginDelta, order_count: current.order_count + orderDelta });
            messages.push(...pendingMessages);
            releaseLock();
        },
        rollback: async () => { if (releaseLock) releaseLock(); },
        release: () => {}
    };
}
const mariadbPath = require.resolve('mariadb');
require.cache[mariadbPath] = {
    id: mariadbPath, filename: mariadbPath, loaded: true,
    exports: { createPool: () => ({ getConnection: async () => connection() }) }
};
const db = require('../module/database/db');
const client = { id: 1, name: 'Alice', nick: 'Ali' };

test.beforeEach(() => {
    registered.clear();
    messages.length = 0;
    counters.clear();
    rules = [
        { enabled: true, message: 'Hello {{name}} ({{nick}})' },
        { enabled: false, message: 'Disabled' }
    ];
    failInsert = false;
    engine = 'InnoDB';
    blocked = false;
    nextOrderId = 40;
    lock = Promise.resolve();
});

test('registration rejects non-transactional tables before writing messages', async () => {
    engine = 'MyISAM';
    await assert.rejects(db.dbRegisterPersonalClient(client), /requires InnoDB/);
    assert.deepEqual(messages, []);
    assert.equal(registered.has(1), false);
});

test('a concurrent customer block prevents registration and delivery', async () => {
    blocked = true;
    await assert.rejects(db.dbRegisterPersonalClient(client), { code: 'PERSONAL_BLOCKED' });
    assert.deepEqual(messages, []);
    assert.equal(registered.has(1), false);
});

test('first registration sends enabled rules once even for concurrent sign-ins', async () => {
    const registrations = await Promise.all([db.dbRegisterPersonalClient(client), db.dbRegisterPersonalClient(client)]);
    assert.deepEqual(registrations.map(item => item.firstRegistration).sort(), [false, true]);
    assert.deepEqual(messages, [{ clientId: 1, message: 'Hello Alice (Ali)' }]);
    assert.equal(registered.has(1), true);
    await db.dbRegisterPersonalClient(client);
    assert.equal(messages.length, 1);
});

test('rules added later do not send to an already registered customer', async () => {
    rules = [];
    await db.dbRegisterPersonalClient(client);
    rules = [{ enabled: true, message: 'Hello {{name}}' }];
    await db.dbRegisterPersonalClient(client);
    assert.deepEqual(messages, []);
});

test('login milestones count kiosk activity, but only message registered unblocked customers once', async () => {
    rules = [{ enabled: true, trigger_key: 'login_count', threshold: 2, message: 'Login {{login_count}} for {{name}}' }];
    await db.dbRecordKioskLogin(client);
    assert.deepEqual(messages, []);
    await db.dbRegisterPersonalClient(client);
    assert.deepEqual(messages, [{ clientId: 1, message: 'Login 2 for Alice' }]);
    await db.dbRecordKioskLogin(client);
    assert.equal(messages.length, 1);
});

test('order rules fire for each order and each milestone multiple', async () => {
    registered.add(1);
    rules = [
        { enabled: true, trigger_key: 'order', message: 'Order {{order_id}}: {{order_total}}' },
        { enabled: true, trigger_key: 'order_count', threshold: 2, message: 'Count {{order_count}}' }
    ];
    const counts = [];
    for (let i = 0; i < 4; i++) counts.push((await db.dbPlaceLegacyOrder(1, 'Tea - 1, ', 7)).orderCount);
    assert.deepEqual(counts, [1, 2, 3, 4]);
    assert.deepEqual(messages.map(item => item.message), [
        'Order 41: 7', 'Order 42: 7', 'Count 2', 'Order 43: 7', 'Order 44: 7', 'Count 4'
    ]);
});

test('blocked customers accumulate counts without receiving messages', async () => {
    registered.add(1);
    blocked = true;
    rules = [{ enabled: true, trigger_key: 'order', message: 'Order {{order_id}}' }];
    await db.dbPlaceLegacyOrder(1, 'Tea - 1, ', 7);
    assert.deepEqual(messages, []);
    assert.equal(counters.get(1).order_count, 1);
    blocked = false;
    await db.dbPlaceLegacyOrder(1, 'Tea - 1, ', 7);
    assert.equal(messages.length, 1);
    assert.equal(counters.get(1).order_count, 2);
});

test('failed delivery rolls back registration so a retry can send the welcome', async () => {
    failInsert = true;
    await assert.rejects(db.dbRegisterPersonalClient(client), /message storage unavailable/);
    assert.equal(registered.has(1), false);
    assert.deepEqual(messages, []);
    failInsert = false;
    await db.dbRegisterPersonalClient(client);
    assert.equal(registered.has(1), true);
    assert.equal(messages.length, 1);
});
