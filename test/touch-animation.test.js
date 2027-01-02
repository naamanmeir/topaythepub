const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const config = require('../module/tools/touchAnimationConfig');

test('header animation settings are validated', () => {
    assert.equal(config.valid({ off: ['bear', 'snow'], spread: 'page', fadeIn: 0, duration: 3, fadeOut: 1.5 }), true);
    for (const bad of [null, { off: config.styles }, { off: ['fire'] }, { spread: 'huge' }, { duration: 60 },
        { fadeIn: '1' }, { other: 1 }]) {
        assert.equal(config.valid(bad), false, JSON.stringify(bad));
    }
});

test('the touch-game editor groups every existing control once without changing its identifiers', () => {
    const nodes = [];
    const make = () => {
        const node = { children: [],
            append(...children) { this.children.push(...children); },
            replaceChildren(...children) { this.children = children; } };
        nodes.push(node);
        return node;
    };
    const panel = { querySelectorAll: () => [] };
    const host = make();
    const fields = require('../public/js/touch-nag').fields;
    const script = fs.readFileSync(require.resolve('../public/js/manage-touch'), 'utf8');
    vm.runInNewContext(script.slice(0, script.indexOf('    const boxes =')) + '}());', {
        window: { touchNag: { fields } },
        document: { getElementById: id => id === 'touchAnimationPanel' ? panel : host, createElement: make },
        Option: class { constructor(text, value) { this.textContent = text; this.value = value; } }
    });
    const controls = nodes.filter(node => node.id?.startsWith('touch-'));
    assert.equal(controls.length, fields.length);
    assert.equal(new Set(controls.map(control => control.id)).size, fields.length);
    for (const spec of fields) assert.ok(controls.some(control => control.id === 'touch-' + spec.key));
    const group = key => host.children.find(section =>
        section.children[1].children.some(label => label.children[1].id === 'touch-' + key)).children[0].textContent;
    assert.equal(group('nagSeconds'), 'הופעה ותזמון');
    assert.equal(group('nagSize'), 'מראה ההודעה');
    assert.equal(group('nagLoop'), 'תנועה ואפקטים');
    assert.equal(group('nagEmojis'), 'אימוג׳ים ואנימציות');
    assert.equal(group('nagSound'), 'צליל ורטט');
    assert.equal(group('nagShrink'), 'התכווצות');
    assert.equal(group('nagDrag'), 'משחק במגע');
    assert.equal(group('nagLevels'), 'שלבי הסיבוב');
});

test('the header animation starts on the button and follows a swipe until release', () => {
    const listeners = {};
    let frames = 0;
    const pressed = new Set();
    const header = { classList: { add: c => pressed.add(c), remove: c => pressed.delete(c) } };
    const canvas = { style: {}, setAttribute() {}, getContext: () => ({ setTransform() {} }) };
    const context = {
        window: { addEventListener: (type, listener) => { listeners[type] = listener; }, innerWidth: 360, innerHeight: 700 },
        document: { body: { dataset: {}, append() {} }, createElement: () => canvas },
        performance, requestAnimationFrame: () => ++frames && 1, setTimeout: () => 0, clearTimeout: () => {}
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/touch-forest'), 'utf8'), context);
    const event = { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 30,
        target: { closest: selector => selector === '.touchNag' ? null : header } };

    listeners.pointerdown(event);
    assert.ok(pressed.has('pressed'));
    assert.equal(frames, 0);
    listeners.pointercancel(event);
    listeners.pointermove({ ...event, clientY: 300 });
    listeners.pointerup(event);
    // A press that did not start on the button does nothing.
    listeners.pointerdown({ ...event, target: { closest: () => null } });
    listeners.pointermove({ ...event, clientY: 300 });
    listeners.pointerup(event);
    assert.equal(frames, 0);

    listeners.pointerdown(event);
    listeners.pointermove({ ...event, clientY: 300 });
    assert.equal(frames, 1);
    assert.ok(pressed.has('pressed'));
    listeners.pointerup({ ...event, clientY: 500 });
    assert.equal(pressed.size, 0);

    // A pull from the header is blocked so it cannot refresh the page; elsewhere it scrolls.
    let blocked = 0;
    const pull = inHeader => ({ cancelable: true, preventDefault: () => blocked++,
        target: { closest: () => inHeader ? header : null } });
    listeners.touchmove(pull(true));
    listeners.touchmove(pull(false));
    assert.equal(blocked, 1);
    // The padding around the bar belongs to it as well, and mouse drags are cancelled there.
    const edge = { cancelable: true, preventDefault: () => blocked++,
        target: { closest: () => null, classList: { contains: name => name === 'divFullPage' } } };
    listeners.touchmove(edge);
    listeners.dragstart(edge);
    assert.equal(blocked, 3);

    const tap = context.window.headerBloom.play(100, 30, {}, 0);
    const held = context.window.headerBloom.play(100, 30, {}, 1);
    assert.ok(held[0].size > tap[0].size && held[0].life > tap[0].life);
    assert.ok(held.length > tap.length);
    assert.equal(tap[0].spring, 0);
    assert.ok(held[0].spring > 0);
    assert.equal(context.window.headerBloom.play(100, 30, { spring: 0 }, 1)[0].spring, 0);

    // Each drag mode reacts in its own way to the same movement, and release can be silent.
    const drag = settings => {
        context.window.latestUiConfig = { touchAnimation: settings };
        const before = frames;
        listeners.pointerdown(event);
        listeners.pointermove({ ...event, clientY: 300 });
        const moved = frames - before;
        listeners.pointerup({ ...event, clientY: 300 });
        return [moved, frames - before];
    };
    // `frames` counts new draw loops; the fake loop never finishes, so run each mode in a fresh engine.
    for (const [settings, expected] of [[{ dragMode: 'follow' }, [1, 1]], [{ dragMode: 'off' }, [0, 1]],
        [{ releaseAt: 'none' }, [1, 1]], [{ dragMode: 'off', releaseAt: 'none' }, [0, 1]]]) {
        vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/touch-forest'), 'utf8'), context);
        assert.deepEqual(drag(settings), expected, JSON.stringify(settings));
    }
    assert.equal(config.valid({ dragMode: 'follow', followCount: 4, dragMotion: 'fall', releaseAt: 'header' }), true);

    // A tap draws one animation on the button; a swipe adds a second that flies the way the finger first went.
    let now = 0;
    let tick;
    let spots;
    const recording = new Proxy({}, { get: (_, key) => key === 'translate' ? (x, y) => spots.push([x, y]) : () => {},
        set: () => true });
    const separate = { ...context, performance: { now: () => now }, requestAnimationFrame: run => { tick = run; return 1; },
        window: { ...context.window, latestUiConfig: { touchAnimation: { off: config.styles.slice(1), dragGap: 200,
            releaseAt: 'header' } } },
        document: { body: context.document.body, createElement: () => ({ ...canvas, getContext: () => recording }) } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/touch-forest'), 'utf8'), separate);
    const drawn = moves => {
        now += 60000;
        tick?.();
        listeners.pointerdown(event);
        moves.forEach(([clientX, clientY]) => listeners.pointermove({ ...event, clientX, clientY }));
        listeners.pointerup(event);
        now += 500;
        spots = [];
        tick();
        return spots;
    };
    assert.equal(drawn([]).length, 1);
    const swiped = drawn([[160, 30], [100, 90]]).sort((a, b) => a[0] - b[0]);
    assert.equal(swiped.length, 2);
    assert.ok(swiped[1][0] > swiped[0][0]);
    assert.equal(swiped[1][1], swiped[0][1]);

    // The standing animation is pulled after the flying one, unless told not to react.
    assert.ok(swiped[0][0] > 101);
    separate.window.latestUiConfig.touchAnimation.react = 0;
    assert.equal(drawn([[160, 30], [100, 90]]).sort((a, b) => a[0] - b[0])[0][0], 100);
    delete separate.window.latestUiConfig.touchAnimation.react;
    assert.equal(config.valid({ react: 1.5 }), true);
    assert.equal(config.valid({ react: 3 }), false);

    // Fingers added while the header is held may land anywhere, and each releases its own animations.
    const second = { ...event, pointerId: 2, isPrimary: false, clientX: 250, clientY: 400,
        target: { closest: () => null } };
    const together = maxFingers => {
        separate.window.latestUiConfig.touchAnimation.maxFingers = maxFingers;
        now += 60000;
        tick?.();
        listeners.pointerdown(event);
        listeners.pointerdown(second);
        listeners.pointermove({ ...second, clientY: 460 });
        listeners.pointerup({ ...second, clientY: 460 });
        listeners.pointerup(event);
        now += 500;
        spots = [];
        tick();
        return spots.length;
    };
    assert.equal(together(1), 1);
    // The first finger's tap, and the second finger's tap and flight.
    assert.equal(together(5), 3);
    assert.equal(config.valid({ maxFingers: 3, multiStyle: 'same', multiBoost: 0.5 }), true);
    assert.equal(config.valid({ maxFingers: 9 }), false);

    // Fingers held long enough bring the message; lifting one early starts the wait over.
    const waiting = new Map();
    const shown = [];
    let timer = 0;
    const holding = { ...context, setTimeout: (run, ms) => { waiting.set(++timer, { run, ms }); return timer; },
        clearTimeout: id => waiting.delete(id), window: { ...context.window, latestUiConfig: { touchAnimation:
            { nagSeconds: 6, nagText: 'cover?', dragMode: 'off' } } },
        document: { body: { dataset: {}, append: node => shown.push(node) },
            createElement: () => ({ ...canvas, style: {}, remove() {}, append() {}, addEventListener() {} }) } };
    for (const file of ['../public/js/touch-nag', '../public/js/touch-forest']) {
        vm.runInNewContext(fs.readFileSync(require.resolve(file), 'utf8'), holding);
    }
    listeners.pointerdown(event);
    assert.equal(waiting.size, 0);
    listeners.pointerdown(second);
    listeners.pointercancel(second);
    assert.equal(waiting.size, 0);
    listeners.pointerdown(second);
    const [hold] = waiting.values();
    assert.equal(hold.ms, 6000);
    hold.run();
    assert.ok(shown.some(node => node.className === 'touchNag'));
    listeners.blur();
    assert.equal(config.valid({ nag: 'on', nagSeconds: 6, nagText: 'a\nb', nagPlace: 'top', nagBursts: 'bear',
        nagBg: '#123abc', nagSpin: 8 }), true);
    assert.equal(config.valid({ nagText: 'a'.repeat(301) }), false);
    assert.equal(config.valid({ nagBg: 'red;position:fixed' }), false);
    assert.equal(config.valid(require('../public/js/touch-nag').defaults), true);
    assert.equal(config.valid({ dragReach: 700 }), false);
    assert.equal(config.valid({ dragStyle: 'bear' }), true);
    assert.equal(config.valid({ dragStyle: 'fire' }), false);
    assert.equal(config.valid({ dragMode: 'jump' }), false);
    assert.equal(config.valid({ followCount: 2.5 }), false);

    // Every preset is a setting the server accepts.
    for (const preset of context.window.headerBloom.presets) {
        assert.equal(config.valid(JSON.parse(JSON.stringify(preset.settings))), true, preset.key);
    }

    // Every listed animation exists and draws throughout its life.
    const bloom = context.window.headerBloom;
    assert.deepEqual([...bloom.names], config.styles);
    const anything = new Proxy({}, { get: () => () => {}, set: () => true });
    canvas.getContext = () => anything;
    const drawing = { ...context, window: { ...context.window, addEventListener() {} },
        document: { body: context.document.body, createElement: () => ({ ...canvas }) } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/touch-forest'), 'utf8'), drawing);
    for (const name of config.styles) {
        const [item] = drawing.window.headerBloom.play(100, 30, { off: config.styles.filter(other => other !== name) });
        for (let age = 0; age <= 5000; age += 250) item.draw(age);
    }
});

test('the message can be pinched, and its levels are won by spinning while the first finger is held', () => {
    const nag = require('../public/js/touch-nag');
    const moved = nag.motion([[0, 0], [100, 0]], [[50, -100], [50, 100]]);
    assert.equal(Math.round(moved.turn), 90);
    assert.equal(moved.scale, 2);
    assert.equal(Math.round(nag.motion([[100, 0]], [[0, 100]], [0, 0]).turn), 90);

    const waiting = new Map();
    let timer = 0;
    const made = [];
    const createElement = () => {
        const node = { style: {}, listeners: {}, textContent: '', children: [], setAttribute() {}, remove() {},
            append(...added) { this.children.push(...added); },
            addEventListener(type, run) { this.listeners[type] = run; },
            getBoundingClientRect: () => ({ left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200 }) };
        made.push(node);
        return node;
    };
    const sounds = [];
    const context = { window: { innerWidth: 360, innerHeight: 700, pubSound: { play: cue => sounds.push(cue) } },
        document: { createElement, body: { append() {} } },
        setTimeout: (run, ms) => { waiting.set(++timer, { run, ms }); return timer; },
        clearTimeout: id => waiting.delete(id) };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/touch-nag'), 'utf8'), context);
    // Only the game's clock is run; the display timer stays waiting.
    const tick = count => {
        for (let i = 0; i < count; i++) {
            const [id, { run }] = [...waiting].find(([, entry]) => entry.ms === 50);
            waiting.delete(id);
            run();
        }
    };
    const said = text => made.some(node => node.textContent === text);
    let held = true;
    const play = (settings = {}) => {
        made.length = 0;
        waiting.clear();
        context.window.touchNag.show({ nagLevels: 1, nagLevelSeconds: 1, nagTurns: 0.5, nagEmojiCount: 0,
            nagWinText: 'won', nagLoseText: 'lost', ...settings }, { moving: false, held: () => held });
        tick(20);
        return made.find(node => node.listeners.pointerdown && String(node.style.background).startsWith('conic'));
    };

    let ring = play();
    assert.deepEqual(sounds, ['break']);
    const finger = (type, clientX, clientY) => ring.listeners[type]({ pointerId: 7, clientX, clientY, preventDefault() {} });
    finger('pointerdown', 180, 100);
    finger('pointermove', 100, 180);
    finger('pointermove', 20, 100);
    finger('pointermove', 100, 20);
    assert.ok(said('won'));
    assert.deepEqual(sounds, ['break', 'break']);

    ring = play();
    held = false;
    tick(1);
    assert.ok(said('lost'));

    held = true;
    const beforeSilent = sounds.length;
    ring = play({ nagSound: 'off' });
    finger('pointerdown', 180, 100);
    finger('pointermove', 100, 180);
    finger('pointermove', 20, 100);
    finger('pointermove', 100, 20);
    assert.ok(said('won'));
    assert.equal(sounds.length, beforeSilent);

    // Once let go the message leaves soon, and catching it on the way out keeps it.
    held = true;
    const run = ms => {
        const [id, entry] = [...waiting].find(([, waits]) => waits.ms === ms);
        waiting.delete(id);
        entry.run();
    };
    made.length = 0;
    waiting.clear();
    context.window.touchNag.show({ nagGame: 'off', nagCatch: 2 }, { moving: false, held: () => held });
    held = false;
    run(100);
    run(2000);
    const toy = made.find(node => node.listeners.pointerdown);
    toy.listeners.pointerdown({ pointerId: 9, clientX: 10, clientY: 10, preventDefault() {} });
    assert.ok(![...waiting.values()].some(entry => entry.ms === 0));
    toy.listeners.pointerup({ pointerId: 9 });
    assert.ok([...waiting.values()].some(entry => entry.ms === 2000));

    // A vertical pinch moves the message in depth; a sideways one still resizes it. Grabbing calms it.
    const pinch = to => {
        made.length = 0;
        context.window.touchNag.show({ nagGame: 'off', nagVibrate: 'off' }, { moving: false });
        const message = made.find(node => node.listeners.pointerdown);
        const send = (type, pointerId, clientX, clientY) =>
            message.listeners[type]({ pointerId, clientX, clientY, preventDefault() {} });
        send('pointerdown', 1, 100, 100);
        send('pointerdown', 2, ...to(100));
        send('pointermove', 2, ...to(40));
        return { frame: made.find(node => String(node.style.cssText).includes('translate:0 -50%')),
            tilted: made.find(node => String(node.style.cssText).startsWith('rotate:')) };
    };
    const lowered = pinch(gap => [100, 100 + gap]);
    assert.equal(lowered.frame.style.zIndex, -20);
    assert.equal(lowered.tilted.style.scale, 0.55);
    assert.equal(pinch(gap => [100 + gap, 100]).frame.style.zIndex, 10);

    // A surprise re-rolls into settings the server accepts, and leaves the off switches alone.
    for (let i = 0; i < 100; i++) {
        const rolled = context.window.touchNag.roll({ nagMix: 'all', nagScreen: 'none', nagSound: 'random' });
        assert.equal(config.valid(JSON.parse(JSON.stringify(rolled))), true);
        assert.equal(rolled.nagScreen, 'none');
        assert.ok(!['random', 'off'].includes(rolled.nagSound) && rolled.nagShape !== 'random');
    }
});
