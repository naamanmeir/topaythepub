const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const registry = require('../public/js/game-registry');

const lasso = registry.games.lasso;
const settings = registry.settings({}, 'lasso');
const productIds = [1, 2, 3];
const play = picks => lasso.score({ picks }, settings, { productIds });

test('a lasso round earns points, a quick combo and the all-products bonus', () => {
    assert.deepEqual(play([{ id: 1, at: 100 }, { id: 2, at: 5000 }]),
        { score: 20, items: 2, combo: 1, all: false });
    assert.deepEqual(play([{ id: 1, at: 100 }, { id: 2, at: 600 }, { id: 3, at: 900 }]),
        { score: 10 + 15 + 20 + 50, items: 3, combo: 3, all: true });
});

test('impossible rounds are refused', () => {
    for (const picks of [[], [{ id: 1, at: 1 }, { id: 1, at: 2 }], [{ id: 9, at: 1 }],
        [{ id: 1, at: 500 }, { id: 2, at: 100 }], [{ id: 1, at: -1 }], 'x']) {
        assert.equal(play(picks), null);
    }
});

test('saved game settings are validated and can switch games off', () => {
    assert.equal(registry.valid({ enabled: true, games: { lasso: { pointsPerItem: 20, look: 'vine' } } }), true);
    assert.equal(registry.valid({ games: { lasso: { pointsPerItem: 5000 } } }), false);
    assert.equal(registry.valid({ games: { chess: {} } }), false);
    assert.equal(registry.settings({ enabled: false }, 'lasso').enabled, false);
});

test('picking scores are calculated from events and validate progress, traps and bonuses', () => {
    const picking = registry.games.picking;
    const context = { level: 1, pickCount: 3, pickHearts: 3 };
    const round = { level: 1, events: [0, 1, 2].map(at => ({ type: 'pick', gold: false, at })),
        cleared: true, secondsLeft: 0 };
    assert.deepEqual(picking.score(round, {}, context), { score: 45, items: 3, combo: 3, level: 1, cleared: true, all: true });
    for (const invalid of [
        { ...round, level: 2 }, { ...round, secondsLeft: 1 }, { ...round, cleared: false },
        { ...round, events: [{ type: 'pick', at: 1, gold: true }] },
        { ...round, events: [{ type: 'worm', at: 1 }] },
        { ...round, events: [{ type: 'pick', at: 2, gold: false }, { type: 'pick', at: 1, gold: false }] }
    ]) assert.equal(picking.score(invalid, {}, context), null);
    const higher = { level: 3, pickCount: 3, pickHearts: 1 };
    assert.equal(picking.score({ level: 3, events: [{ type: 'pick', gold: false, at: 0 }, { type: 'worm', at: 1 }],
        cleared: false, secondsLeft: 0 }, {}, higher).score, 0);
});

test('shared scoring serializes overlapping kiosk/personal rounds against the latest customer progress', async () => {
    const scoring = require('../module/tools/gameScoring');
    let level = 1;
    let writes = 0;
    const db = {
        dbGetGameScores: async () => [{ game: 'picking', level }],
        dbAddGameScore: async (id, game, result) => {
            writes++;
            level = result.level + Number(result.cleared);
            return { best: result.score, total: result.score, level };
        }
    };
    const config = { nameInvite: { pick: 'fruit', pickCount: 3, pickLevels: true } };
    const round = { level: 1, events: [0, 100, 200].map(at => ({ type: 'pick', gold: false, at })),
        cleared: true, secondsLeft: 0 };
    const results = await Promise.all([scoring.record(db, config, 71, 'picking', round),
        scoring.record(db, config, 71, 'picking', round)]);
    assert.deepEqual(results.map(result => result.status), [200, 400]);
    assert.equal(results[0].body.score, 45);
    assert.equal(results[1].body.error, 'invalid_round');
    assert.equal(level, 2);
    assert.equal(writes, 1);
});

test('shared scoring surfaces database failures without poisoning later customer rounds', async () => {
    const scoring = require('../module/tools/gameScoring');
    let fail = true;
    const db = {
        dbGetGameScores: async () => {
            if (fail) throw new Error('score read failed');
            return [];
        },
        dbAddGameScore: async () => ({ best: 10, total: 10, level: 1 })
    };
    const round = { level: 1, events: [{ type: 'pick', gold: false, at: 0 }], cleared: false, secondsLeft: 0 };
    await assert.rejects(scoring.record(db, {}, 72, 'picking', round), /score read failed/);
    fail = false;
    assert.equal((await scoring.record(db, {}, 72, 'picking', round)).status, 200);
});

test('scores are saved per customer and deleted with them, on an isolated MariaDB', { timeout: 60000 }, async t => {
    if (spawnSync('mariadbd', ['--version'], { stdio: 'ignore' }).error ||
        spawnSync('mariadb-install-db', ['--version'], { stdio: 'ignore' }).error) {
        return t.skip('MariaDB server tools are unavailable');
    }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'games-db-'));
    const data = path.join(dir, 'data');
    const socket = path.join(dir, 'db.sock');
    let server;
    let db;
    let connection;
    try {
        execFileSync('mariadb-install-db', ['--no-defaults', `--datadir=${data}`,
            '--auth-root-authentication-method=normal', '--skip-test-db'], { stdio: 'pipe' });
        server = spawn('mariadbd', ['--no-defaults', `--user=${os.userInfo().username}`, `--datadir=${data}`,
            `--socket=${socket}`, '--skip-networking', '--skip-log-bin', '--innodb-buffer-pool-size=16M'],
        { stdio: 'ignore' });
        for (let attempt = 0; ; attempt++) {
            try { await fs.access(socket); break; }
            catch (error) {
                if (attempt === 100) throw error;
                await delay(100);
            }
        }
        const mariadbPath = require.resolve('mariadb');
        const mariadb = require(mariadbPath);
        const isolated = options => ({ ...options, host: undefined, port: undefined, socketPath: socket, user: 'root', password: '' });
        require.cache[mariadbPath].exports = {
            ...mariadb, createPool: options => mariadb.createPool(isolated(options)),
            createConnection: options => mariadb.createConnection(isolated(options))
        };
        Object.assign(process.env, {
            DB_DB: 'games_test', DB_HOST: 'unused', DB_USER: 'unused', DB_PASSWORD: '',
            DB_TABLE_CLIENTS: 'clients', DB_TABLE_ORDERS: 'orders', DB_TABLE_PRODUCTS: 'products',
            DB_TABLE_USERS: 'users', DB_TABLE_SESSIONS: 'sessions', DB_TABLE_POSTS: 'posts', DB_TABLE_FACTS: 'facts',
            DEFAULTADMIN: '', DEFAULTADMINPASS: ''
        });
        db = require('../module/database/db');
        await db.dbInitSchema();
        connection = await mariadb.createConnection({ socketPath: socket, user: 'root', database: 'games_test' });
        const added = await connection.query("INSERT INTO clients (name, nick, account) VALUES ('Test', 'T', 1)");
        const clientId = Number(added.insertId);
        assert.deepEqual(await db.dbGetGameScores(clientId), []);
        const round = score => db.dbAddGameScore(clientId, 'lasso', { score, items: 2, combo: 2 });
        assert.deepEqual(await round(30), { rounds: 1, total: 30, best: 30, isBest: false });
        assert.deepEqual(await round(75), { rounds: 2, total: 105, best: 75, isBest: true });
        assert.deepEqual(await db.dbGetGameScores(clientId), [{ game: 'lasso', rounds: 2, total: 105, best: 75 }]);
        assert.equal(await db.dbAddGameScore(clientId + 1, 'lasso', { score: 1, items: 1, combo: 1 }), null);
        await db.dbAddGameScore(clientId, 'picking', { score: 45, items: 3, combo: 3, level: 1, cleared: true });
        assert.deepEqual((await db.dbGetGameScores(clientId)).find(score => score.game === 'picking'),
            { game: 'picking', rounds: 1, total: 45, best: 45, level: 2 });
        const other = Number((await connection.query("INSERT INTO clients (name, nick, account) VALUES ('Other', 'O', 1)")).insertId);
        await db.dbAddGameScore(other, 'lasso', { score: 500, items: 3, combo: 3 });
        assert.equal((await db.dbGetGameScores(clientId))[0].best, 75);
        await db.dbDeleteClient(clientId);
        assert.deepEqual(await db.dbGetGameScores(clientId), []);
        assert.equal((await db.dbGetGameScores(other))[0].best, 500);
    } finally {
        await connection?.end();
        await db?.dbClose();
        server?.kill();
        if (server && server.exitCode === null) await new Promise(resolve => server.once('exit', resolve));
        await fs.rm(dir, { recursive: true, force: true });
    }
});
