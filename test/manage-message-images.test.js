const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(posts) {
    const requests = [];
    const log = {};
    const controls = {
        messageTypeFilter: { value: 'all' },
        messageDateFrom: { value: '' },
        messageDateTo: { value: '' },
        messageDateOrder: { value: 'newest' },
        messageFilterCount: { textContent: '' },
        messageSelectVisible: {},
        messageDeleteSelected: {},
        messageSelectedCount: {},
        forumMessagesSection: { inert: false }
    };
    const dialogImage = {};
    const dialog = {
        open: false,
        querySelector: () => dialogImage,
        showModal() { this.open = true; },
        close() { this.open = false; }
    };
    const table = {
        children: [],
        set innerHTML(value) { this.children = []; },
        replaceChildren() { this.children = []; },
        appendChild(row) {
            const index = this.children.indexOf(row);
            if (index !== -1) this.children.splice(index, 1);
            this.children.push(row);
        },
        querySelectorAll() { return this.children.slice(); }
    };
    function createRow() {
        const nodes = {};
        return {
            dataset: {},
            set innerHTML(value) { this.html = value; },
            querySelector(selector) {
                if (selector === '.messageRemoveImageBtn' && !this.html.includes('messageRemoveImageBtn')) return null;
                if (!nodes[selector]) nodes[selector] = {
                    value: '', checked: false, hidden: false,
                    addEventListener(type, handler) { this[type] = handler; }
                };
                return nodes[selector];
            },
            getAttribute(name) { return name === 'data-postid' ? this.dataset.postid : null; },
            remove() { table.children.splice(table.children.indexOf(this), 1); }
        };
    }
    const context = {
        document: {
            getElementById: id => id === 'displayMessagesTable' ? table : id === 'manageImageDialog' ? dialog : controls[id] || log,
            createElement: createRow
        },
        window: { uiConfirm: () => true },
        console: { error() {} },
        fetch: async (url, options) => {
            requests.push({ url, options });
            return { ok: true, json: async () => url.endsWith('/posts') ? posts : { ok: true } };
        }
    };
    const script = fs.readFileSync(require.resolve('../public/js/script-manage.js'), 'utf8');
    vm.runInNewContext(script.slice(script.indexOf('let displayMessagesList = [];'), script.indexOf('async function saveScrollSelection()')), context);
    return { context, table, log, requests, dialog, dialogImage, controls };
}

test('previews uploaded, generated and system images and reports malformed paths', async () => {
    const { context, table } = setup([
        { postid: 1, post: '', img: '"upload.webp"', user: 0 },
        { postid: 2, post: 'caption', img: '"../photobot/generated.png"', user: 76 },
        { postid: 3, post: '', img: '"qr.png"', user: 77 },
        { postid: 4, post: '', img: '"../../bad.png"', user: 0 },
        { postid: 5, post: 'text', img: '0', user: 0 }
    ]);
    await context.loadDisplayMessages();
    const row = id => table.children.find(item => Number(item.dataset.postid) === id);
    assert.equal(row(1).querySelector('.messageImage img').src, '/posts/upload.webp');
    assert.equal(row(2).querySelector('.messageImage img').src, '/photobot/generated.png');
    assert.equal(row(3).querySelector('.messageImage img').src, '/qrCode/qr.png');
    assert.equal(row(4).querySelector('.messageImageError').hidden, false);
    assert.equal(row(5).querySelector('.messageRemoveImageBtn'), null);
    const image = row(1).querySelector('.messageImage img');
    image.error();
    assert.equal(row(1).querySelector('.messageImageError').hidden, false);
});

test('filters and orders messages by saved status and date without discarding edits', async () => {
    const { context, table, controls } = setup([
        { postid: 4, date: null, post: 'undated', pin: 1, display_active: 0 },
        { postid: 3, date: '2026-12-10', post: 'new', pin: 1, display_active: 1 },
        { postid: 2, date: '2026-12-09', post: 'disabled', pin: 1, display_active: 0 },
        { postid: 1, date: '2026-12-09', post: '', img: '"upload.webp"', pin: 0, display_active: 0 }
    ]);
    await context.loadDisplayMessages();
    const ids = () => table.children.filter(row => !row.hidden).map(row => Number(row.dataset.postid));
    assert.deepEqual(ids(), [3, 2, 1, 4]);
    const editedRow = table.children[0];
    editedRow.querySelector('.messageText').value = 'unsaved edit';
    controls.messageTypeFilter.value = 'display';
    context.applyDisplayMessageFilters();
    assert.deepEqual(ids(), [3]);
    assert.equal(controls.messageFilterCount.textContent, '1 מתוך 4 הודעות');
    controls.messageTypeFilter.value = 'pinned';
    controls.messageDateFrom.value = '2026-12-09';
    controls.messageDateTo.value = '2026-12-09';
    context.applyDisplayMessageFilters();
    assert.deepEqual(ids(), [2]);
    controls.messageTypeFilter.value = 'all';
    controls.messageDateTo.value = '2026-12-10';
    controls.messageDateOrder.value = 'oldest';
    context.applyDisplayMessageFilters();
    assert.deepEqual(ids(), [1, 2, 3]);
    assert.equal(editedRow.querySelector('.messageText').value, 'unsaved edit');
    controls.messageTypeFilter.value = 'image';
    context.applyDisplayMessageFilters();
    assert.deepEqual(ids(), [1]);
    await context.loadDisplayMessages();
    assert.deepEqual(ids(), [1]);
    controls.messageDateFrom.value = '2026-12-10';
    context.applyDisplayMessageFilters();
    assert.deepEqual(ids(), []);
    assert.equal(controls.messageFilterCount.textContent, '0 מתוך 4 הודעות');
    context.resetDisplayMessageFilters();
    assert.deepEqual(ids(), [3, 2, 1, 4]);
});

test('does not request a missing image but keeps its removal control', async () => {
    const { context, table } = setup([
        { postid: 1, post: 'caption', img: '"missing.webp"', user: 0, imageAvailable: false }
    ]);
    await context.loadDisplayMessages();
    assert.equal(table.children[0].querySelector('.messageImage img').src, undefined);
    assert.equal(table.children[0].querySelector('.messageImageError').hidden, false);
    assert.ok(table.children[0].querySelector('.messageRemoveImageBtn'));
});

test('clicking a preview opens its full-size image and clicking again closes it', async () => {
    const { context, table, dialog, dialogImage } = setup([
        { postid: 1, post: '', img: '"upload.webp"', user: 0 },
        { postid: 2, post: '', img: '"../photobot/generated.png"', user: 76 }
    ]);
    await context.loadDisplayMessages();
    const row = id => table.children.find(item => Number(item.dataset.postid) === id);
    row(1).querySelector('.messageImagePreview').click();
    assert.equal(dialog.open, true);
    assert.equal(dialogImage.src, '/posts/upload.webp');
    dialog.onclick();
    assert.equal(dialog.open, false);
    row(2).querySelector('.messageImagePreview').click();
    assert.equal(dialog.open, true);
    assert.equal(dialogImage.src, '/photobot/generated.png');
    dialog.onclick();
    assert.equal(dialog.open, false);
});

test('image-only posts can be saved and image removal requires confirmation', async () => {
    const { context, table, requests } = setup([{ postid: 7, post: '', img: '"upload.webp"', user: 0 }]);
    await context.loadDisplayMessages();
    await context.saveDisplayMessageRow(table.children[0]);
    const saved = JSON.parse(requests.find(request => request.url.endsWith('/post')).options.body);
    assert.equal(saved.postid, 7);
    assert.equal('post' in saved, false);
    context.window.uiConfirm = () => false;
    await context.removeDisplayMessageImage(table.children[0]);
    assert.equal(requests.some(request => request.url.endsWith('/remove-image')), false);
    context.window.uiConfirm = () => true;
    await context.removeDisplayMessageImage(table.children[0]);
    const removed = requests.find(request => request.url.endsWith('/remove-image'));
    assert.deepEqual(JSON.parse(removed.options.body), { postid: 7 });
});

test('save all includes hidden edited rows but skips unchanged messages', async () => {
    const { context, table, controls, requests, log } = setup([
        { postid: 1, post: 'one', pin: 0 },
        { postid: 2, post: 'two', pin: 0 },
        { postid: 3, post: 'three', pin: 0 }
    ]);
    await context.loadDisplayMessages();
    const row = id => table.children.find(item => Number(item.dataset.postid) === id);
    row(1).querySelector('[data-field="pin"]').checked = true;
    row(1).querySelector('[data-field="display_enabled"]').checked = true;
    row(2).querySelector('.messageText').value = 'updated';
    controls.messageTypeFilter.value = 'pinned';
    context.applyDisplayMessageFilters();
    assert.equal(row(1).hidden, true);
    await context.saveAllDisplayMessages();
    const saved = requests.filter(request => request.url.endsWith('/post')).map(request => JSON.parse(request.options.body));
    assert.deepEqual(saved.map(item => item.postid).sort(), [1, 2]);
    assert.equal(saved.find(item => item.postid === 1).pin, 1);
    assert.equal(saved.find(item => item.postid === 2).post, 'updated');
    assert.equal(log.textContent, 'נשמרו 2 הודעות');
    assert.equal(controls.forumMessagesSection.inert, false);
});

test('failed bulk saves retain edits and retry only failed messages', async () => {
    const { context, table, requests, log, controls } = setup([
        { postid: 1, post: 'one' },
        { postid: 2, post: 'two' }
    ]);
    await context.loadDisplayMessages();
    table.children.forEach(row => { row.querySelector('[data-field="pin"]').checked = true; });
    let fail = true;
    context.fetch = async (url, options) => {
        requests.push({ url, options });
        const id = options && JSON.parse(options.body).postid;
        if (id === 1 && fail) return { ok: false, status: 500 };
        return { ok: true, json: async () => url.endsWith('/posts') ? [] : { ok: true } };
    };
    await context.saveAllDisplayMessages();
    assert.match(log.textContent, /1/);
    assert.equal(table.children.length, 2);
    assert.equal(context.canRefreshDisplayMessages(), false);
    assert.equal(controls.forumMessagesSection.inert, false);
    fail = false;
    await context.saveAllDisplayMessages();
    const savedIds = requests.filter(request => request.url.endsWith('/post'))
        .map(request => JSON.parse(request.options.body).postid);
    assert.deepEqual(savedIds, [2, 1, 1]);
});

test('validation and automatic refresh preserve pending edits', async () => {
    const { context, table, requests, log } = setup([
        { postid: 1, post: 'one' },
        { postid: 2, post: 'two' }
    ]);
    await context.loadDisplayMessages();
    table.children[0].querySelector('[data-field="pin"]').checked = true;
    table.children[1].querySelector('.messageText').value = '';
    await context.saveAllDisplayMessages();
    assert.match(log.textContent, /#1/);
    assert.equal(requests.filter(request => request.url.endsWith('/post')).length, 0);
    await context.loadDisplayMessages(true);
    assert.equal(table.children[0].querySelector('[data-field="pin"]').checked, true);
    assert.equal(table.children[1].querySelector('.messageText').value, '');
    assert.equal(context.canRefreshDisplayMessages(), false);
});

test('saving one row keeps other pending edits', async () => {
    const { context, table, requests } = setup([{ postid: 1, post: 'one' }, { postid: 2, post: 'two' }]);
    await context.loadDisplayMessages();
    table.children.forEach(row => { row.querySelector('[data-field="pin"]').checked = true; });
    await context.saveDisplayMessageRow(table.children[0]);
    assert.equal(requests.filter(request => request.url.endsWith('/posts')).length, 1);
    assert.equal(table.children[1].querySelector('[data-field="pin"]').checked, true);
    assert.equal(context.canRefreshDisplayMessages(), false);
    await context.saveAllDisplayMessages();
    const ids = requests.filter(request => request.url.endsWith('/post')).map(request => JSON.parse(request.options.body).postid);
    assert.deepEqual(ids, [2, 1]);
});

test('an earlier live refresh cannot overwrite a completed bulk save', async () => {
    const { context, table } = setup([{ postid: 1, post: 'old', pin: 0 }]);
    await context.loadDisplayMessages();
    let finishRefresh;
    let first = true;
    context.fetch = async (url, options) => {
        if (url.endsWith('/posts') && first) {
            first = false;
            return new Promise(resolve => { finishRefresh = resolve; });
        }
        return { ok: true, json: async () => url.endsWith('/posts')
            ? [{ postid: 1, post: 'saved', pin: 1 }] : { ok: true } };
    };
    const refresh = context.loadDisplayMessages(true);
    table.children[0].querySelector('.messageText').value = 'saved';
    await context.saveAllDisplayMessages();
    finishRefresh({ ok: true, json: async () => [{ postid: 1, post: 'old', pin: 0 }] });
    await refresh;
    assert.equal(table.children[0].querySelector('.messageText').value, 'saved');
});

test('live post events do not refresh when message edits are pending', () => {
    let listener;
    let allowed = false;
    let refreshes = 0;
    function EventSource() { this.addEventListener = (name, handler) => { listener = handler; }; }
    const context = {
        window: { EventSource },
        EventSource,
        document: { querySelector: () => null, activeElement: null },
        canRefreshDisplayMessages: () => allowed,
        loadDisplayMessages: automatic => { assert.equal(automatic, true); refreshes++; },
        setTimeout: handler => { handler(); return 1; },
        clearTimeout() {},
        console
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/admin-live.js'), 'utf8'), context);
    listener({ data: JSON.stringify('reloadPosts') });
    assert.equal(refreshes, 0);
    allowed = true;
    listener({ data: JSON.stringify('reloadPosts') });
    assert.equal(refreshes, 1);
});

test('bulk selection respects filters, keeps hidden selections and preserves unrelated edits', async () => {
    const { context, table, controls, requests, log } = setup([
        { postid: 1, post: 'one', pin: 1 },
        { postid: 2, post: 'two', pin: 0 },
        { postid: 3, post: 'three', pin: 0 }
    ]);
    await context.loadDisplayMessages();
    const row = id => table.children.find(item => Number(item.dataset.postid) === id);
    controls.messageTypeFilter.value = 'pinned';
    context.applyDisplayMessageFilters();
    context.selectVisibleDisplayMessages(true);
    assert.equal(row(1).querySelector('.messageSelect').checked, true);
    assert.equal(context.canRefreshDisplayMessages(), false);
    controls.messageTypeFilter.value = 'all';
    context.applyDisplayMessageFilters();
    row(2).querySelector('.messageSelect').checked = true;
    row(2).querySelector('.messageSelect').change();
    assert.equal(controls.messageSelectVisible.indeterminate, true);
    row(3).querySelector('.messageText').value = 'unsaved';
    controls.messageTypeFilter.value = 'pinned';
    context.applyDisplayMessageFilters();
    assert.match(controls.messageSelectedCount.textContent, /1 מוסתרות/);
    context.window.uiConfirm = () => false;
    await context.deleteSelectedDisplayMessages();
    assert.equal(requests.some(request => request.url.endsWith('/delete-many')), false);
    context.window.uiConfirm = () => true;
    context.fetch = async (url, options) => {
        requests.push({ url, options });
        return { ok: true, json: async () => ({ ok: true, deleted: 2 }) };
    };
    await context.deleteSelectedDisplayMessages();
    assert.deepEqual(JSON.parse(requests.at(-1).options.body).postids.sort(), [1, 2]);
    assert.equal(table.children.length, 1);
    assert.equal(row(3).querySelector('.messageText').value, 'unsaved');
    assert.equal(context.canRefreshDisplayMessages(), false);
    assert.match(log.textContent, /2/);
});

test('bulk deletion failure keeps selected rows available for retry', async () => {
    const { context, table, log, controls } = setup([{ postid: 1, post: 'one' }]);
    await context.loadDisplayMessages();
    context.selectVisibleDisplayMessages(true);
    context.fetch = async () => ({ ok: false, status: 500 });
    await context.deleteSelectedDisplayMessages();
    assert.equal(table.children.length, 1);
    assert.equal(table.children[0].querySelector('.messageSelect').checked, true);
    assert.match(log.textContent, /לא ניתן למחוק/);
    assert.equal(controls.forumMessagesSection.inert, false);
});

test('refresh preserves selection and older refresh cannot undo a deletion', async () => {
    const { context, table } = setup([{ postid: 1, post: 'one' }, { postid: 2, post: 'two' }]);
    await context.loadDisplayMessages();
    table.children.find(row => Number(row.dataset.postid) === 1).querySelector('.messageSelect').checked = true;
    await context.loadDisplayMessages();
    assert.equal(table.children.find(row => Number(row.dataset.postid) === 1).querySelector('.messageSelect').checked, true);
    let finishRefresh;
    context.fetch = async (url) => {
        if (url.endsWith('/posts')) return new Promise(resolve => { finishRefresh = resolve; });
        return { ok: true, json: async () => ({ ok: true, deleted: 1 }) };
    };
    const refresh = context.loadDisplayMessages();
    await context.deleteSelectedDisplayMessages();
    finishRefresh({ ok: true, json: async () => [{ postid: 1, post: 'one' }, { postid: 2, post: 'two' }] });
    await refresh;
    assert.deepEqual(table.children.map(row => Number(row.dataset.postid)), [2]);
});
