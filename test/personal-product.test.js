const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const component = require('../public/js/product-card');
const labels = { add: 'Add', remove: 'Remove', currency: '₪' };

function environment() {
    const writes = { text: 0, attributes: 0, classes: 0, moves: 0, removed: 0, created: 0 };
    const listeners = {};
    const document = { body: { dataset: { cardsSteps: 'on', cardsRemove: 'on', cardsTap: 'none' } },
        addEventListener: (name, callback) => { listeners[name] = callback; }, getElementById() { return null; } };
    class Element {
        constructor(tag, className = '') {
            this.tag = tag;
            this.className = className;
            this.children = [];
            this.attributes = {};
            this.handlers = {};
            this.ownerDocument = document;
            this.disabled = false;
            this.content = '';
            const classes = new Set(className.split(' ').filter(Boolean));
            this.classList = { contains: name => classes.has(name), toggle(name, value) {
                writes.classes++;
                if (value) classes.add(name); else classes.delete(name);
            } };
        }
        get textContent() { return this.content; }
        set textContent(value) { writes.text++; this.content = value; }
        get firstElementChild() { return this.children[0] || null; }
        get nextElementSibling() {
            const siblings = this.parentElement?.children || [];
            return siblings[siblings.indexOf(this) + 1] || null;
        }
        getAttribute(name) { return this.attributes[name] ?? null; }
        setAttribute(name, value) { writes.attributes++; this.attributes[name] = value; }
        removeAttribute(name) { writes.attributes++; delete this.attributes[name]; }
        addEventListener(name, callback) { this.handlers[name] = callback; }
        insertBefore(child, before) {
            if (child.parentElement) child.parentElement.children.splice(child.parentElement.children.indexOf(child), 1);
            const index = before ? this.children.indexOf(before) : this.children.length;
            this.children.splice(index, 0, child);
            child.parentElement = this;
            writes.moves++;
        }
        remove() {
            this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
            this.parentElement = null;
            writes.removed++;
        }
        querySelector(selector) {
            return this.children.find(child => selector === child.tag || selector === `.${child.className}`) || null;
        }
        closest(selector) {
            const card = this.className === 'item' ? this : this.parentElement;
            if (selector === '.item' || selector === '#productsDiv > .item') return card?.className === 'item' ? card : null;
            return selector === `.${this.className}` ? this : null;
        }
    }
    function card(id) {
        const element = new Element('button', 'item');
        element.id = `item${id}`;
        element.dataset = { productId: String(id) };
        for (const child of [new Element('itemName'), new Element('itemPrice'), new Element('span', 'itemDec'),
            new Element('span', 'itemAdd'), new Element('span', 'itemCount')]) {
            element.children.push(child);
            child.parentElement = element;
        }
        return element;
    }
    document.createElement = tag => {
        if (tag !== 'template') return new Element(tag);
        return { set innerHTML(html) {
            writes.created++;
            const element = card(Number(html.match(/data-product-id="(\d+)"/)[1]));
            for (const node of [element, ...element.children]) node.ownerDocument = { body: null };
            this.content = { firstElementChild: element };
        } };
    };
    document.adoptNode = element => {
        for (const node of [element, ...element.children]) node.ownerDocument = document;
        return element;
    };
    const grid = new Element('div');
    grid.id = 'productsDiv';
    grid.scrollTop = 49;
    grid.replaceChildren = () => { throw new Error('The grid must not be replaced'); };
    const reset = () => Object.keys(writes).forEach(key => { writes[key] = 0; });
    return { grid, document, writes, reset, listeners };
}

test('kiosk product rendering uses the same escaped native-button markup as personal mode', () => {
    const product = { id: 5, name: '<Tea>', price: 0, image: null };
    const html = component.buildHtml(product, labels);
    assert.equal(require('../module/html/content/productItem').buildHtml({
        productAddLabel: labels.add, productRemoveLabel: labels.remove, orderConfirmCurrency: labels.currency
    }, [{ itemid: 5, itemname: '<Tea>', price: 0, itemimgpath: 'missing.png' }]), html);
    assert.match(html, /<button type="button"/);
    assert.match(html, /<itemName>&lt;Tea&gt;<\/itemName>/);
    assert.match(html, /<itemPrice><\/itemPrice>/);
    assert.doesNotMatch(html, /onclick=|<img/);
    assert.match(component.buildHtml({ ...product, image: '/personal/api/product-image/5', price: 7 }, labels), /₪7/);
});

test('unchanged personal rendering makes zero DOM writes and quantity changes retain cards, images, focus and scroll', () => {
    const f = environment();
    const products = [{ id: 1, name: 'Tea', price: 7, image: '/image/1' }, { id: 2, name: 'Coffee', price: 9 }];
    component.render(f.grid, products, labels);
    const first = f.grid.children[0];
    const image = first.querySelector('img');
    f.document.activeElement = first;
    f.reset();
    component.render(f.grid, products, labels);
    assert.deepEqual(f.writes, { text: 0, attributes: 0, classes: 0, moves: 0, removed: 0, created: 0 });
    component.render(f.grid, products, labels, { 1: 2 });
    assert.equal(f.writes.text, 1);
    assert.equal(f.writes.moves, 0);
    assert.equal(f.writes.created, 0);
    assert.equal(first.querySelector('.itemCount').textContent, '2');
    assert.equal(f.grid.children[0], first);
    assert.equal(first.querySelector('img'), image);
    assert.equal(f.document.activeElement, first);
    assert.equal(f.grid.scrollTop, 49);
});

test('first personal render adopts template cards before reading body settings or creating images', () => {
    const f = environment();
    f.document.body.dataset.cardsSteps = 'off';
    component.render(f.grid, [{ id: 5, name: 'Tea', price: 7, image: '/image/5' }], labels, { 5: 2 });
    const card = f.grid.firstElementChild;
    assert.equal(card.ownerDocument, f.document);
    assert.equal(card.querySelector('img').ownerDocument, f.document);
    assert.equal(card.querySelector('.itemCount').getAttribute('role'), 'button');
    assert.equal(card.querySelector('.itemCount').getAttribute('aria-label'), 'Remove: Tea (2)');
});
test('product additions, removals and ordering preserve unaffected cards; data and language updates patch in place', () => {
    const f = environment();
    component.render(f.grid, [{ id: 1, name: 'Tea', price: 7, image: '/image/1' }, { id: 2, name: 'Coffee', price: 9 }], labels);
    const first = f.grid.children[0];
    const image = first.querySelector('img');
    f.reset();
    component.render(f.grid, [{ id: 3, name: 'Water', price: 0 }, { id: 1, name: 'Green tea', price: 8, image: '/image/new' }],
        { ...labels, add: 'הוספה', remove: 'הפחתה' }, { 1: 3 }, true);
    assert.deepEqual(f.grid.children.map(card => card.id), ['item3', 'item1']);
    assert.equal(f.grid.children[1], first);
    assert.equal(f.writes.created, 1);
    assert.equal(f.writes.removed, 1);
    assert.equal(first.querySelector('img'), image);
    assert.equal(image.getAttribute('src'), '/image/new');
    assert.equal(first.querySelector('itemName').textContent, 'Green tea');
    assert.equal(first.querySelector('itemPrice').textContent, '₪8');
    assert.equal(first.getAttribute('aria-label'), 'הוספה: Green tea');
    assert.equal(first.disabled, true);
    assert.equal(first.getAttribute('aria-disabled'), 'true');
});

test('shared quantity badges follow remove/step settings and delegated activation binds only once', () => {
    const f = environment();
    f.document.body.dataset.cardsSteps = 'off';
    component.render(f.grid, [{ id: 5, name: 'Tea', price: 7 }], labels, { 5: 2 });
    const card = f.grid.firstElementChild;
    const count = card.querySelector('.itemCount');
    assert.equal(count.getAttribute('role'), 'button');
    assert.equal(count.getAttribute('aria-label'), 'Remove: Tea (2)');
    f.document.body.dataset.cardsSteps = 'on';
    component.quantity(card, 2);
    assert.equal(count.getAttribute('role'), null);
    component.quantity(card, 0);
    assert.equal(count.textContent, '');
    const calls = [];
    component.bind(f.grid, () => calls.push('old'));
    const listener = f.grid.handlers.click;
    component.bind(f.grid, id => calls.push(id));
    assert.equal(f.grid.handlers.click, listener);
    listener({ target: card });
    assert.deepEqual(calls, [5]);
    component.quantity(card, 0, true);
    listener({ target: card });
    assert.deepEqual(calls, [5]);
});

test('personal adapter retains shared minus controls, quantity limits and pending-order safeguards', () => {
    const f = environment();
    component.render(f.grid, [{ id: 5, name: 'Tea', price: 7 }], labels, { 5: 2 });
    const changes = [];
    const window = { document: f.document, productCard: component };
    const context = { window, $: () => f.grid, cart: { 5: 2 }, pending: null, busy: false,
        changeQuantity: (...args) => changes.push(args) };
    const source = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    vm.runInNewContext(source.slice(source.indexOf("window.productCard.bind($('productsDiv')"),
        source.indexOf('function changeQuantity(')), context);
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/product-cards.js'), 'utf8'), context);
    const card = f.grid.firstElementChild;
    function click(target) {
        const event = { target, stopped: false, stopPropagation() { this.stopped = true; } };
        f.listeners.click(event);
        if (!event.stopped) f.grid.handlers.click(event);
    }
    click(card.querySelector('.itemDec'));
    click(card);
    assert.deepEqual(changes, [['5', -1], [5, 1]]);
    context.cart[5] = 99;
    click(card);
    assert.equal(changes.length, 2);
    for (const state of ['pending', 'busy']) {
        context[state] = true;
        click(card);
        window.removeItem('5');
        assert.equal(changes.length, 2);
        context[state] = false;
    }
});

test('shared kiosk activation updates the cart and badges while retaining the 99-item cap and busy lock', () => {
    const f = environment();
    component.render(f.grid, [{ id: 7, name: 'Tea', price: 7 }], labels);
    const card = f.grid.firstElementChild;
    const count = card.querySelector('.itemCount');
    f.document.getElementById = id => id === 'productsDiv' ? f.grid : id === 'item7' ? card : null;
    f.document.getElementsByClassName = () => [count];
    let sounds = 0;
    const context = { document: f.document, window: { productCard: component,
        pubSound: { play() { sounds++; } } }, orderData: {}, orderBusy: false, updateClearLabel() {} };
    const source = fs.readFileSync(require.resolve('../public/js/script_content'), 'utf8');
    vm.runInNewContext(source.slice(source.indexOf('function addItem('), source.indexOf('function orderManage(')), context);
    vm.runInNewContext(source.slice(source.indexOf('function orderClear()'), source.indexOf('function orderComplete(')), context);
    const binding = source.indexOf("window.productCard.bind(document.getElementById('productsDiv')");
    vm.runInNewContext(source.slice(binding, source.indexOf('\n', binding)), context);
    for (let index = 0; index < 100; index++) f.grid.handlers.click({ target: card });
    assert.equal(context.orderData[7], 99);
    assert.equal(count.textContent, '99');
    assert.equal(sounds, 99);
    context.removeItem(7);
    assert.equal(count.textContent, '98');
    context.orderBusy = true;
    f.grid.handlers.click({ target: card });
    context.removeItem(7);
    assert.equal(context.orderData[7], 98);
    assert.equal(count.textContent, '98');
    context.orderBusy = false;
    context.orderData[7] = 1;
    context.removeItem(7);
    assert.equal(context.orderData[7], undefined);
    assert.equal(count.textContent, '');
    assert.equal(card.classList.contains('has-count'), false);
    component.quantity(card, 4);
    context.orderClear();
    context.clearCounts();
    assert.equal(Object.keys(context.orderData).length, 0);
    assert.equal(count.textContent, '');
});

test('personal shared activation still caps distinct products at 30 and permits adding after removing one', () => {
    const f = environment();
    component.render(f.grid, [{ id: 31, name: 'Tea', price: 7 }], labels);
    const cart = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [index + 1, 1]));
    const notices = [];
    let renders = 0;
    const context = { window: { productCard: component }, $: () => f.grid, cart, pending: null, busy: false,
        closeOrderReview() {}, showNotice: message => notices.push(message), t: key => key,
        renderShop() { renders++; } };
    const source = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    vm.runInNewContext(source.slice(source.indexOf("window.productCard.bind($('productsDiv')"),
        source.indexOf('function cartItems()')), context);
    f.grid.handlers.click({ target: f.grid.firstElementChild });
    assert.equal(notices.at(-1), 'maxItems');
    assert.equal(cart[31], undefined);
    assert.equal(renders, 0);
    context.window.removeItem(1);
    f.grid.handlers.click({ target: f.grid.firstElementChild });
    assert.equal(cart[31], 1);
    assert.equal(Object.keys(cart).length, 30);
    assert.equal(renders, 2);
    assert.equal(notices.at(-1), '');
});

test('personal credit launcher follows shared game settings and order locks without changing credit or cart', () => {
    const controls = {};
    const $ = id => controls[id] ||= { hidden: true, setAttribute(name, value) { this[name] = value; } };
    let cancelled = 0;
    const context = { $, client: { id: 1, name: 'Alice', balance: 12 }, cart: {}, products: [],
        pending: null, busy: false, t: key => key, money: value => `₪${value}`,
        personalConfig: { orderingEnabled: true, appearance: { nameInvite: { pick: 'fruit' }, gaming: {} } },
        window: { productCard: { render() {} }, gameRegistry: require('../public/js/game-registry'),
            badgePick: { cancel() { cancelled++; } } } };
    const source = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    vm.runInNewContext(source.slice(source.indexOf('function cartItems()'), source.indexOf('async function refreshPersonalProducts()')), context);
    context.renderShop();
    assert.equal(controls.balance.disabled, false);
    assert.equal(controls.balance.textContent, '₪12');
    assert.equal(controls.balance['aria-label'], 'balance ₪12 · pickGame');
    context.busy = true;
    context.renderShop();
    assert.equal(controls.balance.disabled, true);
    assert.equal(controls.balance['aria-label'], 'balance ₪12');
    context.busy = false;
    context.personalConfig.appearance.gaming.enabled = false;
    context.renderShop();
    assert.equal(controls.balance.disabled, true);
    context.personalConfig.appearance.gaming.enabled = true;
    context.personalConfig.appearance.nameInvite.pick = 'none';
    context.renderShop();
    assert.equal(controls.balance.disabled, true);
    assert.equal(cancelled, 3);
    assert.equal(context.client.balance, 12);
    assert.deepEqual(context.cart, {});
});
