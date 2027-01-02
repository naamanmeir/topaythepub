const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function element() {
    return {
        style: {}, dataset: {}, listeners: {},
        addEventListener(type, handler) { this.listeners[type] = handler; },
        removeEventListener(type, handler) { if (this.listeners[type] === handler) delete this.listeners[type]; },
        fire(type, event = {}) { this.listeners[type]?.(event); },
        removeAttribute(name) { delete this[name]; }
    };
}

function fixture() {
    const input = Object.assign(element(), { value: 'draft' });
    const selector = Object.assign(element(), { files: [] });
    Object.defineProperty(selector, 'value', {
        get: () => '',
        set: value => { if (!value) selector.files = []; }
    });
    const preview = element();
    const add = element();
    const remove = element();
    const send = element();
    const progress = element();
    const camera = Object.assign(element(), { files: [] });
    const card = element();
    const size = element();
    const rotate = element();
    const status = Object.assign(element(), { dataset: {
        uploading: 'uploading', invalid: 'invalid', preparing: 'preparing',
        unsupported: 'unsupported', tooLarge: 'too large', busy: 'busy', failed: 'failed'
    } });
    const elements = {
        '#postInput': input, '#imageSelector': selector, '#postImgPreview': preview,
        '#imageAddButton': add, '#imageRemoveButton': remove, '#mboardSend': send,
        '#imageCamera': camera, '#boardAttach': card, '.boardAttachSize': size, '#imageRotateButton': rotate,
        '#progBar': progress, '.boardUploadStatus': status
    };
    const requests = [];
    class Request {
        constructor() { Object.assign(this, element()); this.upload = element(); requests.push(this); }
        open(method, url) { this.method = method; this.url = url; }
        send(form) { this.form = form; }
    }
    class Form {
        constructor() { this.values = {}; }
        append(key, value) { this.values[key] = value; }
    }
    let successes = 0;
    let refreshes = 0;
    let resumeAction = () => {};
    const window = element();
    const document = Object.assign(element(), { visibilityState: 'visible' });
    const context = {
        URL: { createObjectURL: () => 'blob:preview', revokeObjectURL() {} },
        XMLHttpRequest: Request,
        FormData: Form,
        resizeBoardComposer() {},
        window, document
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/board-upload.js'), 'utf8'), context);
    const uploader = context.setupBoardImageUpload({ querySelector: key => elements[key] }, '/upload', () => successes++, () => {
        refreshes++;
        resumeAction();
    });
    const select = file => {
        selector.files = [file];
        selector.fire('change');
        if (preview.onload) preview.onload();
    };
    return { input, selector, preview, remove, send, progress, status, requests, uploader, select, window, document, context,        successes: () => successes, refreshes: () => refreshes, onResume: callback => { resumeAction = callback; } };
}

test('large photos are shrunk before sending, even when send is pressed early', async () => {
    const ui = fixture();
    let drawn;
    ui.window.createImageBitmap = async () => ({ width: 8000, height: 6000, close() {} });
    ui.document.createElement = () => {
        const canvas = {
            getContext: () => ({ translate() {}, rotate() {}, drawImage: (bitmap, x, y, width, height) => drawn = [width, height] }),
            toBlob: done => done({ size: 400 * 1024, type: 'image/jpeg' })
        };
        return canvas;
    };
    ui.select({ size: 30 * 1024 * 1024, type: 'image/jpeg' });
    assert.equal(ui.uploader.hasImage(), true);
    ui.uploader.send();
    assert.equal(ui.requests.length, 0);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(drawn, [2048, 1536]);
    assert.equal(ui.requests.length, 1);
    assert.equal(ui.requests[0].form.values.img.size, 400 * 1024);
});

test('failed uploads retain the draft and can be retried', () => {
    const ui = fixture();
    const file = { size: 100 };
    ui.select(file);
    ui.uploader.send();
    ui.uploader.send();
    assert.equal(ui.requests.length, 1);
    assert.equal(ui.input.disabled, true);
    assert.equal(ui.requests[0].form.values.img, file);
    ui.requests[0].upload.fire('progress', { lengthComputable: true, loaded: 1, total: 2 });
    assert.equal(ui.progress.style.width, '50%');
    ui.requests[0].fire('error');
    assert.equal(ui.status.textContent, 'failed');
    assert.equal(ui.input.value, 'draft');
    assert.equal(ui.selector.files[0], file);
    assert.equal(ui.input.disabled, false);
    ui.uploader.send();
    ui.requests[1].status = 503;
    ui.requests[1].response = { error: 'busy' };
    ui.requests[1].fire('load');
    assert.equal(ui.status.textContent, 'busy');
    assert.equal(ui.input.value, 'draft');
    ui.uploader.send();
    ui.requests[2].status = 201;
    ui.requests[2].response = { ok: true };
    ui.requests[2].fire('load');
    assert.equal(ui.input.value, '');
    assert.equal(ui.selector.files.length, 0);
    assert.equal(ui.status.textContent, '');
    assert.equal(ui.successes(), 1);
});

test('returning from image selection catches up without disturbing the draft or preview', () => {
    const ui = fixture();
    const file = { size: 100 };
    ui.select(file);
    assert.equal(ui.refreshes(), 1);
    ui.selector.fire('cancel');
    assert.equal(ui.refreshes(), 2);
    ui.uploader.send();
    ui.document.visibilityState = 'hidden';
    ui.document.fire('visibilitychange');
    ui.window.fire('focus');
    assert.equal(ui.refreshes(), 2);
    ui.document.visibilityState = 'visible';
    ui.document.fire('visibilitychange');
    ui.window.fire('focus');
    ui.window.fire('pageshow');
    assert.equal(ui.refreshes(), 5);
    assert.equal(ui.input.value, 'draft');
    assert.equal(ui.selector.files[0], file);
    assert.equal(ui.preview.src, 'blob:preview');
    assert.equal(ui.status.textContent, 'uploading');
    ui.uploader.close();
    ui.selector.fire('cancel');
    ui.window.fire('focus');
    ui.document.fire('visibilitychange');
    assert.equal(ui.refreshes(), 5);
});

test('board receives bot posts while an image is selected or uploading', async () => {
    const ui = fixture();
    const posts = Object.assign(element(), { isConnected: true, scrollHeight: 100, innerHTML: '' });
    const dummy = Object.assign(element(), { style: {} });
    const postsId = 'messageBoardDivPosts';
    ui.document.getElementById = id => id === postsId ? posts : dummy;
    ui.window.parent = ui.window;
    ui.window.requestDisplayInfoRefresh = () => {};
    let serverPosts = 'old posts';
    ui.context.fetch = async () => ({ ok: true, text: async () => JSON.stringify(serverPosts) });
    ui.context.console = console;
    ui.context.setTimeout = () => 1;
    ui.context.clearTimeout = () => {};
    vm.runInContext(fs.readFileSync(require.resolve('../public/js/board-tools.js'), 'utf8'), ui.context);
    vm.runInContext(fs.readFileSync(require.resolve('../public/js/script_mboard.js'), 'utf8'), ui.context);
    vm.runInContext(fs.readFileSync(require.resolve('../public/js/script_main.js'), 'utf8'), ui.context);
    vm.runInContext(`postsDiv = document.getElementById('${postsId}')`, ui.context);
    ui.onResume(() => ui.context.messageBoardRefreshPostsNoScroll());
    const file = { size: 100 };
    ui.select(file);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(posts.innerHTML, 'old posts');

    ui.uploader.send();
    serverPosts = 'bot reply';
    ui.context.eventHandler({ data: JSON.stringify('reloadPosts') });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(posts.innerHTML, 'bot reply');
    assert.equal(ui.input.value, 'draft');
    assert.equal(ui.selector.files[0], file);
    assert.equal(ui.preview.src, 'blob:preview');
    assert.equal(ui.status.textContent, 'uploading');

    serverPosts = 'missed while picker was open';
    ui.selector.fire('cancel');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(posts.innerHTML, 'missed while picker was open');
    assert.equal(ui.selector.files[0], file);
});
test('rejects oversized selections and does not treat an unexpected response as success', () => {
    const ui = fixture();
    ui.select({ size: 20 * 1024 * 1024 + 1 });
    assert.equal(ui.status.textContent, 'too large');
    assert.equal(ui.selector.files.length, 0);
    ui.select({ size: 100 });
    ui.uploader.send();
    ui.requests[0].status = 200;
    ui.requests[0].response = null;
    ui.requests[0].fire('load');
    assert.equal(ui.status.textContent, 'failed');
    assert.equal(ui.input.value, 'draft');
    assert.equal(ui.successes(), 0);
});
