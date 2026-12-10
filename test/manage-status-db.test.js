const test = require('node:test');
const assert = require('node:assert/strict');

for (const name of ['CLIENTS', 'ORDERS', 'PRODUCTS', 'POSTS', 'USERS', 'SESSIONS']) {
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
    assert.match(lastQuery, /FROM `test_clients` WHERE account >= 50\) AS client_stats/);
    assert.match(lastQuery, /FROM `test_orders`\s+WHERE clientid IN \(SELECT id FROM `test_clients` WHERE account >= 50\)\) AS order_stats/);
    assert.match(lastQuery, /`time` >= CURDATE\(\).*THEN `sum` ELSE 0 END\), 0\) AS orderValueToday/);
    assert.match(lastQuery, /COUNT\(DISTINCT CASE WHEN .* THEN clientid END\) AS clientsOrderedToday/);
    assert.match(lastQuery, /CASE WHEN sign = 0 THEN `sum` ELSE 0 END/);
    assert.match(lastQuery, /CASE WHEN stock > 0 THEN 1 END/);
});

test('database version comes from the database connection', async () => {
    assert.equal(await db.dbGetServerVersion(), 'database-version');
});

test('active session query returns only the fields needed for current status', async () => {
    await db.dbGetActiveSessions();
    assert.match(lastQuery, /SELECT sessionId, time, userClass, userName, session FROM `test_sessions`/);
});
