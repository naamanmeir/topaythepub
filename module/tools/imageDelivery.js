// Sends smaller copies of stored pictures, sized for where they are shown and for the visitor's connection.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const sharp = require('sharp');
const uiConfigStore = require('./uiConfigStore');
const { errorLogger } = require('../logger');

const imageRoot = path.resolve(__dirname, '../../public/img');
const cacheRoot = path.resolve(__dirname, '../../data/image-cache');

// Which width setting each picture folder follows. Other folders (icons, QR codes) are never touched.
const folderWidths = {
    items: 'productWidth', posts: 'forumWidth', photobot: 'forumWidth',
    library: 'backgroundWidth', abirim: 'backgroundWidth', outro: 'backgroundWidth', bgAnim: 'backgroundWidth'
};
const widthSteps = [160, 320, 480, 640, 960, 1280, 1600, 1920, 2048];
const tiers = ['slow', 'medium', 'fast'];

const defaults = {
    enabled: true, format: 'webp', quality: 75,
    productWidth: 480, forumWidth: 960, backgroundWidth: 1600, fullWidth: 2048,
    animated: true, adaptive: true, speedTest: true, slowMbps: 1.5, fastMbps: 8,
    cacheHours: 24, cacheMaxMb: 300,
    audioEnabled: true, audioFormat: 'mp3', audioBitrate: 48, audioCacheHours: 24
};

const boolean = value => typeof value === 'boolean';
const integer = (min, max) => value => Number.isInteger(value) && value >= min && value <= max;
const number = (min, max) => value => typeof value === 'number' && value >= min && value <= max;
const checks = {
    enabled: boolean, animated: boolean, adaptive: boolean, speedTest: boolean,
    format: value => ['webp', 'avif', 'original'].includes(value),
    quality: integer(30, 95),
    productWidth: integer(160, 2048), forumWidth: integer(320, 2048),
    backgroundWidth: integer(640, 2048), fullWidth: integer(960, 2048),
    slowMbps: number(0.1, 50), fastMbps: number(0.5, 200),
    cacheHours: integer(0, 720), cacheMaxMb: integer(50, 5000),
    audioEnabled: boolean, audioFormat: value => ['mp3', 'aac', 'opus'].includes(value),
    audioBitrate: integer(16, 96), audioCacheHours: integer(0, 720)
};

function valid(settings) {
    return Boolean(settings) && typeof settings === 'object' && !Array.isArray(settings) &&
        Object.entries(settings).every(([key, value]) => Object.hasOwn(checks, key) && checks[key](value)) &&
        (settings.slowMbps ?? defaults.slowMbps) < (settings.fastMbps ?? defaults.fastMbps);
}

function resolve(settings) {
    const result = { ...defaults };
    for (const key of Object.keys(defaults)) {
        if (settings && settings[key] !== undefined && checks[key](settings[key])) result[key] = settings[key];
    }
    return result;
}

const getSettings = () => resolve(uiConfigStore.getConfig().imageDelivery);

function tierOf(req, settings) {
    if (!settings.adaptive) return 'medium';
    if (String(req.headers['save-data']).toLowerCase() === 'on') return 'slow';
    const cookie = /(?:^|;\s*)imgNet=(slow|medium|fast)(?:;|$)/.exec(req.headers.cookie || '');
    return cookie ? cookie[1] : 'medium';
}

// Width and quality for one request. Widths are limited to fixed steps so the cache cannot be flooded.
function plan(settings, folder, tier, requested) {
    let width = settings[folderWidths[folder]];
    if (requested === 'full') width = settings.fullWidth;
    else if (/^\d{1,4}$/.test(requested || '')) width = Math.min(Number(requested), settings.fullWidth);
    let quality = settings.quality;
    if (tier === 'slow') {
        width *= 0.65;
        quality = Math.max(30, quality - 15);
    } else if (tier === 'fast') {
        if (!requested) width *= 1.25;
        quality = Math.min(92, quality + 5);
    }
    return { width: widthSteps.find(step => step >= width) || widthSteps.at(-1), quality };
}

function outputFormat(settings, accept, source) {
    const sameAsSource = source === '.jpg' || source === '.jpeg' ? 'jpeg' : source.slice(1);
    if (settings.format === 'original') return sameAsSource;
    // GIF and WebP may be animated, which only WebP keeps.
    const movable = source === '.gif' || source === '.webp';
    if (settings.format === 'avif' && !movable && accept.includes('image/avif')) return 'avif';
    return accept.includes('image/webp') ? 'webp' : sameAsSource;
}

async function transform(file, format, { width, quality }, animatedAllowed) {
    const { pages = 1 } = await sharp(file).metadata();
    // Animations are only re-encoded as WebP; anything else would lose the movement.
    if (pages > 1 && (!animatedAllowed || format !== 'webp')) return null;
    if (pages === 1 && format === 'gif') return null;
    let image = sharp(file, { animated: pages > 1, limitInputPixels: 40 * 1000 * 1000 });
    if (pages === 1) image = image.autoOrient();
    // The height limit is generous, so long screenshots stay readable.
    image = image.resize({ width, height: pages > 1 ? undefined : 8192, fit: 'inside', withoutEnlargement: true });
    const options = {
        webp: { quality, effort: 4 },
        avif: { quality: Math.max(30, quality - 15), effort: 3 },
        jpeg: { quality, mozjpeg: true },
        png: { quality, compressionLevel: 9, palette: true }
    };
    return image[format](options[format]).toBuffer();
}

const pending = new Map();
let generated = 0;

// Returns the cached copy of a picture, or the original when a copy would not be smaller.
async function variant(file, stat, format, size, animatedAllowed) {
    const key = createHash('sha1')
        .update([file, stat.mtimeMs, stat.size, format, size.width, size.quality, animatedAllowed].join('|'))
        .digest('hex');
    const cached = path.join(cacheRoot, `${key}.${format}`);
    const skipped = path.join(cacheRoot, `${key}.skip`);
    const original = { file, bytes: stat.size, original: true };
    const existing = await fs.stat(cached).catch(() => null);
    if (existing) return { file: cached, bytes: existing.size, format };
    if (await fs.stat(skipped).catch(() => null)) return original;
    if (!pending.has(key)) {
        pending.set(key, (async () => {
            await fs.mkdir(cacheRoot, { recursive: true });
            const output = await transform(file, format, size, animatedAllowed);
            if (!output || output.length >= stat.size * 0.95) {
                await fs.writeFile(skipped, '');
                return original;
            }
            const temporary = `${cached}.${randomBytes(4).toString('hex')}.tmp`;
            await fs.writeFile(temporary, output);
            await fs.rename(temporary, cached);
            if (++generated % 50 === 0) await prune(getSettings().cacheMaxMb);
            return { file: cached, bytes: output.length, format };
        })().finally(() => pending.delete(key)));
    }
    return pending.get(key);
}

async function cacheEntries() {
    const names = await fs.readdir(cacheRoot).catch(() => []);
    const entries = await Promise.all(names.map(async name => {
        const file = path.join(cacheRoot, name);
        const stat = await fs.stat(file).catch(() => null);
        return stat && { file, size: stat.size, time: stat.mtimeMs };
    }));
    return entries.filter(Boolean);
}

async function prune(maxMb) {
    const entries = (await cacheEntries()).sort((a, b) => b.time - a.time);
    let total = 0;
    for (const entry of entries) {
        total += entry.size;
        if (total > maxMb * 1024 * 1024) await fs.rm(entry.file, { force: true });
    }
}

const clearCache = () => fs.rm(cacheRoot, { recursive: true, force: true, maxRetries: 3 });

// Express does not know the AVIF type.
const mimeType = format => `image/${format}`;

const counters = { served: 0, originalBytes: 0, deliveredBytes: 0 };

async function stats() {
    const entries = await cacheEntries();
    return { ...counters, cacheFiles: entries.length, cacheBytes: entries.reduce((sum, entry) => sum + entry.size, 0) };
}

// Finds a picture from its path under public/img; null for anything that should be left alone.
async function locate(rel, root = imageRoot) {
    const parts = rel.split('/');
    if (parts.length < 2 || !Object.hasOwn(folderWidths, parts[0]) ||
        parts.some(part => !part || part.startsWith('.') || /[\\\u0000]/.test(part)) ||
        !/\.(jpe?g|png|webp|gif)$/i.test(rel)) return null;
    const file = path.join(root, ...parts);
    const stat = await fs.stat(file).catch(() => null);
    return stat?.isFile() ? { file, stat, folder: parts[0], source: path.extname(file).toLowerCase() } : null;
}

// Answers with an optimised copy and returns true, or returns false to let the original be served.
async function send(req, res, rel, { root, maxAgeLimit } = {}) {
    const settings = getSettings();
    if (!settings.enabled || req.query?.original !== undefined || !['GET', 'HEAD'].includes(req.method)) return false;
    const found = await locate(rel, root);
    if (!found) return false;
    const requested = typeof req.query?.w === 'string' ? req.query.w : '';
    let result;
    try {
        const format = outputFormat(settings, req.headers.accept || '', found.source);
        result = await variant(found.file, found.stat, format,
            plan(settings, found.folder, tierOf(req, settings), requested), settings.animated);
    } catch (error) {
        errorLogger.error(`Image delivery failed for ${rel}: ${error.message}`);
        return false;
    }
    counters.served++;
    counters.originalBytes += found.stat.size;
    counters.deliveredBytes += result.bytes;
    const maxAge = Math.min(settings.cacheHours * 3600, maxAgeLimit ?? Infinity);
    res.set('Cache-Control', maxAge ? `private, max-age=${maxAge}` : 'private, no-cache');
    res.vary('Accept').vary('Save-Data');
    if (result.format) res.type(mimeType(result.format));
    try {
        await new Promise((done, fail) => res.sendFile(result.file, { cacheControl: false, dotfiles: 'allow' },
            error => error && !res.headersSent ? fail(error) : done()));
    } catch (error) {
        // The cached copy was removed while being served: the original goes out instead.
        if (result.original || error.code !== 'ENOENT') throw error;
        res.removeHeader('Content-Type');
        res.removeHeader('Cache-Control');
        return false;
    }
    return true;
}

// Mounted in front of express.static for a picture folder; `prefix` is that folder when the mount is inside it.
function middleware(prefix = '', options) {
    return async (req, res, next) => {
        try {
            // Not normalised, so "../" cannot lead from one mount into another folder; locate() rejects it.
            const below = decodeURIComponent(req.path).replace(/^\/+/, '');
            const rel = prefix ? `${prefix}/${below}` : below;
            if (!await send(req, res, rel, options)) next();
        } catch (error) {
            next(error instanceof URIError ? undefined : error);
        }
    };
}

module.exports = {
    defaults, tiers, valid, resolve, getSettings, plan, tierOf, locate, variant, outputFormat,
    send, middleware, stats, clearCache, mimeType, imageRoot
};
