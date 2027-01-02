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
        body: { style: { getPropertyValue: () => '' }, classList: { contains: () => state.personal } },
        get hidden() { return state.hidden; },
        getElementById: () => state.ready
            ? { childElementCount: 1, textContent: 'נקה', className: 'items', style: { setProperty() {} } } : null,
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

test('personal startup waits for its session or registration instead of nonexistent kiosk controls', () => {
    const { state, window } = load();
    state.personal = true;
    state.ready = true;
    window.latestUiConfig = {};
    state.advance(500);
    assert.equal(state.revealed, false);
    window.personalPageLoaded = true;
    state.advance(250);
    assert.equal(state.revealed, true);
});

test('the shared loader skips hidden-page work and resumes when visible', () => {
    const { state } = load();
    state.hidden = true;
    state.advance(6100);
    assert.equal(state.revealed, false);
    state.hidden = false;
    state.advance(50);
    assert.equal(state.revealed, true);
});

test('initial appearance applies selected personal colors before the asynchronous app starts', () => {
    const properties = new Map();
    const calls = [];
    const config = { theme: 'copy1', backgroundMode: 'static',
        personalColors: { primary: '#112233', background: '#445566' } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/initial-appearance.js'), 'utf8'), {
        document: { getElementById: () => ({ textContent: JSON.stringify(config) }),
            body: { style: { setProperty: (key, value) => properties.set(key, value) },
                classList: { add: value => calls.push(value) } } },
        applyTheme: value => calls.push(value), applyBackgroundMode: value => calls.push(value),
        applyUiConfig: () => calls.push('config'), console
    });
    assert.deepEqual(calls, ['copy1', 'static', 'config', 'personal-custom-colors']);
    assert.equal(properties.get('--personal-background'), '#445566');
    assert.equal(properties.get('--buttonYes'), '#112233');
});
