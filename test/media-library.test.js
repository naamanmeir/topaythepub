const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const express = require('express');
const sharp = require('sharp');

// In-memory stand-ins for the database and the shop configuration.
const state = {
    products: [], posts: [],
    config: { backgroundImage: '', backgroundRandomPool: [] }
};
const dbPath = require.resolve('../module/database/db');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        dbGetImageReferences: async () => ({ products: state.products, posts: state.posts }),
        dbListQrDesigns: async () => state.posters || [],
        dbSaveQrLoginDesign: async (id, design) => {
            state.posters.find(poster => poster.id === id).design = design;
        },
        dbReplaceProductImage: async (from, to) => {
            state.products.forEach(row => { if ([from, '/' + from].includes(row.itemimgpath)) row.itemimgpath = to || 'img/items/1.png'; });
        },
        dbReplacePostImage: async (from, to) => {
            state.posts.forEach(row => { if (row.img === from && Number(row.user) !== 77) row.img = to === null ? '0' : to; });
        }
    }
};
const configPath = require.resolve('../module/tools/uiConfigStore');
require.cache[configPath] = {
    id: configPath, filename: configPath, loaded: true,
    exports: { getConfig: () => structuredClone(state.config), setConfig: config => { state.config = structuredClone(config); } }
};

const library = require('../module/tools/mediaLibrary');
const router = require('../routes/router_manage_media');
const { createAuditLog } = require('../module/tools/auditLog');

const app = express();
app.use(express.json());
app.use('/media', router);
let server;
let base;
const created = new Set();

async function png(width, height) {
    return sharp({ create: { width, height, channels: 3, background: '#c33' } }).png().toBuffer();
}
async function addImage(label = 'test') {
    const { path: rel } = await library.add(await png(40, 20), { label });
    created.add(rel);
    return rel;
}
async function post(url, body) {
    const response = await fetch(base + url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: new URL(base).origin },
        body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
}

test.beforeEach(() => {
    state.products = [];
    state.posts = [];
    state.config = { backgroundImage: '', backgroundRandomPool: [] };
});
test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}/media`;
});
test.after(async () => {
    server.close();
    for (const rel of created) await fs.unlink(path.join(library.imageRoot, rel)).catch(() => {});
});

test('lists existing folders and adds, edits, duplicates and removes images', async () => {
    const original = await addImage('My Pic!.png');
    assert.match(original, /^library\/My-Pic-[0-9a-f]{12}\.png$/);

    const copy = (await library.edit(original, { rotate: 90, resize: { width: 10, height: 20, fit: 'fill' } }, 'copy')).path;
    created.add(copy);
    const info = await library.info(copy);
    assert.deepEqual([info.width, info.height], [10, 20]);
    assert.equal((await library.info(original)).width, 40);

    await library.edit(copy, { crop: { left: 0, top: 0, width: 5, height: 5 } }, 'replace');
    assert.equal((await library.info(copy)).width, 5);

    const twin = (await library.duplicate(original)).path;
    created.add(twin);
    const { folders, images } = await library.list();
    assert.ok(folders.includes('photobot') && folders.includes('items'));
    assert.ok(images.some(image => image.path === twin));
    assert.ok(images.some(image => image.folder === 'photobot'));

    await library.remove(twin);
    await assert.rejects(library.info(twin), { status: 404 });
});

test('rejects invalid input', async () => {
    const rel = await addImage();
    await assert.rejects(library.add(Buffer.from('not an image')), { status: 415 });
    await assert.rejects(library.info('../../app.js'), { status: 400 });
    await assert.rejects(library.info('qrCode/1.png'), { status: 400 });
    await assert.rejects(library.rename(rel, '../evil'), { status: 400 });
    await assert.rejects(library.move(rel, 'ui'), { status: 400 });
    await assert.rejects(library.edit(rel, { crop: { left: 0, top: 0, width: 99, height: 1 } }), { status: 400 });
    await assert.rejects(library.edit(rel, { sharpen: true }), { status: 400 });
});

test('rename and move update product, post and background references', async () => {
    const rel = await addImage('ref');
    const items = (await library.move(rel, 'items')).path;
    created.add(items);
    state.products = [{ itemid: 1, itemimgpath: `img/${items}` }];
    state.config = { backgroundImage: `img/${items}`, backgroundRandomPool: [`img/${items}`, 'img/other.png'] };
    assert.equal((await library.list()).images.find(image => image.path === items).usage.products, 1);

    const renamed = (await library.rename(items, 'beer')).path;
    created.add(renamed);
    assert.equal(renamed, 'items/beer.png');
    assert.equal(state.products[0].itemimgpath, 'img/items/beer.png');
    assert.equal(state.config.backgroundImage, 'img/items/beer.png');
    assert.deepEqual(state.config.backgroundRandomPool, ['img/items/beer.png', 'img/other.png']);

    await assert.rejects(library.move(renamed, 'library'), { status: 409, code: 'in_use' });
    const other = (await library.move(await addImage('other'), 'items')).path;
    created.add(other);
    await assert.rejects(library.rename(other, 'beer'), { status: 409, code: 'exists' });
});

test('posts follow images between photobot and posts folders', async () => {
    const rel = await addImage('post');
    const photobot = (await library.move(rel, 'photobot')).path;
    created.add(photobot);
    const file = path.basename(photobot);
    state.posts = [{ postid: 1, user: 75, img: JSON.stringify('../photobot/' + file) }];
    const moved = (await library.move(photobot, 'posts')).path;
    created.add(moved);
    assert.equal(state.posts[0].img, JSON.stringify(file));
    await assert.rejects(library.move(moved, 'library'), { code: 'in_use' });
});

test('images on QR posters follow renames and are dropped on forced removal', async () => {
    const rel = await addImage('poster');
    state.posters = [{ id: 1, design: JSON.stringify({ backgroundImage: rel,
        images: [{ src: rel, x: 1, y: 1, size: 10 }, { src: 'data:image/png;base64,AAAA', x: 2, y: 2, size: 10 }] }) }];
    assert.equal((await library.list()).images.find(image => image.path === rel).usage.posters, 1);

    const renamed = (await library.rename(rel, `poster-renamed-${process.pid}`)).path;
    created.add(renamed);
    let design = JSON.parse(state.posters[0].design);
    assert.deepEqual([design.backgroundImage, design.images[0].src], [renamed, renamed]);

    await assert.rejects(library.remove(renamed), { code: 'in_use' });
    await library.remove(renamed, true);
    design = JSON.parse(state.posters[0].design);
    assert.deepEqual([design.backgroundImage, design.images.length], ['', 1]);
    state.posters = [];
});

test('removing an in-use image needs force and clears its references', async () => {
    const rel = await addImage('gone');
    const items = (await library.move(rel, 'items')).path;
    state.products = [{ itemid: 1, itemimgpath: `img/${items}` }];
    state.config = { backgroundImage: `img/${items}`, backgroundRandomPool: [`img/${items}`] };
    await assert.rejects(library.remove(items), { status: 409, code: 'in_use' });
    await library.remove(items, true);
    assert.equal(state.products[0].itemimgpath, 'img/items/1.png');
    assert.equal(state.config.backgroundImage, '');
    assert.deepEqual(state.config.backgroundRandomPool, []);
    await assert.rejects(library.info(items), { status: 404 });
});

test('images referenced by site code are protected', async () => {
    const rel = await addImage('coded');
    const stylesheet = path.join(__dirname, '../public/css/zz-media-test.css');
    await fs.writeFile(stylesheet, `body { background: url('/img/${rel}'); }`);
    try {
        await assert.rejects(library.remove(rel, true), { code: 'protected' });
        await assert.rejects(library.rename(rel, 'other'), { code: 'protected' });
        await assert.rejects(library.move(rel, 'items'), { code: 'protected' });
    } finally {
        await fs.unlink(stylesheet);
    }
    await library.remove(rel);
});

test('routes enforce origin and report outcomes', async () => {
    const rel = await addImage('route');
    const denied = await fetch(base + '/remove', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: rel })
    });
    assert.equal(denied.status, 403);
    assert.equal((await post('/duplicate', { path: 'library/missing.png' })).status, 404);
    const renamed = await post('/rename', { path: rel, name: 'Renamed' });
    assert.equal(renamed.status, 200);
    created.add(renamed.body.image.path);
    const edited = await post('/edit', { path: renamed.body.image.path, edits: { grayscale: true }, mode: 'copy' });
    assert.equal(edited.status, 200);
    created.add(edited.body.image.path);
    assert.equal((await post('/remove', { path: renamed.body.image.path })).status, 200);
    const listing = await (await fetch(base)).json();
    assert.ok(listing.images.some(image => image.path === edited.body.image.path));

    const form = new FormData();
    form.append('file', new Blob([await png(5, 5)], { type: 'image/png' }), 'up.png');
    const upload = await fetch(base + '/upload', { method: 'POST', headers: { Origin: new URL(base).origin }, body: form });
    assert.equal(upload.status, 201);
    created.add((await upload.json()).image.path);
});

test('media actions are audited without file names', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const audit = createAuditLog(path.join(dir, 'audit.jsonl'));
    try {
        const response = new EventEmitter();
        response.statusCode = 200;
        audit.middleware({
            method: 'POST', originalUrl: '/manage/media/rename', body: { path: 'items/secret.png', name: 'secret2' },
            session: { userid: 'manager' }
        }, response, () => {});
        response.emit('finish');
        const { entries } = await audit.list();
        assert.equal(entries[0].action, '/manage/media/rename');
        assert.doesNotMatch(JSON.stringify(entries), /secret/);
    } finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
});
