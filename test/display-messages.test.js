const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const dbPath = require.resolve('../module/database/db');
const eventsPath = require.resolve('../routes/router_client_events');
const configPath = require.resolve('../module/tools/uiConfigStore');
const interactionsPath = require.resolve('../module/hardware/interactions');
const events = [];
const interactionEvents = [];
const posts = [];
let nextId = 1;
let config = { theme: 'default', scrollEnabled: true };

require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        dbGetManagePosts: async () => posts,
        dbGetProductsAll: async () => [
            { itemid: 1, itemname: 'Missing', itemimgpath: 'img/items/missing.png' },
            { itemid: 2, itemname: 'Present', itemimgpath: 'img/items/1.png' }
        ],
        dbGetDisplayPosts: async () => posts.filter(post =>
            post.pin === 1 && post.display_enabled === 1 &&
            (!post.display_expires_at || post.display_expires_at > Date.now())
        ).sort((a, b) => a.display_order - b.display_order || a.postid - b.postid),
        dbInsertManagePost: async (post, duration, order, priority, temporary) => {
            posts.push({
                postid: nextId++, post, pin: 1, display_enabled: 1,
                display_duration_min: duration, display_order: order, display_priority: priority,
                display_is_temporary: temporary,
                display_expires_at: temporary ? Date.now() + duration * 60000 : null
            });
        },
        dbUpdatePinnedPostText: async (id, previousText, text) => {
            const post = posts.find(item => item.postid === id && item.pin === 1 && item.post === previousText);
            if (!post) return { affectedRows: 0 };
            post.post = text;
            return { affectedRows: 1 };
        },
        dbUpdateDisplayPost: async (id, enabled, temporary, duration, order, priority, pin, text) => {
            const post = posts.find(item => item.postid === id);
            if (!post) return { affectedRows: 0 };
            Object.assign(post, {
                display_enabled: enabled, display_is_temporary: temporary,
                display_duration_min: duration, display_order: order, display_priority: priority,
                display_expires_at: enabled && temporary ? Date.now() + duration * 60000 : null
            });
            if (pin !== null) post.pin = pin;
            if (text !== undefined) post.post = text;
            return { affectedRows: 1 };
        },
        dbDeletePostById: async id => {
            const index = posts.findIndex(item => item.postid === id);
            if (index < 0) return { affectedRows: 0 };
            posts.splice(index, 1);
            return { affectedRows: 1 };
        },
        dbDeletePostsByIds: async ids => {
            let affectedRows = 0;
            for (let index = posts.length - 1; index >= 0; index--) {
                if (ids.includes(posts[index].postid)) {
                    posts.splice(index, 1);
                    affectedRows++;
                }
            }
            return { affectedRows };
        },
        dbRemovePostImage: async id => {
            const post = posts.find(item => item.postid === id && item.img && item.img !== '0');
            if (!post) return { affectedRows: 0 };
            post.img = '0';
            return { affectedRows: 1 };
        }
    }
};
require.cache[eventsPath] = {
    id: eventsPath, filename: eventsPath, loaded: true,
    exports: { sendEvents: event => events.push(event) }
};
require.cache[configPath] = {
    id: configPath, filename: configPath, loaded: true,
    exports: { getConfig: () => config, setConfig: next => { config = next; return config; } }
};
require.cache[interactionsPath] = { id: interactionsPath, filename: interactionsPath, loaded: true,
    exports: { triggerEvent: async (type, event) => { interactionEvents.push({ type, event }); } } };

const app = express();
app.use(express.json());
app.use('/manage', require('../routes/router_manage'));
app.use('/client', require('../routes/router_client'));
app.use('/app', require('../routes/router_app'));
let server;
let base;

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

async function post(path, body) {
    return fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
}
async function displayed() {
    return (await post('/client/getDisplayInfo', { id: 1 })).json();
}

test('create, order, edit, hide, unpin, expire and delete messages', async () => {
    assert.equal((await post('/manage/message-board/custom', {
        text: 'First', display_order: 2, display_priority: 1
    })).status, 200);
    assert.deepEqual(interactionEvents.at(-1), { type: 'manager_board', event: { text: 'First' } });
    assert.equal((await post('/manage/message-board/custom', {
        text: 'Second', display_order: 1, display_priority: 2,
        display_is_temporary: true, display_duration_min: 1
    })).status, 200);
    assert.deepEqual((await displayed()).map(item => item.post), ['Second', 'First']);
    const saved = {
        postid: 1, post: 'Edited <message>', pin: 1,
        display_enabled: true, display_is_temporary: false,
        display_order: 0, display_priority: 1, display_duration_min: 5
    };
    assert.equal((await post('/manage/message-board/post', saved)).status, 200);
    assert.deepEqual((await displayed()).map(item => item.post), ['Edited <message>', 'Second']);
    await post('/manage/message-board/post', { ...saved, display_enabled: false });
    assert.deepEqual((await displayed()).map(item => item.post), ['Second']);
    await post('/manage/message-board/post', { ...saved, pin: 0 });
    assert.deepEqual((await displayed()).map(item => item.post), ['Second']);
    posts[1].display_expires_at = Date.now() - 1;
    assert.deepEqual(await displayed(), []);
    assert.equal((await (await fetch(base + '/manage/message-board/posts')).json()).length, 2);
    assert.equal((await post('/manage/message-board/delete', { postid: 1 })).status, 200);
    assert.equal(posts.length, 1);
    assert(events.filter(event => event === 'reloadPosts').length >= 5);
});

test('reject invalid messages and report missing rows', async () => {
    const before = interactionEvents.length;
    assert.equal((await post('/manage/message-board/custom', { text: '   ' })).status, 400);
    assert.equal((await post('/manage/message-board/custom', { text: 'x'.repeat(401) })).status, 400);
    assert.equal(interactionEvents.length, before);
    assert.equal((await post('/manage/message-board/post', { postid: 2, post: '' })).status, 400);
    assert.equal((await post('/manage/message-board/delete', { postid: 999 })).status, 404);
    assert.equal((await post('/client/getDisplayInfo', {})).status, 400);
});

test('pinned text updates preserve timing and reject unpinned or changed posts', async () => {
    const item = { postid: nextId++, post: 'original', pin: 1, display_enabled: 1,
        display_is_temporary: 1, display_expires_at: 12345, display_order: 4, display_priority: 2 };
    posts.push(item);
    const update = (previousText, text) => post('/manage/message-board/pinned-text', {
        postid: item.postid, previousText, text
    });
    assert.equal((await update('original', ' revised ')).status, 200);
    assert.equal(item.post, 'revised');
    assert.equal(item.display_expires_at, 12345);
    assert.equal(item.display_order, 4);
    assert.equal(item.display_priority, 2);
    assert.equal((await update('original', 'stale')).status, 409);
    item.pin = 0;
    assert.equal((await update('revised', 'not pinned')).status, 409);
    assert.equal((await update('revised', ' ')).status, 400);
    assert.equal(item.post, 'revised');
    posts.splice(posts.indexOf(item), 1);
});

test('automatic board messages are persisted without generating manager triggers', async () => {
    const before = interactionEvents.length;
    await require('../module/tools/interactionMessages').createMessageSender(null)(
        { destination: 'board', text: 'Automatic board message' });
    assert.equal(posts.at(-1).post, 'Automatic board message');
    assert.equal(interactionEvents.length, before);
});

test('bulk deletion validates all ids, deletes existing posts and notifies once', async () => {
    posts.push({ postid: 101 }, { postid: 102 }, { postid: 103 });
    const before = events.length;
    for (const postids of [[], [101, 0], [101, '102'], [101, 101], [1.5], Array(10001).fill(1)]) {
        assert.equal((await post('/manage/message-board/delete-many', { postids })).status, 400);
    }
    assert.equal(posts.some(item => item.postid === 101), true);
    assert.equal(events.length, before);
    const response = await post('/manage/message-board/delete-many', { postids: [101, 102, 99999] });
    assert.deepEqual(await response.json(), { ok: true, deleted: 2 });
    assert.equal(posts.some(item => item.postid === 103), true);
    assert.deepEqual(events.slice(before), ['reloadPosts']);
    const missing = await post('/manage/message-board/delete-many', { postids: [99999] });
    assert.deepEqual(await missing.json(), { ok: true, deleted: 0 });
    assert.deepEqual(events.slice(before), ['reloadPosts']);
});

test('display settings merge with unrelated appearance settings', async () => {
    const response = await post('/manage/ui-config', { scrollDelayMs: 25, scrollOrderMode: 'order' });
    assert.equal(response.status, 200);
    assert.equal(config.theme, 'default');
    assert.equal(config.scrollDelayMs, 25);
    assert.equal(events.at(-1), 'uiConfig');
    assert.equal((await post('/manage/ui-config', { qrLoginTitleHe: 'bypass' })).status, 400);
});

test('theme edits are validated, saved per preset, reset independently and broadcast', async () => {
    const themes = require('../public/js/theme-presets');
    const first = { ...themes.defaults('forest-mist'), text: '#123456', fontScale: 1.25,
        layout: { ...themes.layoutDefaults(), searchHeight: 80, itemLayout: 'full', scrollTextSize: 24 } };
    const second = { ...themes.defaults('candy'), radius: 32 };
    const before = events.length;
    for (const edit of [
        { theme: '../unsafe', values: first },
        { theme: 'forest-mist', values: { ...first, text: 'red' } },
        { theme: 'forest-mist', values: { ...first, fontScale: 2 } },
        { theme: 'forest-mist', values: { ...first, gap: 3 } },
        { theme: 'forest-mist', values: { ...first, font: 'url(invalid)' } }
    ]) {
        assert.equal((await post('/manage/ui-config', { themeEdit: edit })).status, 400);
    }
    assert.equal((await post('/manage/ui-config', { themeOverrides: {} })).status, 400);
    for (const loader of [null, { style: 'cube' }, { size: 500 }, { image: '../app.js' }, { color: 'red' }, { extra: 1 }]) {
        assert.equal((await post('/manage/ui-config', { loader })).status, 400, JSON.stringify(loader));
    }
    assert.equal(events.length, before);
    assert.equal((await post('/manage/ui-config', { theme: 'forest-mist', themeEdit: { theme: 'forest-mist', values: first } })).status, 200);
    assert.equal((await post('/manage/ui-config', { theme: 'candy', themeEdit: { theme: 'candy', values: second } })).status, 200);
    assert.deepEqual(config.themeOverrides, { 'forest-mist': first, candy: second });
    const appearance = await (await fetch(base + '/app/ui-config')).json();
    assert.deepEqual(appearance.themeOverrides['forest-mist'], first);
    assert.equal((await post('/manage/ui-config', { themeEdit: { theme: 'candy', values: null } })).status, 200);
    assert.deepEqual(config.themeOverrides, { 'forest-mist': first });
    assert.deepEqual(events.slice(before), ['uiConfig', 'uiConfig', 'uiConfig']);
    assert.equal((await post('/manage/ui-config', { loader: { style: 'dots', size: 80, color: '#112233' } })).status, 200);
    assert.deepEqual(config.loader, { style: 'dots', size: 80, color: '#112233' });
});

test('shop messages use configured text and keep language defaults when blank', async () => {
    config.shopText = { placeholderHe: 'בחרו שם', placeholderFocusHe: '', emptyOrderHe: 'בחרו פריטים' };
    const messages = await (await fetch(base + '/app/messages')).json();
    assert.equal(messages.client[0].inputPlaceholder, 'בחרו שם');
    assert.equal(messages.client[0].inputPlaceholderFocus, require('../ui/he.json').client[0].inputPlaceholderFocus);
    assert.equal(messages.error[0].orderNoOrderData, 'בחרו פריטים');
    assert.equal(require('../ui/he.json').error[0].orderNoOrderData, 'נא לבחור מוצרים');
    assert.equal((await post('/manage/ui-config', { shopText: {} })).status, 400);
});

test('removing an image preserves its message and notifies the boards', async () => {
    posts.push({ postid: 42, post: 'caption', img: '"photo.webp"', user: 0 });
    const listed = await (await fetch(base + '/manage/message-board/posts')).json();
    assert.equal(listed.find(item => item.postid === 42).img, '"photo.webp"');
    assert.equal(listed.find(item => item.postid === 42).imageAvailable, false);
    const eventCount = events.length;
    assert.equal((await post('/manage/message-board/remove-image', { postid: 42 })).status, 200);
    assert.equal(posts.find(item => item.postid === 42).post, 'caption');
    assert.equal(posts.find(item => item.postid === 42).img, '0');
    assert.deepEqual(events.slice(eventCount), ['reloadPosts']);
    assert.equal((await post('/manage/message-board/remove-image', { postid: 42 })).status, 404);
    assert.equal((await post('/manage/message-board/remove-image', { postid: 0 })).status, 400);
});

test('shop background configuration excludes missing local images without changing saved settings', async () => {
    config = {
        backgroundImage: 'img/missing.png',
        backgroundRandomPool: ['img/items/1.png', 'img/missing.png']
    };
    const response = await (await fetch(base + '/app/ui-config')).json();
    assert.equal(response.backgroundImage, '');
    assert.deepEqual(response.backgroundRandomPool, ['img/items/1.png']);
    assert.equal(config.backgroundImage, 'img/missing.png');
    assert.equal(config.backgroundRandomPool.length, 2);
});

test('management product listing marks missing images without changing their saved paths', async () => {
    const products = await (await fetch(base + '/manage/getProducts/')).json();
    assert.equal(products[0].itemimgpath, 'img/items/missing.png');
    assert.equal(products[0].imageAvailable, false);
    assert.equal(products[1].imageAvailable, true);
});
