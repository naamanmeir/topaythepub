const test = require('node:test');
const assert = require('node:assert/strict');

let outcomes = [];
let auditFailure = false;
const entries = [];
for (const [moduleName, exports] of [
    ['../module/database/db', { dbRunNextPersonalSchedule: async () => {
        const next = outcomes.shift();
        if (next instanceof Error) throw next;
        return next || false;
    } }],
    ['../module/tools/auditLog', { recordAction: async entry => {
        if (auditFailure) throw new Error('audit unavailable');
        entries.push(entry);
    } }]
]) {
    const filename = require.resolve(moduleName);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
const scheduler = require('../module/tools/personalAutomationScheduler');

test('scheduled occurrences are audited individually without message content', async () => {
    outcomes = [true, true, false];
    await scheduler.run();
    assert.deepEqual(entries, [
        { action: '/jobs/personal-automation', outcome: 'succeeded' },
        { action: '/jobs/personal-automation', outcome: 'succeeded' }
    ]);
});

test('scheduler surfaces delivery and audit failures', async () => {
    entries.length = 0;
    outcomes = [new Error('database unavailable')];
    await assert.rejects(scheduler.run(), /database unavailable/);
    assert.deepEqual(entries, [{ action: '/jobs/personal-automation', outcome: 'failed' }]);
    auditFailure = true;
    outcomes = [true];
    await assert.rejects(scheduler.run(), /audit unavailable/);
    auditFailure = false;
});
