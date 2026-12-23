const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const images = require('../module/utils/localImages');

const fixture = path.join(__dirname, '..', 'public', 'img', 'library', 'zz-local-images-test.png');
const postFixture = path.join(__dirname, '..', 'public', 'img', 'posts', 'zz-local-images-test.png');
test.before(() => {
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(fixture, image);
    fs.writeFileSync(postFixture, image);
});
test.after(() => {
    fs.rmSync(fixture, { force: true });
    fs.rmSync(postFixture, { force: true });
});

test('the board omits missing images and retains text while rendering existing images', () => {
    const posts = [
        { postid: 1, user: 0, post: 'missing caption', img: '"missing-image.webp"' },
        { postid: 2, user: 77, post: 'system caption', img: '"missing-qr.png"' },
        { postid: 3, user: 0, post: '', img: '"zz-local-images-test.png"' },
        { postid: 4, user: 76, post: '', img: '"../photobot/rainbow.jpg"' },
        { postid: 5, user: 77, post: '', img: '"17165331468788eaaa9c02fd04e21.png"' }
    ];
    for (const board of ['postsDiv']) {
        const html = require(`../module/html/messageBoard/${board}`).buildHtml({ boardOpenImage: 'Open' }, posts);
        assert.match(html, /missing caption/);
        assert.match(html, /system caption/);
        assert.doesNotMatch(html, /missing-image|missing-qr/);
        assert.match(html, /\/img\/posts\/zz-local-images-test\.png/);
        assert.match(html, /\/img\/photobot\/rainbow\.jpg/);
        assert.match(html, /\/img\/qrCode\/17165331468788eaaa9c02fd04e21\.png/);
    }
});

test('product renderers omit missing images without removing product details', () => {
    const items = [
        { itemid: 1, itemname: 'Missing', price: 2, itemimgpath: 'img/items/missing.png' },
        { itemid: 2, itemname: 'Present', price: 3, itemimgpath: 'img/items/1.png' }
    ];
    for (const renderer of ['productItem', 'getDisplayInfo']) {
        const html = require(`../module/html/content/${renderer}`).buildHtml({}, items);
        assert.match(html, /Missing/);
        assert.doesNotMatch(html, /missing\.png/);
        assert.match(html, /\/img\/items\/1\.png/);
    }
    const html = require('../module/html/content/orderConfirm').buildHtml({}, {}, [
        [1, 'Missing', 2, 2, 'img/items/missing.png'],
        [1, 'Present', 3, 3, 'img/items/1.png']
    ], 5);
    assert.match(html, /Missing/);
    assert.doesNotMatch(html, /missing\.png/);
    assert.match(html, /\/img\/items\/1\.png/);
});

test('local image checks reject paths outside their directories and missing backgrounds', () => {
    assert.equal(images.productImage('img/items/../posts/112233.jpg'), null);
    assert.equal(images.postImage({ user: 0, img: '"../posts/112233.jpg"' }), null);
    assert.equal(images.backgroundImage('img/library/zz-local-images-test.png'), true);
    assert.equal(images.backgroundImage('/img/library/zz-local-images-test.png'), true);
    assert.equal(images.backgroundImage('img/bgAnim/mushrooms/missing.png'), false);
    assert.equal(images.backgroundImage('img/../install/icon-192.png'), false);
});

test('background URLs encode filenames so special characters do not change the requested file', () => {
    const script = fs.readFileSync(require.resolve('../public/js/shop-appearance.js'), 'utf8');
    const context = {};
    vm.runInNewContext(script.slice(script.indexOf('function normalizeImagePath('), script.indexOf('function normalizeOpacityValue(')), context);
    assert.equal(context.normalizeImagePath("img/photobot/a # dog's.png"), '/img/photobot/a%20%23%20dog%27s.png');
});

test('background gallery encodes image URLs and escapes filenames', () => {
    const script = fs.readFileSync(require.resolve('../public/js/script-manage.js'), 'utf8');
    const gallery = {};
    const context = {
        document: { getElementById: () => gallery },
        getFilteredBackgroundImages: () => ['img/photobot/a # &.png'],
        backgroundImages: ['img/photobot/a # &.png'],
        backgroundSelected: '',
        backgroundRandomAll: false,
        backgroundRandomPool: new Set(),
        attachBackgroundHandlers() {}
    };
    vm.runInNewContext(script.slice(script.indexOf('function renderBackgroundGallery('), script.indexOf('function getFilteredBackgroundImages(')), context);
    context.renderBackgroundGallery();
    assert.match(gallery.innerHTML, /src="\/img\/photobot\/a%20%23%20%26\.png"/);
    assert.match(gallery.innerHTML, /data-path="img\/photobot\/a # &amp;\.png"/);
});
