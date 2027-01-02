const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const express = require('express');
const ejs = require('ejs');

async function filters(document = {}) {
    const context = { window: {}, document };
    vm.runInNewContext(await fs.readFile(require.resolve('../public/js/image-filters.js'), 'utf8'), context);
    return context.window;
}

test('image sorting supports both directions and combines name and type filters', async () => {
    const { filterAndSortImages } = await filters();
    const images = [
        { name: 'Beer10.PNG', path: 'items/Beer10.PNG', modified: 30, bytes: 20 },
        { name: 'beer2.jpeg', path: 'items/beer2.jpeg', modified: 10, bytes: 100 },
        { name: 'beer1.jpg', path: 'items/beer1.jpg', modified: 20, bytes: 50 },
        { name: 'other.png', path: 'library/other.png', modified: null, bytes: null }
    ];
    const names = (sort, search = '', type = '') => Array.from(
        filterAndSortImages(images, { search, type, sort }), image => image.name);
    assert.deepEqual(names('name-asc', 'BEER'), ['beer1.jpg', 'beer2.jpeg', 'Beer10.PNG']);
    assert.deepEqual(names('name-desc', 'beer'), ['Beer10.PNG', 'beer2.jpeg', 'beer1.jpg']);
    assert.deepEqual(names('date-asc'), ['beer2.jpeg', 'beer1.jpg', 'Beer10.PNG', 'other.png']);
    assert.deepEqual(names('date-desc'), ['Beer10.PNG', 'beer1.jpg', 'beer2.jpeg', 'other.png']);
    assert.deepEqual(names('size-asc', 'beer'), ['Beer10.PNG', 'beer1.jpg', 'beer2.jpeg']);
    assert.deepEqual(names('size-desc', 'beer'), ['beer2.jpeg', 'beer1.jpg', 'Beer10.PNG']);
    assert.deepEqual(names('original', 'beer', 'jpg'), ['beer2.jpeg', 'beer1.jpg']);
    assert.deepEqual(names('original', 'missing'), []);
    assert.equal(images[0].name, 'Beer10.PNG');
});

test('all rendered image pickers provide independent filter and reverse-sort controls', async () => {
    const html = await ejs.renderFile(require.resolve('../views/manage.ejs'), { appVersion: '' });
    for (const prefix of ['productImages', 'productDialog', 'media', 'backgroundImages']) {
        for (const field of ['Search', 'Type', 'Sort', 'Count']) {
            assert.equal((html.match(new RegExp(`id="${prefix}${field}"`, 'g')) || []).length, 1);
        }
        const options = html.split(`id="${prefix}Sort"`)[1].split('</select>')[0];
        for (const sort of ['date-asc', 'date-desc', 'name-asc', 'name-desc', 'size-asc', 'size-desc']) {
            assert.ok(options.includes(`value="${sort}"`));
        }
    }
});

test('product and background filters hide images without changing selected images', async () => {
    const controls = {
        productImagesSearch: { value: 'beer' }, productImagesType: { value: 'jpg' },
        productImagesSort: { value: 'name-desc' }, productImagesCount: {}, productImagesFolder: { value: 'items' },
        backgroundImagesSearch: { value: 'art' }, backgroundImagesType: { value: 'png' },
        backgroundImagesSort: { value: 'date-desc' }, backgroundImagesCount: {}
    };
    const document = { getElementById: id => id === 'imgDiv' ? container : controls[id] };
    const window = await filters(document);
    const first = { dataset: { filename: 'beer1.jpg', modified: '1', bytes: '10' } };
    const second = { dataset: { filename: 'beer2.jpeg', modified: '2', bytes: '20' } };
    const selected = { dataset: { filename: 'other.png', modified: '3', bytes: '30' } };
    const container = { append(...images) { this.visible = images; } };
    const context = {
        window, document, productImageSources: [first, second, selected], imgSelect: 'other.png',
        backgroundImages: ['img/photobot/art.png', 'img/library/other.jpg'],
        backgroundImageMetadata: new Map([
            ['img/photobot/art.png', { path: 'img/photobot/art.png', name: 'art.png', modified: 2, bytes: 10 }],
            ['img/library/other.jpg', { path: 'img/library/other.jpg', name: 'other.jpg', modified: 1, bytes: 20 }]
        ]),
        backgroundFolderAllowList: new Set(['photobot', 'library']),
        backgroundFolders: ['photobot', 'library'],
        backgroundSelected: 'img/library/other.jpg'
    };
    const source = await fs.readFile(require.resolve('../public/js/script-manage.js'), 'utf8');
    vm.runInNewContext(source.slice(source.indexOf('function filterProductImages('), source.indexOf('function openProductImagePicker(')) +
        source.slice(source.indexOf('function getFilteredBackgroundImages('), source.indexOf('function toggleBackgroundRandomAll(')), context);
    context.updateProductImageView();
    assert.deepEqual(container.visible, [second, first]);
    assert.equal(selected.hidden, true);
    assert.equal(context.imgSelect, 'other.png');
    assert.deepEqual(Array.from(context.getFilteredBackgroundImages()), ['img/photobot/art.png']);
    assert.equal(context.backgroundSelected, 'img/library/other.jpg');
    assert.match(controls.productImagesCount.textContent, /^2 מתוך 3/);
});

test('media library keeps its selection while filtering and sorting within a folder', async () => {
    const controls = {
        mediaSearch: { value: 'beer' }, mediaType: { value: 'png' },
        mediaSort: { value: 'size-asc' }, mediaFolder: { value: 'photobot' }, mediaCount: {}, mediaUsage: { value: '' }
    };
    const document = { getElementById: id => controls[id] };
    const window = await filters(document);
    const selected = new Set(['library/other.png']);
    const context = {
        window, $: id => controls[id], selected, view: [],
        images: [
            { path: 'photobot/beer2.png', name: 'beer2.png', modified: '2026-01-03T00:00:00Z', bytes: 30 },
            { path: 'photobot/beer1.png', name: 'beer1.png', modified: '2026-01-01T00:00:00Z', bytes: 10 },
            { path: 'library/other.png', name: 'other.png', modified: '2026-01-02T00:00:00Z', bytes: 20 }
        ],
        render() {}
    };
    const source = await fs.readFile(require.resolve('../public/js/media-library.js'), 'utf8');
    vm.runInNewContext(source.slice(source.indexOf('    function applyView('), source.indexOf('    function render(')), context);
    context.applyView();
    assert.deepEqual(Array.from(context.view, image => image.name), ['beer1.png', 'beer2.png']);
    assert.equal(selected.has('library/other.png'), true);
    assert.match(controls.mediaCount.textContent, /^2 מתוך 3/);
    controls.mediaSort.value = 'size-desc';
    context.applyView();
    assert.deepEqual(Array.from(context.view, image => image.name), ['beer2.png', 'beer1.png']);
});

test('product edit picker can show an image hidden by the separate new-product filter', async () => {
    const controls = {
        productDialogSearch: { value: 'other' }, productDialogType: { value: 'png' },
        productDialogSort: { value: 'original' }, productDialogCount: {},
        productImageError: { textContent: '' },
        productImageOptions: { children: [], replaceChildren() { this.children = []; }, appendChild(child) { this.children.push(child); } },
        productImageDialog: { dataset: {}, open: false, showModal() { this.open = true; } }
    };
    const document = { getElementById: id => controls[id] };
    const window = await filters(document);
    const sourceImage = {
        hidden: true, dataset: { filename: 'other.png', modified: '5', bytes: '10' },
        cloneNode: () => ({
            hidden: true, classList: { toggle() {} }, setAttribute() {}, addEventListener() {}
        })
    };
    const context = {
        window, document, productImageSources: [sourceImage], productImagePickerRow: null,
        normalizeImageFilename: value => value
    };
    const source = await fs.readFile(require.resolve('../public/js/script-manage.js'), 'utf8');
    vm.runInNewContext(source.slice(source.indexOf('function filterProductImages('), source.indexOf('async function saveProductImage(')), context);
    context.openProductImagePicker({ dataset: { image: 'other.png' } });
    assert.equal(controls.productImageOptions.children.length, 1);
    assert.equal(controls.productImageOptions.children[0].hidden, false);
    assert.equal(sourceImage.hidden, true);
    assert.equal(controls.productImageDialog.open, true);
});

test('product edit picker copies an image from another folder into items before assigning it', async () => {
    const steps = [];
    let failCopy = false;
    const button = { disabled: false };
    const controls = {
        productImageError: { textContent: '' },
        productImageDialog: { dataset: {}, querySelectorAll: () => [button] }
    };
    const context = {
        document: { getElementById: id => controls[id] },
        console: { error() {} },
        copyImageToItems: async path => {
            steps.push('copy ' + path);
            if (failCopy) throw new Error('HTTP 500');
            return 'copied.png';
        },
        saveProductImage: async (row, filename) => { steps.push('save ' + filename); },
        getItemImagesAsHtml() {}
    };
    const source = await fs.readFile(require.resolve('../public/js/script-manage.js'), 'utf8');
    vm.runInNewContext(source.slice(source.indexOf('async function pickDialogImage('), source.indexOf('async function saveProductImage(')), context);

    await context.pickDialogImage({}, 'items/beer.png');
    await context.pickDialogImage({}, 'library/other.png');
    assert.deepEqual(steps, ['save beer.png', 'copy library/other.png', 'save copied.png']);

    failCopy = true;
    steps.length = 0;
    await context.pickDialogImage({}, 'library/other.png');
    assert.deepEqual(steps, ['copy library/other.png']);
    assert.notEqual(controls.productImageError.textContent, '');
    assert.equal(controls.productImageDialog.dataset.saving, undefined);
    assert.equal(button.disabled, false);
});

test('image endpoints return metadata while preserving the original background response', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'image-picker-'));
    let server;
    try {
        await fs.mkdir(path.join(root, 'public/img/items'), { recursive: true });
        await fs.mkdir(path.join(root, 'public/img/photobot'), { recursive: true });
        await fs.writeFile(path.join(root, 'public/img/items', 'beer & tea.png'), 'product');
        await fs.writeFile(path.join(root, 'public/img/photobot', 'art.jpg'), 'painting');
        const routePath = require.resolve('../routes/router_manage');
        const actualRequire = createRequire(routePath);
        const emptyRouter = () => express.Router();
        const fakeRequire = name => {
            if (name === '../module/database/db.js') return {};
            if (name === '../module/utils/functions') return { itemImgArray: () => ['beer & tea.png'] };
            if (name === '../module/tools/adminEvents') return { onChange() {} };
            if (['./router_manage_status', './router_personal_manage', './router_manage_media', './router_manage_audio'].includes(name)) return emptyRouter();
            if (name === './router_client_events') return { sendEvents() {} };
            if (name.startsWith('../module/') && name !== '../module/html/elements/manageGetItemImg.js') return {};
            return actualRequire(name);
        };
        const routeModule = { exports: {} };
        new Function('require', 'module', 'exports', '__dirname', await fs.readFile(routePath, 'utf8'))(
            fakeRequire, routeModule, routeModule.exports, path.join(root, 'routes'));
        const app = express();
        app.use('/manage', routeModule.exports);
        server = app.listen(0, '127.0.0.1');
        await new Promise(resolve => server.once('listening', resolve));
        const base = `http://127.0.0.1:${server.address().port}/manage`;
        const old = await (await fetch(base + '/background-images')).json();
        assert.deepEqual(old, ['img/items/beer & tea.png', 'img/photobot/art.jpg']);
        const metadata = await (await fetch(base + '/background-images?metadata=1')).json();
        assert.deepEqual(metadata.map(image => image.path), old);
        assert.deepEqual(metadata.map(image => image.bytes), [7, 8]);
        assert.ok(metadata.every(image => Number.isFinite(image.modified)));
        const product = await (await fetch(base + '/getItemImgs')).text();
        assert.match(product, /data-filename="beer &amp; tea.png"/);
        assert.match(product, /data-modified="\d+(\.\d+)?" data-bytes="7"/);
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    }
});
