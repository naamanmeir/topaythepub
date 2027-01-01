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

test('the header animation starts on the button and follows a swipe until release', () => {
    const listeners = {};
    let frames = 0;
    const pressed = new Set();
    const header = { classList: { add: c => pressed.add(c), remove: c => pressed.delete(c) } };
    const canvas = { style: {}, setAttribute() {}, getContext: () => ({ setTransform() {} }) };
    const context = {
        window: { addEventListener: (type, listener) => { listeners[type] = listener; }, innerWidth: 360, innerHeight: 700 },
        document: { body: { dataset: {}, append() {} }, createElement: () => canvas },
        performance, requestAnimationFrame: () => ++frames && 1
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/touch-forest'), 'utf8'), context);
    const event = { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 30,
        target: { closest: () => header } };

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
    assert.equal(config.valid({ dragReach: 700 }), false);
    assert.equal(config.valid({ dragStyle: 'bear' }), true);
    assert.equal(config.valid({ dragStyle: 'fire' }), false);
    assert.equal(config.valid({ dragMode: 'jump' }), false);
    assert.equal(config.valid({ followCount: 2.5 }), false);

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
