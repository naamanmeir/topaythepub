const test = require('node:test');
const assert = require('node:assert/strict');
const automations = require('../module/tools/personalAutomations');
require('../module/tools/systemTime').getTimeZone = () => 'Asia/Jerusalem';
const { validate, nextSchedule } = automations;

const days = [0, 1, 2, 3, 4, 5, 6];
test('Jerusalem schedules handle daylight saving gaps and repeated hours', () => {
    const spring = nextSchedule(new Date('2026-03-26T23:59:00Z'), '02:30', days);
    assert.equal(spring.toISOString(), '2026-03-27T23:30:00.000Z');
    const weekly = nextSchedule(new Date('2026-03-19T23:59:00Z'), '02:30', [5]);
    assert.equal(nextSchedule(weekly, '02:30', [5], weekly).toISOString(), '2026-04-02T23:30:00.000Z');
    const autumn = nextSchedule(new Date('2026-10-24T21:59:00Z'), '01:30', days);
    assert.equal(autumn.toISOString(), '2026-10-24T22:30:00.000Z');
    assert.equal(nextSchedule(autumn, '01:30', days, autumn).toISOString(), '2026-10-25T23:30:00.000Z');
});

test('rules accept only variables and settings available for their trigger', () => {
    const rule = { name: 'Rule', enabled: true, trigger: 'order_count', threshold: 3, message: '{{name}} {{order_count}} {{order_total}}' };
    assert.equal(validate(rule).threshold, 3);
    assert.throws(() => validate({ ...rule, threshold: 0 }), /count/);
    assert.throws(() => validate({ ...rule, message: '{{login_count}}' }), /variables/);
    assert.throws(() => validate({ ...rule, trigger: 'schedule', time: '25:30', days }), /schedule/);
    assert.throws(() => validate({ ...rule, trigger: 'schedule', message: '{{name}}', time: '20:30', days: [] }), /schedule/);
    assert.deepEqual(validate({ ...rule, trigger: 'schedule', message: '{{name}}', time: '20:30', days: [5, 1] }).days, [1, 5]);
});

process.env.DB_TABLE_CLIENTS = 'clients_test';
process.env.DB_TABLE_ORDERS = 'orders_test';
let next = '2026-03-22T10:00:00Z';
let failInsert = false;
let lock = Promise.resolve();
const messages = [];
function connection() {
    let releaseLock;
    let nextValue;
    const pending = [];
    return {
        beginTransaction: async () => {},
        query: async (sql, values) => {
            if (sql.includes('information_schema.TABLES')) return values.map(() => ({ engine: 'InnoDB' }));
            if (sql.includes('DATE_FORMAT(next_run_at')) {
                const previous = lock;
                lock = new Promise(resolve => { releaseLock = resolve; });
                await previous;
                return next <= values[0].replace(' ', 'T') + 'Z' ?
                    [{ id: 2, message: 'Hello {{name}}', schedule_time: '12:00', schedule_days: JSON.stringify(days), next_run: next }] : [];
            }
            if (sql.includes('JOIN `clients_test`')) return [{ id: 1, name: 'Alice', nick: 'Ali' }];
            if (sql.includes('INSERT INTO `orders_test_personal_messages`')) {
                if (failInsert) throw new Error('insertion failed');
                pending.push(values); return {};
            }
            if (sql.includes('SET next_run_at')) { nextValue = values[0].replace(' ', 'T') + 'Z'; return {}; }
            throw new Error('Unexpected query');
        },
        commit: async () => { if (nextValue) next = nextValue; messages.push(...pending); releaseLock(); },
        rollback: async () => { if (releaseLock) releaseLock(); },
        release: () => {}
    };
}
const mariadbPath = require.resolve('mariadb');
require.cache[mariadbPath] = { id: mariadbPath, filename: mariadbPath, loaded: true,
    exports: { createPool: () => ({ getConnection: async () => connection() }) } };
const db = require('../module/database/db');

test('scheduled occurrences catch up without duplicate concurrent delivery', async () => {
    const occurrence = new Date('2026-03-22T10:00:00Z');
    assert.deepEqual((await Promise.all([db.dbRunNextPersonalSchedule(occurrence), db.dbRunNextPersonalSchedule(occurrence)])).sort(), [false, true]);
    assert.equal(messages.length, 1);
    const afterDowntime = new Date('2026-03-24T10:00:00Z');
    while (await db.dbRunNextPersonalSchedule(afterDowntime)) {}
    assert.deepEqual(messages, [[1, 'Hello Alice'], [1, 'Hello Alice'], [1, 'Hello Alice']]);
    assert.equal(next, '2026-03-25T10:00:00Z');
});

test('a failed scheduled send leaves the occurrence due for retry', async () => {
    failInsert = true;
    await assert.rejects(db.dbRunNextPersonalSchedule(new Date('2026-03-25T10:00:00Z')), /insertion failed/);
    assert.equal(next, '2026-03-25T10:00:00Z');
    failInsert = false;
    assert.equal(await db.dbRunNextPersonalSchedule(new Date('2026-03-25T10:00:00Z')), true);
    assert.equal(messages.length, 4);
});
