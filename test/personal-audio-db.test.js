const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_TABLE_CLIENTS = 'clients_test';
process.env.DB_TABLE_ORDERS = 'orders_test';
const calls = [];
let existing = [];
let eligible = [1, 2];
let engine = 'InnoDB';
let failInsert = false;
const connection = {
    beginTransaction: async () => calls.push('begin'),
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
    query: async (sql, values) => {
        calls.push({ sql, values });
        if (sql.includes('information_schema.TABLES')) return values.map(() => ({ engine }));
        if (sql.includes('WHERE audio_request_id')) return existing;
        if (sql.includes('SELECT d.client_id')) return eligible.map(client_id => ({ client_id }));
        if (sql.includes('INSERT INTO')) {
            if (failInsert) throw new Error('insert failed');
            return { affectedRows: 2 };
        }
        throw new Error('Unexpected SQL');
    }
};
const mariadbPath = require.resolve('mariadb');
require.cache[mariadbPath] = {
    id: mariadbPath, filename: mariadbPath, loaded: true,
    exports: { createPool: () => ({
        getConnection: async () => connection,
        query: async (sql, values) => {
            calls.push({ sql, values });
            return values[0] === 1 && values[1] === 42 ? [{ audio_file: 'clip' }] : [];
        }
    }) }
};
const db = require('../module/database/db');
const send = () => db.dbSendPersonalAudioMessages([2, 1], 'clip', 'request');

test.beforeEach(() => {
    calls.length = 0;
    existing = [];
    eligible = [1, 2];
    engine = 'InnoDB';
    failInsert = false;
});

test('saved delivery locks eligible recipients and inserts all messages transactionally', async () => {
    assert.equal((await send()).affectedRows, 2);
    const insert = calls.find(call => call.sql?.includes('INSERT INTO'));
    assert.deepEqual(insert.values, [2, 'clip', 'request', 1, 'clip', 'request']);
    assert.ok(calls.some(call => call.sql?.includes('d.blocked = 0') && call.sql.includes('FOR UPDATE')));
    assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('retries do not insert again and changed recipients or requests roll back', async () => {
    existing = [{ client_id: 1, audio_file: 'clip' }, { client_id: 2, audio_file: 'clip' }];
    assert.deepEqual(await send(), { affectedRows: 2, replayed: true });
    assert.equal(calls.some(call => call.sql?.includes('INSERT INTO')), false);
    existing[0].audio_file = 'other';
    await assert.rejects(send(), { code: 'AUDIO_REQUEST_CONFLICT' });
    existing = [];
    eligible = [1];
    await assert.rejects(send(), { code: 'RECIPIENT_CHANGED' });
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});

test('database failures and nontransactional tables never report a successful delivery', async () => {
    failInsert = true;
    await assert.rejects(send(), /insert failed/);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    calls.length = 0;
    engine = 'MyISAM';
    await assert.rejects(send(), /requires InnoDB/);
    assert.equal(calls.includes('begin'), false);
    assert.equal(await db.dbPersonalAudioMessage(1, 42), 'clip');
    assert.equal(await db.dbPersonalAudioMessage(2, 42), null);
});
