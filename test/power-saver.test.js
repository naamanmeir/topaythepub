const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const power = require('../public/js/power-saver');

test('auto picks a saving level from the device, and a chosen level wins', () => {
    assert.equal(power.levelFor('auto', {}), 'eco');
    assert.equal(power.levelFor('auto', { battery: { level: 0.1, charging: false } }), 'saver');
    assert.equal(power.levelFor('auto', { battery: { level: 0.1, charging: true } }), 'eco');
    assert.equal(power.levelFor('auto', { saveData: true }), 'saver');
    assert.equal(power.levelFor('full', { saveData: true }), 'full');
    assert.equal(power.valid({ mode: 'saver', idle: 0 }), true);
    for (const bad of [null, { mode: 'turbo' }, { idle: -1 }, { idle: '30' }, { other: 1 }]) {
        assert.equal(power.valid(bad), false, JSON.stringify(bad));
    }
});

test('only endless animations freeze while the page is hidden or untouched', () => {
    const listeners = {};
    const animation = iterations => ({ playState: 'running', effect: { getTiming: () => ({ iterations }) },
        pause() { this.playState = 'paused'; }, play() { this.playState = 'running'; } });
    const endless = animation(Infinity);
    const once = animation(1);
    const classes = new Set();
    const timers = [];
    let now = 0;
    const context = {
        window: { addEventListener: (type, listener) => { listeners[type] = listener; },
            document: { hidden: false, getAnimations: () => [endless, once],
                documentElement: { dataset: {}, classList: { toggle: (name, on) => classes[on ? 'add' : 'delete'](name) } },
                createElement: () => ({}), head: { append() {} },
                addEventListener: (type, listener) => { listeners[type] = listener; } } },
        Date: { now: () => now }, setTimeout: (run, wait) => timers.push({ run, wait }), clearTimeout() {}
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/power-saver'), 'utf8'), context);
    assert.equal(context.window.powerSaver.level, 'eco');
    assert.equal(timers.at(-1).wait, 30000);

    now = 30000;
    timers.at(-1).run();
    assert.ok(classes.has('power-rest'));
    assert.deepEqual([endless.playState, once.playState], ['paused', 'running']);
    listeners.pointerdown();
    assert.equal(endless.playState, 'running');

    context.window.document.hidden = true;
    listeners.visibilitychange();
    assert.equal(endless.playState, 'paused');
});
