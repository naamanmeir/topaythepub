const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const sharp = require('sharp');

function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

const posts = [];
const events = [];
const soundEvents = [];
let failInsert = false;
let failedImage;
let blockInsert = false;
let waitingInserts = [];
let notifyBlocked;
let followUpEnabled = false;
let nextPostId = 0;
let chatCalls = 0;
const chatInputs = [];
const chatbot = {
    chatbotIsBusy: 0,
    talkToDavid: async (post, options) => { chatCalls++; chatInputs.push({ post, ...options }); return 'chat reply'; }
};
mock('../module/logger', {
    errorLogger: { error() {} },
    messageBoardLogger: { clientMessageBoard() {} },
    actionsLogger: {}
});
mock('../module/database/db', {
    dbInsertPost: async (post, user, image) => {
        if (failInsert) {
            failedImage = JSON.parse(image);
            throw new Error('database unavailable');
        }
        if (blockInsert) {
            await new Promise(resolve => {
                waitingInserts.push(resolve);
                if (waitingInserts.length === 2) notifyBlocked();
            });
        }
        const postid = ++nextPostId;
        posts.push({ post, user, image, postid });
        return { insertId: postid };
    },
    dbGetRecentPostIdsBefore: async (id, limit) => posts.filter(row => row.postid < id).slice(-limit).reverse()
});
mock('../module/tools/botConfigStore', {
    getBoardSettings: ui => ({ ui, lang: 'he', chatbotEnabled: followUpEnabled, painterEnabled: false,
        chatbotFollowUp: { enabled: followUpEnabled, scope: 'session', posts: 1, minutes: 1 } })
});
mock('../routes/router_client_events', {
    sendEvents: event => events.push(event),
    sendEventTo: (event, filter) => soundEvents.push({ event, filter })
});
mock('../module/outsource/chatbot', chatbot);
mock('../module/outsource/photobot', {});

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.session = { lang: 'he' }; req.sessionID = 'image-test'; next(); });
app.use('/local', require('../routes/router_messageBoard'));
app.use('/remote', require('../routes/router_messageRemote'));
const outputDir = path.resolve(__dirname, '../public/img/posts');
let server;
let base;

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
    await Promise.all(posts.filter(post => post.image).map(post => fs.unlink(path.join(outputDir, JSON.parse(post.image)))));
    server.close();
});

async function upload(route, buffer, options = {}) {
    const form = new FormData();
    form.append('post', options.post ?? 'hello');
    if (buffer) form.append('img', new Blob([buffer], { type: options.type || 'image/png' }), options.name || 'photo.png');
    if (options.extra) form.append('img', new Blob([buffer], { type: 'image/png' }), 'extra.png');
    return fetch(`${base}/${route}/insertImage`, {
        method: 'POST',
        headers: { Origin: options.origin || base, ...(options.fetchSite ? { 'Sec-Fetch-Site': options.fetchSite } : {}) },
        body: form
    });
}

test('image captions can continue chatbot conversations but image-only posts do not', async () => {
    const source = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#abc' } }).png().toBuffer();
    followUpEnabled = true;
    try {
        for (const route of ['local', 'remote']) {
            const before = chatCalls;
            const previousSounds = soundEvents.length;
            assert.equal((await upload(route, source, { post: 'דייויד שלום' })).status, 201);
            while (chatbot.chatbotIsBusy) await new Promise(resolve => setImmediate(resolve));
            const sounds = soundEvents.slice(previousSounds);
            assert.ok(sounds.some(sound => sound.event.type === 'sound' && sound.event.cue === 'postReceived' &&
                !sound.filter({ sessionId: 'image-test' }) && sound.filter({ sessionId: 'other' })));
            assert.ok(sounds.some(sound => sound.filter({ sessionId: 'image-test' })));
            assert.equal(chatCalls, before + 1);
            assert.equal(chatInputs.at(-1).followUp, false);
            assert.equal((await upload(route, source, { post: 'continue' })).status, 201);
            while (chatbot.chatbotIsBusy) await new Promise(resolve => setImmediate(resolve));
            assert.equal(chatCalls, before + 2);
            assert.equal(chatInputs.at(-1).followUp, true);
            assert.equal(chatInputs.at(-1).postId, posts.findLast(row => row.post === 'continue').postid);
            assert.equal((await upload(route, source, { post: '' })).status, 201);
            assert.equal(chatCalls, before + 2);
        }
    } finally {
        followUpEnabled = false;
        events.length = 0;
    }
});

test('both upload routes validate, optimize and publish images', async () => {
    const width = 800;
    const height = 600;
    const pixels = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 3;
            pixels[i] = Math.floor(x * 255 / width);
            pixels[i + 1] = Math.floor(y * 255 / height);
            pixels[i + 2] = 100;
        }
    }
    const source = await sharp(pixels, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
    for (const route of ['local', 'remote']) {
        const response = await upload(route, source, { name: '../../unsafe.html' });
        assert.equal(response.status, 201);
        assert.deepEqual(await response.json(), { ok: true });
        const saved = posts.at(-1);
        const filename = JSON.parse(saved.image);
        assert.match(filename, /^[0-9a-f-]{36}\.webp$/);
        const output = await fs.readFile(path.join(outputDir, filename));
        const metadata = await sharp(output).metadata();
        assert.equal(metadata.format, 'webp');
        assert.equal(metadata.width, width);
        assert.equal(metadata.height, height);
        assert.ok(output.length < source.length / 4);
        const decoded = await sharp(output).removeAlpha().raw().toBuffer();
        let mse = 0;
        for (let i = 0; i < pixels.length; i++) mse += (pixels[i] - decoded[i]) ** 2;
        mse /= pixels.length;
        assert.ok(10 * Math.log10(255 ** 2 / mse) >= 35, `PSNR too low: ${mse}`);
    }
    assert.equal(events.filter(event => event === 'reloadPosts').length, 2);
});

test('large dimensions are resized, orientation applied and transparency preserved', async () => {
    const jpeg = await sharp({ create: { width: 2500, height: 1000, channels: 3, background: '#ff8000' } })
        .jpeg().withMetadata({ orientation: 6 }).toBuffer();
    assert.equal((await upload('local', jpeg, { type: 'image/jpeg' })).status, 201);
    const rotated = await sharp(path.join(outputDir, JSON.parse(posts.at(-1).image))).metadata();
    assert.equal(rotated.width, 819);
    assert.equal(rotated.height, 2048);
    assert.equal(rotated.orientation, undefined);

    const png = await sharp({ create: { width: 20, height: 20, channels: 4, background: '#ff000080' } }).png().toBuffer();
    assert.equal((await upload('remote', png)).status, 201);
    const transparent = await sharp(path.join(outputDir, JSON.parse(posts.at(-1).image))).metadata();
    assert.equal(transparent.hasAlpha, true);
});

test('photographs are compressed while retaining image detail', async () => {
    const width = 800;
    const height = 600;
    const pixels = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 3;
            pixels[i] = Math.floor(x * 255 / width);
            pixels[i + 1] = Math.floor(y * 255 / height);
            pixels[i + 2] = 100;
        }
    }
    const source = await sharp(pixels, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
    assert.equal((await upload('local', source, { type: 'image/jpeg' })).status, 201);
    const output = await fs.readFile(path.join(outputDir, JSON.parse(posts.at(-1).image)));
    assert.ok(output.length < source.length);
    const before = await sharp(source).raw().toBuffer();
    const after = await sharp(output).raw().toBuffer();
    let mse = 0;
    for (let i = 0; i < before.length; i++) mse += (before[i] - after[i]) ** 2;
    mse /= before.length;
    assert.ok(10 * Math.log10(255 ** 2 / mse) >= 35, `PSNR too low: ${mse}`);
});

test('animated GIFs retain their frames', async () => {
    const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAAAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    const start = gif.indexOf(Buffer.from([0x21, 0xf9, 0x04]));
    const secondFrame = Buffer.from(gif.subarray(start, -1));
    secondFrame[secondFrame.length - 2] = 0x4c;
    const animated = Buffer.concat([gif.subarray(0, start), gif.subarray(start, -1), secondFrame, Buffer.from([0x3b])]);
    assert.equal((await upload('remote', animated, { type: 'image/gif', name: 'animation.gif' })).status, 201);
    const metadata = await sharp(path.join(outputDir, JSON.parse(posts.at(-1).image)), { animated: true }).metadata();
    assert.equal(metadata.pages, 2);
});

test('image-only posts are accepted', async () => {
    const image = await sharp({ create: { width: 3, height: 3, channels: 3, background: 'blue' } }).png().toBuffer();
    assert.equal((await upload('local', image, { post: '' })).status, 201);
    assert.equal(posts.at(-1).post, '');
});

test('invalid, oversized and extra uploads are rejected without posts', async () => {
    const count = posts.length;
    const small = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).png().toBuffer();
    for (const route of ['local', 'remote']) {
        assert.equal((await upload(route, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).status, 415);
        assert.equal((await upload(route, Buffer.from('not an image'))).status, 415);
        assert.equal((await upload(route, small, { extra: true })).status, 400);
        assert.equal((await upload(route, null)).status, 400);
        assert.equal((await upload(route, small, { post: 'x'.repeat(401) })).status, 400);
        assert.equal((await upload(route, small, { origin: 'https://other.invalid' })).status, 403);
        assert.equal((await upload(route, small, { fetchSite: 'cross-site' })).status, 403);
    }
    const oversized = Buffer.alloc(20 * 1024 * 1024 + 1);
    assert.equal((await upload('local', oversized)).status, 413);
    const oversizedBody = Buffer.alloc(20 * 1024 * 1024 + 64 * 1024 + 1);
    assert.equal((await fetch(`${base}/local/insertImage`, {
        method: 'POST', headers: { Origin: base, 'Content-Type': 'multipart/form-data; boundary=test' }, body: oversizedBody
    })).status, 413);
    const hugeDimensions = await sharp({ create: { width: 8000, height: 6000, channels: 3, background: 'white' } }).png().toBuffer();
    assert.equal((await upload('remote', hugeDimensions)).status, 413);
    const form = new FormData();
    form.append('post', '');
    form.append('img', new Blob([small], { type: 'image/png' }), 'image.png');
    assert.equal((await fetch(`${base}/local/insertImage`, { method: 'POST', body: form })).status, 403);
    assert.equal(posts.length, count);
});

test('failed database insert removes the generated image and reports failure', async () => {
    const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'blue' } }).png().toBuffer();
    failInsert = true;
    const response = await upload('local', image);
    failInsert = false;
    assert.equal(response.status, 500);
    await assert.rejects(fs.access(path.join(outputDir, failedImage)), { code: 'ENOENT' });
});

test('concurrent image processing is bounded and later uploads can retry', async () => {
    const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'blue' } }).png().toBuffer();
    const blocked = new Promise(resolve => { notifyBlocked = resolve; });
    blockInsert = true;
    const uploads = [upload('local', image), upload('remote', image)];
    let timer;
    try {
        await Promise.race([blocked, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('uploads did not start')), 5000); })]);
        const busy = await upload('local', image);
        assert.equal(busy.status, 503);
        assert.equal((await busy.json()).error, 'busy');
    } finally {
        clearTimeout(timer);
        blockInsert = false;
        waitingInserts.forEach(resolve => resolve());
        waitingInserts = [];
        const responses = await Promise.all(uploads);
        for (const response of responses) assert.equal(response.status, 201);
    }
    assert.equal((await upload('remote', image)).status, 201);
});
