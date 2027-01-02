const fs = require('node:fs/promises');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '../..');
const largestCount = 10;

// The first matching prefix wins; "app" collects whatever is left.
const categories = [
    { id: 'painter', group: 'media', prefixes: ['public/img/photobot/'] },
    { id: 'posts', group: 'media', prefixes: ['public/img/posts/'] },
    { id: 'items', group: 'media', prefixes: ['public/img/items/'] },
    { id: 'library', group: 'media', prefixes: ['public/img/library/'] },
    { id: 'design', group: 'media', prefixes: ['public/img/'] },
    { id: 'audio', group: 'media', prefixes: ['data/audio/'] },
    { id: 'shared', group: 'media', prefixes: ['log/shared-images/'] },
    { id: 'cache', group: 'data', prefixes: ['data/image-cache/'] },
    { id: 'logs', group: 'data', prefixes: ['log/'] },
    { id: 'reports', group: 'data', prefixes: ['public/report/', 'data/accounting-outbox/'] },
    { id: 'settings', group: 'data', prefixes: ['config/', 'data/'] },
    { id: 'dependencies', group: 'system', prefixes: ['node_modules/'] },
    { id: 'history', group: 'system', prefixes: ['.git/'] },
    { id: 'app', group: 'system', prefixes: [''] }
];

async function walk(root, visit, relative = '', problems = { unreadable: 0 }) {
    let entries;
    try {
        entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
    } catch (error) {
        if (error.code !== 'ENOENT') problems.unreadable++;
        return problems;
    }
    const files = entries.filter(entry => entry.isFile());
    for (let offset = 0; offset < files.length; offset += 32) {
        await Promise.all(files.slice(offset, offset + 32).map(async entry => {
            const rel = relative + entry.name;
            try {
                visit(rel, await fs.lstat(path.join(root, rel)));
            } catch (error) {
                if (error.code !== 'ENOENT') problems.unreadable++;
            }
        }));
    }
    for (const entry of entries) {
        if (entry.isDirectory()) await walk(root, visit, `${relative}${entry.name}/`, problems);
    }
    return problems;
}

async function diskSpace(root) {
    const stats = await fs.statfs(root);
    return { total: stats.blocks * stats.bsize, free: stats.bavail * stats.bsize };
}

// Loaded on demand so the report can be tested without a database connection.
function defaultSources() {
    const db = require('../database/db');
    const media = require('./mediaLibrary');
    const references = require('./mediaReferences');
    const audio = require('./audioLibrary');
    return {
        media: () => media.list(),
        audio: () => audio.storedFiles(),
        database: () => db.dbGetStorageUsage(),
        imageReferences: async () => {
            const { products, posts } = await db.dbGetImageReferences();
            return {
                products: products.map(product => references.fromProduct(product.itemimgpath)).filter(Boolean),
                posts: posts.map(references.fromPost).filter(Boolean)
            };
        }
    };
}

function finding(files) {
    return {
        count: files.length,
        bytes: files.reduce((sum, file) => sum + (file.bytes || 0), 0),
        examples: files.slice(0, largestCount).map(file => file.path)
    };
}

async function build(root, sources) {
    const totals = new Map(categories.map(category =>
        [category.id, { id: category.id, group: category.group, files: 0, bytes: 0, largest: [] }]));
    const onDisk = new Map();
    const temporary = [];

    const problems = await walk(root, (rel, stat) => {
        const category = categories.find(item => item.prefixes.some(prefix => rel.startsWith(prefix)));
        const total = totals.get(category.id);
        total.files++;
        total.bytes += stat.size;
        total.largest.push({ path: rel, bytes: stat.size, modified: stat.mtime.toISOString() });
        total.largest.sort((a, b) => b.bytes - a.bytes).splice(largestCount);
        if (/^(public\/img|data)\//.test(rel)) onDisk.set(rel, stat.size);
        if (rel.endsWith('.tmp') && /^(public|data|config|log)\//.test(rel)) temporary.push({ path: rel, bytes: stat.size });
    });

    // A failing source leaves its own checks unknown instead of hiding the whole report.
    const failed = [];
    const attempt = async (name, work) => {
        try {
            return await work();
        } catch (error) {
            console.error(`Storage report could not read ${name}:`, error.message);
            failed.push(name);
            return null;
        }
    };
    const [disk, media, audio, database, references] = await Promise.all([
        attempt('disk', () => diskSpace(root)),
        attempt('media', sources.media),
        attempt('audio', sources.audio),
        attempt('database', sources.database),
        attempt('references', sources.imageReferences)
    ]);

    const checks = {};
    if (media) {
        checks.unusedImages = finding(media.images.filter(image => !Object.values(image.usage).some(Boolean))
            .sort((a, b) => b.bytes - a.bytes));
    }
    if (references) {
        const missing = paths => finding([...new Set(paths)].filter(rel => !onDisk.has(`public/img/${rel}`))
            .map(rel => ({ path: rel })));
        checks.missingProductImages = missing(references.products);
        checks.missingPostImages = missing(references.posts);
    }
    if (audio) {
        const size = file => onDisk.get(`data/audio/${file.filename}`);
        checks.missingAudio = finding(audio.filter(file => size(file) === undefined)
            .map(file => ({ path: file.name })));
        checks.removedAudio = finding(audio.filter(file => file.archived && size(file) !== undefined)
            .map(file => ({ path: file.name, bytes: size(file) })));
        const known = new Set(audio.map(file => `data/audio/${file.filename}`));
        checks.orphanAudio = finding([...onDisk].filter(([rel]) => rel.startsWith('data/audio/') &&
            rel.endsWith('.wav') && !known.has(rel)).map(([rel, bytes]) => ({ path: rel, bytes })));
    }
    checks.temporaryFiles = finding(temporary);

    const list = [...totals.values()];
    if (database) {
        list.push({
            id: 'database', group: 'data', files: database.length,
            bytes: database.reduce((sum, table) => sum + table.bytes, 0),
            largest: [...database].sort((a, b) => b.bytes - a.bytes)
                .map(table => ({ path: table.name, bytes: table.bytes, rows: table.rows }))
        });
    }
    list.sort((a, b) => b.bytes - a.bytes);

    return {
        generated: new Date().toISOString(),
        disk,
        totalBytes: list.reduce((sum, category) => sum + category.bytes, 0),
        categories: list,
        checks,
        failed,
        unreadable: problems.unreadable
    };
}

function createStorageReport({ root = projectRoot, sources } = {}) {
    let running = null;
    // Concurrent requests share one scan.
    return function report() {
        if (!running) {
            running = build(root, sources || defaultSources()).finally(() => { running = null; });
        }
        return running;
    };
}

module.exports = { createStorageReport, report: createStorageReport() };
