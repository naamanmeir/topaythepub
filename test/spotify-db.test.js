const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

test('Spotify queue and locks work against an isolated MariaDB instance', { timeout: 60000 }, async t => {
    if (spawnSync('mariadbd', ['--version'], { stdio: 'ignore' }).error ||
        spawnSync('mariadb-install-db', ['--version'], { stdio: 'ignore' }).error) {
        return t.skip('MariaDB server tools are unavailable');
    }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotify-db-'));
    const data = path.join(dir, 'data');
    const socket = path.join(dir, 'db.sock');
    let server;
    let db;
    let connection;
    try {
        await fs.mkdir(data);
        execFileSync('mariadb-install-db', ['--no-defaults', `--datadir=${data}`,
            '--auth-root-authentication-method=normal', '--skip-test-db'], { stdio: 'pipe' });
        server = spawn('mariadbd', ['--no-defaults', `--user=${os.userInfo().username}`, `--datadir=${data}`,
            `--socket=${socket}`, `--pid-file=${path.join(dir, 'db.pid')}`, '--skip-networking',
            '--skip-log-bin', '--innodb-buffer-pool-size=16M'], { stdio: ['ignore', 'ignore', 'pipe'] });
        let output = '';
        server.stderr.on('data', chunk => { output += chunk; });
        for (let attempt = 0; attempt < 100; attempt++) {
            if (server.exitCode !== null) throw new Error(`Isolated MariaDB exited: ${output}`);
            try { await fs.access(socket); break; }
            catch (error) {
                if (error.code !== 'ENOENT') throw error;
                if (attempt === 99) throw new Error('Isolated MariaDB did not start');
                await delay(100);
            }
        }
        const mariadbPath = require.resolve('mariadb');
        const mariadb = require(mariadbPath);
        const connect = mariadb.createConnection;
        const createPool = mariadb.createPool;
        const isolated = options => ({ ...options, host: undefined, port: undefined, socketPath: socket, user: 'root', password: '' });
        require.cache[mariadbPath].exports = {
            ...mariadb, createPool: options => createPool(isolated(options)),
            createConnection: options => connect(isolated(options))
        };
        Object.assign(process.env, {
            DB_DB: 'spotify_test', DB_HOST: 'unused', DB_USER: 'unused', DB_PASSWORD: '',
            DB_TABLE_CLIENTS: 'clients', DB_TABLE_ORDERS: 'orders', DB_TABLE_PRODUCTS: 'products',
            DB_TABLE_USERS: 'users', DB_TABLE_SESSIONS: 'sessions', DB_TABLE_POSTS: 'posts', DB_TABLE_FACTS: 'facts',
            DEFAULTADMIN: '', DEFAULTADMINPASS: '', SPOTIFY_CLIENT_ID: '', APP_PORT_ROLE: 'main'
        });
        db = require('../module/database/db');
        await db.dbInitSchema();
        connection = await connect({ socketPath: socket, user: 'root', database: 'spotify_test' });
        const customer = await connection.query("INSERT INTO clients (name, nick, account) VALUES ('Test', 'T', 1)");
        const clientId = Number(customer.insertId);
        const playlist = 'A'.repeat(22);
        await db.dbSaveSpotifySettings({ enabled: true, deviceId: 'speaker', normalPlaylist: playlist, maxVolume: 70 });
        await db.dbSaveSpotifyPlaylist(clientId, playlist);
        const order = await db.dbPlaceLegacyOrder(clientId, 'Test', 5);
        const requests = await db.dbSpotifyRecentRequests();
        assert.equal(requests.length, 1);
        assert.equal(requests[0].orderId, String(order.insertId));
        await db.dbSpotifyWithLock(async store => {
            const job = await store.next();
            assert.equal(job.orderExists, true);
            assert.equal(job.playlistId, playlist);
            assert.equal(await db.dbSpotifyWithLock(async () => {}), false);
            assert.equal(await store.update(job, 'failed', { error: 'empty_playlist' }), true);
        });
        await db.dbSaveSpotifyPlaylist(clientId, 'C'.repeat(22));
        assert.equal(await db.dbSpotifyRetryRequest(Number(order.insertId)), true);
        await db.dbSpotifyWithLock(async store => {
            const job = await store.next();
            assert.equal(job.playlistId, 'C'.repeat(22));
            assert.equal(await store.update(job, 'playing', { trackUri: `spotify:track:${'B'.repeat(22)}`,
                snapshot: { deviceId: 'speaker' } }), true);
        });
        assert.equal((await db.dbSpotifyRecentRequests())[0].status, 'playing');
        await db.dbPlaceLegacyOrder(clientId, 'Second', 1);
        await db.dbSaveSpotifySettings({ enabled: false, deviceId: 'speaker', normalPlaylist: playlist, maxVolume: 70 });
        assert.equal((await db.dbSpotifyRecentRequests())[0].status, 'skipped');
        const generation = (await db.dbSpotifySettings()).authGeneration;
        await db.dbSpotifyClearData();
        assert.equal((await db.dbSpotifySettings()).authGeneration, generation + 1);
        assert.equal(await db.dbSpotifyPlaylist(clientId), null);
        assert.deepEqual(await db.dbSpotifyRecentRequests(), []);
        await connection.query('DROP TABLE orders_spotify_requests');
        await db.dbPlaceLegacyOrder(clientId, 'Another', 3);
        const rows = await connection.query('SELECT COUNT(*) AS count FROM orders');
        assert.equal(Number(rows[0].count), 3);
    } finally {
        if (connection) await connection.end();
        if (db) await db.dbClose();
        if (server && server.exitCode === null) {
            server.kill('SIGTERM');
            await new Promise(resolve => server.once('exit', resolve));
        }
        await fs.rm(dir, { recursive: true, force: true });
    }
});
