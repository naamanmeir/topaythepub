const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const userPage = require('../module/html/content/userPage');
const windowConfig = require('../module/tools/userWindowConfig');
const ui = require('../ui/en.json').ui[0];

function mock(relativePath, exports) {
    const filename = require.resolve(relativePath);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

let config = { userWindow: {}, nameInvite: { pick: 'fruit', pickCount: 3, pickHearts: 3, pickLevels: true } };
let scoresFail = false;
const scoreQueries = [];
const saved = new Map();
mock('../module/tools/uiConfigStore', {
    getConfig: () => structuredClone(config),
    setConfig: next => { config = next; return structuredClone(config); }
});
mock('../module/database/db', {
    dbGetClientDetailsById: async id => Number(id) === 1 || Number(id) === 2
        ? [{ id: Number(id), name: `Player ${id}`, nick: 'P', account: 1 }] : [],
    dbGetClientInfoById: async () => [],
    dbRecordKioskLogin: async () => {},
    dbGetProducts: async () => [{ itemid: 1 }, { itemid: 2 }, { itemid: 3 }],
    dbGetGameScores: async id => {
        scoreQueries.push(Number(id));
        if (scoresFail) throw new Error('score read failed');
        return structuredClone(saved.get(Number(id)) || []);
    },
    dbAddGameScore: async (id, game, result) => {
        const scores = saved.get(id) || [];
        const prior = scores.find(score => score.game === game);
        const summary = { game, rounds: (prior?.rounds || 0) + 1,
            best: Math.max(prior?.best || 0, result.score), total: (prior?.total || 0) + result.score,
            ...(game === 'picking' ? { level: result.level + Number(result.cleared) } : {}) };
        saved.set(id, [...scores.filter(score => score.game !== game), summary]);
        return { ...summary, isBest: Boolean(prior && result.score > prior.best) };
    }
});
mock('../module/hardware/rgbPresence', { kioskLogin: id => ({ id }), notify() {} });
mock('../module/hardware/interactions', { triggerEvent: async () => {} });
mock('../routes/router_client_events', { sendEvents() {} });

let server;
let base;
let directory;
let audit;
test.before(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'user-game-scores-'));
    audit = require('../module/tools/auditLog').createAuditLog(path.join(directory, 'audit.jsonl'));
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.sessionID = req.get('x-session') || 'score-player';
        req.session = { lang: 'en', userid: 'tester', userclass: 0 };
        next();
    });
    app.use(audit.middleware);
    app.use('/client', require('../routes/router_client'));
    app.use('/manage', require('../routes/router_manage'));
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
});
const post = (url, body, session = 'score-player') => fetch(base + url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, 'x-session': session },
    body: JSON.stringify(body)
});
const profile = scores => ({ id: 1, name: 'Player', nick: 'P', account: 1, gameScores: scores });

test('compact user badges show both games, selected metrics and optional rounds and level', () => {
    const scores = [{ game: 'lasso', rounds: 3, best: 1200, total: 3400 },
        { game: 'picking', rounds: 2, best: 70, total: 120, level: 3 }];
    const html = userPage.buildHtml(ui, profile(scores), []);
    assert.match(html, /class="userGameScores" aria-label="Game scores"/);
    assert.equal((html.match(/class="userGameBadge"/g) || []).length, 2);
    assert.match(html, /Lasso|Picking/);
    assert.match(html, /1,200|3,400/);
    assert.match(html, /Level/);
    assert.doesNotMatch(html, />Rounds</);
    const onlyBest = userPage.buildHtml(ui, profile(scores), [], { gameScoreDetails: 'best', showGameLevel: false });
    assert.doesNotMatch(onlyBest, />Points<|>Level</);
    const total = userPage.buildHtml(ui, profile(scores), [], { gameScoreDetails: 'total', showGameRounds: true });
    assert.doesNotMatch(total, />Best</);
    assert.match(total, />Rounds</);
    const escaped = userPage.buildHtml({ ...ui, gameLassoName: '<script>bad()</script>' }, profile(scores), []);
    assert.match(escaped, /&lt;script&gt;/);
    assert.doesNotMatch(escaped, /<script>/);
});

test('empty, hidden and unregistered games have no score section; played zero-score rounds still show', () => {
    for (const scores of [[], [{ game: 'unknown', rounds: 1, best: 10, total: 10 }]]) {
        assert.doesNotMatch(userPage.buildHtml(ui, profile(scores), []), /userGameScores/);
    }
    const zero = [{ game: 'picking', rounds: 1, best: 0, total: 0, level: 1 }];
    assert.match(userPage.buildHtml(ui, profile(zero), []), /userGameScores/);
    assert.doesNotMatch(userPage.buildHtml(ui, profile(zero), [], { showGameScores: false }), /userGameScores/);
});

test('user page reads server scores for the requested customer and skips score reads when hidden', async () => {
    saved.set(1, [{ game: 'lasso', rounds: 2, best: 75, total: 105 }]);
    saved.set(2, [{ game: 'lasso', rounds: 1, best: 9999, total: 9999 }]);
    const response = await post('/client/getUserPage/', { id: 1, gameScores: [{ best: 9999 }] });
    assert.equal(response.status, 200);
    const html = await response.json();
    assert.match(html, /userGameScores/);
    assert.match(html, />75</);
    assert.doesNotMatch(html, /9,999/);
    assert.equal(scoreQueries.at(-1), 1);
    config.userWindow = { showGameScores: false };
    const count = scoreQueries.length;
    assert.doesNotMatch(await (await post('/client/getUserPage/', { id: 1 })).json(), /userGameScores/);
    assert.equal(scoreQueries.length, count);
    config.userWindow = {};
});

test('picking round scores and progress are server-saved and reads are scoped to the logged-in customer', async () => {
    assert.equal((await fetch(base + '/client/game-scores', { headers: { 'x-session': 'not-logged' } })).status, 401);
    assert.equal((await post('/client/userLogin/', { id: 1 })).status, 200);
    const round = { level: 1, events: [0, 1, 2].map(at => ({ type: 'pick', gold: false, at })),
        cleared: true, secondsLeft: 0, score: 999999 };
    assert.equal((await post('/client/game-score', { customerId: 2, game: 'picking', round })).status, 409);
    const response = await post('/client/game-score', { customerId: 1, game: 'picking', round });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.score, 45);
    assert.equal(result.level, 2);
    const scores = await (await fetch(base + '/client/game-scores?customerId=2')).json();
    assert.equal(scores.find(score => score.game === 'picking').best, 45);
    assert.equal(scores.some(score => score.best === 9999), false);
    assert.equal((await post('/client/game-score', { customerId: 1, game: 'picking', round })).status, 400);
    const html = await (await post('/client/getUserPage/', { id: 1 })).json();
    assert.match(html, /Picking|>45</);
    const { entries } = await audit.list();
    const actions = entries.filter(entry => entry.action === '/client/game-score' && entry.status === 200);
    assert.equal(actions.length, 1);
    assert.doesNotMatch(JSON.stringify(actions), /events|cleared|999999/);
});

test('user-window score controls save through existing audited configuration and reject invalid choices', async () => {
    const settings = { showGameScores: true, gameScoreDetails: 'best', showGameRounds: true, showGameLevel: false };
    assert.equal(windowConfig.valid(settings), true);
    assert.equal((await post('/manage/ui-config', { userWindow: settings })).status, 200);
    assert.deepEqual(config.userWindow, settings);
    assert.equal((await post('/manage/ui-config', { userWindow: { gameScoreDetails: 'invalid' } })).status, 400);
    assert.equal((await post('/manage/ui-config', { userWindow: { showGameScores: 'true' } })).status, 400);
    assert.deepEqual(config.userWindow, settings);
    const { entries } = await audit.list();
    const edits = entries.filter(entry => entry.action === '/manage/ui-config' && entry.status === 200);
    assert.equal(edits.length, 1);
    assert.doesNotMatch(JSON.stringify(edits), /showGame|gameScoreDetails/);
    config.userWindow = {};
});

test('score read failures are surfaced rather than showing an empty successful profile', async () => {
    const originalError = console.error;
    const errors = [];
    console.error = (...args) => errors.push(args);
    scoresFail = true;
    try {
        assert.equal((await post('/client/getUserPage/', { id: 1 })).status, 500);
        assert.ok(errors.length > 0);
    } finally {
        scoresFail = false;
        console.error = originalError;
    }
});

test('name-field animation choices save through audited configuration without logging their contents', async () => {
    const original = structuredClone(config.nameInvite);
    const settings = { motion: 'subtle', effect: 'float', strength: 0.75, speed: 1.5,
        focusReact: 'both', react: 'none', sparkInterval: 6 };
    const before = (await audit.list()).entries.filter(entry => entry.action === '/manage/ui-config' && entry.status === 200).length;
    try {
        assert.equal((await post('/manage/ui-config', { nameInvite: settings })).status, 200);
        assert.deepEqual(config.nameInvite, settings);
        assert.equal((await post('/manage/ui-config', { nameInvite: { motion: 'invalid' } })).status, 400);
        assert.equal((await post('/manage/ui-config', { nameInvite: { strength: 20 } })).status, 400);
        assert.deepEqual(config.nameInvite, settings);
        const edits = (await audit.list()).entries.filter(entry => entry.action === '/manage/ui-config' && entry.status === 200);
        assert.equal(edits.length, before + 1);
        assert.doesNotMatch(JSON.stringify(edits), /nameInvite|focusReact|sparkInterval|strength/);
    } finally {
        config.nameInvite = original;
    }
});

test('product card and scrollbar settings save through the existing audited route', async () => {
    const original = structuredClone(config);
    const settings = { ...require('../public/js/product-cards').defaults,
        look: 'wood', scrollbar: 'rope', scrollSize: 28, scrollShow: 'scroll',
        scrollRailWidth: 64, scrollTrackWidth: 18, scrollColors: true, scrollThumbColor: '#336699',
        scrollOpacity: 0.6, scrollIdleOpacity: 0.2, scrollSide: 'right', scrollDecor: 'leaf',
        imageWidth: 85, imageFit: 'contain', cardPadding: 8, nameSize: 24,
        textColors: true, nameColor: '#123456', addSize: 48, badgePosition: 'top-right' };
    const before = (await audit.list()).entries.filter(entry => entry.action === '/manage/ui-config' && entry.status === 200).length;
    try {
        assert.equal((await post('/manage/ui-config', { productCards: settings })).status, 200);
        assert.deepEqual(config.productCards, settings);
        assert.equal((await post('/manage/ui-config', { productCards: { scrollSize: 100 } })).status, 400);
        assert.equal((await post('/manage/ui-config', { productCards: { scrollThumbColor: 'red; color: blue' } })).status, 400);
        assert.equal((await post('/manage/ui-config', { productCards: { imageWidth: 101 } })).status, 400);
        assert.equal((await post('/manage/ui-config', { productCards: { nameColor: 'red' } })).status, 400);
        assert.deepEqual(config.productCards, settings);
        const edits = (await audit.list()).entries.filter(entry => entry.action === '/manage/ui-config' && entry.status === 200);
        assert.equal(edits.length, before + 1);
        assert.doesNotMatch(JSON.stringify(edits), /productCards|scrollSize|scrollbar|scrollOpacity|scrollThumbColor|imageWidth|nameColor/);
    } finally {
        config = original;
    }
});
