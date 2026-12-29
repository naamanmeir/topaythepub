const crypto = require('node:crypto');
const systemTime = require('./systemTime');

const CODE_BYTES = 8;
const MAX_HOURS = 24 * 365;
const MAX_IMAGE_LENGTH = 700 * 1024;
const TEXT_LIMITS = { title: 80, subtitle: 200, footer: 200, icon: 8 };
const COLORS = ['background', 'color'];
const FLAGS = ['iconInCode', 'showLink', 'showExpiry'];

// The 64-bit code is derived from a stored random nonce and the server secret,
// so it can be reprinted while the database alone cannot be used to log in.
function deriveCode(nonce, secret = process.env.ACCESS_TOKEN_SECRET) {
    if (!secret) throw new Error('ACCESS_TOKEN_SECRET is required for QR login');
    return crypto.createHmac('sha256', secret).update(`qr-login:${nonce}`).digest()
        .subarray(0, CODE_BYTES).toString('base64url');
}

const isCode = code => typeof code === 'string' && /^[A-Za-z0-9_-]{11}$/.test(code);
const hashCode = code => crypto.createHash('sha256').update(code).digest('hex');
const createNonce = () => crypto.randomBytes(16).toString('hex');
const validHours = hours => Number.isInteger(hours) && hours >= 1 && hours <= MAX_HOURS;

function validateDesign(design) {
    if (!design || typeof design !== 'object' || Array.isArray(design)) throw new Error('invalid_design');
    const result = {};
    for (const [key, limit] of Object.entries(TEXT_LIMITS)) {
        const value = design[key] ?? '';
        if (typeof value !== 'string' || value.length > limit) throw new Error('invalid_design');
        result[key] = value;
    }
    for (const key of COLORS) {
        if (typeof design[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(design[key])) throw new Error('invalid_design');
        result[key] = design[key];
    }
    for (const key of FLAGS) result[key] = design[key] === true;
    const image = design.image ?? '';
    if (typeof image !== 'string' || image.length > MAX_IMAGE_LENGTH ||
        (image && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image))) {
        throw new Error('invalid_image');
    }
    result.image = image;
    return result;
}

const MAX_ENTRIES = 100000;
const MAX_SESSION_MINUTES = 30 * 24 * 60;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

// Opening hours are in the system time zone. A window such as 18:00-02:00 belongs to the day it starts.
function isOpen(link, now = new Date()) {
    const { hour, minute, weekday } = systemTime.parts(now);
    const days = link.open_days ?? '0123456';
    const { open_from: from, open_to: to } = link;
    if (!from || !to) return days.includes(String(weekday));
    const time = `${hour}:${minute}`;
    if (from <= to) return time >= from && time < to && days.includes(String(weekday));
    if (time >= from) return days.includes(String(weekday));
    return time < to && days.includes(String((weekday + 6) % 7));
}

// Whether a link currently admits its visitors (the entry limit is checked on entry).
function linkState(link, now) {
    if (link.revoked_at) return 'revoked';
    if (!Number(link.active)) return 'expired';
    if (Number(link.paused)) return 'paused';
    return isOpen(link, now) ? 'active' : 'closed';
}

const within = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

function validateSettings(body) {
    const label = typeof body?.label === 'string' ? body.label.trim() : '';
    const hours = body?.hours ?? null;
    const openFrom = body?.openFrom || null;
    const openTo = body?.openTo || null;
    const openDays = body?.openDays;
    if (!label || label.length > 80 || (hours !== null && !validHours(hours)) ||
        !within(body.maxEntries, MAX_ENTRIES) || !within(body.sessionMinutes, MAX_SESSION_MINUTES) ||
        Boolean(openFrom) !== Boolean(openTo) ||
        (openFrom && (!CLOCK.test(openFrom) || !CLOCK.test(openTo) || openFrom === openTo)) ||
        typeof openDays !== 'string' || !/^0?1?2?3?4?5?6?$/.test(openDays) || !openDays) {
        throw new Error('invalid_settings');
    }
    return { label, hours, maxEntries: body.maxEntries, sessionMinutes: body.sessionMinutes,
        openFrom, openTo, openDays };
}

// A short description for the usage list; the full user agent is not stored.
function deviceName(userAgent = '') {
    const find = names => names.find(([pattern]) => pattern.test(userAgent))?.[1];
    const system = find([[/iPad/, 'iPad'], [/iPhone/, 'iPhone'], [/Android/, 'Android'], [/Windows/, 'Windows'],
        [/Mac OS/, 'Mac'], [/Linux/, 'Linux']]) || 'Unknown';
    const browser = find([[/SamsungBrowser/, 'Samsung'], [/EdgA?\//, 'Edge'], [/OPR\//, 'Opera'],
        [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
    return browser ? `${system} · ${browser}` : system;
}

module.exports = {
    MAX_HOURS, deriveCode, isCode, hashCode, createNonce, validHours, validateDesign,
    isOpen, linkState, validateSettings, deviceName
};
