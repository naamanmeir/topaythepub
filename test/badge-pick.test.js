const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Plays the real script on a stub page, dragging the basket over chosen pieces.
function createGame(storage = {}, look = {}, failSave = false, personal = false) {
    const listeners = {};
    let pieces = [];
    const listen = (type, handler) => { listeners[type] = handler; };
    const node = () => ({
        style: {}, children: [], textContent: '',
        append(child) { this.children.push(child); },
        setAttribute() {},
        querySelector: () => null,
        remove() { pieces = pieces.filter(piece => piece !== this); }
    });
    const badge = { isConnected: true, classList: { add() {}, remove() {} },
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 20, height: 20, bottom: 20 }) };
    const window = {
        gameRegistry: require('../public/js/game-registry'),
        innerWidth: 400, innerHeight: 700, navigator: {}, performance: { now: () => 0 },
        latestUiConfig: { nameInvite: { pick: 'fruit', pickCount: 4, pickLevels: true, ...look } },
        localStorage: { getItem: key => storage[key] ?? null, setItem: (key, value) => { storage[key] = value; } },
        requestAnimationFrame: () => 1, cancelAnimationFrame() {},
        matchMedia: () => ({ matches: true }),
        addEventListener: listen,
        document: {
            documentElement: { lang: 'he' }, body: { dataset: {}, append() {} },
            addEventListener: listen,
            createElement() {
                const made = node();
                pieces.push(made);
                return made;
            }
        }
    };
    const requests = [];
    const urls = [];
    const errors = [];
    const notices = [];
    let level = JSON.parse(storage.badgePickLevels || '{}')[7] || 1;
    let best = JSON.parse(storage.badgePickBest || '{}')[7] || 0;
    let total = 0;
    window.showOrderNotice = message => notices.push(message);
    window.fetch = async (url, options) => {
        urls.push(url);
        if (!options.method) return { ok: true, json: async () => [{ game: 'picking', level, best, total }] };
        const body = JSON.parse(options.body);
        requests.push(body);
        const scored = window.gameRegistry.games.picking.score(body.round, {}, {
            level, pickCount: look.pickCount || 4, pickHearts: look.pickHearts ?? 3
        });
        if (!scored || failSave) return { ok: false, status: 500 };
        best = Math.max(best, scored.score);
        total += scored.score;
        if (scored.cleared) level++;
        return { ok: true, json: async () => ({ ...scored, best, total, level }) };
    };
    let customer = 7;
    let active = true;
    if (personal) window.badgePickAdapter = {
        launcher: '#balance', customerId: () => customer, active: () => active,
        settings: () => window.latestUiConfig.nameInvite,
        loadScores: async () => (await window.fetch('/personal/api/picking-scores', {})).json(),
        saveRound: async (customerId, round) => {
            const response = await window.fetch('/personal/api/game-score', { method: 'POST',
                body: JSON.stringify({ customerId, game: 'picking', round }) });
            if (!response.ok) throw new Error('Save failed');
            return response.json();
        },
        notice: message => notices.push(message)
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/badge-pick.js'), 'utf8'),
        { window, currentUserLogged: personal ? undefined : { id: 7 }, console: { error: (...args) => errors.push(args), warn() {} }, setTimeout: () => 0, clearTimeout() {} });
    const event = (x, y) => ({ pointerId: 1, button: 0, clientX: x, clientY: y, preventDefault() {},
        target: { closest: selector => selector === (personal ? '#balance' : '#userIndic p.indicHint.logged') ? badge : null } });
    return {
        window,
        plan: window.badgePick.plan,
        storage,
        requests, errors, notices, urls,
        customer: value => { customer = value; }, active: value => { active = value; },
        fire: (type, event = {}) => listeners[type](event),
        load: () => window.badgePick.loadScores(7),
        settled: () => new Promise(resolve => setImmediate(resolve)),
        pieces: () => pieces.filter(piece => piece.className?.startsWith('pickFruit')),
        press() { listeners.pointerdown(event(10, 10)); listeners.pointermove(event(-500, -500)); },
        touch(piece) {
            const [x, y] = piece.style.translate.split(' ').map(parseFloat);
            listeners.pointermove(event(x, y + 36));
        }
    };
}

test('a cleared round moves that customer up a level after saving on the server', async () => {
    const game = createGame();
    await game.load();
    game.press();
    assert.equal(game.pieces().length, 4);
    for (const piece of game.pieces()) game.touch(piece);
    await game.settled();
    assert.deepEqual(JSON.parse(game.storage.badgePickLevels), { 7: 2 });
    game.press();
    assert.equal(JSON.parse(game.storage.badgePickLevels)[7], 2);
});

test('quick picks build a combo and the server best score is kept', async () => {
    const game = createGame();
    await game.load();
    game.press();
    for (const piece of game.pieces()) game.touch(piece);
    await game.settled();
    assert.deepEqual(JSON.parse(game.storage.badgePickBest), { 7: 10 + 15 + 20 + 25 });
    assert.equal(game.requests[0].game, 'picking');
    assert.equal(game.requests[0].customerId, 7);
    assert.equal(game.requests[0].round.events.length, 4);
    assert.equal(game.requests[0].round.score, undefined);
});

test('a worm costs points, and the last heart snaps the vine without a level up', async () => {
    const game = createGame({ badgePickLevels: '{"7":3}' }, { pickHearts: 1 });
    await game.load();
    game.press();
    const fruit = game.pieces().find(piece => piece.textContent !== '🐛' && !piece.className.includes('gold'));
    const bug = game.pieces().find(piece => piece.textContent === '🐛');
    game.touch(fruit);
    game.touch(bug);
    await game.settled();
    // 10 for the fruit, then the bite takes all of it (never below zero) and the round is over.
    assert.equal(JSON.parse(game.storage.badgePickBest)[7], 0);
    assert.equal(game.pieces().length, 0);
    assert.equal(JSON.parse(game.storage.badgePickLevels)[7], 3);
});

test('higher levels add movement, bugs that spill fruit, and a time limit', async () => {
    const game = createGame({ badgePickLevels: '{"7":3}' });
    await game.load();
    const { motion, bugs, seconds } = game.plan(6, 6);
    assert.ok(motion !== 'still' && bugs > 0 && seconds > 0);
    assert.equal(game.plan(1, 6).bugs, 0);

    game.press();
    const bug = game.pieces().find(piece => piece.textContent === '🐛');
    const fruit = game.pieces().find(piece => piece !== bug);
    const total = game.pieces().length;
    game.touch(fruit);
    game.touch(bug);
    // The picked fruit is back on the screen and the bug is gone.
    assert.equal(game.pieces().length, total - 1);
    assert.ok(game.pieces().every(piece => piece.textContent !== '🐛'));
});

test('server write failures are shown and do not advance cached progress', async () => {
    const game = createGame({}, {}, true);
    await game.load();
    game.press();
    for (const piece of game.pieces()) game.touch(piece);
    await game.settled();
    assert.equal(JSON.parse(game.storage.badgePickLevels)[7], 1);
    assert.equal(JSON.parse(game.storage.badgePickBest)[7], 0);
    assert.equal(game.errors.length, 1);
    assert.ok(game.notices.includes('הניקוד לא נשמר'));
});

test('server progress remains playable when local storage is unavailable', async () => {
    const game = createGame();
    game.window.localStorage.getItem = game.window.localStorage.setItem = () => { throw new Error('Storage blocked'); };
    await game.load();
    for (let round = 0; round < 2; round++) {
        game.press();
        for (const piece of game.pieces()) game.touch(piece);
        await game.settled();
    }
    assert.equal(game.requests.length, 2);
    assert.equal(game.requests[1].round.level, 2);
    assert.equal(game.errors.length, 0);
});

test('an older score read cannot overwrite a newly saved round', async () => {
    const game = createGame();
    await game.load();
    game.press();
    const fetch = game.window.fetch;
    let resolveRead;
    game.window.fetch = (url, options) => options.method ? fetch(url, options)
        : new Promise(resolve => { resolveRead = resolve; });
    const reading = game.load();
    await game.settled();
    for (const piece of game.pieces()) game.touch(piece);
    await game.settled();
    resolveRead({ ok: true, json: async () => [{ game: 'picking', best: 0, level: 1 }] });
    await reading;
    assert.equal(JSON.parse(game.storage.badgePickLevels)[7], 2);
    assert.equal(JSON.parse(game.storage.badgePickBest)[7], 70);
});

test('a failed initial score load is visible and can be retried by playing', async () => {
    const game = createGame();
    const fetch = game.window.fetch;
    game.window.fetch = async () => ({ ok: false, status: 503 });
    await game.load();
    assert.equal(game.errors.length, 1);
    assert.ok(game.notices.includes('הניקוד לא נשמר'));
    game.window.fetch = fetch;
    game.press();
    await game.settled();
    game.press();
    assert.equal(game.pieces().length, 4);
});

test('the shared engine launches from personal credit and saves through personal APIs without a kiosk customer', async () => {
    const game = createGame({}, {}, false, true);
    await game.load();
    game.press();
    assert.equal(game.pieces().length, 4);
    for (const piece of game.pieces()) game.touch(piece);
    await game.settled();
    assert.deepEqual(game.urls, ['/personal/api/picking-scores', '/personal/api/game-score']);
    assert.equal(game.requests[0].customerId, 7);
    assert.equal(JSON.parse(game.storage.badgePickLevels)[7], 2);
    assert.equal(JSON.parse(game.storage.badgePickBest)[7], 70);
});

test('personal picking cannot launch when unavailable and cancels without saving on logout or hidden pages', async () => {
    for (const interruption of ['logout', 'hidden', 'escape']) {
        const game = createGame({}, {}, false, true);
        await game.load();
        game.active(false);
        game.press();
        assert.equal(game.pieces().length, 0);
        game.active(true);
        game.press();
        game.touch(game.pieces()[0]);
        if (interruption === 'logout') {
            game.customer(null);
            game.fire('pointermove', { pointerId: 1 });
        } else if (interruption === 'hidden') {
            game.window.document.hidden = true;
            game.fire('visibilitychange');
        } else game.fire('keydown', { key: 'Escape' });
        game.fire('pointerup', { pointerId: 1 });
        await game.settled();
        assert.equal(game.requests.length, 0);
    }
});

test('active fruit movement is throttled to power-saving FPS and stops when resting', async () => {
    const game = createGame({ badgePickLevels: '{"7":2}' }, {}, false, true);
    await game.load();
    game.window.matchMedia = () => ({ matches: false });
    game.window.powerSaver = { level: 'eco', resting: false, limits: () => ({ fps: 30 }) };
    const frames = [];
    game.window.requestAnimationFrame = callback => { frames.push(callback); return frames.length; };
    game.press();
    const fruit = game.pieces()[0];
    const position = fruit.style.translate;
    frames.at(-1)(20);
    assert.equal(fruit.style.translate, position);
    frames.at(-1)(40);
    assert.notEqual(fruit.style.translate, position);
    const scheduled = frames.length;
    game.window.powerSaver.resting = true;
    frames.at(-1)(80);
    assert.equal(frames.length, scheduled);
    assert.equal(game.requests.length, 0);
});
