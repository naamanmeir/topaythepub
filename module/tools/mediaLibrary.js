const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const sharp = require('sharp');

const imageRoot = path.resolve(__dirname, '../../public/img');
const folders = ['library', 'items', 'photobot', 'posts', 'outro', 'bgAnim', 'abirim'];
const maxBytes = 20 * 1024 * 1024;
const maxPixels = 40 * 1000 * 1000;
const maxSide = 8192;
const extensions = { jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif' };
const fileExtension = /\.(?:jpe?g|png|webp|gif)$/i;

class MediaError extends Error {
    constructor(status, code, details) {
        super(code);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

// Loaded on demand so the editing functions work without a database connection.
function lazyReferences() {
    return require('./mediaReferences');
}

function validSegment(segment) {
    return typeof segment === 'string' && segment.length > 0 && segment.length <= 180 &&
        segment !== '.' && segment !== '..' && !segment.startsWith('.') && !/[\/\\\u0000-\u001f\u007f]/.test(segment);
}

// Accepts a path relative to public/img such as "items/beer.png" and returns its parts.
function parse(rel) {
    if (typeof rel !== 'string') throw new MediaError(400, 'invalid_name');
    const parts = rel.split('/');
    if (parts.length < 2 || !folders.includes(parts[0]) || !parts.every(validSegment) ||
        !fileExtension.test(parts[parts.length - 1])) throw new MediaError(400, 'invalid_name');
    return { rel, parts, folder: parts[0], name: parts[parts.length - 1], full: path.join(imageRoot, ...parts) };
}

function isPath(rel) {
    try {
        return Boolean(parse(rel));
    } catch (error) {
        return false;
    }
}

function urlFor(rel) {
    return '/img/' + rel.split('/').map(encodeURIComponent).join('/');
}

function baseName(label) {
    const base = String(label || '').replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '').slice(0, 40);
    return base || 'image';
}

async function inspect(buffer) {
    if (!buffer || !buffer.length || buffer.length > maxBytes) throw new MediaError(413, 'too_large');
    let metadata;
    try {
        metadata = await sharp(buffer, { animated: true, limitInputPixels: maxPixels, failOn: 'warning' }).metadata();
    } catch (error) {
        throw new MediaError(415, 'unsupported');
    }
    const extension = extensions[metadata.format];
    if (!extension || !metadata.width || !metadata.height || (metadata.pages || 1) > 100) {
        throw new MediaError(415, 'unsupported');
    }
    return { metadata, extension };
}

// Writes a new file with a random suffix so nothing is ever overwritten.
async function writeNew(directory, buffer, extension, base) {
    await fs.mkdir(directory, { recursive: true });
    const name = `${base}-${randomBytes(6).toString('hex')}.${extension}`;
    await fs.writeFile(path.join(directory, name), buffer, { flag: 'wx', mode: 0o644 });
    return name;
}

async function read(entry) {
    let handle;
    try {
        handle = await fs.open(entry.full, constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (error) {
        if (['ENOENT', 'ELOOP', 'ENOTDIR'].includes(error.code)) throw new MediaError(404, 'not_found');
        throw error;
    }
    try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > maxBytes) throw new MediaError(415, 'unsupported');
        return await handle.readFile();
    } finally {
        await handle.close();
    }
}

async function collect(directory, prefix, items) {
    let entries;
    try {
        entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
        if (error.code === 'ENOENT') return items;
        throw error;
    }
    for (const entry of entries) {
        if (!validSegment(entry.name)) continue;
        const rel = prefix + entry.name;
        if (entry.isDirectory()) await collect(path.join(directory, entry.name), rel + '/', items);
        else if (entry.isFile() && fileExtension.test(entry.name)) items.push(rel);
    }
    return items;
}

async function list() {
    const [used, collected] = await Promise.all([
        lazyReferences().usage(),
        Promise.all(folders.map(folder => collect(path.join(imageRoot, folder), folder + '/', [])))
    ]);
    const paths = collected.flat();
    const items = [];
    for (let offset = 0; offset < paths.length; offset += 32) {
        const batch = paths.slice(offset, offset + 32);
        const stats = await Promise.all(batch.map(rel => fs.lstat(path.join(imageRoot, ...rel.split('/')))
            .catch(error => {
                if (error.code === 'ENOENT') return null;
                throw error;
            })));
        for (const [index, rel] of batch.entries()) {
            const stat = stats[index];
            if (!stat) continue;
            items.push({
                path: rel, name: rel.split('/').pop(), folder: rel.split('/').slice(0, -1).join('/'),
                url: urlFor(rel), bytes: stat.size, modified: stat.mtime.toISOString(), usage: used(rel)
            });
        }
    }
    return { folders, images: items.sort((a, b) => b.modified.localeCompare(a.modified)) };
}

// Uploads always go to the library folder.
async function add(buffer, { label } = {}) {
    const { metadata, extension } = await inspect(buffer);
    let output = buffer;
    if (metadata.orientation && metadata.orientation !== 1) {
        output = await sharp(buffer, { animated: true }).autoOrient().toBuffer();
    }
    const name = await writeNew(path.join(imageRoot, 'library'), output, extension, baseName(label));
    return { path: `library/${name}`, url: urlFor(`library/${name}`) };
}

async function info(rel) {
    const entry = parse(rel);
    const buffer = await read(entry);
    const { metadata } = await inspect(buffer);
    return {
        path: rel, name: entry.name, url: urlFor(rel), width: metadata.width, height: metadata.height,
        bytes: buffer.length, animated: (metadata.pages || 1) > 1
    };
}

async function usageOf(rel) {
    return (await lazyReferences().usage())(rel);
}

// Removing an image used by products, posts or backgrounds needs force; code-referenced images are protected.
async function remove(rel, force = false) {
    const entry = parse(rel);
    const references = lazyReferences();
    const usage = await usageOf(rel);
    if (usage.code) throw new MediaError(409, 'protected', usage);
    if (references.total(usage) && force !== true) throw new MediaError(409, 'in_use', usage);
    try {
        await fs.unlink(entry.full);
    } catch (error) {
        if (error.code === 'ENOENT') throw new MediaError(404, 'not_found');
        throw error;
    }
    if (references.total(usage)) await references.apply(rel, null);
}

async function duplicate(rel, folder) {
    const entry = parse(rel);
    if (folder !== undefined && !folders.includes(folder)) throw new MediaError(400, 'invalid_folder');
    const buffer = await read(entry);
    const { extension } = await inspect(buffer);
    const directory = folder === undefined ? path.dirname(entry.full) : path.join(imageRoot, folder);
    const copy = await writeNew(directory, buffer, extension, baseName(entry.name) + '-copy');
    const copyRel = folder === undefined ? [...entry.parts.slice(0, -1), copy].join('/') : `${folder}/${copy}`;
    return { path: copyRel, url: urlFor(copyRel) };
}

// Links the file to its new place first so an existing file is never overwritten, then updates references.
async function relocate(entry, target) {
    const references = lazyReferences();
    const usage = await usageOf(entry.rel);
    if (usage.code) throw new MediaError(409, 'protected', usage);
    if (!references.canMove(usage, entry.rel, target.rel)) throw new MediaError(409, 'in_use', usage);
    await read(entry);
    try {
        await fs.link(entry.full, target.full);
    } catch (error) {
        if (error.code === 'EEXIST') throw new MediaError(409, 'exists');
        if (error.code === 'ENOENT') throw new MediaError(404, 'not_found');
        throw error;
    }
    let undo = async () => {};
    try {
        if (references.total(usage)) undo = await references.apply(entry.rel, target.rel);
        await fs.unlink(entry.full);
    } catch (error) {
        await undo();
        await fs.unlink(target.full).catch(() => {});
        throw error;
    }
    return { path: target.rel, url: urlFor(target.rel) };
}

async function rename(rel, newName) {
    const entry = parse(rel);
    const extension = path.extname(entry.name);
    const base = typeof newName === 'string' ? newName.trim().replace(/\.(?:jpe?g|png|webp|gif)$/i, '') : '';
    if (!validSegment(base) || base.length > 100) throw new MediaError(400, 'invalid_name');
    const target = parse([...entry.parts.slice(0, -1), base + extension].join('/'));
    if (target.rel === entry.rel) return { path: rel, url: urlFor(rel) };
    return relocate(entry, target);
}

async function move(rel, folder) {
    const entry = parse(rel);
    if (!folders.includes(folder)) throw new MediaError(400, 'invalid_folder');
    if (entry.parts.length === 2 && entry.folder === folder) return { path: rel, url: urlFor(rel) };
    return relocate(entry, parse(`${folder}/${entry.name}`));
}

function integer(value, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) throw new MediaError(400, 'invalid_edit');
    return value;
}

// Applies each step to a fresh buffer so the order (rotate, flip, trim, crop, resize, tone) is deterministic.
async function applyEdits(buffer, edits) {
    const pipeline = (input, fn) => fn(sharp(input, { limitInputPixels: maxPixels })).toBuffer();
    const allowed = ['rotate', 'flip', 'flop', 'trim', 'crop', 'resize', 'grayscale', 'brightness', 'saturation'];
    if (!edits || typeof edits !== 'object' || Array.isArray(edits) ||
        Object.keys(edits).some(key => !allowed.includes(key))) throw new MediaError(400, 'invalid_edit');
    let current = buffer;
    if (edits.rotate !== undefined && edits.rotate !== 0) {
        if (![90, 180, 270].includes(edits.rotate)) throw new MediaError(400, 'invalid_edit');
        current = await pipeline(current, image => image.rotate(edits.rotate));
    }
    if (edits.flip === true) current = await pipeline(current, image => image.flip());
    if (edits.flop === true) current = await pipeline(current, image => image.flop());
    if (edits.trim === true) current = await pipeline(current, image => image.trim({ threshold: 10 }));
    if (edits.crop !== undefined) {
        const { width, height } = await sharp(current).metadata();
        const crop = edits.crop;
        if (!crop || typeof crop !== 'object') throw new MediaError(400, 'invalid_edit');
        const left = integer(crop.left, 0, width - 1);
        const top = integer(crop.top, 0, height - 1);
        const cropWidth = integer(crop.width, 1, width - left);
        const cropHeight = integer(crop.height, 1, height - top);
        current = await pipeline(current, image => image.extract({ left, top, width: cropWidth, height: cropHeight }));
    }
    if (edits.resize !== undefined) {
        const { width, height, fit } = edits.resize || {};
        if (!['cover', 'contain', 'fill', 'inside'].includes(fit || 'inside')) throw new MediaError(400, 'invalid_edit');
        if (width === undefined && height === undefined) throw new MediaError(400, 'invalid_edit');
        const resizeWidth = width === undefined ? undefined : integer(width, 1, maxSide);
        const resizeHeight = height === undefined ? undefined : integer(height, 1, maxSide);
        current = await pipeline(current, image => image.resize(resizeWidth, resizeHeight, {
            fit: fit || 'inside', background: { r: 255, g: 255, b: 255, alpha: 0 }
        }));
    }
    if (edits.grayscale === true) current = await pipeline(current, image => image.grayscale());
    const brightness = edits.brightness === undefined ? 1 : edits.brightness;
    const saturation = edits.saturation === undefined ? 1 : edits.saturation;
    for (const value of [brightness, saturation]) {
        if (typeof value !== 'number' || !(value >= 0.2 && value <= 2)) throw new MediaError(400, 'invalid_edit');
    }
    if (brightness !== 1 || saturation !== 1) {
        current = await pipeline(current, image => image.modulate({ brightness, saturation }));
    }
    return current;
}

// mode 'copy' saves a new image beside the original; 'replace' overwrites the original.
async function edit(rel, edits, mode = 'copy') {
    if (!['copy', 'replace'].includes(mode)) throw new MediaError(400, 'invalid_edit');
    const entry = parse(rel);
    const buffer = await read(entry);
    const { metadata, extension } = await inspect(buffer);
    if ((metadata.pages || 1) > 1) throw new MediaError(415, 'animated_unsupported');
    let output;
    try {
        output = await applyEdits(await sharp(buffer).autoOrient().toBuffer(), edits);
    } catch (error) {
        if (error instanceof MediaError) throw error;
        throw new MediaError(400, 'invalid_edit');
    }
    if (output.length > maxBytes) throw new MediaError(413, 'too_large');
    if (mode === 'copy') {
        const copy = await writeNew(path.dirname(entry.full), output, extension, baseName(entry.name) + '-edit');
        const copyRel = [...entry.parts.slice(0, -1), copy].join('/');
        return { path: copyRel, url: urlFor(copyRel) };
    }
    const temporary = `${entry.full}.${randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(temporary, output, { flag: 'wx', mode: 0o644 });
    try {
        await fs.rename(temporary, entry.full);
    } catch (error) {
        await fs.unlink(temporary).catch(() => {});
        throw error;
    }
    return { path: rel, url: urlFor(rel) };
}

module.exports = {
    MediaError, folders, imageRoot, maxBytes, isPath, list, add, info, remove, duplicate, rename, move, edit
};
