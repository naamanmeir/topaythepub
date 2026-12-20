const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_TABLE_FACTS = 'facts_priority_test';
const queries = [];
let levelColumn = { columnDefault: null, nullable: 'YES' };
const mariadbPath = require.resolve('mariadb');
require.cache[mariadbPath] = {
    id: mariadbPath, filename: mariadbPath, loaded: true,
    exports: {
        createPool: () => ({
            query: async (sql, values) => {
                queries.push({ sql, values });
                if (sql.includes('INFORMATION_SCHEMA.COLUMNS') && sql.includes("COLUMN_NAME = 'level'")) return [{ ...levelColumn }];
                if (sql.includes('MODIFY COLUMN level INT NOT NULL DEFAULT 50')) {
                    levelColumn = { columnDefault: 50, nullable: 'NO' };
                }
                if (sql.includes('MAX(sort_order)')) return [{ nextOrder: 3 }];
                return {};
            }
        })
    }
};
const db = require('../module/database/db');

test('legacy zero and null fact levels migrate to neutral only once', async () => {
    await db.dbEnsureFactPriority();
    assert.match(queries[1].sql, /level IS NULL OR level = 0 THEN 50/);
    assert.match(queries[1].sql, /LEAST\(100, GREATEST\(0, level\)\)/);
    assert.match(queries[2].sql, /MODIFY COLUMN level INT NOT NULL DEFAULT 50/);

    queries.length = 0;
    await db.dbEnsureFactPriority();
    assert.doesNotMatch(queries.map(query => query.sql).join('\n'), /level IS NULL OR level = 0/);
    assert.match(queries.at(-1).sql, /WHERE level < 0 OR level > 100/);
});

test('new facts default to priority 50 and listed facts include their level and sort order', async () => {
    await db.dbInsertFact('new fact');
    assert.match(queries.at(-1).sql, /INSERT INTO `facts_priority_test` \(fact, level, sort_order\)/);
    assert.deepEqual(queries.at(-1).values, ['new fact', 50, 3]);

    await db.dbGetFactsList();
    assert.match(queries.at(-1).sql, /SELECT factid AS id, fact, level/);
    assert.match(queries.at(-1).sql, /ORDER BY sort_order ASC, factid ASC/);

    await db.dbUpdateFactById(8, 'updated fact', 100);
    assert.deepEqual(queries.at(-1).values, ['updated fact', 100, 8]);
});
