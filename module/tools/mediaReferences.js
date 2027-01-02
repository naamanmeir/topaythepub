const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../database/db');
const uiConfigStore = require('./uiConfigStore');
const themeScenes = require('./themeScenes');
const uiPresets = require('./uiPresets');

const root = path.resolve(__dirname, '../..');
const codeFolders = [['public/css', '.css'], ['public/js', '.js'], ['views', '.ejs']];

// Library paths are relative to public/img, for example "items/beer.png".
function fromProduct(value) {
    const match = typeof value === 'string' && /^\/?img\/items\/(.+)$/.exec(value);
    return match ? 'items/' + match[1] : null;
}

function fromPost(post) {
    let name;
    try {
        name = JSON.parse(post.img);
    } catch {
        return null;
    }
    if (typeof name !== 'string') return null;
    if (name.startsWith('../photobot/')) return 'photobot/' + name.slice('../photobot/'.length);
    return Number(post.user) === 77 ? null : 'posts/' + name;
}

function fromBackground(value) {
    const match = typeof value === 'string' && /^\/?img\/(.+)$/.exec(value);
    return match ? match[1] : null;
}

function postValue(rel) {
    if (rel.startsWith('photobot/')) return JSON.stringify('../photobot/' + rel.slice(9));
    if (rel.startsWith('posts/')) return JSON.stringify(rel.slice(6));
    return null;
}

async function walk(directory, extension, found) {
    let entries;
    try {
        entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
        if (error.code === 'ENOENT') return found;
        throw error;
    }
    for (const entry of entries) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory() && entry.name !== 'no' && entry.name !== 'not') await walk(full, extension, found);
        else if (entry.isFile() && entry.name.endsWith(extension)) found.push(full);
    }
    return found;
}

async function codeText() {
    let text = '';
    for (const [folder, extension] of codeFolders) {
        for (const file of await walk(path.join(root, folder), extension, [])) {
            text += (await fs.readFile(file, 'utf8')) + '\n';
        }
    }
    return text;
}

function posterImages(design) {
    return [design.backgroundImage, design.codeImage, ...(design.images || []).map(item => item.src)];
}

// Points a saved QR poster at an image's new path, or drops the image when `to` is null.
function mapPoster(design, from, to) {
    const map = value => value === from ? to || '' : value;
    return {
        ...design, backgroundImage: map(design.backgroundImage), codeImage: map(design.codeImage),
        images: (design.images || []).map(item => ({ ...item, src: map(item.src) })).filter(item => item.src)
    };
}

// Returns a function (rel) => { products, posts, background, posters, code } describing where an image is used.
async function usage() {
    const counts = new Map();
    const bump = (rel, key) => {
        if (!rel) return;
        const entry = counts.get(rel) || { products: 0, posts: 0, background: 0, loader: 0, posters: 0, code: 0 };
        entry[key]++;
        counts.set(rel, entry);
    };
    const { products, posts } = await db.dbGetImageReferences();
    products.forEach(product => bump(fromProduct(product.itemimgpath), 'products'));
    posts.forEach(post => bump(fromPost(post), 'posts'));
    const config = uiConfigStore.getConfig();
    bump(fromBackground(config.backgroundImage), 'background');
    (Array.isArray(config.backgroundRandomPool) ? config.backgroundRandomPool : [])
        .forEach(value => bump(fromBackground(value), 'background'));
    bump(config.loader?.image, 'loader');
    themeScenes.images(config.themeScenes).forEach(value => bump(fromBackground(value), 'background'));
    uiPresets.images().forEach(value => bump(fromBackground(value), 'background'));
    for (const { design } of await db.dbListQrDesigns()) {
        new Set(posterImages(JSON.parse(design))).forEach(value => bump(value, 'posters'));
    }
    const text = await codeText();
    return rel => {
        const entry = { products: 0, posts: 0, background: 0, loader: 0, posters: 0, code: 0, ...counts.get(rel) };
        entry.code = text.includes('img/' + rel) || text.includes('img/' + encodeURI(rel)) ? 1 : 0;
        return entry;
    };
}

function total(entry) {
    return entry.products + entry.posts + entry.background + entry.loader + entry.posters + entry.code;
}

// An in-use image can only move to folders where its users can still find it.
function canMove(entry, fromRel, toRel) {
    if (entry.products && !toRel.startsWith('items/')) return false;
    if (entry.posts && !(toRel.startsWith('posts/') || toRel.startsWith('photobot/'))) return false;
    return true;
}

function mapBackground(value, from, to) {
    const rel = fromBackground(value);
    if (rel !== from) return value;
    return to === null ? null : value.slice(0, value.length - rel.length) + to;
}

// Points every stored reference from `from` to `to`; `to` null clears them. Returns an undo function.
async function apply(from, to) {
    const done = [];
    const undo = async () => {
        for (const step of done.reverse()) await step().catch(() => {});
    };
    try {
        if (from.startsWith('items/')) {
            const old = 'img/' + from;
            await db.dbReplaceProductImage(old, to && to.startsWith('items/') ? 'img/' + to : null);
            if (to) done.push(() => db.dbReplaceProductImage('img/' + to, old));
        }
        const oldPost = postValue(from);
        if (oldPost) {
            const newPost = to ? postValue(to) : null;
            await db.dbReplacePostImage(oldPost, to && !newPost ? oldPost : newPost);
            if (newPost) done.push(() => db.dbReplacePostImage(newPost, oldPost));
        }
        for (const { id, design } of await db.dbListQrDesigns()) {
            const current = JSON.parse(design);
            if (!posterImages(current).includes(from)) continue;
            await db.dbSaveQrLoginDesign(Number(id), JSON.stringify(mapPoster(current, from, to)));
            done.push(() => db.dbSaveQrLoginDesign(Number(id), design));
        }
        const config = uiConfigStore.getConfig();
        const pool = Array.isArray(config.backgroundRandomPool) ? config.backgroundRandomPool : [];
        const next = {
            ...config,
            backgroundImage: mapBackground(config.backgroundImage, from, to) ?? '',
            backgroundRandomPool: pool.map(value => mapBackground(value, from, to)).filter(value => value !== null)
        };
        if (config.loader?.image === from) next.loader = { ...config.loader, image: to ?? '' };
        if (themeScenes.images(config.themeScenes).some(value => fromBackground(value) === from)) {
            next.themeScenes = themeScenes.mapImages(config.themeScenes, rel => rel === from ? to ?? '' : rel);
        }
        if (JSON.stringify(next) !== JSON.stringify(config)) {
            uiConfigStore.setConfig(next);
            done.push(async () => uiConfigStore.setConfig(config));
        }
        const restorePresets = uiPresets.mapImages(rel => rel === from ? to ?? '' : rel);
        if (restorePresets) done.push(async () => restorePresets());
    } catch (error) {
        await undo();
        throw error;
    }
    return undo;
}

module.exports = { usage, total, canMove, apply, fromProduct, fromPost };
