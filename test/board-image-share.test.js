const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const express = require('express');
const sharp = require('sharp');

const posts = new Map();
function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
mock('../module/database/db', { dbGetPostById: async id => posts.has(id) ? [posts.get(id)] : [] });
mock('../module/logger', { errorLogger: { error() {} } });

const { publicRouter, shareRouter } = require('../routes/router_imageShare');
const sessionClass = require('../module/session/sessionClass');
const app = express();
app.use(express.json());
app.use((req, res, next) => {
    if (req.get('x-test-session') === 'valid') req.session = { userid: 'test', userclass: 120 };
    next();
});
app.use('/shared-image', publicRouter);
app.use('/forum-image-share', sessionClass(120), shareRouter);
const postDir = path.resolve(__dirname, '../public/img/posts');
const shareDir = path.resolve(__dirname, '../log/shared-images');
const filename = `test-${randomUUID()}.png`;
const imagePath = path.join(postDir, filename);
const botDir = path.resolve(__dirname, '../public/img/photobot');
const botPath = path.join(botDir, filename);
const symlinkName = `test-${randomUUID()}.png`;
const symlinkPath = path.join(postDir, symlinkName);
const invalidName = `test-${randomUUID()}.png`;
const invalidPath = path.join(postDir, invalidName);
const created = [];
let server;
let base;
let image;

test.before(async () => {
    await fs.mkdir(postDir, { recursive: true });
    await fs.mkdir(botDir, { recursive: true });
    image = await sharp({ create: { width: 3, height: 2, channels: 3, background: 'blue' } }).png().toBuffer();
    await fs.writeFile(imagePath, image, { flag: 'wx' });
    await fs.writeFile(botPath, image, { flag: 'wx' });
    await fs.writeFile(invalidPath, '<svg></svg>', { flag: 'wx' });
    await fs.symlink(imagePath, symlinkPath);
    posts.set(1, { user: 1, img: JSON.stringify(filename) });
    posts.set(2, { user: 77, img: JSON.stringify(filename) });
    posts.set(3, { user: 1, img: JSON.stringify('../secret.png') });
    posts.set(4, { user: 1, img: JSON.stringify(symlinkName) });
    posts.set(5, { user: 1, img: JSON.stringify(invalidName) });
    posts.set(6, { user: 76, img: JSON.stringify(`../photobot/${filename}`) });
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
    await Promise.all([...created.map(name => fs.unlink(path.join(shareDir, name))), fs.unlink(imagePath),
        fs.unlink(botPath), fs.unlink(invalidPath), fs.unlink(symlinkPath)]);
    await new Promise(resolve => server.close(resolve));
});

function share(postid, options = {}) {
    return fetch(`${base}/forum-image-share`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
            'Content-Type': 'application/json',
            Origin: options.origin || base,
            ...(options.noSession ? {} : { 'x-test-session': 'valid' }),
            ...(options.fetchSite ? { 'Sec-Fetch-Site': options.fetchSite } : {})
        },
        body: JSON.stringify({ postid })
    });
}

test('a signed-in user creates an unguessable public copy, surviving original removal', async () => {
    const response = await share(1);
    assert.equal(response.status, 201);
    const { path: link } = await response.json();
    assert.match(link, /^\/shared-image\/[a-f0-9]{64}\.png$/);
    created.push(path.basename(link));
    posts.delete(1);
    const publicResponse = await fetch(`${base}${link}`);
    assert.equal(publicResponse.status, 200);
    assert.equal(publicResponse.headers.get('content-type'), 'image/png');
    assert.equal(publicResponse.headers.get('cache-control'), 'no-store');
    assert.equal(publicResponse.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await publicResponse.arrayBuffer()), image);
});

test('creation requires a session and same-origin request', async () => {
    assert.equal((await share(2, { noSession: true })).status, 302);
    assert.equal((await share(2, { origin: 'https://other.invalid' })).status, 403);
    assert.equal((await share(2, { fetchSite: 'cross-site' })).status, 403);
    assert.equal((await share('2')).status, 400);
});

test('system images, traversal, symlinks, missing posts and unrecognized public paths are rejected', async () => {
    for (const id of [2, 3, 4, 999]) assert.equal((await share(id)).status, 404);
    assert.equal((await share(5)).status, 415);
    assert.equal((await fetch(`${base}/shared-image/not-a-token.png`)).status, 404);
    assert.equal((await fetch(`${base}/shared-image/${'a'.repeat(64)}.svg`)).status, 404);
});

test('bot images can be shared and each request creates a separate random link', async () => {
    const links = [];
    for (let i = 0; i < 2; i++) {
        const response = await share(6);
        assert.equal(response.status, 201);
        const { path: link } = await response.json();
        created.push(path.basename(link));
        links.push(link);
        const publicResponse = await fetch(`${base}${link}`);
        assert.deepEqual(Buffer.from(await publicResponse.arrayBuffer()), image);
    }
    assert.notEqual(links[0], links[1]);
});
