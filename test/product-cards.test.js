const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../public/js/product-cards');
const scenes = require('../module/tools/themeScenes');
const fs = require('node:fs');
const vm = require('node:vm');
const imageZoom = require('../public/js/product-image-zoom');

function zoomPlayer(t, changes = {}) {
    const frames = new Map();
    const animations = [];
    const overlays = [];
    const observers = [];
    let time = 0;
    let frameId = 0;
    let settings = { ...cards.defaults, ...changes };
    function style() {
        const priorities = {};
        return {
            setProperty(key, value, priority = '') { this[key] = value; priorities[key] = priority; },
            getPropertyValue(key) { return this[key] || ''; },
            getPropertyPriority(key) { return priorities[key] || ''; },
            removeProperty(key) { delete this[key]; delete priorities[key]; }
        };
    }
    const card = { style: style(), attributes: {},
        setAttribute(key, value) { this.attributes[key] = value; },
        removeAttribute(key) { delete this.attributes[key]; } };
    const image = { style: style(), complete: true, naturalWidth: 240, naturalHeight: 200,
        src: 'test-image', currentSrc: 'test-image', offsetLeft: 10, offsetTop: 20, connected: true,
        matches: selector => selector === '.item img', closest: () => card,
        getBoundingClientRect: () => ({ left: 10, top: 20, width: 120, height: 100 }),
        after(overlay) { overlays.push(overlay); } };
    const css = { width: '120px', height: '100px', boxSizing: 'border-box', padding: '0px', borderRadius: '13px',
        paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px',
        borderLeftWidth: '0px', borderRightWidth: '0px', borderTopWidth: '0px', borderBottomWidth: '0px',
        objectFit: 'cover', objectPosition: '50% 50%', opacity: '1', filter: 'none',
        zIndex: 'auto', backgroundColor: 'transparent' };
    const doc = { hidden: false, body: { dataset: {} }, listeners: {},
        addEventListener(key, handler) { this.listeners[key] = handler; },
        removeEventListener(key) { delete this.listeners[key]; },
        createElement() {
            return { style: style(), attributes: {}, removed: false,
                setAttribute(key, value) { this.attributes[key] = value; },
                remove() { this.removed = true; },
                animate(keyframes, options) {
                    const animation = { keyframes, options, canceled: false, cancel() { this.canceled = true; } };
                    animations.push(animation);
                    return animation;
                } };
        }
    };
    doc.defaultView = {
        performance: { now: () => time }, console,
        getComputedStyle: element => element === image ? css :
            { transform: 'none', translate: 'none', scale: 'none', rotate: 'none' },
        requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
        cancelAnimationFrame(id) { frames.delete(id); },
        matchMedia: () => ({ matches: false }),
        MutationObserver: class {
            constructor(callback) { this.callback = callback; observers.push(this); }
            observe() {}
            disconnect() {}
        }
    };
    const host = { ownerDocument: doc, listeners: {}, contains: element => element === image && image.connected,
        addEventListener(key, handler) { this.listeners[key] = handler; },
        removeEventListener(key) { delete this.listeners[key]; } };
    const controller = imageZoom.attach(host, () => settings);
    t.after(() => controller.destroy());
    const touch = (id, x, target = image) => ({ identifier: id, clientX: x, clientY: 70, target });
    const send = (type, touches, cancelable = true) => {
        const event = { type, touches, cancelable, prevented: false, preventDefault() { this.prevented = true; } };
        (host.listeners[type] || doc.listeners[type])(event);
        return event;
    };
    return { card, image, css, doc, host, controller, touch, send, overlays, animations, frames, observers,
        setSettings(value) { settings = { ...settings, ...value }; },
        setTime(value) { time = value; },
        draw(value = 34) {
            const pending = Array.from(frames.values());
            frames.clear();
            pending.forEach(callback => callback(value));
        } };
}

function scrollbarEditor() {
    const elements = new Map();
    const requests = [];
    const links = [];
    let failLoad = false;
    const settings = { ...cards.defaults, look: 'wood', gap: 22, scrollbar: 'rope', scrollSize: 24, scrollShow: 'scroll' };
    function node() {
        return { dataset: {}, style: { setProperty(key, value) { this[key] = value; } }, children: [], listeners: {},
            addEventListener(type, run) { this.listeners[type] = run; },
            append(...children) { this.children.push(...children); children.forEach(child => { child.parentElement = this; }); },
            replaceChildren(...children) { this.children = []; this.append(...children); } };
    }
    for (const id of ['productCardsPanel', 'productScrollbarPanel', 'productCardsPreview', 'productScrollbarPreview',
        'productCardsLog', 'productScrollbarLog', 'productCardsBuiltIn', 'productCardsOwn', 'productCardsName',
        'productCardsSave', 'productCardsSaveTheme', 'productCardsSaveAs', 'productScrollbarSave', 'productScrollbarSaveTheme']) {
        elements.set(id, node());
    }
    const fields = Object.keys(cards.defaults).map(key => {
        const field = node();
        field.dataset.card = key;
        field.tagName = cards.choices[key] ? 'SELECT' : 'INPUT';
        field.type = cards.ranges[key] ? 'range' : typeof cards.defaults[key] === 'boolean' ? 'checkbox' : 'text';
        field.nextElementSibling = {};
        return field;
    });
    const scrollKeys = Object.keys(cards.defaults).filter(key => key.startsWith('scroll'));
    elements.get('productCardsPanel').querySelectorAll = selector => selector === '[data-card]'
        ? fields.filter(field => !scrollKeys.includes(field.dataset.card)) : [];
    elements.get('productScrollbarPanel').querySelectorAll = () => fields.filter(field => scrollKeys.includes(field.dataset.card));
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-product-cards'), 'utf8'), {
        document: { getElementById: id => elements.get(id), createElement: node },
        window: { productCards: cards, themeGallery: { link: async (config, part) => { links.push([config, part]); return 'main'; } } },
        Option: class { constructor(text, value) { this.textContent = text; this.value = value; } },
        console: { error() {} },
        fetch: async (url, options) => {
            if (options.method === 'POST') {
                const body = JSON.parse(options.body);
                requests.push(body);
                return { ok: true, json: async () => ({ productCards: body.productCards }) };
            }
            return failLoad ? { ok: false, status: 503 } : { ok: true, json: async () => ({ productCards: settings }) };
        }
    });
    return { elements, fields, requests, links, fail() { failLoad = true; },
        settled: () => new Promise(resolve => setImmediate(resolve)) };
}

test('product card settings and saved looks are validated', () => {
    for (const { settings } of Object.values(cards.presets)) assert.ok(cards.valid(settings));
    assert.ok(cards.valid({}));
    for (const bad of [null, [], { look: 'url(x)' }, { gap: 100 }, { radius: '3' }, { remove: 'yes' },
        { addText: 'x'.repeat(21) }, { other: 1 }]) assert.equal(cards.valid(bad), false);
    assert.ok(cards.validPresets({ 'שלי': { look: 'wood' } }));
    assert.equal(cards.validPresets({ ' ': {} }), false);
    assert.equal(cards.validPresets({ mine: { look: 'nope' } }), false);
    assert.equal(cards.validPresets(JSON.parse('{"__proto__": {}}')), false);
    assert.ok(cards.valid({ imagePinchZoom: false, imagePinchMax: 4, imagePinchThreshold: 16, imagePinchResetMs: 200 }));
    for (const bad of [{ imagePinchZoom: 'yes' }, { imagePinchMax: 6 },
        { imagePinchThreshold: 0 }, { imagePinchResetMs: -1 }]) assert.equal(cards.valid(bad), false);
});

test('only an intentional outward pinch on one loaded image starts zoom, not a swipe or mixed targets', t => {
    const player = zoomPlayer(t);
    const { touch, send } = player;
    assert.equal(send('touchstart', [touch(1, 40)]).prevented, false);
    assert.equal(send('touchmove', [touch(1, 10)]).prevented, false);
    assert.equal(send('touchstart', [touch(1, 40), touch(2, 80)]).prevented, false);
    assert.equal(player.overlays.length, 0);
    send('touchend', []);
    send('touchstart', [touch(1, 40)]);
    player.host.scrollTop = 10;
    assert.equal(send('touchstart', [touch(1, 40), touch(2, 80)]).prevented, false);
    send('touchend', []);
    assert.equal(send('touchstart', [touch(1, 40), touch(2, 80)], false).prevented, false);
    assert.equal(send('touchstart', [touch(1, 40), touch(2, 80, {})]).prevented, false);
    assert.equal(send('touchstart', [touch(1, 40), touch(2, 80)]).prevented, true);
    send('touchmove', [touch(1, 38), touch(2, 82)]);
    assert.equal(player.overlays.length, 0);
    send('touchmove', [touch(1, 45), touch(2, 75)]);
    assert.equal(player.overlays.length, 0);
    send('touchmove', [touch(1, 20), touch(2, 100)]);
    player.draw();
    assert.equal(player.overlays[0].style.backgroundSize, '240px 200px, 100% 100%');
    assert.equal(player.overlays[0].style.backgroundPosition, '-50px -50px, 0 0');
    assert.equal(player.image.style.opacity, '0');
    assert.equal(player.overlays[0].style.width, '120px');
    assert.equal(player.overlays[0].style.height, '100px');
    send('touchmove', [touch(1, -20), touch(2, 140)]);
    player.draw(68);
    assert.equal(player.overlays[0].style.backgroundSize, '360px 300px, 100% 100%');
    assert.equal(player.card.attributes['data-image-pinching'], 'on');
});

test('release smoothly restores the image and suppresses touch clicks without blocking keyboard or other cards', t => {
    const player = zoomPlayer(t);
    const { touch, send } = player;
    player.card.style.setProperty('transform', 'translateX(2px)', 'important');
    player.image.style.setProperty('opacity', '.8');
    send('touchstart', [touch(1, 40), touch(2, 80)]);
    send('touchmove', [touch(1, 20), touch(2, 100)]);
    player.draw();
    send('touchend', [touch(1, 20)]);
    assert.equal(player.animations[0].options.duration, 180);
    assert.equal(player.controller.blocksClick({ detail: 1, target: player.image }), true);
    assert.equal(player.controller.blocksClick({ detail: 0, target: player.image }), false);
    assert.equal(player.controller.blocksClick({ detail: 1, target: { closest: () => ({}) } }), false);
    assert.equal(send('touchmove', [touch(1, 25)]).prevented, true);
    player.animations[0].onfinish();
    assert.equal(player.image.style.opacity, '.8');
    assert.equal(player.overlays[0].removed, true);
    send('touchend', []);
    assert.equal(player.card.style.getPropertyValue('transform'), 'translateX(2px)');
    assert.equal(player.card.style.getPropertyPriority('transform'), 'important');
    assert.equal(player.card.attributes['data-image-pinching'], undefined);
    player.setTime(501);
    assert.equal(player.controller.blocksClick({ detail: 1, target: player.image }), false);
});

test('zoom respects disabling, cancellation, removal, power-saving frame limits and instant return', t => {
    const player = zoomPlayer(t, { imagePinchZoom: false });
    const { touch, send } = player;
    assert.equal(send('touchstart', [touch(1, 40), touch(2, 80)]).prevented, false);
    player.setSettings({ imagePinchZoom: true });
    player.doc.defaultView.powerSaver = { level: 'saver', limits: () => ({ fps: 24 }) };
    send('touchstart', [touch(1, 40), touch(2, 80)]);
    send('touchmove', [touch(1, 20), touch(2, 100)]);
    player.draw(0);
    send('touchmove', [touch(1, 10), touch(2, 110)]);
    player.draw(16);
    assert.equal(player.overlays[0].style.backgroundSize, '240px 200px, 100% 100%');
    player.draw(50);
    assert.equal(player.overlays[0].style.backgroundSize, '300px 250px, 100% 100%');
    send('touchend', []);
    assert.equal(player.animations.length, 0);
    assert.equal(player.image.style.opacity, undefined);
    send('touchstart', [touch(1, 40), touch(2, 80)]);
    send('touchmove', [touch(1, 20), touch(2, 100)]);
    assert.equal(player.frames.size, 1);
    send('touchcancel', []);
    assert.equal(player.frames.size, 0);
    assert.equal(player.overlays[1].removed, true);
    send('touchstart', [touch(1, 40), touch(2, 80)]);
    send('touchmove', [touch(1, 20), touch(2, 100)]);
    player.image.connected = false;
    player.observers[0].callback();
    assert.equal(player.frames.size, 0);
    assert.equal(player.overlays[2].removed, true);
});

test('with the buttons on, minus takes one back and never adds; the rest of the card adds', () => {
    const tap = (part, amount, steps = true) => {
        const card = { querySelector: () => ({ textContent: amount }) };
        return cards.tapped({ closest: selector => selector === '.item' ? card : selector === part ? {} : null }, steps, true);
    };
    assert.deepEqual(tap('.itemDec', '2'), { remove: true, keep: false });
    assert.deepEqual(tap('.itemDec', ''), { remove: false, keep: true });
    assert.deepEqual(tap('.itemCount', '2'), { remove: false, keep: false });
    assert.deepEqual(tap('.itemAdd', '2'), { remove: false, keep: false });
    assert.deepEqual(tap('itemName', '2'), { remove: false, keep: false });
    assert.deepEqual(tap('.itemCount', '2', false), { remove: true, keep: false });
});

test('the scrollbar thumb follows the list and a drag moves the list back', () => {
    const { measure } = require('../public/js/product-scroll');
    assert.equal(measure({ view: 400, total: 400, top: 0 }, 400, 56), null);
    const at = measure({ view: 400, total: 1600, top: 600 }, 400, 56);
    assert.equal(at.size, 100);
    assert.equal(at.offset, 150);
    assert.equal(at.scrollFor(150), 600);
    assert.equal(at.scrollFor(999), 1200);
    // A very long list keeps a thumb that a finger can hold.
    assert.equal(measure({ view: 400, total: 40000, top: 0 }, 400, 56).size, 56);
});

test('settings become attributes and variables, and can travel with a theme', () => {
    const vars = {};
    const body = { dataset: {}, style: { setProperty: (name, value) => { vars[name] = value; } } };
    cards.apply(body, { look: 'wood', remove: false, gap: 20, columns: '1' });
    assert.equal(body.dataset.cardsLook, 'wood');
    assert.equal(body.dataset.cardsRemove, 'off');
    assert.equal(body.dataset.cardsColumns, '1');
    assert.equal(vars['--card-gap'], '20px');
    const linked = scenes.link({ productCards: { look: 'neon' } }, 'ocean', ['cards']);
    assert.deepEqual(scenes.patch(linked.ocean), { productCards: { look: 'neon' } });
});

test('card overrides validate, apply independent settings and reset back to automatic defaults', () => {
    const settings = { cardPadding: 0, contentGap: 12, cardMinHeight: 280, align: 'end',
        imageWidth: 85, imageHeight: 140, imagePadding: 4, imageRadius: 8, imageFit: 'contain',
        imagePosition: 'top', imagePlacement: 'bottom', nameSize: 24, priceSize: 18, pricePosition: 'above',
        textColors: true, nameColor: '#123456', addSize: 48, addPosition: 'bottom-left',
        badgePosition: 'top-right', badgeColors: true, badgeColor: '#654321' };
    assert.ok(cards.valid(settings));
    for (const bad of [{ cardPadding: -2 }, { imageWidth: 101 }, { imageFit: 'stretch' },
        { imagePosition: 'url(x)' }, { pricePosition: 'floating' }, { nameColor: 'red' },
        { addSize: Infinity }, { badgeFontSize: NaN }, { badgeColors: 'yes' }]) assert.equal(cards.valid(bad), false);
    const target = { dataset: {}, style: { setProperty(key, value) { this[key] = value; } } };
    cards.apply(target, settings);
    assert.equal(target.dataset.cardsImageFit, 'contain');
    assert.equal(target.dataset.cardsCardPadding, 'on');
    assert.equal(target.dataset.cardsPricePosition, 'above');
    assert.equal(target.style['--card-card-padding'], '0px');
    assert.equal(target.style['--card-image-width'], '85%');
    assert.equal(target.style['--card-name-size'], '24px');
    assert.equal(target.style['--card-align'], 'end');
    assert.equal(target.style['--card-add-bottom'], '6px');
    assert.equal(target.style['--card-add-right'], 'auto');
    cards.apply(target, {});
    assert.equal(target.dataset.cardsCardPadding, 'off');
    assert.equal(target.dataset.cardsImageWidth, 'off');
    assert.equal(target.dataset.cardsTextColors, 'off');
    assert.equal(target.dataset.cardsBadgeColors, 'off');
    assert.equal(target.style['--card-image-width'], 'initial');
    assert.equal(target.style['--card-add-size'], 'initial');
    assert.equal(target.dataset.cardsAddPosition, 'theme');
});

test('card overrides preview and save with themes without losing shared scrollbar edits', async () => {
    const editor = scrollbarEditor();
    await editor.settled();
    const updates = { imageWidth: '90', imageFit: 'contain', imagePlacement: 'bottom',
        imagePinchMax: '4', imagePinchThreshold: '16', imagePinchResetMs: '200',
        cardPadding: '4', nameSize: '24', addSize: '48', badgePosition: 'top-right', nameColor: '#123456' };
    for (const [key, value] of Object.entries(updates)) editor.fields.find(field => field.dataset.card === key).value = value;
    editor.fields.find(field => field.dataset.card === 'textColors').checked = true;
    editor.fields.find(field => field.dataset.card === 'imagePinchZoom').checked = false;
    editor.elements.get('productCardsPanel').listeners.input();
    const preview = editor.elements.get('productCardsPreview');
    assert.equal(preview.style['--card-image-width'], '90%');
    assert.equal(preview.dataset.cardsImagePlacement, 'bottom');
    assert.equal(preview.dataset.cardsTextColors, 'on');
    assert.equal(editor.elements.get('productScrollbarPreview').style['--card-name-size'], '24px');
    await editor.elements.get('productCardsSaveTheme').listeners.click();
    assert.equal(editor.requests[0].productCards.imageWidth, 90);
    assert.equal(editor.requests[0].productCards.imagePinchZoom, false);
    assert.equal(editor.requests[0].productCards.imagePinchMax, 4);
    assert.equal(editor.requests[0].productCards.imagePinchThreshold, 16);
    assert.equal(editor.links[0][0].productCards.imagePinchResetMs, 200);
    assert.equal(editor.requests[0].productCards.nameColor, '#123456');
    assert.equal(editor.requests[0].productCards.scrollSize, 24);
    assert.equal(editor.links[0][0].productCards.addSize, 48);
});

test('the dedicated scrollbar editor loads, previews and saves without losing other card settings', async () => {
    const editor = scrollbarEditor();
    await editor.settled();
    const field = key => editor.fields.find(field => field.dataset.card === key);
    assert.equal(field('scrollbar').value, 'rope');
    assert.equal(field('scrollSize').value, 24);
    const preview = editor.elements.get('productScrollbarPreview');
    assert.equal(preview.dataset.cardsScroll, 'rope');
    assert.equal(preview.dataset.cardsScrollShow, 'scroll');
    assert.equal(preview.style['--card-scroll'], '24px');
    assert.equal(preview.dataset.cardsAttention, 'none');
    field('scrollbar').value = 'vine';
    field('scrollSize').value = '28';
    editor.elements.get('productScrollbarPanel').listeners.input();
    assert.equal(preview.dataset.cardsScroll, 'vine');
    assert.equal(preview.style['--card-scroll'], '28px');
    await editor.elements.get('productScrollbarSave').listeners.click();
    assert.equal(editor.requests[0].productCards.scrollbar, 'vine');
    assert.equal(editor.requests[0].productCards.scrollSize, 28);
    assert.equal(editor.requests[0].productCards.look, 'wood');
    assert.equal(editor.requests[0].productCards.gap, 22);
    assert.equal(editor.requests[0].productCards.attention, 'wave');
    assert.equal(editor.elements.get('productScrollbarLog').textContent, 'נשמר ומוצג בחנות');
    await editor.elements.get('productScrollbarSaveTheme').listeners.click();
    assert.equal(editor.links[0][1], 'cards');
    assert.equal(editor.links[0][0].productCards.scrollbar, 'vine');
    await editor.elements.get('productCardsSave').listeners.click();
    assert.equal(editor.requests[2].productCards.scrollSize, 28);
    assert.equal(editor.elements.get('productCardsLog').textContent, 'נשמר ומוצג בחנות');
});

test('the design template has a dedicated scrollbar section with each card control exactly once', () => {
    const source = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const start = source.lastIndexOf('<details', source.indexOf('id="productCardsPanel"'));
    const end = source.lastIndexOf('<details', source.indexOf('id="uiElementsPanel"'));
    const html = require('ejs').render(source.slice(start, end));
    const keys = [...html.matchAll(/data-card="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(keys).size, keys.length);
    assert.deepEqual(keys.slice().sort(), Object.keys(cards.defaults).sort());
    const scrollbar = html.slice(html.indexOf('id="productScrollbarPanel"'));
    assert.match(scrollbar, /<summary>פס הגלילה ברשימת המוצרים<\/summary>/);
    assert.match(scrollbar, /id="productScrollbarSave"/);
    assert.match(scrollbar, /id="productScrollbarSaveTheme"/);
    assert.equal((scrollbar.match(/class="item"/g) || []).length, 12);
    for (const key of ['scrollbar', 'scrollSize', 'scrollShow']) assert.ok(scrollbar.includes(`data-card="${key}"`));
});

test('switching between card and scrollbar sections keeps their shared unsaved edits', async () => {
    const editor = scrollbarEditor();
    await editor.settled();
    const gap = editor.fields.find(field => field.dataset.card === 'gap');
    const width = editor.fields.find(field => field.dataset.card === 'scrollSize');
    const panel = editor.elements.get('productCardsPanel');
    const scrollbarPanel = editor.elements.get('productScrollbarPanel');
    panel.open = true;
    gap.value = '30';
    scrollbarPanel.open = true;
    scrollbarPanel.listeners.toggle();
    await editor.settled();
    assert.equal(gap.value, '30');
    width.value = '28';
    panel.listeners.toggle();
    await editor.settled();
    assert.equal(width.value, '28');
    await editor.elements.get('productScrollbarSave').listeners.click();
    assert.equal(editor.requests[0].productCards.gap, 30);
    assert.equal(editor.requests[0].productCards.scrollSize, 28);
});

test('the scrollbar section surfaces load failures and cannot save stale settings', async () => {
    const editor = scrollbarEditor();
    await editor.settled();
    editor.fail();
    editor.elements.get('productScrollbarPanel').open = true;
    editor.elements.get('productScrollbarPanel').listeners.toggle();
    await editor.settled();
    assert.equal(editor.elements.get('productScrollbarLog').textContent, 'לא ניתן לטעון את ההגדרות.');
    await editor.elements.get('productScrollbarSave').listeners.click();
    assert.equal(editor.requests.length, 0);
});

test('advanced scrollbar settings validate and apply clamped geometry, colors and opacity', () => {
    const settings = { scrollSize: 10, scrollRailWidth: 8, scrollTrackWidth: 48, scrollBorderWidth: 6,
        scrollColors: true, scrollThumbColor: '#336699', scrollTrackColor: '#eeeeee',
        scrollSide: 'right', scrollOpacity: 0.8, scrollIdleOpacity: 0.2, scrollDecor: 'emoji', scrollEmoji: '🌸',
        scrollThumbMin: 120, scrollThumbShape: 'custom', scrollRadius: 8 };
    assert.ok(cards.valid(settings));
    for (const bad of [{ scrollRailWidth: 90 }, { scrollOpacity: 1.1 }, { scrollThumbMin: 0 },
        { scrollThumbColor: 'red; color: blue' }, { scrollColors: 'true' }, { scrollSide: 'above' },
        { scrollEmoji: 'x'.repeat(17) }, { scrollEmoji: '\n' }, { scrollTrackOpacity: NaN }]) {
        assert.equal(cards.valid(bad), false);
    }
    const vars = {};
    const target = { dataset: {}, style: { setProperty: (key, value) => { vars[key] = value; } } };
    cards.apply(target, settings);
    assert.equal(vars['--card-scroll'], '12px');
    assert.equal(vars['--card-scroll-rail-width'], '12px');
    assert.equal(vars['--card-scroll-track-width'], '12px');
    assert.equal(vars['--card-scroll-thumb'], '#336699');
    assert.equal(vars['--card-scroll-opacity'], 0.8);
    assert.equal(vars['--card-scroll-idle-opacity'], 0.2);
    assert.equal(vars['--card-scroll-symbol'], JSON.stringify('🌸'));
    assert.equal(target.dataset.cardsScrollMin, '120');
    assert.equal(target.dataset.cardsScrollSide, 'right');
    cards.apply(target, {});
    assert.equal(vars['--card-scroll-thumb'], 'initial');
    assert.equal(vars['--card-scroll-track-width'], 'initial');
    assert.equal(vars['--card-scroll-rail-width'], '24px');
    assert.equal(target.dataset.cardsScrollShape, 'style');
});

test('advanced controls remain in the scrollbar editor and save with the active theme', async () => {
    const editor = scrollbarEditor();
    await editor.settled();
    const field = key => editor.fields.find(field => field.dataset.card === key);
    field('scrollRailWidth').value = '64';
    field('scrollTrackWidth').value = '18';
    field('scrollColors').checked = true;
    field('scrollThumbColor').value = '#336699';
    field('scrollOpacity').value = '0.6';
    field('scrollDecor').value = 'dots';
    editor.elements.get('productScrollbarPanel').listeners.input();
    const preview = editor.elements.get('productScrollbarPreview');
    assert.equal(preview.style['--card-scroll-rail-width'], '64px');
    assert.equal(preview.style['--card-scroll-track-width'], '18px');
    assert.equal(preview.style['--card-scroll-thumb'], '#336699');
    assert.equal(preview.style['--card-scroll-opacity'], 0.6);
    assert.equal(preview.dataset.cardsScrollDecor, 'dots');
    await editor.elements.get('productScrollbarSaveTheme').listeners.click();
    const saved = editor.links[0][0].productCards;
    assert.equal(saved.scrollRailWidth, 64);
    assert.equal(saved.scrollColors, true);
    assert.equal(saved.scrollThumbColor, '#336699');
    assert.equal(saved.look, 'wood');
});

test('the main list rail respects side selection, minimum thumb length and dragging', () => {
    const frames = [];
    const settings = { cardsScroll: 'rope', cardsScrollSide: 'right', cardsScrollMin: '120' };
    let direction = 'rtl';
    let rail;
    const make = () => ({ style: {}, dataset: {}, listeners: {}, clientHeight: 200, offsetWidth: 40,
        classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, append(child) { this.child = child; },
        addEventListener(type, run) { this.listeners[type] = run; }, getBoundingClientRect: () => ({ top: 10 }) });
    const list = { dataset: {}, clientHeight: 200, scrollHeight: 1000, scrollTop: 400,
        offsetTop: 12, offsetLeft: 10, offsetHeight: 200, offsetWidth: 300,
        closest: () => ({ dataset: settings }), after(node) { rail = node; }, addEventListener() {} };
    const root = { document: { createElement: make, querySelectorAll: () => [list], addEventListener() {} },
        getComputedStyle: () => ({ direction }), requestAnimationFrame: run => { frames.push(run); return 1; },
        ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/product-scroll'), 'utf8'),
        { window: root, setTimeout: () => 1, clearTimeout() {} });
    frames.shift()();
    assert.equal(rail.style.left, '270px');
    assert.equal(list.dataset.scrollSide, 'right');
    assert.equal(rail.child.style.height, '120px');
    assert.equal(rail.child.style.translate, '0 40px');
    rail.listeners.pointerdown({ clientY: 110, pointerId: 1, button: 0, preventDefault() {} });
    rail.listeners.pointermove({ clientY: 150 });
    assert.equal(list.scrollTop, 800);
    rail.listeners.pointerup();
    for (const [side, languageDirection, left] of [['left', 'ltr', '10px'], ['auto', 'rtl', '10px'], ['auto', 'ltr', '270px']]) {
        settings.cardsScrollSide = side;
        direction = languageDirection;
        root.productScroll.refresh();
        frames.shift()();
        assert.equal(rail.style.left, left);
        assert.equal(list.dataset.scrollSide, side);
    }
    settings.cardsScroll = 'theme';
    root.productScroll.refresh();
    frames.shift()();
    assert.equal(rail.hidden, true);
});

test('the scroll invitation advances only on request and updates for native scrollbars, filtering and hidden pages', () => {
    const frames = [];
    const listeners = {};
    const changes = [];
    const make = () => ({ style: {}, dataset: {}, listeners: {}, clientHeight: 200, offsetWidth: 24,
        classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, append(child) { this.child = child; },
        addEventListener(type, run) { this.listeners[type] = run; } });
    const hint = { ...make(), textContent: 'More items', offsetHeight: 32, hidden: true };
    const upHint = { ...make(), textContent: 'Back to items', offsetHeight: 32, hidden: true };
    let rail;
    let onItemsChanged;
    let observeOptions;
    const list = { id: 'productsDiv', dataset: {}, clientHeight: 200, scrollHeight: 1000, scrollTop: 0,
        offsetTop: 70, offsetLeft: 10, offsetHeight: 200, offsetWidth: 300,
        closest: () => ({ dataset: { cardsScroll: 'theme' } }), after(node) { rail = node; },
        addEventListener(type, run) { listeners[type] = run; },
        scrollBy(options) { changes.push(options); this.scrollTop = Math.max(0, Math.min(800, this.scrollTop + options.top)); } };
    const document = { hidden: false, createElement: make, querySelectorAll: () => [list],
        getElementById: id => id === 'productsScrollHint' ? hint : upHint, addEventListener(type, run) { this[type] = run; } };
    const root = { document, requestAnimationFrame: run => { frames.push(run); return 1; },
        ResizeObserver: class { observe() {} },
        MutationObserver: class { constructor(run) { onItemsChanged = run; } observe(node, options) { observeOptions = options; } } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/product-scroll'), 'utf8'),
        { window: root, setTimeout: () => 1, clearTimeout() {} });
    const flush = () => { while (frames.length) frames.shift()(); };
    flush();
    assert.equal(rail.hidden, true);
    assert.equal(hint.hidden, false);
    assert.equal(upHint.hidden, true);
    assert.equal(hint.style.top, '230px');
    assert.equal(hint.style.left, '160px');
    assert.equal(changes.length, 0);
    hint.listeners.click();
    assert.equal(changes[0].top, 150);
    assert.equal(changes[0].behavior, 'auto');
    listeners.scroll();
    flush();
    assert.equal(upHint.hidden, false);
    assert.equal(hint.hidden, false);
    assert.equal(upHint.style.top, '78px');
    upHint.listeners.click();
    assert.equal(changes[1].top, -150);
    assert.equal(list.scrollTop, 0);
    listeners.scroll();
    flush();
    assert.equal(upHint.hidden, true);
    list.scrollTop = 800;
    listeners.scroll();
    flush();
    assert.equal(hint.hidden, true);
    assert.equal(upHint.hidden, false);
    list.scrollTop = 0;
    list.scrollHeight = 200;
    onItemsChanged();
    flush();
    assert.equal(hint.hidden, true);
    assert.equal(upHint.hidden, true);
    list.scrollTop = 50;
    root.productScroll.refresh();
    flush();
    assert.equal(upHint.hidden, true);
    list.scrollTop = 0;
    assert.equal(observeOptions.subtree, true);
    assert.equal(observeOptions.attributes, true);
    assert.ok(observeOptions.attributeFilter.includes('style'));
    list.scrollHeight = 1000;
    onItemsChanged();
    flush();
    assert.equal(hint.hidden, false);
    list.scrollTop = 200;
    listeners.scroll();
    flush();
    assert.equal(upHint.hidden, false);
    document.hidden = true;
    document.visibilitychange();
    listeners.scroll();
    assert.equal(hint.hidden, true);
    assert.equal(upHint.hidden, true);
    assert.equal(frames.length, 0);
    document.hidden = false;
    document.visibilitychange();
    flush();
    assert.equal(hint.hidden, false);
    assert.equal(upHint.hidden, false);
    list.clientHeight = 40;
    root.productScroll.refresh();
    flush();
    assert.equal(hint.hidden, true);
    assert.equal(upHint.hidden, true);
    list.clientHeight = 120;
    list.scrollTop = 200;
    hint.offsetHeight = upHint.offsetHeight = 64;
    root.productScroll.refresh();
    flush();
    assert.equal(hint.hidden, true);
    assert.equal(upHint.hidden, true);
});

test('the initial client page has a hidden, localized and keyboard-usable scroll invitation', () => {
    const source = fs.readFileSync(require.resolve('../views/content.ejs'), 'utf8');
    for (const lang of ['en', 'he']) {
        const ui = require('../ui/' + lang + '.json').ui[0];
        const html = require('ejs').render(source, { serverLabels: { scrollMore: ui.scrollMoreItems, scrollBack: ui.scrollBackItems } });
        assert.ok(html.includes(ui.scrollMoreItems));
        assert.ok(html.includes(ui.scrollBackItems));
        assert.match(html, /<button type="button" id="productsScrollHint" aria-controls="productsDiv" hidden>/);
        assert.match(html, /<button type="button" id="productsScrollUpHint" aria-controls="productsDiv" hidden>/);
    }
});
