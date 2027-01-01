// Sends smaller copies of stored WAV sounds, sized for the visitor's connection.
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const delivery = require('./imageDelivery');
const { errorLogger } = require('../logger');

const formats = {
    mp3: { type: 'audio/mpeg', args: ['-c:a', 'libmp3lame', '-f', 'mp3'] },
    aac: { type: 'audio/aac', args: ['-c:a', 'aac', '-f', 'adts'] },
    opus: { type: 'audio/ogg', args: ['-c:a', 'libopus', '-f', 'ogg'] }
};
// Kept in memory only, so voice messages are never written to another place on disk.
const cache = new Map();
const pending = new Map();
const maxCacheBytes = 16 * 1024 * 1024;
const counters = { served: 0, originalBytes: 0, deliveredBytes: 0 };
let cacheBytes = 0;

function bitrate(settings, tier) {
    if (tier === 'slow') return Math.max(16, Math.round(settings.audioBitrate * 0.66));
    if (tier === 'fast') return Math.min(96, Math.round(settings.audioBitrate * 1.5));
    return settings.audioBitrate;
}

function encode(wav, format, kbps) {
    return new Promise((resolve, reject) => {
        const child = spawn('ffmpeg', [
            '-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '1', '-protocol_whitelist', 'pipe',
            '-f', 'wav', '-i', 'pipe:0', '-vn', '-b:a', `${kbps}k`, ...formats[format].args, 'pipe:1'
        ], { stdio: ['pipe', 'pipe', 'ignore'], timeout: 20000 });
        const chunks = [];
        child.on('error', reject);
        child.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error); });
        child.stdout.on('data', chunk => chunks.push(chunk));
        child.on('close', code => {
            const output = Buffer.concat(chunks);
            if (code === 0 && output.length) resolve(output);
            else reject(new Error(`ffmpeg exited with ${code}`));
        });
        child.stdin.end(wav);
    });
}

function remember(key, result) {
    cache.set(key, result);
    cacheBytes += result.data.length;
    for (const [oldest, entry] of cache) {
        if (cacheBytes <= maxCacheBytes) break;
        cache.delete(oldest);
        cacheBytes -= entry.data.length;
    }
}

// Returns the compressed copy, or the original when compression is off, fails or saves nothing.
async function compress(wav, settings, tier) {
    const original = { data: wav, type: 'audio/wav' };
    if (!settings.audioEnabled) return original;
    const format = settings.audioFormat;
    const kbps = bitrate(settings, tier);
    const key = `${createHash('sha1').update(wav).digest('hex')}|${format}|${kbps}`;
    const existing = cache.get(key);
    if (existing) {
        cache.delete(key);
        cache.set(key, existing);
        return existing;
    }
    if (!pending.has(key)) {
        pending.set(key, encode(wav, format, kbps).then(output => {
            const result = output.length < wav.length ? { data: output, type: formats[format].type } : original;
            remember(key, result);
            return result;
        }).catch(error => {
            errorLogger.error(`Audio compression failed: ${error.message}`);
            return original;
        }).finally(() => pending.delete(key)));
    }
    return pending.get(key);
}

// `cache` lets the browser keep the sound; otherwise the route's own cache headers stay.
async function send(req, res, wav, { cache: cacheable = false } = {}) {
    const settings = delivery.getSettings();
    const result = req.query?.original !== undefined ? { data: wav, type: 'audio/wav' } :
        await compress(wav, settings, delivery.tierOf(req, settings));
    counters.served++;
    counters.originalBytes += wav.length;
    counters.deliveredBytes += result.data.length;
    if (cacheable) {
        const maxAge = settings.audioCacheHours * 3600;
        res.set('Cache-Control', maxAge ? `private, max-age=${maxAge}` : 'private, no-cache');
        res.vary('Save-Data');
    }
    return res.type(result.type).send(result.data);
}

const stats = () => ({ ...counters });

function clear() {
    cache.clear();
    cacheBytes = 0;
}

module.exports = { compress, send, stats, clear };
