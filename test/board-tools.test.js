const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function element() {
    return {
        dataset: {}, style: {}, listeners: {}, isConnected: true,
        addEventListener(type, handler) { this.listeners[type] = handler; },
        fire(type, event = {}) { return this.listeners[type]?.(event); },
        setAttribute(name, value) { this[name] = value; },
        focus() { this.focused = true; }
    };
}

function fixture(storage, clipboard) {
    const sizes = Object.fromEntries(['small', 'medium', 'large']
        .map(size => [size, Object.assign(element(), { dataset: { size } })]));
    const fontStatus = element();
    const controls = element();
    controls.dataset.saveError = 'save failed';
    controls.querySelector = () => fontStatus;
    controls.querySelectorAll = () => Object.values(sizes);
    const image = Object.assign(element(), { naturalWidth: 800, naturalHeight: 400 });
    const viewport = Object.assign(element(), { clientWidth: 400, clientHeight: 300 });
    const status = element();
    const actions = Object.fromEntries(['zoom-in', 'zoom-out', 'download', 'copy', 'close', 'copy-link', 'share-link'].map(name => [name, element()]));
    const sharePanel = element();
    const shareLink = element();
    const dialog = Object.assign(element(), {
        dataset: { copySuccess: 'copied', copyError: 'copy failed', imageError: 'load failed' },
        showModal() { this.open = true; },
        close() { this.open = false; this.fire('close'); },
        querySelector(selector) {
            if (selector === '.boardImageViewport img') return image;
            if (selector === '.boardImageViewport') return viewport;
            if (selector === '.boardImageStatus') return status;
            if (selector === '.boardSharePanel') return sharePanel;
            if (selector === '.boardShareLink') return shareLink;
            return actions[selector.match(/"([^"]+)"/)[1]];
        }
    });
    const input = element();
    const board = Object.assign(element(), {
        querySelector(selector) {
            return { '.boardFontControls': controls, '.boardImageDialog': dialog, '.postInput': input }[selector];
        }
    });
    const posts = Object.assign(element(), { contains: () => true, children: [] });
    const focus = element();
    const context = {
        sessionStorage: storage,
        console: { warn() {} },
        resizeBoardComposer() {},
        window: { addEventListener() {}, removeEventListener() {}, ClipboardItem: function () {} },
        document: { activeElement: focus },
        navigator: { clipboard }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/board-tools.js'), 'utf8'), context);
    context.setupBoardTools(board, posts);
    return { board, sizes, controls, fontStatus, dialog, image, actions, posts, status, focus, context, sharePanel, shareLink };
}

test('font choice is applied and restored in the browser session', () => {
    const values = {};
    const storage = {
        getItem: key => values[key],
        setItem: (key, value) => { values[key] = value; }
    };
    const first = fixture(storage);
    assert.equal(first.board.dataset.fontSize, 'medium');
    first.sizes.large.fire('click');
    assert.equal(first.board.dataset.fontSize, 'large');
    assert.equal(first.sizes.large['aria-pressed'], 'true');
    assert.equal(first.sizes.medium['aria-pressed'], 'false');
    assert.equal(fixture(storage).board.dataset.fontSize, 'large');
});

test('a text size change keeps the reader on the same message, or at the bottom', () => {
    const ui = fixture({ getItem() {}, setItem() {} });
    const height = () => ui.board.dataset.fontSize === 'large' ? 200 : 100;
    const posts = Object.assign(ui.posts, { clientHeight: 150, scrollTop: 250, getBoundingClientRect: () => ({ top: 0 }) });
    Object.defineProperty(posts, 'scrollHeight', { get: () => 5 * height() });
    posts.children = [0, 1, 2, 3, 4].map(index => ({
        getBoundingClientRect() {
            const top = index * height() - posts.scrollTop;
            return { top, height: height(), bottom: top + height() };
        }
    }));

    ui.sizes.large.fire('click');
    assert.equal(posts.scrollTop, 500); // still halfway through the third message

    posts.scrollTop = posts.scrollHeight - posts.clientHeight;
    ui.sizes.medium.fire('click');
    assert.equal(posts.scrollTop, posts.scrollHeight);
});

test('the forum reopens on the message that was being read', () => {
    const values = {};
    let scrolled;
    const open = () => {
        const ui = fixture({ getItem() {}, setItem() {} });
        const posts = Object.assign(element(), {
            clientHeight: 150, scrollTop: 0, children: [], after() {},
            getBoundingClientRect: () => ({ top: 0, bottom: 150 }),
            insertBefore() {}
        });
        Object.defineProperty(posts, 'scrollHeight', { get: () => posts.children.length * 100 });
        Object.defineProperty(posts, 'innerHTML', {
            set(ids) {
                posts.children = ids.split(' ').map((id, index) => ({
                    id,
                    getBoundingClientRect() {
                        const top = index * 100 - posts.scrollTop;
                        return { top, height: 100, bottom: top + 100 };
                    }
                }));
            }
        });
        Object.assign(ui.context, {
            localStorage: { getItem: key => values[key], setItem: (key, value) => { values[key] = value; } },
            setTimeout: callback => { callback(); }, clearTimeout() {}
        });
        ui.context.document.createElement = () => element();
        ui.context.document.documentElement = {};
        scrolled = posts;
        return ui.context.createBoardReader(posts);
    };

    open().render('post1 post2 post3 post4 post5');
    scrolled.scrollTop = 120;
    scrolled.fire('scroll');

    open().render('post1 post2 post3 post4 post5 post6');
    assert.equal(scrolled.scrollTop, 120);
});

test('image click opens viewer, zooms and closes', () => {
    const ui = fixture({ getItem() {}, setItem() {} });
    const imageButton = {
        querySelector: () => ({ src: 'http://example.test/img/photo.png' })
    };
    const event = { target: { closest: () => imageButton } };
    ui.posts.fire('click', event);
    assert.equal(ui.dialog.open, true);
    assert.equal(ui.actions.download.href, 'http://example.test/img/photo.png?original=1');
    assert.equal(ui.image.style.width, '400px');
    ui.actions['zoom-in'].fire('click');
    assert.equal(ui.image.style.width, '600px');
    ui.dialog.fire('click', { target: ui.dialog });
    assert.equal(ui.dialog.open, false);
    assert.equal(ui.focus.focused, true);
});

test('storage and clipboard failures are reported', async () => {
    const ui = fixture({ getItem() { throw new Error('blocked'); }, setItem() {} });
    assert.equal(ui.fontStatus.textContent, 'save failed');
    await ui.actions.copy.fire('click');
    assert.equal(ui.status.textContent, 'copy failed');
});

test('sharing asks for confirmation and displays a copyable public link', async () => {
    const ui = fixture({ getItem() {}, setItem() {} }, { writeText: async value => { copied = value; } });
    let copied;
    let request;
    const button = element();
    ui.context.document.createElement = () => button;
    ui.context.window.uiConfirm = () => true;
    ui.context.window.location = { origin: 'https://example.test' };
    ui.context.fetch = async (url, options) => {
        request = { url, options };
        return { ok: true, json: async () => ({ path: `/shared-image/${'a'.repeat(64)}.webp` }) };
    };
    Object.assign(ui.dialog.dataset, { shareLabel: 'Share', shareConfirm: 'Confirm', sharePending: 'Working', shareCopied: 'Copied' });
    const menu = { appendChild(child) { this.child = child; } };
    ui.context.addBoardShareAction(menu, ui.board, '42', 'https://example.test/img/posts/image.webp');
    await button.fire('click', { stopPropagation() {} });
    assert.equal(request.url, '/forum-image-share');
    assert.equal(JSON.parse(request.options.body).postid, 42);
    assert.equal(ui.dialog.open, true);
    assert.equal(ui.sharePanel.hidden, false);
    assert.equal(ui.shareLink.value, `https://example.test/shared-image/${'a'.repeat(64)}.webp`);
    await ui.actions['copy-link'].fire('click');
    assert.equal(copied, ui.shareLink.value);
    assert.equal(ui.status.textContent, 'Copied');
});

test('cancelled or failed sharing does not display a public link', async () => {
    const ui = fixture({ getItem() {}, setItem() {} });
    const button = element();
    ui.context.document.createElement = () => button;
    ui.context.window.uiConfirm = () => false;
    ui.context.fetch = async () => { throw new Error('offline'); };
    ui.dialog.dataset.shareError = 'Sharing failed';
    ui.context.addBoardShareAction({ appendChild() {} }, ui.board, '42', '/image');
    await button.fire('click', { stopPropagation() {} });
    assert.equal(ui.dialog.open, undefined);
    ui.context.window.uiConfirm = () => true;
    await button.fire('click', { stopPropagation() {} });
    assert.equal(ui.sharePanel.hidden, true);
    assert.equal(ui.status.textContent, 'Sharing failed');
});

test('the board renders forum images as accessible viewer buttons', () => {
    const ui = { boardOpenImage: 'Open "image"' };
    const posts = [{ postid: 1, user: 77, post: '', img: JSON.stringify('17165331468788eaaa9c02fd04e21.png') }];
    for (const name of ['postsDiv']) {
        const html = require(`../module/html/messageBoard/${name}`).buildHtml(ui, posts);
        assert.match(html, /<button type="button" class="postDisplayImg" aria-label="Open &quot;image&quot;">/);
        assert.match(html, /qrCode\/17165331468788eaaa9c02fd04e21\.png/);
    }
});

test('the board retains captions without rendering removed images', () => {
    const posts = [
        { postid: 1, user: 0, post: 'caption', img: '0' },
        { postid: 2, user: 76, post: '', img: '0' },
        { postid: 3, user: 77, post: 'system caption', img: '0' }
    ];
    for (const name of ['postsDiv']) {
        const html = require(`../module/html/messageBoard/${name}`).buildHtml({}, posts);
        assert.match(html, /caption/);
        assert.match(html, /system caption/);
        assert.doesNotMatch(html, /postDisplayImg/);
    }
});

test('the board marks pinned robot and image posts while leaving unpinned posts unmarked', t => {
    const statSync = fs.statSync;
    t.mock.method(fs, 'statSync', (file, ...args) =>
        file.endsWith('/photobot/photo.png') ? { isFile: () => true } : statSync(file, ...args));
    const posts = [
        { postid: 1, user: 75, post: 'pinned robot', img: '0', pin: 1 },
        { postid: 2, user: 75, post: 'robot', img: '0', pin: 0 },
        { postid: 3, user: 76, post: '', img: JSON.stringify('../photobot/photo.png'), pin: 1 },
        { postid: 4, user: 0, post: 'pinned user', img: '0', pin: '1' },
        { postid: 5, user: 77, post: 'pinned system', img: '0', pin: 1 }
    ];
    for (const name of ['postsDiv']) {
        const html = require(`../module/html/messageBoard/${name}`).buildHtml({}, posts);
        assert.match(html, /class="postDisplay chatbotPost postPind" id="post1"/);
        assert.match(html, /class="postDisplay chatbotPost " id="post2"/);
        assert.match(html, /class="postDisplay postPind" id="postImg3"/);
        assert.match(html, /class="postDisplay oddPost postPind" id="post4"/);
        assert.match(html, /class="postDisplay systemPost postPind" id="post5"/);
    }
});

test('pinned background takes precedence over robot and system backgrounds on the board', () => {
    for (const name of ['style.css']) {
        const css = fs.readFileSync(require.resolve(`../public/css/${name}`), 'utf8');
        const pinned = css.indexOf('.postPind {');
        assert.ok(pinned > css.indexOf('.chatbotPost {') && css.includes('.chatbotPost {'));
        assert.ok(pinned > css.indexOf('.systemPost {') && css.includes('.systemPost {'));
    }
});

test('the board disables post selection without re-enabling it on message text', () => {
    for (const name of ['style.css']) {
        const css = fs.readFileSync(require.resolve(`../public/css/${name}`), 'utf8');
        const rule = selector => css.match(new RegExp(`\\${selector} \\{([^}]*)\\}`))?.[1] || '';
        assert.match(rule('.postDisplay'), /(?:^|;)\s*user-select:\s*none\s*;/);
        assert.match(rule('.postDisplay'), /-webkit-user-select:\s*none\s*;/);
        assert.doesNotMatch(rule('.postDisplay p'), /user-select:\s*text/);
        assert.doesNotMatch(rule('.chatbotPost'), /user-select:\s*text/);
    }
});

function helpFixture(fetchResult) {
    const button = element();
    const close = element();
    const title = Object.assign(element(), { textContent: 'Forum help' });
    const list = Object.assign(element(), {
        children: [],
        append(child) { this.children.push(child); }
    });
    const status = Object.assign(element(), { dataset: { error: 'Could not load commands' } });
    const panel = Object.assign(element(), {
        hidden: true,
        querySelector(selector) {
            return { '.mBoardHelpClose': close, '#mBoardHelpTitle': title, '.mBoardHelpList': list, '.mBoardHelpStatus': status }[selector];
        }
    });
    const input = Object.assign(element(), { dispatchEvent(event) { this.lastEvent = event; } });
    const board = {
        querySelector(selector) {
            return { '.mBoardHelpButton': button, '.mBoardHelpPanel': panel, '.postInput': input }[selector];
        }
    };
    const errors = [];
    const context = {
        fetch: () => fetchResult,
        console: { error: (...args) => errors.push(args) },
        document: { createElement: () => element() },
        Event: class { constructor(type, options) { this.type = type; this.bubbles = options.bubbles; } }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/board-tools.js'), 'utf8'), context);
    const ready = context.setupBoardHelp(board, '/instructions');
    return { button, close, title, list, status, panel, input, errors, ready };
}

test('help is usable while commands load and configured commands fill the composer', async () => {
    let resolveFetch;
    const ui = helpFixture(new Promise(resolve => { resolveFetch = resolve; }));
    ui.button.fire('click');
    assert.equal(ui.panel.hidden, false);
    assert.equal(ui.button['aria-expanded'], 'true');
    resolveFetch({ ok: true, json: async () => ({ enabled: true, title: 'Commands', commands: ['!wifi'] }) });
    await ui.ready;
    assert.equal(ui.title.textContent, 'Commands');
    assert.equal(ui.list.children.length, 1);
    ui.list.children[0].fire('click');
    assert.equal(ui.input.value, '!wifi');
    assert.equal(ui.input.lastEvent.type, 'input');
    assert.equal(ui.input.lastEvent.bubbles, true);
    assert.equal(ui.input.focused, true);
    assert.equal(ui.panel.hidden, true);
    assert.equal(ui.button['aria-expanded'], 'false');
    ui.button.fire('click');
    ui.panel.fire('keydown', { key: 'Escape' });
    assert.equal(ui.panel.hidden, true);
    assert.equal(ui.button.focused, true);
});

test('help remains available when commands are disabled or empty', async () => {
    for (const help of [{ enabled: false, commands: [] }, { enabled: true, title: '', commands: [] }]) {
        const ui = helpFixture(Promise.resolve({ ok: true, json: async () => help }));
        await ui.ready;
        ui.button.fire('click');
        assert.equal(ui.panel.hidden, false);
        assert.equal(ui.title.textContent, 'Forum help');
        assert.equal(ui.list.children.length, 0);
        ui.close.fire('click');
        assert.equal(ui.panel.hidden, true);
    }
});

test('help reports command loading failures without hiding general help', async () => {
    const ui = helpFixture(Promise.resolve({ ok: false, status: 500 }));
    await ui.ready;
    ui.button.fire('click');
    assert.equal(ui.panel.hidden, false);
    assert.equal(ui.status.textContent, 'Could not load commands');
    assert.equal(ui.errors.length, 1);
});

function refreshFixture() {
    const requests = [];
    const timers = new Map();
    const warnings = [];
    let timerId = 0;
    const context = {
        fetch: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
        setTimeout: (callback, delay) => { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
        clearTimeout: id => timers.delete(id),
        console: { warn: (...args) => warnings.push(args) }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/board-tools.js'), 'utf8'), context);
    const posts = { isConnected: true };
    const shown = [];
    const refresh = () => context.refreshBoardPosts(posts, '/reloadPosts', content => shown.push(content));
    const complete = (index, content) => requests[index].resolve({ ok: true, text: async () => content });
    const tick = () => new Promise(resolve => setImmediate(resolve));
    return { requests, timers, warnings, posts, shown, refresh, complete, tick };
}

test('an older post refresh cannot overwrite a newer bot reply', async () => {
    const ui = refreshFixture();
    ui.refresh();
    ui.refresh();
    ui.complete(1, 'bot reply');
    await ui.tick();
    ui.complete(0, 'older posts');
    await ui.tick();
    assert.deepEqual(ui.shown, ['bot reply']);
});

test('a failed catch-up refresh is retried even if an older request succeeds', async () => {
    const ui = refreshFixture();
    ui.refresh();
    ui.refresh();
    ui.requests[1].reject(new Error('offline'));
    await ui.tick();
    assert.equal(ui.warnings.length, 1);
    assert.equal(ui.timers.size, 1);
    ui.complete(0, 'older posts');
    await ui.tick();
    assert.deepEqual(ui.shown, ['older posts']);
    assert.equal(ui.timers.size, 1);
    const [id, timer] = ui.timers.entries().next().value;
    ui.timers.delete(id);
    assert.equal(timer.delay, 1000);
    timer.callback();
    ui.complete(2, 'bot reply');
    await ui.tick();
    assert.deepEqual(ui.shown, ['older posts', 'bot reply']);
    assert.equal(ui.timers.size, 0);
});

test('a pending refresh retry stops when the board is removed', async () => {
    const ui = refreshFixture();
    ui.refresh();
    ui.requests[0].reject(new Error('offline'));
    await ui.tick();
    const timer = ui.timers.values().next().value;
    ui.posts.isConnected = false;
    timer.callback();
    assert.equal(ui.requests.length, 1);
});
