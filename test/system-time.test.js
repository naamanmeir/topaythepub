const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSystemTime } = require('../module/tools/systemTime');

function temporaryFile(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'system-time-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    return path.join(directory, 'system-time.json');
}

test('the saved time zone persists, notifies listeners and rejects unknown zones', t => {
    const file = temporaryFile(t);
    const time = createSystemTime(file);
    const changes = [];
    time.onChange(zone => changes.push(zone));
    assert.equal(time.getTimeZone(), 'UTC');
    assert.throws(() => time.setTimeZone('Mars/Olympus'), /Unknown time zone/);
    assert.throws(() => time.setTimeZone(undefined), /Unknown time zone/);
    time.setTimeZone('Asia/Jerusalem');
    time.setTimeZone('Asia/Jerusalem');
    assert.deepEqual(changes, ['Asia/Jerusalem']);
    assert.equal(createSystemTime(file).getTimeZone(), 'Asia/Jerusalem');
});

test('stored UTC values are shown in the system zone, including daylight saving', t => {
    const time = createSystemTime(temporaryFile(t));
    time.setTimeZone('Asia/Jerusalem');
    assert.equal(time.timestamp('2026-01-31 22:30:00'), '2026-02-01 00:30:00');
    assert.equal(time.format('2026-07-31 22:30', 'DD-MM-YY HH:mm'), '01-08-26 01:30');
    assert.equal(time.iso(new Date('2026-07-01T00:00:00Z')), '2026-07-01T03:00:00.000+03:00');
    assert.equal(time.format('2026-07-31', 'DD/MM'), '31/07');
    assert.equal(time.format('unknown'), 'unknown');
    assert.deepEqual(time.dayRange(new Date('2026-03-27T12:00:00Z')).map(date => date.toISOString()),
        ['2026-03-26T22:00:00.000Z', '2026-03-27T21:00:00.000Z']);
});
