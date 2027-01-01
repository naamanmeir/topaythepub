const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const sharp = require('sharp');
const delivery = require('../module/tools/imageDelivery');
const uiConfigStore = require('../module/tools/uiConfigStore');

test('pictures are resized for the connection, and originals stay available', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'delivery-'));
    t.mock.method(uiConfigStore, 'getConfig', () => ({}));
    await fs.mkdir(path.join(root, 'items'));
    await fs.mkdir(path.join(root, 'posts'));
    const noise = require('node:crypto').randomBytes(900 * 900 * 3);
    // A unique picture, so earlier runs cannot have left it in the cache.
    await sharp(noise, { raw: { width: 900, height: 900, channels: 3 } }).png().toFile(path.join(root, 'items', 'a.png'));
    const created = [];
    const app = express();
    app.use('/posts', delivery.middleware('posts', { root }), (req, res) => res.sendStatus(404));
    app.use('/img', delivery.middleware('', { root }), express.static(root));
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    t.after(async () => {
        server.close();
        await fs.rm(root, { recursive: true, force: true });
        await Promise.all(created.map(file => fs.rm(file, { force: true })));
    });
    const variant = async (tier) => {
        const found = await delivery.locate('items/a.png', root);
        const result = await delivery.variant(found.file, found.stat, 'webp',
            delivery.plan(delivery.resolve(), 'items', tier), true);
        created.push(result.file);
    };
    await variant('medium');
    await variant('slow');
    const get = async (url, headers = {}) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`,
            { headers: { Accept: 'image/webp', ...headers } });
        const body = Buffer.from(await response.arrayBuffer());
        return { response, body, width: response.ok ? (await sharp(body).metadata()).width : 0 };
    };

    const medium = await get('/img/items/a.png');
    assert.equal(medium.response.headers.get('content-type'), 'image/webp');
    assert.equal(medium.width, 480);
    const slow = await get('/img/items/a.png', { Cookie: 'imgNet=slow' });
    assert.equal(slow.width, 320);
    assert.ok(slow.body.length < medium.body.length);
    assert.equal((await get('/img/items/a.png', { 'Save-Data': 'on' })).width, 320);
    assert.equal((await get('/img/items/a.png?original=1')).width, 900);
    // A mount must not reach into another folder, which may have different access rules.
    assert.equal((await get('/posts/..%2Fitems%2Fa.png')).response.status, 404);
});

test('sounds are compressed for the connection, and the original is kept when compression cannot help', async () => {
    const audio = require('../module/tools/audioCompression');
    const samples = 16000 * 2;
    const wav = Buffer.alloc(44 + samples * 2);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(36 + samples * 2, 4);
    wav.write('WAVEfmt ', 8);
    [[16, 16], [20, 1 | 1 << 16], [24, 16000], [28, 32000], [32, 2 | 16 << 16]]
        .forEach(([offset, value]) => wav.writeUInt32LE(value, offset));
    wav.write('data', 36);
    wav.writeUInt32LE(samples * 2, 40);
    for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin(i / 5) * 12000), 44 + i * 2);

    for (const [audioFormat, type] of [['mp3', 'audio/mpeg'], ['aac', 'audio/aac'], ['opus', 'audio/ogg']]) {
        const medium = await audio.compress(wav, delivery.resolve({ audioFormat }), 'medium');
        assert.equal(medium.type, type);
        assert.ok(medium.data.length < wav.length / 2);
    }
    const medium = await audio.compress(wav, delivery.resolve(), 'medium');
    const slow = await audio.compress(wav, delivery.resolve(), 'slow');
    assert.ok(slow.data.length < medium.data.length);
    assert.equal((await audio.compress(wav, delivery.resolve({ audioEnabled: false }), 'slow')).data, wav);
    const broken = Buffer.from('not a sound');
    assert.equal((await audio.compress(broken, delivery.resolve(), 'medium')).data, broken);
});

test('AVIF is labelled, long pictures keep their width, and a vanished cached copy falls back to the original', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'delivery-'));
    let format = 'avif';
    t.mock.method(uiConfigStore, 'getConfig', () => ({ imageDelivery: { format } }));
    await fs.mkdir(path.join(root, 'posts'));
    const noise = require('node:crypto').randomBytes(500 * 2400 * 3);
    await sharp(noise, { raw: { width: 500, height: 2400, channels: 3 } }).png().toFile(path.join(root, 'posts', 'long.png'));
    const app = express();
    app.use('/img', delivery.middleware('', { root }), express.static(root));
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    t.after(async () => {
        server.close();
        await fs.rm(root, { recursive: true, force: true });
    });
    const get = () => fetch(`http://127.0.0.1:${server.address().port}/img/posts/long.png`,
        { headers: { Accept: 'image/avif,image/webp' } });

    const avif = await get();
    assert.equal(avif.headers.get('content-type'), 'image/avif');
    assert.equal((await sharp(Buffer.from(await avif.arrayBuffer())).metadata()).width, 500);

    format = 'webp';
    const first = await get();
    const size = (await first.arrayBuffer()).byteLength;
    // As if the cache were cleared between finding the copy and sending it.
    const stat = fs.stat;
    t.mock.method(fs, 'stat', async file => String(file).endsWith('.webp') ? { size } : stat(file));
    const found = await delivery.locate('posts/long.png', root);
    const cached = await delivery.variant(found.file, found.stat, 'webp',
        delivery.plan(delivery.resolve(), 'posts', 'medium'), true);
    await fs.rm(cached.file);
    const fallback = await get();
    assert.equal(fallback.status, 200);
    assert.equal(fallback.headers.get('content-type'), 'image/png');
});

test('only known delivery settings in range are accepted', () => {
    assert.equal(delivery.valid({ quality: 60, format: 'avif' }), true);
    assert.equal(delivery.valid({ quality: 100 }), false);
    assert.equal(delivery.valid({ unknown: 1 }), false);
    assert.equal(delivery.valid({ slowMbps: 10, fastMbps: 5 }), false);
    assert.equal(delivery.plan(delivery.resolve(), 'items', 'medium', '100000').width, 480);
});
