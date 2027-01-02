const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const express = require('express');
const sharp = require('sharp');
const { createAuditLog } = require('../module/tools/auditLog');

test('painter images can be copied to products without moving the original and the request is audited', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'painter-media-'));
    const imageRoot = path.join(root, 'public/img');
    let server;
    const libraryPath = require.resolve('../module/tools/mediaLibrary');
    const previous = require.cache[libraryPath];
    try {
        await fs.mkdir(path.join(imageRoot, 'photobot'), { recursive: true });
        const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#123456' } }).png().toBuffer();
        await fs.writeFile(path.join(imageRoot, 'photobot', 'painting.png'), image);
        const source = await fs.readFile(libraryPath, 'utf8');
        const libraryModule = { exports: {} };
        const localRequire = name => name === './mediaReferences'
            ? { usage: async () => () => ({ products: 0, posts: 1, background: 0, code: 0 }) }
            : require(name);
        new Function('require', 'module', 'exports', '__dirname', source)(
            localRequire, libraryModule, libraryModule.exports, path.join(root, 'module/tools'));
        const library = libraryModule.exports;
        require.cache[libraryPath] = { id: libraryPath, filename: libraryPath, loaded: true, exports: library };
        const routerPath = require.resolve('../routes/router_manage_media');
        delete require.cache[routerPath];
        const audit = createAuditLog(path.join(root, 'audit.jsonl'));
        const app = express();
        app.use(express.json(), audit.middleware);
        app.use('/manage/media', require(routerPath));
        server = app.listen(0, '127.0.0.1');
        await new Promise(resolve => server.once('listening', resolve));
        const base = `http://127.0.0.1:${server.address().port}`;
        const post = (body, origin = base) => fetch(base + '/manage/media/duplicate', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body)
        });

        const denied = await post({ path: 'photobot/painting.png', folder: 'items' }, 'http://other.invalid');
        assert.equal(denied.status, 403);
        const invalid = await post({ path: 'photobot/painting.png', folder: '../items' });
        assert.equal(invalid.status, 400);
        const response = await post({ path: 'photobot/painting.png', folder: 'items' });
        assert.equal(response.status, 201);
        const copy = (await response.json()).image.path;
        assert.match(copy, /^items\/painting-copy-[0-9a-f]{12}\.png$/);
        assert.deepEqual(await fs.readFile(path.join(imageRoot, copy)), image);
        assert.deepEqual(await fs.readFile(path.join(imageRoot, 'photobot/painting.png')), image);
        assert.ok((await library.list()).images.some(item => item.path === copy));
        const sameFolder = (await library.duplicate('photobot/painting.png')).path;
        assert.match(sameFolder, /^photobot\/painting-copy-/);
        const auditEntries = (await audit.list()).entries;
        assert.ok(auditEntries.some(entry => entry.action === '/manage/media/duplicate' && entry.status === 201));
        assert.doesNotMatch(JSON.stringify(auditEntries), /painting|items/);
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        if (previous) require.cache[libraryPath] = previous;
        else delete require.cache[libraryPath];
        await fs.rm(root, { recursive: true, force: true });
    }
});

test('selecting a media background preserves other settings and selects the painter folder', async () => {
    const source = await fs.readFile(require.resolve('../public/js/script-manage.js'), 'utf8');
    const elements = {
        backgroundRandomEnabled: { checked: true },
        backgroundRandomAll: { checked: true },
        backgroundImageSection: {},
        backgroundImagesSearch: { value: 'old' },
        backgroundImagesType: { value: 'png' },
        themeLog: {}
    };
    const calls = [];
    const context = {
        backgroundImages: ['img/library/old.png'],
        backgroundFolders: ['library'],
        backgroundFolderAllowList: new Set(['library']),
        backgroundSelected: '',
        backgroundRandomAll: true,
        window: { showManageSection: section => { section.open = true; } },
        document: { getElementById: id => elements[id] },
        navtab: tab => calls.push(tab),
        renderBackgroundFolderList() {},
        renderBackgroundGallery() {}
    };
    vm.runInNewContext(
        source.slice(source.indexOf('function selectMediaBackground('), source.indexOf('function loadThemeSelection(')) +
        source.slice(source.indexOf('function getImageFolderKey('), source.indexOf('function toggleBackgroundRandomAll(')),
        context
    );
    context.selectMediaBackground('photobot/new.png');
    assert.equal(context.backgroundSelected, 'img/photobot/new.png');
    assert.ok(context.backgroundImages.includes('img/photobot/new.png'));
    assert.ok(context.backgroundFolderAllowList.has('photobot'));
    assert.equal(elements.backgroundRandomEnabled.checked, false);
    assert.equal(elements.backgroundRandomAll.checked, false);
    assert.equal(elements.backgroundImagesSearch.value, '');
    assert.equal(elements.backgroundImagesType.value, '');
    assert.equal(elements.backgroundImageSection.open, true);
    assert.match(elements.themeLog.textContent, /שמירה והחלה/);
    assert.deepEqual(calls, ['shopTheme']);
});

test('media viewer uses the selected image and reports copy failures', async () => {
    const source = await fs.readFile(require.resolve('../public/js/media-library.js'), 'utf8');
    const buttons = {
        mediaUseBackground: {},
        mediaCopyProduct: { disabled: false },
        mediaViewer: { close() { this.closed = true; } },
        mediaViewerError: { textContent: '' }
    };
    for (const id of ['mediaUseBackground', 'mediaCopyProduct']) {
        buttons[id].addEventListener = (name, handler) => { buttons[id].click = handler; };
    }
    let selected;
    let failure = false;
    const calls = [];
    const context = {
        $: id => buttons[id],
        currentImage: () => ({ path: 'photobot/art.png' }),
        selectMediaBackground: path => { selected = path; },
        selectNewProductImage: filename => { selected = filename; },
        request: async (url, body) => {
            calls.push([url, body.path, body.folder]);
            if (failure) throw new Error('copy failed');
            return { image: { path: 'items/new.png' } };
        }
    };
    vm.runInNewContext(source.slice(source.indexOf("    $('mediaUseBackground').addEventListener"),
        source.indexOf("    $('mediaViewerDelete').addEventListener")), context);
    buttons.mediaUseBackground.click();
    assert.equal(selected, 'photobot/art.png');
    buttons.mediaViewer.closed = false;
    await buttons.mediaCopyProduct.click({ currentTarget: buttons.mediaCopyProduct });
    assert.deepEqual(calls[0], ['/manage/media/duplicate', 'photobot/art.png', 'items']);
    assert.equal(selected, 'new.png');
    assert.equal(buttons.mediaViewer.closed, true);
    failure = true;
    buttons.mediaViewer.closed = false;
    await buttons.mediaCopyProduct.click({ currentTarget: buttons.mediaCopyProduct });
    assert.equal(buttons.mediaViewerError.textContent, 'copy failed');
    assert.equal(buttons.mediaViewer.closed, false);
    assert.equal(buttons.mediaCopyProduct.disabled, false);
});

test('painter events and event-stream reconnects refresh the active pickers', async () => {
    const source = await fs.readFile(require.resolve('../public/js/admin-live.js'), 'utf8');
    const listeners = {};
    const pages = { products: { style: { display: 'block' } }, shopTheme: { style: { display: 'none' } } };
    const calls = [];
    function EventSource() {
        this.addEventListener = (name, handler) => { listeners[name] = handler; };
    }
    const context = {
        window: { EventSource, refreshVisibleMediaLibrary: () => calls.push('media') },
        EventSource,
        document: { getElementById: id => pages[id], querySelector: () => null, activeElement: null },
        getItemImagesAsHtml: () => calls.push('products'),
        loadBackgroundFolders: () => calls.push('folders'),
        loadBackgroundImages: () => calls.push('backgrounds'),
        setTimeout: handler => { handler(); return 1; },
        clearTimeout() {},
        console
    };
    vm.runInNewContext(source, context);
    listeners.open();
    assert.deepEqual(calls, ['media', 'products']);
    calls.length = 0;
    pages.products.style.display = 'none';
    pages.shopTheme.style.display = 'block';
    listeners.message({ data: JSON.stringify('painterImageCreated') });
    assert.deepEqual(calls, ['media', 'folders', 'backgrounds']);
});

test('copied product image is selected only when it is present in the refreshed picker', async () => {
    const source = await fs.readFile(require.resolve('../public/js/script-manage.js'), 'utf8');
    const image = { dataset: { filename: 'painting.png' }, addEventListener() {} };
    let rows = [];
    const imageDiv = { querySelectorAll: () => rows, prepend: selected => { imageDiv.first = selected; } };
    const log = {};
    const selected = [];
    const context = {
        imgSelect: '',
        creationImagePath: '',
        pendingProductImage: 'painting.png',
        productImagePickerRow: null,
        productImageSources: [],
        document: { getElementById: id => id === 'imgDiv' ? imageDiv : log },
        setSelectedImage: (element, filename) => selected.push(filename),
        updateSelectedImageLabel: value => selected.push(value),
        updateProductImageView() {}
    };
    vm.runInNewContext(source.slice(source.indexOf('function displayItemImagesInDiv('),
        source.indexOf('function selectNewProductImage(')), context);
    context.displayItemImagesInDiv('');
    assert.equal(context.pendingProductImage, 'painting.png');
    assert.match(log.textContent, /אינה מופיעה/);
    assert.deepEqual(selected, ['']);
    rows = [image];
    context.displayItemImagesInDiv('');
    assert.equal(context.pendingProductImage, '');
    assert.equal(imageDiv.first, image);
    assert.deepEqual(selected, ['', 'painting.png']);
});

test('copying a painter image opens the product creation section and refreshes the picker', async () => {
    const source = await fs.readFile(require.resolve('../public/js/script-manage.js'), 'utf8');
    const productSection = {};
    const imagePool = {};
    const log = {};
    const search = { value: 'old' };
    const type = { value: 'gif' };
    const calls = [];
    const context = {
        imgSelect: 'previous.png',
        pendingProductImage: '',
        window: { showManageSection: section => calls.push(section) },
        document: {
            querySelector: selector => selector === '.addProduct' ? productSection : imagePool,
            getElementById: id => id === 'productImagesSearch' ? search : id === 'productImagesType' ? type : log
        },
        updateSelectedImageLabel: value => calls.push(value),
        loadCreationImageFolder() {},
        navtab: tab => calls.push(tab)
    };
    vm.runInNewContext(source.slice(source.indexOf('function selectNewProductImage('),
        source.indexOf('async function getItemsBought(')), context);
    context.selectNewProductImage('painting.png');
    assert.equal(context.pendingProductImage, 'painting.png');
    assert.equal(context.imgSelect, '');
    assert.equal(imagePool.open, true);
    assert.equal(search.value, '');
    assert.equal(type.value, '');
    assert.deepEqual(calls, ['', productSection, 'products']);
    assert.match(log.textContent, /הועתקה/);
});

test('an image from another folder is copied to items only when the product is created', async () => {
    const source = await fs.readFile(require.resolve('../public/js/script-manage.js'), 'utf8');
    const elements = { insertProduct: { value: 'Beer' }, insertPrice: { value: '12' }, productsLog: {} };
    const requests = [];
    let failure = true;
    const context = {
        imgSelect: '', creationImagePath: 'photobot/art.png', console: { error() {} },
        window: { uiConfirm: () => true },
        document: { getElementById: id => elements[id] },
        updateSelectedImageLabel() {}, getItemImagesAsHtml() {}, getProducts() {},
        xhttp: { open: (method, url) => requests.push(url), send() {} },
        fetch: async (url, options) => {
            requests.push([url, JSON.parse(options.body)]);
            return { ok: !failure, json: async () => ({ ok: !failure, image: { path: 'items/art-copy.png' } }) };
        }
    };
    vm.runInNewContext(source.slice(source.indexOf('async function copyImageToItems('),
        source.indexOf('function showOrdersTable(')), context);
    const copy = ['/manage/media/duplicate', { path: 'photobot/art.png', folder: 'items' }];
    await context.insertProduct();
    assert.equal(elements.insertProduct.value, 'Beer');
    assert.equal(JSON.stringify(requests), JSON.stringify([copy]));
    failure = false;
    requests.length = 0;
    await context.insertProduct();
    assert.equal(JSON.stringify(requests),
        JSON.stringify([copy, '/manage/insertProduct/["Beer","12","art-copy.png",10]']));
});
