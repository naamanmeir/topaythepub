'use strict';

// The one place for time. The process and the database always run in UTC;
// the zone chosen in the admin panel is applied only when a time is displayed,
// named or scheduled. Changing it therefore never shifts stored data.
process.env.TZ = 'UTC';

const fs = require('node:fs');
const path = require('node:path');

const configPath = path.join(__dirname, '../../config/system-time.json');
const defaultZone = 'UTC';
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const formatters = new Map();

function partsFormatter(timeZone) {
    let formatter = formatters.get(timeZone);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-GB', {
            timeZone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
        });
        formatters.set(timeZone, formatter);
    }
    return formatter;
}

function validZone(zone) {
    if (typeof zone !== 'string' || !/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(zone)) {
        throw new Error('Unknown time zone');
    }
    try {
        return new Intl.DateTimeFormat('en-GB', { timeZone: zone }).resolvedOptions().timeZone;
    } catch (error) {
        throw new Error('Unknown time zone');
    }
}

// Database values are UTC and carry no zone suffix.
function toDate(value) {
    if (value instanceof Date) return value;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(value)) {
        return new Date(value.replace(' ', 'T') + 'Z');
    }
    return new Date(value);
}

function createSystemTime(file = configPath) {
    let zone;
    const listeners = new Set();

    function getTimeZone() {
        if (zone) return zone;
        try {
            zone = validZone(JSON.parse(fs.readFileSync(file, 'utf8')).timeZone);
        } catch (error) {
            if (error.code !== 'ENOENT') console.error('Invalid system time settings, using UTC:', error.message);
            zone = defaultZone;
        }
        return zone;
    }

    function setTimeZone(value) {
        const next = validZone(value);
        const temporary = `${file}.${process.pid}.tmp`;
        try {
            fs.writeFileSync(temporary, JSON.stringify({ timeZone: next }, null, 2) + '\n');
            fs.renameSync(temporary, file);
        } finally {
            fs.rmSync(temporary, { force: true });
        }
        const changed = next !== getTimeZone();
        zone = next;
        if (changed) for (const listener of listeners) listener(next);
        return next;
    }

    function listTimeZones() {
        return [...new Set([defaultZone, getTimeZone(), ...Intl.supportedValuesOf('timeZone')])];
    }

    function onChange(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    // Wall-clock fields of an instant in the system zone (strings, zero padded).
    function parts(value = new Date(), timeZone = getTimeZone()) {
        const result = Object.fromEntries(partsFormatter(timeZone).formatToParts(toDate(value))
            .map(part => [part.type, part.value]));
        result.weekday = weekdays.indexOf(result.weekday);
        return result;
    }

    // Tokens: YYYY YY MM DD HH mm ss. Unparseable values are returned unchanged.
    function format(value = new Date(), pattern = 'YYYY-MM-DD HH:mm:ss') {
        const date = toDate(value);
        if (value === null || Number.isNaN(date.getTime())) return value;
        const p = parts(date);
        const tokens = {
            YYYY: p.year, YY: p.year.slice(-2), MM: p.month, DD: p.day,
            HH: p.hour, mm: p.minute, ss: p.second
        };
        return pattern.replace(/YYYY|YY|MM|DD|HH|mm|ss/g, token => tokens[token]);
    }

    const timestamp = value => format(value, 'YYYY-MM-DD HH:mm:ss');
    const date = value => format(value, 'YYYY-MM-DD');

    function offsetMinutes(value) {
        const instant = toDate(value);
        const p = parts(instant);
        const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
        return Math.round((wall - instant.getTime()) / 60000);
    }

    // ISO 8601 with the system zone offset, so it stays unambiguous.
    function iso(value = new Date()) {
        const instant = toDate(value);
        const offset = offsetMinutes(instant);
        const local = new Date(instant.getTime() + offset * 60000).toISOString().slice(0, -1);
        const absolute = Math.abs(offset);
        return `${local}${offset < 0 ? '-' : '+'}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
    }

    // UTC instants at which the given system-zone day starts and the next one starts.
    function dayRange(value = new Date()) {
        const [year, month, day] = date(value).split('-').map(Number);
        const startOf = offsetDays => {
            const wall = Date.UTC(year, month - 1, day + offsetDays);
            const guess = wall - offsetMinutes(new Date(wall)) * 60000;
            return new Date(wall - offsetMinutes(new Date(guess)) * 60000);
        };
        return [startOf(0), startOf(1)];
    }

    return { getTimeZone, setTimeZone, listTimeZones, onChange, parts, format, timestamp, date, iso, dayRange };
}

module.exports = createSystemTime();
module.exports.createSystemTime = createSystemTime;
module.exports.toDate = toDate;
