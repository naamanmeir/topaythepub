const crypto = require('node:crypto');
const systemTime = require('./systemTime');
const mediaLibrary = require('./mediaLibrary');

// Every QR visitor signs in under this name. It is not a password account.
const USERNAME = 'public';
const CODE_BYTES = 8;
const MAX_HOURS = 24 * 365;
const MAX_IMAGE_LENGTH = 700 * 1024;
const MAX_IMAGES = 12;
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
    result.codeIconSize = percent(design.codeIconSize ?? 18, 10, 28);
    result.backgroundStrength = percent(design.backgroundStrength ?? 30, 5, 100);
    let uploaded = 0;
    // An image is a media library path, or (where allowed) a picture uploaded into the design.
    const source = (value, upload) => {
        if (typeof value !== 'string') throw new Error('invalid_image');
        if (mediaLibrary.isPath(value)) return value;
        if (!upload || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)) {
            throw new Error('invalid_image');
        }
        uploaded += value.length;
        if (uploaded > MAX_IMAGE_LENGTH) throw new Error('invalid_image');
        return value;
    };
    result.backgroundImage = design.backgroundImage ? source(design.backgroundImage) : '';
    result.codeImage = design.codeImage ? source(design.codeImage) : '';
    const images = design.images ?? [];
    if (!Array.isArray(images) || images.length > MAX_IMAGES) throw new Error('invalid_design');
    // x and y are the image's centre and size its width, all in percent of the page.
    result.images = images.map(item => ({
        src: source(item?.src, true), x: percent(item.x, 0, 100), y: percent(item.y, 0, 100),
        size: percent(item.size, 3, 100)
    }));
    return result;
}

function percent(value, min, max) {
    if (typeof value !== 'number' || !(value >= min && value <= max)) throw new Error('invalid_design');
    return value;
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

// A short description for the usage list.
function deviceName(userAgent = '') {
    const find = names => names.find(([pattern]) => pattern.test(userAgent))?.[1];
    const system = find([[/iPad/, 'iPad'], [/iPhone/, 'iPhone'], [/Android/, 'Android'], [/Windows/, 'Windows'],
        [/Mac OS/, 'Mac'], [/Linux/, 'Linux']]) || 'Unknown';
    const browser = find([[/SamsungBrowser/, 'Samsung'], [/EdgA?\//, 'Edge'], [/OPR\//, 'Opera'],
        [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
    return browser ? `${system} · ${browser}` : system;
}

const TEXT_DETAILS = ['model', 'platform', 'platformVersion', 'browsers', 'vendor', 'language', 'languages',
    'timeZone', 'screen', 'viewport', 'connection', 'colorScheme', 'orientation'];
const NUMBER_DETAILS = ['pixelRatio', 'touchPoints', 'cores', 'memory', 'downlink'];
const FLAG_DETAILS = ['mobile', 'standalone', 'cookies'];

const clean = (value, limit) => typeof value === 'string' ?
    value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : '';

// What the browser and the request reveal about a device. Browser values are unverified.
function clientDetails(report, headers) {
    const details = {};
    const source = report && typeof report === 'object' ? report : {};
    for (const key of TEXT_DETAILS) if (clean(source[key], 200)) details[key] = clean(source[key], 200);
    for (const key of NUMBER_DETAILS) if (Number.isFinite(source[key])) details[key] = source[key];
    for (const key of FLAG_DETAILS) if (typeof source[key] === 'boolean') details[key] = source[key];
    for (const [key, header] of [['acceptLanguage', 'accept-language'], ['forwardedFor', 'x-forwarded-for'],
        ['clientHints', 'sec-ch-ua'], ['clientPlatform', 'sec-ch-ua-platform']]) {
        if (clean(headers[header], 200)) details[key] = clean(headers[header], 200);
    }
    return {
        deviceId: /^[0-9a-f]{32}$/.test(source.deviceId) ? source.deviceId : null,
        userAgent: clean(headers['user-agent'], 400) || null,
        details
    };
}

module.exports = {
    clientDetails,
    USERNAME, MAX_HOURS, deriveCode, isCode, hashCode, createNonce, validHours, validateDesign,
    isOpen, linkState, validateSettings, deviceName
};
