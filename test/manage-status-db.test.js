const test = require('node:test');
const assert = require('node:assert/strict');

for (const name of ['CLIENTS', 'ORDERS', 'PRODUCTS', 'POSTS', 'USERS']) {
    process.env[`DB_TABLE_${name}`] = `test_${name.toLowerCase()}`;
}
let lastQuery;
const mariadbPath = require.resolve('mariadb');
require.cache[mariadbPath] = {
    id: mariadbPath, filename: mariadbPath, loaded: true,
    exports: { createPool: () => ({ query: async sql => {
        lastQuery = sql;
        if (sql.includes('VERSION()')) return [{ version: 'database-version' }];
        return [{ clients: 4n, balance: '12', ordersToday: 2n }];
    } }) }
};
const db = require('../module/database/db');

test('usage aggregates configured tables and converts database numeric values to JSON numbers', async () => {
    assert.deepEqual(await db.dbGetUsageStatistics(), { clients: 4, balance: 12, ordersToday: 2 });
    assert.match(lastQuery, /FROM `test_clients`/);
    assert.match(lastQuery, /FROM `test_orders`/);
    assert.match(lastQuery, /`time` >= CURDATE\(\).*THEN `sum` ELSE 0 END\), 0\) AS orderValueToday/);
    assert.match(lastQuery, /COUNT\(DISTINCT CASE WHEN .* THEN clientid END\) AS clientsOrderedToday/);
    assert.match(lastQuery, /CASE WHEN sign = 0 THEN `sum` ELSE 0 END/);
    assert.match(lastQuery, /CASE WHEN stock > 0 THEN 1 END/);
});

test('database version comes from the database connection', async () => {
    assert.equal(await db.dbGetServerVersion(), 'database-version');
});
