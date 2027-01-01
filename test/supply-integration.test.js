'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mariadb = require('mariadb');
const { createSupplyStore } = require('../module/database/supply');

test('supply deliveries, order counting and reversals are atomic', {
    skip: !process.env.SUPPLY_TEST_SOCKET && 'Set SUPPLY_TEST_SOCKET to an isolated test database'
}, async () => {
    const pool = mariadb.createPool({ socketPath: process.env.SUPPLY_TEST_SOCKET,
        user: 'root', database: 'supply_test', connectionLimit: 4 });
    const suffix = `${process.pid}_${Date.now()}`;
    const orders = `test_orders_${suffix}`;
    const products = `test_products_${suffix}`;
    const store = createSupplyStore(pool, orders, products);
    try {
        await pool.query(`CREATE TABLE \`${products}\` (itemid INT PRIMARY KEY, itemname VARCHAR(100)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        await pool.query(`CREATE TABLE \`${orders}\` (orderid INT PRIMARY KEY) ENGINE=InnoDB`);
        await pool.query(`INSERT INTO \`${products}\` VALUES (1, 'בירה'), (2, 'כוס')`);
        for (const sql of store.schema) await pool.query(sql);
        assert.equal((await store.list()).counting, false);
        await store.saveItem({ name: 'בירה', unit: 'ליטר', minimum: '2' });
        await store.saveItem({ id: 1, name: 'בירה', unit: 'ליטר', minimum: '2' });
        await store.saveItem({ name: 'כוסות', unit: 'יחידה', minimum: '3' });
        await store.saveSupplier({ name: 'ספק', phone: '', email: '' });
        await store.saveSupplier({ id: 1, name: 'ספק', phone: '', email: '' });
        await store.receive({ itemId: 1, supplierId: 1, quantity: '2.5', cost: '12.30' });
        await store.adjust({ id: 2, quantity: '10' });
        await store.saveRecipe({ productId: 1, itemId: 1, quantity: '0.5' });
        await store.saveRecipe({ productId: 1, itemId: 2, quantity: '1' });
        let connection = await pool.getConnection();
        await connection.beginTransaction();
        await store.countOrder(connection, 100, [{ id: 1, quantity: 2 }]);
        await connection.commit();
        connection.release();
        assert.equal(Number((await store.list()).items.find(row => row.id === 1).quantity), 2.5);
        await pool.query(`ALTER TABLE \`${products}\` ENGINE=MyISAM`);
        await assert.rejects(store.setCounting({ enabled: true }), /InnoDB/);
        await pool.query(`ALTER TABLE \`${products}\` ENGINE=InnoDB`);
        await store.setCounting({ enabled: true });
        connection = await pool.getConnection();
        await connection.beginTransaction();
        await store.countOrder(connection, 101, [{ id: 1, quantity: 6 }]);
        await connection.commit();
        connection.release();
        let state = await store.list();
        assert.doesNotThrow(() => JSON.stringify(state));
        assert.equal(Number(state.items.find(row => row.id === 1).quantity), -0.5);
        assert.equal(Number(state.items.find(row => row.id === 2).quantity), 4);
        assert.equal(state.deliveries.length, 1);
        await Promise.all([102, 103].map(async orderId => {
            const concurrent = await pool.getConnection();
            try {
                await concurrent.beginTransaction();
                await store.countOrder(concurrent, orderId, [{ id: 1, quantity: 1 }]);
                await concurrent.commit();
            } finally { concurrent.release(); }
        }));
        assert.equal(Number((await store.list()).items.find(row => row.id === 1).quantity), -1.5);
        connection = await pool.getConnection();
        await connection.beginTransaction();
        await store.restoreOrder(connection, 102);
        await store.restoreOrder(connection, 103);
        await connection.commit();
        connection.release();
        await store.setCounting({ enabled: false });
        connection = await pool.getConnection();
        await connection.beginTransaction();
        await store.restoreOrder(connection, 101);
        await connection.rollback();
        connection.release();
        assert.equal(Number((await store.list()).items.find(row => row.id === 1).quantity), -0.5);
        connection = await pool.getConnection();
        await connection.beginTransaction();
        await store.restoreOrder(connection, 101);
        await store.restoreOrder(connection, 101);
        await connection.commit();
        connection.release();
        state = await store.list();
        assert.equal(Number(state.items.find(row => row.id === 1).quantity), 2.5);
        assert.equal(Number(state.items.find(row => row.id === 2).quantity), 10);
        await assert.rejects(store.receive({ itemId: 1, supplierId: 999, quantity: 1, cost: 0 }), /ספק/);
        assert.equal(Number((await store.list()).items.find(row => row.id === 1).quantity), 2.5);
    } finally {
        for (const name of ['consumption', 'recipes', 'deliveries', 'suppliers', 'items', 'settings']) {
            await pool.query(`DROP TABLE IF EXISTS \`${orders}_supply_${name}\``);
        }
        await pool.query(`DROP TABLE IF EXISTS \`${products}\``);
        await pool.query(`DROP TABLE IF EXISTS \`${orders}\``);
        await pool.end();
    }
});

test('kiosk and personal orders count stock and deletion restores recorded usage', {
    skip: !process.env.SUPPLY_TEST_SOCKET && 'Set SUPPLY_TEST_SOCKET to an isolated test database'
}, async () => {
    const database = `supply_orders_test_${process.pid}`;
    const socketPath = process.env.SUPPLY_TEST_SOCKET;
    const driverPath = require.resolve('mariadb');
    const original = require.cache[driverPath].exports;
    const isolated = options => ({ ...options, host: undefined, port: undefined, socketPath, user: 'root', password: '' });
    require.cache[driverPath].exports = {
        ...original,
        createPool: options => original.createPool(isolated(options)),
        createConnection: options => original.createConnection(isolated(options))
    };
    Object.assign(process.env, {
        DB_DB: database, DB_TABLE_CLIENTS: 'clients', DB_TABLE_ORDERS: 'orders', DB_TABLE_PRODUCTS: 'products',
        DB_TABLE_USERS: 'users', DB_TABLE_SESSIONS: 'sessions', DB_TABLE_POSTS: 'posts', DB_TABLE_FACTS: 'facts',
        DEFAULTADMIN: '', DEFAULTADMINPASS: ''
    });
    const db = require('../module/database/db');
    let connection;
    try {
        await db.dbInitSchema();
        connection = await original.createConnection({ socketPath, user: 'root', database });
        const client = await connection.query("INSERT INTO clients (name, nick, account) VALUES ('Test', 'T', 50)");
        const product = await connection.query("INSERT INTO products (itemname, price, itemimgpath, stock, itemorder) VALUES ('Tea', 7, '', 1, 1)");
        const clientId = Number(client.insertId);
        const productId = Number(product.insertId);
        await db.supply.saveItem({ name: 'Tea', unit: 'cup', minimum: '1' });
        await db.supply.adjust({ id: 1, quantity: '5' });
        await db.supply.saveRecipe({ productId, itemId: 1, quantity: '0.5' });
        await db.supply.setCounting({ enabled: true });
        const legacy = await db.dbPlaceLegacyOrder(clientId, 'Tea - 2, ', 14, [{ id: productId, quantity: 2 }]);
        assert.equal(Number((await db.supply.list()).items[0].quantity), 4);
        await db.dbDeleteLastOrderById(clientId);
        assert.equal(Number((await db.supply.list()).items[0].quantity), 5);
        const requestId = 'a'.repeat(36);
        const personal = await db.dbPlacePersonalOrder(clientId, requestId, 'hash', [{ id: productId, quantity: 2, expectedPrice: 7 }], 14);
        assert.notEqual(String(legacy.insertId), personal.orderId);
        assert.equal(Number((await db.supply.list()).items[0].quantity), 4);
        await db.dbPlacePersonalOrder(clientId, requestId, 'hash', [{ id: productId, quantity: 2, expectedPrice: 7 }], 14);
        assert.equal(Number((await db.supply.list()).items[0].quantity), 4);
        await db.supply.setCounting({ enabled: false });
        await db.dbDeletePersonalLastOrder(clientId, Number(personal.orderId), 0, 0);
        assert.equal(Number((await db.supply.list()).items[0].quantity), 5);
    } finally {
        if (connection) await connection.end();
        await db.dbClose();
        const admin = await original.createConnection({ socketPath, user: 'root' });
        await admin.query(`DROP DATABASE IF EXISTS \`${database}\``);
        await admin.end();
        require.cache[driverPath].exports = original;
    }
});
