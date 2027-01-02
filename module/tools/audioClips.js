const { randomUUID } = require('node:crypto');

const maxBytes = 400 * 1024;
const maxStoredBytes = 64 * 1024 * 1024;
const lifetimeMs = 2 * 60 * 1000;
const clips = new Map();

function decodeWav(encoded, { maxDuration = 10, maxSize = maxBytes } = {}) {
    let data;
    if (Buffer.isBuffer(encoded)) data = encoded;
    else {
        if (typeof encoded !== 'string' || encoded.length > Math.ceil(maxSize / 3) * 4 ||
            encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) {
            throw new TypeError('Invalid WAV data');
        }
        data = Buffer.from(encoded, 'base64');
    }
    if (data.length < 44 || data.length > maxSize || data.toString('ascii', 0, 4) !== 'RIFF' ||
        data.readUInt32LE(4) !== data.length - 8 || data.toString('ascii', 8, 12) !== 'WAVE') {
        throw new TypeError('Invalid WAV file');
    }
    let format;
    let samples;
    for (let offset = 12; offset < data.length;) {
        if (offset + 8 > data.length) throw new TypeError('Invalid WAV chunk');
        const name = data.toString('ascii', offset, offset + 4);
        const length = data.readUInt32LE(offset + 4);
        const start = offset + 8;
        const end = start + length;
        if (end + (length % 2) > data.length) throw new TypeError('Invalid WAV chunk');
        if (name === 'fmt ') {
            if (format || length !== 16 || data.readUInt16LE(start) !== 1) throw new TypeError('Invalid WAV format');
            const channels = data.readUInt16LE(start + 2);
            const rate = data.readUInt32LE(start + 4);
            const byteRate = data.readUInt32LE(start + 8);
            const align = data.readUInt16LE(start + 12);
            const bits = data.readUInt16LE(start + 14);
            if (![1, 2].includes(channels) || rate < 8000 || rate > 48000 || ![8, 16].includes(bits) ||
                align !== channels * bits / 8 || byteRate !== rate * align) throw new TypeError('Invalid WAV format');
            format = { byteRate, align };
        } else if (name === 'data') {
            if (samples !== undefined) throw new TypeError('Invalid WAV data');
            samples = length;
        }
        offset = end + (length % 2);
    }
    if (!format || !samples || samples % format.align || samples / format.byteRate > maxDuration) {
        throw new TypeError(`WAV clip must be at most ${maxDuration} seconds`);
    }
    return data;
}

function removeExpired() {
    const now = Date.now();
    for (const [id, clip] of clips) {
        if (clip.expires <= now) clips.delete(id);
    }
}

function store(data, recipients) {
    removeExpired();
    if (clips.size >= 16) throw new Error('Audio clip capacity reached');
    let total = data.length;
    for (const clip of clips.values()) total += clip.data.length;
    if (total > maxStoredBytes) throw new Error('Audio clip capacity reached');
    const id = randomUUID();
    clips.set(id, { data, recipients: new Set(recipients), expires: Date.now() + lifetimeMs });
    const timer = setTimeout(() => clips.delete(id), lifetimeMs);
    timer.unref();
    return id;
}

// Reuses a live copy of the same audio so frequent automatic playback does not exhaust capacity.
function share(data, recipients) {
    removeExpired();
    for (const [id, clip] of clips) {
        // Only reuse while enough lifetime remains for the new recipients to fetch it.
        if (clip.expires - Date.now() > lifetimeMs / 2 && clip.data.equals(data)) {
            for (const recipient of recipients) clip.recipients.add(recipient);
            return id;
        }
    }
    return store(data, recipients);
}

function read(id, recipient) {
    removeExpired();
    const clip = clips.get(id);
    return clip && clip.recipients.has(recipient) ? clip.data : null;
}

module.exports = { decodeWav, store, share, read };
