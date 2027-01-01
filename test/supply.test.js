'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSupplyStore } = require('../module/database/supply');

test('removing a missing mapping reports an error', async () => {
    const store = createSupplyStore({ query: async () => ({ affectedRows: 0 }) }, 'orders', 'products');
    await assert.rejects(store.saveRecipe({ productId: 1, itemId: 2, quantity: '0' }), error => error.status === 404);
});

test('large valid kiosk quantities are counted without an arbitrary cap', async () => {
    const store = createSupplyStore({}, 'orders', 'products');
    const calls = [];
    const connection = { query: async (sql, values) => {
        calls.push({ sql, values });
        if (sql.includes('SELECT counting')) return [{ counting: 1 }];
        if (sql.includes('SELECT item_id, quantity')) return [{ item_id: 2, quantity: '0.500' }];
        return { affectedRows: 1 };
    } };
    await store.countOrder(connection, 1, [{ id: 1, quantity: 1000 }]);
    assert.deepEqual(calls.find(call => call.sql.includes('SET quantity = quantity -')).values, ['500.000', 2]);
});
