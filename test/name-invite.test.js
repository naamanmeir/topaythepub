const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../module/tools/nameInviteConfig');
const invite = require('../public/js/name-invite');
const fs = require('node:fs');
const vm = require('node:vm');

function animatedField(settings = {}) {
    const animations = [];
    const timers = new Map();
    const listeners = {};
    let id = 0;
    const node = () => ({
        dataset: {}, children: [], properties: {}, classes: new Set(),
        style: { setProperty(key, value) { this[key] = value; } },
        classList: { add() {}, remove() {} },
        setAttribute() {},
        append(child) { this.children.push(child); },
        remove() { this.removed = true; },
        contains: () => false,
        animate(keyframes, options) {
            const animation = { element: this, keyframes, options, cancel() { this.cancelled = true; } };
            animations.push(animation);
            return animation;
        }
    });
    const host = node();
    host.classList = { add: value => host.classes.add(value), remove: value => host.classes.delete(value) };
    const wrap = node();
    const doc = { hidden: false, documentElement: { lang: 'he' }, body: { dataset: {} },
        createElement: node, addEventListener: (type, run) => { listeners[type] = run; } };
    const input = { value: '', parentNode: wrap, ownerDocument: doc,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 40 }),
        addEventListener: (type, run) => { listeners[type] = run; } };
    const root = { powerSaver: { level: 'eco', resting: false }, matchMedia: () => ({ matches: false }) };
    const context = { window: root, module: { exports: {} },
        setTimeout(run, delay) { timers.set(++id, { run, delay }); return id; },
        clearTimeout(id) { timers.delete(id); } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/name-invite'), 'utf8'), context);
    const update = context.module.exports.attach(host, input, {
        settings: () => ({ delay: 0, ...settings }), idle: () => true
    });
    update();
    return { root, doc, input, host, wrap, animations, timers, listeners, update, settings };
}

test('shared animated tips initialize and refresh without a kiosk name input or timers', () => {
    const values = new Map();
    const body = { dataset: {}, style: { setProperty: (key, value) => values.set(key, String(value)) } };
    const root = { document: { body, getElementById: () => null },
        latestUiConfig: { nameInvite: { tips: 'living', frame: 'night', font: 'suez',
            tipAppear: 'unroll', tipSize: 1.2, tipTime: 0.8 } } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/name-invite'), 'utf8'), {
        window: root,
        setTimeout() { assert.fail('A personal account must not start kiosk invitation timers'); }
    });
    assert.deepEqual(body.dataset, {
        nameTips: 'living', nameFrame: 'night', nameFont: 'suez', nameAppear: 'unroll'
    });
    assert.equal(values.get('--invite-tip-size'), '1.2');
    assert.equal(values.get('--invite-tip-time'), '0.8s');
    root.nameInvite.apply(body, { tips: 'classic', frame: 'pub', font: 'theme', tipAppear: 'none' });
    assert.equal(body.dataset.nameTips, 'classic');
    assert.equal(body.dataset.nameFrame, 'pub');
    assert.equal(body.dataset.nameAppear, 'none');
    assert.equal(values.get('--invite-tip-size'), '1');
    assert.equal(values.get('--invite-tip-time'), '0.5s');
});

test('read-only customer fields reuse kiosk frame and font dressing without changing identity or binding effects', () => {
    const values = new Map();
    const classes = new Set();
    const wrap = { dataset: {}, style: { setProperty: (key, value) => values.set(key, String(value)) },
        classList: { add: key => classes.add(key), remove: key => classes.delete(key) } };
    const input = { value: 'Known customer', readOnly: true, parentNode: wrap,
        addEventListener() { assert.fail('A read-only identity must not bind kiosk invitation effects'); } };
    const body = { dataset: {}, style: { setProperty() {} }, querySelector: () => input };
    const settings = { frame: 'pub', font: 'suez', fontScale: 1.25, size: 1.2,
        speed: 0.8, strength: 1.4, motion: 'subtle', sparks: false };
    invite.apply(body, settings);
    const kiosk = animatedField(settings);
    assert.equal(wrap.dataset.frame, kiosk.wrap.dataset.frame);
    assert.equal(wrap.dataset.font, kiosk.wrap.dataset.font);
    for (const key of ['--invite-font-scale', '--invite-size', '--invite-speed', '--invite-strength']) {
        assert.equal(values.get(key), String(kiosk.host.style[key]));
    }
    assert.equal(classes.has('nameField'), true);
    assert.equal(classes.has('nameSized'), true);
    invite.apply(body, { frame: 'theme', font: 'theme' });
    assert.equal(wrap.dataset.frame, 'theme');
    assert.equal(wrap.dataset.font, 'theme');
    assert.equal(classes.has('nameSized'), false);
    assert.equal(input.value, 'Known customer');
    assert.equal(input.readOnly, true);
    assert.equal(input.placeholder, undefined);
});

test('name invitation settings are validated', () => {
    assert.equal(config.valid(invite.defaults), true);
    assert.equal(config.valid({ effect: 'jump', bubble: 'above', delay: 5, text: 'שלום' }), true);
    assert.equal(config.valid({ effect: 'spin' }), false);
    assert.equal(config.valid({ color: 'red;position:fixed' }), false);
    assert.equal(config.valid({ text: 'a'.repeat(201) }), false);
    assert.equal(config.valid({ other: 1 }), false);
    assert.equal(config.valid({ frame: 'pub', count: 12, speed: 0.5, wake: false }), true);
    assert.equal(config.valid({ count: 100 }), false);
    assert.equal(config.valid({ tips: 'classic', needNameText: 'x', celebrate: false }), true);
    assert.equal(config.valid({ chooseText: 'a'.repeat(101) }), false);
});

test('a message fades out before it is removed, unless fading is off', () => {
    assert.equal(config.valid({ tipAppear: 'none', tipTime: 1.5, tipLeave: false }), true);
    assert.equal(config.valid({ tipAppear: 'spin' }), false);
    // Settings saved before tipAppear existed stay valid.
    assert.equal(config.valid({ tipReveal: false }), true);

    const message = () => ({ style: { cssText: '' }, ownerDocument: { body: { dataset: {} } },
        remove() { this.removed = true; },
        animate() { return this.animation = { cancel: () => { this.cancelled = true; } }; } });

    const fading = message();
    invite.leave(fading);
    assert.ok(!fading.removed);
    invite.stay(fading);
    assert.ok(fading.cancelled && !fading.leaving);
    invite.leave(fading);
    fading.animation.onfinish();
    assert.ok(fading.removed);

    const quiet = message();
    quiet.ownerDocument.body.dataset.shopMotion = 'off';
    invite.leave(quiet);
    assert.ok(quiet.removed && !quiet.animation);
});

test('a signed-in customer is guided to pick products and then to order', () => {
    assert.equal(invite.guideStep({ logged: false, items: 2 }), '');
    assert.equal(invite.guideStep({ logged: true, items: 0 }), 'pick');
    assert.equal(invite.guideStep({ logged: true, items: 2 }), 'order');
    // Errors, open windows and a running order come first.
    assert.equal(invite.guideStep({ logged: true, items: 2, blocked: true }), '');
    assert.equal(config.valid({ guide: 'bounce', guideDelay: 0, guideItems: false, guideOrderText: 'x' }), true);
    assert.equal(config.valid({ guide: 'spin' }), false);
    assert.equal(config.valid({ pick: 'pub', pickCount: 8, pickText: 'x' }), true);
    assert.equal(config.valid({ pickCount: 40 }), false);
});

test('the field has no placeholder or prompt, only its idle decoration', () => {
    const listeners = {};
    const node = () => ({ dataset: {}, style: { setProperty() {} }, setAttribute() {}, append() {},
        addEventListener() {}, remove() { this.removed = true; } });
    const classes = new Set();
    const host = { ...node(), classList: { add: name => classes.add(name), remove: name => classes.delete(name) } };
    const input = { placeholder: 'name', value: '', parentNode: null,
        addEventListener: (type, run) => { listeners[type] = run; } };
    input.parentNode = { ...host };
    input.ownerDocument = { documentElement: { lang: 'he' }, body: { dataset: {} }, createElement: node };
    let idle = true;
    const update = invite.attach(host, input, { settings: () => ({ delay: 0, sparks: false }), idle: () => idle });

    update();
    assert.equal(input.placeholder, ' ');
    assert.ok(classes.has('nameInvite'));
    idle = false;
    update();
    // The frame and font stay on the field after the invitation leaves.
    assert.ok(!classes.has('nameInvite'));
    assert.equal(host.dataset.frame, 'nature');
});

test('field motion settings validate independently and preserve older settings', () => {
    assert.equal(config.valid({ motion: 'subtle', strength: 0.5, focusReact: 'both', sparkInterval: 6, effect: 'float' }), true);
    for (const settings of [{ motion: 'sometimes' }, { strength: 0 }, { strength: 3 },
        { strength: NaN }, { focusReact: 'spin' }, { sparkInterval: 0 }, { sparkInterval: 16 }]) {
        assert.equal(config.valid(settings), false);
    }
    const field = animatedField({ react: 'none' });
    field.listeners.focus();
    assert.equal(field.animations.length, 0);
});

test('focus and typing reactions have separate controls, strength and speed', () => {
    const field = animatedField({ focusReact: 'pop', react: 'sparks', speed: 2, strength: 2, motion: 'subtle' });
    field.listeners.focus();
    assert.equal(field.animations.length, 1);
    assert.equal(field.animations[0].element, field.wrap);
    assert.equal(field.animations[0].options.duration, 160);
    assert.equal(field.animations[0].keyframes[1].scale, 1 + 0.035 * 2 * 0.35);
    assert.equal(field.host.style['--invite-strength'], 0.7);
    field.listeners.input();
    assert.equal(field.animations.length, 2);
    assert.equal(field.animations[1].element.className, 'nameInviteSpark');
    assert.equal(field.animations[1].options.duration, 400);
    field.settings.focusReact = 'none';
    field.update();
    field.listeners.focus();
    assert.equal(field.animations.length, 2);
    assert.ok(field.animations.every(animation => animation.cancelled));
});

test('off, hidden and power-saving fields cancel motion and idle spark timers', () => {
    for (const disable of [
        field => { field.settings.motion = 'none'; },
        field => { field.doc.hidden = true; },
        field => { field.root.powerSaver.resting = true; },
        field => { field.root.powerSaver.level = 'saver'; },
        field => { field.doc.body.dataset.shopMotion = 'off'; },
        field => { field.root.matchMedia = () => ({ matches: true }); }
    ]) {
        const field = animatedField({ focusReact: 'both' });
        assert.equal(field.timers.size, 1);
        field.listeners.focus();
        field.update();
        assert.equal(field.animations.length, 6);
        disable(field);
        field.update();
        field.listeners.input();
        field.update.react('welcome');
        assert.equal(field.animations.length, 6);
        assert.equal(field.timers.size, 0);
        assert.ok(field.animations.every(animation => animation.cancelled));
        assert.ok(!field.host.classes.has('nameInvite'));
        assert.equal(field.host.dataset.frame, 'nature');
        assert.ok(field.wrap.children.filter(child => child.className === 'nameInviteSpark').every(child => child.removed));
    }
});

test('idle spark frequency follows its setting and stops on visibility change', () => {
    const field = animatedField({ sparkInterval: 6 });
    const [id, timer] = [...field.timers][0];
    field.timers.delete(id);
    timer.run();
    assert.equal([...field.timers.values()][0].delay, 6000);
    field.doc.hidden = true;
    field.listeners.visibilitychange();
    assert.equal(field.timers.size, 0);
    field.doc.hidden = false;
    field.listeners.visibilitychange();
    assert.equal(field.timers.size, 1);
});
