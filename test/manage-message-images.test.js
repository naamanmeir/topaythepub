const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(posts) {
    const requests = [];
    const log = {};
    const dialogImage = {};
    const dialog = {
        open: false,
        querySelector: () => dialogImage,
        showModal() { this.open = true; },
        close() { this.open = false; }
    };
    const table = {
        children: [],
        replaceChildren() { this.children = []; },
        appendChild(row) { this.children.push(row); },
        querySelectorAll() { return this.children; }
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
            getAttribute(name) { return name === 'data-postid' ? this.dataset.postid : null; }
        };
    }
    const context = {
        document: {
            getElementById: id => id === 'displayMessagesTable' ? table : id === 'manageImageDialog' ? dialog : log,
            createElement: createRow
        },
        window: { confirm: () => true },
        console: { error() {} },
        fetch: async (url, options) => {
            requests.push({ url, options });
            return { ok: true, json: async () => url.endsWith('/posts') ? posts : { ok: true } };
        }
    };
    const script = fs.readFileSync(require.resolve('../public/js/script-manage.js'), 'utf8');
    vm.runInNewContext(script.slice(script.indexOf('let displayMessagesList = [];'), script.indexOf('async function saveScrollSelection()')), context);
    return { context, table, log, requests, dialog, dialogImage };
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
    assert.equal(table.children[0].querySelector('.messageImage img').src, '/posts/upload.webp');
    assert.equal(table.children[1].querySelector('.messageImage img').src, '/photobot/generated.png');
    assert.equal(table.children[2].querySelector('.messageImage img').src, '/qrCode/qr.png');
    assert.equal(table.children[3].querySelector('.messageImageError').hidden, false);
    assert.equal(table.children[4].querySelector('.messageRemoveImageBtn'), null);
    const image = table.children[0].querySelector('.messageImage img');
    image.error();
    assert.equal(table.children[0].querySelector('.messageImageError').hidden, false);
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
    table.children[0].querySelector('.messageImagePreview').click();
    assert.equal(dialog.open, true);
    assert.equal(dialogImage.src, '/posts/upload.webp');
    dialog.onclick();
    assert.equal(dialog.open, false);
    table.children[1].querySelector('.messageImagePreview').click();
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
    context.window.confirm = () => false;
    await context.removeDisplayMessageImage(table.children[0]);
    assert.equal(requests.some(request => request.url.endsWith('/remove-image')), false);
    context.window.confirm = () => true;
    await context.removeDisplayMessageImage(table.children[0]);
    const removed = requests.find(request => request.url.endsWith('/remove-image'));
    assert.deepEqual(JSON.parse(removed.options.body), { postid: 7 });
});
