const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const loaderConfig = require('../module/tools/loaderConfig');

test('loading texts are a list with one text per line', () => {
    assert.equal(loaderConfig.valid({ textHe: 'א'.repeat(50) + '\n' + 'ב'.repeat(50) }), true);
    assert.equal(loaderConfig.valid({ textHe: 'קצר\n' + 'א'.repeat(61) }), false);
    const picked = new Set(Array.from({ length: 200 }, () => loaderConfig.pickText('one\n\n two \n')));
    assert.deepEqual([...picked].sort(), ['one', 'two']);
    assert.equal(loaderConfig.pickText(''), '');
});

function load() {
    const state = { now: 0, ready: false, revealed: false };
    let tick;
    const window = {
        setInterval: callback => { tick = callback; },
        clearInterval: () => { tick = null; },
        setTimeout() {}
    };
    const document = {
        documentElement: { style: { setProperty() {} }, classList: { add: () => { state.revealed = true; } } },
        getElementById: () => state.ready ? { childElementCount: 1, textContent: 'נקה', className: 'items' } : null,
        querySelectorAll: () => []
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/page-loader.js'), 'utf8'),
        { window, document, Date: { now: () => state.now } });
    state.advance = milliseconds => {
        for (let elapsed = 0; elapsed < milliseconds && tick; elapsed += 50) {
            state.now += 50;
            tick();
        }
    };
    return { state, window };
}

test('the kiosk is revealed only after every part is in place', () => {
    const { state, window } = load();
    window.latestUiConfig = {};
    state.advance(1000);
    assert.equal(state.revealed, false);
    state.ready = true;
    state.advance(100);
    assert.equal(state.revealed, false);
    state.advance(200);
    assert.equal(state.revealed, true);
});

test('the kiosk is revealed after a time limit when a part never arrives', () => {
    const { state } = load();
    state.advance(5900);
    assert.equal(state.revealed, false);
    state.advance(200);
    assert.equal(state.revealed, true);
});
