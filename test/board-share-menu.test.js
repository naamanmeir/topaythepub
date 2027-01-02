const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function element(tag = 'div') {
    const listeners = {};
    const classes = new Set();
    return {
        tag,
        children: [],
        set className(value) { value.split(' ').forEach(name => classes.add(name)); },
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name)
        },
        append(...nodes) { this.children.push(...nodes); },
        appendChild(node) { this.children.push(node); },
        get lastElementChild() { return this.children.at(-1); },
        setAttribute() {},
        showModal() {},
        close() {},
        remove() {},
        addEventListener(type, listener) { (listeners[type] ||= []).push(listener); },
        fire(type, event = {}) { (listeners[type] || []).forEach(listener => listener(event)); }
    };
}

function find(node, className) {
    if (node.classList.contains(className)) return node;
    for (const child of node.children) {
        const match = find(child, className);
        if (match) return match;
    }
}

function forum({ image = false, system = false } = {}) {
    const timers = new Map();
    const shares = [];
    const removed = [];
    const board = element();
    board.querySelector = selector => selector === '.boardActionLabels' ? { dataset: {} } : null;
    const posts = element();
    const post = element();
    post.id = image ? 'postImg42' : 'post42';
    if (system) post.classList.add('systemPost');
    post.querySelector = () => ({ src: 'https://example.test/image.webp', textContent: 'hello' });
    const context = {
        navigator: {},
        console,
        document: { createElement: element },
        setTimeout: (callback, delay) => { timers.set(delay, callback); return delay; },
        clearTimeout: id => timers.delete(id),
        addBoardShareAction: (menu, ...args) => {
            shares.push(args);
            menu.appendChild(element('button'));
        }
    };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(require.resolve('../public/js/board-actions.js'), 'utf8'), context);
    context.setupBoardActions(board, posts, { pin() {}, remove: async id => removed.push(id) });
    const target = { closest: selector => selector === '.postDisplay' ? post : null };
    const press = () => posts.fire('pointerdown', { target, button: 0, clientX: 0, clientY: 0 });
    const hold = () => timers.get(450)?.();
    return { board, posts, press, hold, shares, removed };
}

test('long press offers sharing for an image but not a system QR', () => {
    const normal = forum({ image: true });
    normal.press();
    normal.hold();
    assert.deepEqual(normal.shares.map(args => args.slice(1, 3)), [['42', 'https://example.test/image.webp']]);
    const system = forum({ image: true, system: true });
    system.press();
    system.hold();
    assert.equal(system.shares.length, 0);
});

test('scrolling cancels the long press', () => {
    const { board, posts, press, hold } = forum();
    press();
    posts.fire('pointermove', { clientX: 0, clientY: 30 });
    hold();
    assert.equal(board.children.length, 0);
});

test('deleting needs a second tap', () => {
    const { board, press, hold, removed } = forum();
    press();
    hold();
    const button = find(board, 'is-danger');
    button.fire('click');
    assert.deepEqual(removed, []);
    button.fire('click');
    assert.deepEqual(removed, ['42']);
});
