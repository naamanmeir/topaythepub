const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(initialPosts) {
    let posts = initialPosts;
    const requests = [];
    function element() {
        return {
            children: [], dataset: {}, value: '', textContent: '', listeners: {},
            classList: { contains: () => false },
            setAttribute() {},
            append(...items) { this.children.push(...items); },
            replaceChildren() { this.children = []; },
            addEventListener(name, callback) { this.listeners[name] = callback; },
            querySelectorAll(selector) {
                return selector === 'textarea' ? this.children.flatMap(row => row.children.filter(child => child.rows)) : [];
            }
        };
    }
    const elements = Object.fromEntries(['tickerSection', 'tickerMessagesTable', 'tickerMessagesStatus',
        'tickerNewText', 'tickerAdd', 'tickerRefresh'].map(id => [id, element()]));
    const context = {
        document: { getElementById: id => elements[id], createElement: element },
        window: {}, MutationObserver: class { observe() {} },
        console: { error() {} },
        fetch: async (url, options) => {
            requests.push({ url, options });
            return { ok: true, json: async () => url.endsWith('/posts') ? posts : { ok: true } };
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-ticker.js'), 'utf8'), context);
    return { context, elements, requests, setPosts(value) { posts = value; } };
}

test('ticker lists only pinned posts and saves text without changing settings', async () => {
    const { context, elements, requests } = setup([
        { postid: 1, pin: 1, post: 'sticky' },
        { postid: 2, pin: 0, post: 'ordinary' },
        { postid: 3, pin: 1, post: 'disabled', display_enabled: 0 }
    ]);
    await context.window.refreshTickerMessages();
    const rows = elements.tickerMessagesTable.children;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].children[0].value, 'sticky');
    assert.equal(rows[1].children[0].value, 'disabled');
    rows[0].children[0].value = 'changed';
    await rows[0].children[1].listeners.click();
    const saved = requests.find(request => request.url.endsWith('/pinned-text'));
    assert.deepEqual(JSON.parse(saved.options.body), { postid: 1, previousText: 'sticky', text: 'changed' });
});

test('refresh and adding a message preserve unsaved edits', async () => {
    const { context, elements, requests, setPosts } = setup([{ postid: 1, pin: 1, post: 'sticky' }]);
    await context.window.refreshTickerMessages();
    const row = elements.tickerMessagesTable.children[0];
    row.children[0].value = 'draft';
    setPosts([{ postid: 1, pin: 1, post: 'server' }]);
    assert.equal(await context.window.refreshTickerMessages(true), false);
    elements.tickerNewText.value = 'new message';
    await elements.tickerAdd.listeners.click();
    assert.equal(row.children[0].value, 'draft');
    assert.match(elements.tickerMessagesStatus.textContent, /שמרו או בטלו/);
    const added = requests.find(request => request.url.endsWith('/custom'));
    assert.equal(JSON.parse(added.options.body).text, 'new message');
    row.children[2].listeners.click();
    await context.window.refreshTickerMessages();
    assert.equal(elements.tickerMessagesTable.children[0].children[0].value, 'server');
});

test('ticker edits do not overwrite unsaved forum changes', async () => {
    const { context, elements, requests } = setup([{ postid: 1, pin: 1, post: 'sticky' }]);
    await context.window.refreshTickerMessages();
    context.hasUnsavedDisplayMessages = () => true;
    const row = elements.tickerMessagesTable.children[0];
    row.children[0].value = 'draft';
    await row.children[1].listeners.click();
    assert.equal(requests.some(request => request.url.endsWith('/pinned-text')), false);
    assert.match(elements.tickerMessagesStatus.textContent, /הפורום/);
    assert.equal(row.children[0].value, 'draft');
});

test('a concurrent change reports a conflict and preserves the draft', async () => {
    const { context, elements } = setup([{ postid: 1, pin: 1, post: 'sticky' }]);
    await context.window.refreshTickerMessages();
    context.fetch = async () => ({ ok: false, status: 409 });
    const row = elements.tickerMessagesTable.children[0];
    row.children[0].value = 'draft';
    await row.children[1].listeners.click();
    assert.equal(row.children[0].value, 'draft');
    assert.match(elements.tickerMessagesStatus.textContent, /השתנתה/);
});
