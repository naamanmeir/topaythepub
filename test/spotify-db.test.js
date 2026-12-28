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
        const audits = [];
        let auditFailure = false;
        t.mock.method(console, 'error', () => {});
        t.mock.method(require('../module/tools/auditLog'), 'recordAction', async entry => {
            if (auditFailure) throw new Error('audit unavailable');
            audits.push(entry);
        });
        db = require('../module/database/db');
        await db.dbInitSchema();
        connection = await connect({ socketPath: socket, user: 'root', database: 'spotify_test' });
        const product = await connection.query("INSERT INTO products (itemname, price, itemimgpath, stock, itemorder) VALUES ('Tea', 7, 'img/items/1.png', 4, 1)");
        const productId = Number(product.insertId);
        const stockEvents = [];
        const editedProduct = [String(productId), 'Tea', '7', '1.png', '2', '1'];
        await db.dbEditProduct(editedProduct, async (id, stock) => {
            const rows = await connection.query('SELECT stock FROM products WHERE itemid = ?', [id]);
            stockEvents.push([id, stock, Number(rows[0].stock)]);
        });
        await db.dbEditProduct(editedProduct, async () => { throw new Error('Unchanged stock emitted an event'); });
        assert.deepEqual(stockEvents, [[productId, 2, 2]]);
        await assert.rejects(db.dbEditProduct(
            [String(productId), 'Tea', '7', '1.png', 'not-a-number', '1'],
            async () => { stockEvents.push('unexpected'); }
        ));
        assert.deepEqual(stockEvents, [[productId, 2, 2]]);
        assert.equal(Number((await connection.query('SELECT stock FROM products WHERE itemid = ?', [productId]))[0].stock), 2);
        const customer = await connection.query("INSERT INTO clients (name, nick, account) VALUES ('Test', 'T', 1)");
        const clientId = Number(customer.insertId);
        assert.equal(await db.dbCustomerRgbColor(clientId), null);
        await db.dbSetCustomerRgbColor(clientId, '#AABBCC');
        await db.dbSetCustomerRgbColor(clientId, '#aabbcc');
        assert.equal(await db.dbCustomerRgbColor(clientId), '#aabbcc');
        await db.dbSetCustomerRgbColor(clientId, null);
        assert.equal(await db.dbCustomerRgbColor(clientId), null);
        await assert.rejects(db.dbSetCustomerRgbColor(999999, '#aabbcc'), /Customer not found/);
        const playlist = 'A'.repeat(22);
        await db.dbSaveSpotifySettings({ deviceId: 'speaker', normalPlaylist: playlist, maxVolume: 70 });
        await db.dbSaveSpotifyPlaylist(clientId, playlist);
        assert.deepEqual((await db.dbSpotifyTestCustomers()).map(customer => customer.id), [clientId]);
        const playlistDetails = await db.dbSpotifyPlaylistDetails(clientId);
        assert.equal(playlistDetails.playlistId, playlist);
        assert.equal(playlistDetails.preference, 'share');
        await db.dbSaveSpotifyPlaylist(clientId, playlist, 'takeover');
        await db.dbSaveSpotifyPlaylist(clientId, playlist);
        assert.equal((await db.dbSpotifyPlaylistDetails(clientId)).preference, 'takeover');
        await assert.rejects(db.dbSaveSpotifyPlaylist(clientId, playlist, 'invalid'), /Invalid Spotify playlist/);
        assert.ok(playlistDetails.updatedAt);
        assert.ok(playlistDetails.lastValidatedAt);
        await connection.query('UPDATE orders_spotify_settings SET enabled = 1');
        const order = await db.dbPlaceLegacyOrder(clientId, 'Test', 5);
        assert.deepEqual(await db.dbSpotifyRecentRequests(), []);
        await connection.query('ALTER TABLE orders_spotify_requests DROP COLUMN request_source, DROP COLUMN playback_timing');
        await connection.query('ALTER TABLE orders_spotify_requests DROP COLUMN playback_policy');
        await connection.query('ALTER TABLE orders_spotify_playlists DROP COLUMN playback_preference');
        await connection.query('INSERT INTO orders_spotify_requests (order_id, client_id, playlist_id) VALUES (?, ?, ?)',
            [order.insertId, clientId, playlist]);
        const playing = await db.dbPlaceLegacyOrder(clientId, 'Playing', 1);
        await connection.query("INSERT INTO orders_spotify_requests (order_id, client_id, playlist_id, status) VALUES (?, ?, ?, 'playing')",
            [playing.insertId, clientId, playlist]);
        await connection.query(`ALTER TABLE orders_spotify_requests DROP PRIMARY KEY, DROP INDEX spotify_order,
            DROP COLUMN request_id, MODIFY order_id BIGINT NOT NULL PRIMARY KEY`);
        auditFailure = true;
        await assert.rejects(db.dbInitSchema(), /audit unavailable/);
        assert.equal((await connection.query('SELECT enabled FROM orders_spotify_settings'))[0].enabled, 1);
        assert.equal((await connection.query('SELECT status FROM orders_spotify_requests WHERE order_id = ?', [order.insertId]))[0].status, 'pending');
        auditFailure = false;
        await db.dbInitSchema();
        assert.equal((await db.dbSpotifyPlaylistDetails(clientId)).preference, 'share');
        const requests = await db.dbSpotifyRecentRequests();
        assert.equal(requests.length, 2);
        assert.equal(requests.find(item => item.orderId === String(order.insertId)).error, 'automatic_retired');
        assert.equal(requests.find(item => item.orderId === String(playing.insertId)).status, 'playing');
        assert.equal((await connection.query('SELECT enabled FROM orders_spotify_settings'))[0].enabled, 0);
        assert.ok(audits.some(entry => entry.action === '/jobs/spotify-retire-automatic'));
        await db.dbSpotifyWithLock(async store => {
            const job = await store.next();
            assert.equal(job.orderExists, true);
            assert.equal(job.playlistId, playlist);
            assert.equal(job.source, 'automatic');
            assert.equal(job.timing, 'next');
            assert.equal(await db.dbSpotifyWithLock(async () => {}), false);
            assert.equal(await store.update(job, 'done'), true);
        });
        const interactionOrder = await db.dbPlaceLegacyOrder(clientId, 'Interaction', 1);
        const interactionId = Number(interactionOrder.insertId);
        assert.equal(await db.dbSpotifyQueueInteraction(interactionId, clientId + 1), false);
        assert.equal(await db.dbSpotifyQueueInteraction(interactionId, clientId, 'instant'), true);
        assert.equal(await db.dbSpotifyQueueInteraction(interactionId, clientId), true);
        const nextInteraction = await db.dbPlaceLegacyOrder(clientId, 'Another interaction', 1);
        await db.dbSaveSpotifyPlaylist(clientId, playlist, 'takeover');
        assert.equal(await db.dbSpotifyQueueInteraction(Number(nextInteraction.insertId), clientId, 'customer'), true);
        await db.dbSaveSpotifyPlaylist(clientId, playlist, 'share');
        const snapshotted = await connection.query('SELECT playback_timing, playback_policy FROM orders_spotify_requests WHERE order_id = ?', [nextInteraction.insertId]);
        assert.equal(snapshotted[0].playback_timing, 'instant');
        assert.equal(snapshotted[0].playback_policy, 'takeover');
        await db.dbSaveSpotifySettings({ deviceId: 'speaker', normalPlaylist: playlist, maxVolume: 70 });
        const interactionRows = await connection.query('SELECT request_source, status FROM orders_spotify_requests WHERE order_id = ?', [interactionId]);
        assert.equal(interactionRows.length, 1);
        assert.equal(interactionRows[0].request_source, 'interaction');
        assert.equal(interactionRows[0].status, 'pending');
        await db.dbSpotifyWithLock(async store => {
            const job = await store.next();
            assert.equal(job.source, 'interaction');
            assert.equal(job.timing, 'instant');
            assert.equal(await store.update(job, 'waiting', { snapshot: { deviceId: 'speaker' } }), true);
        });
        await db.dbSpotifyWithLock(async store => {
            const first = await store.next();
            assert.equal(first.status, 'waiting');
            assert.equal(first.orderId, String(interactionId));
        });
        await db.dbSaveSpotifyPlaylist(clientId, null);
        assert.equal((await db.dbSpotifyRecentRequests()).find(item => item.orderId === String(interactionId)).error, 'playlist_removed');
        const otherCustomer = await connection.query("INSERT INTO clients (name, nick, account) VALUES ('Other', 'O', 1)");
        const otherId = Number(otherCustomer.insertId);
        assert.equal(await db.dbSpotifyQueueTest(otherId), false);
        await db.dbSaveSpotifyPlaylist(otherId, playlist);
        assert.equal(await db.dbSpotifyQueueTest(otherId, 'instant'), true);
        assert.equal(await db.dbSpotifyQueueTest(otherId), true);
        assert.equal(await db.dbSpotifyQueueTest(otherId, 'customer'), true);
        await db.dbSaveSpotifyPlaylist(otherId, playlist, 'takeover');
        assert.equal(await db.dbSpotifyQueueTest(otherId, 'customer'), true);
        assert.equal(await db.dbSpotifyQueueCustomer(otherId, 'customer'), true);
        await db.dbSaveSpotifyPlaylist(otherId, playlist, 'share');
        const eventRequest = await connection.query("SELECT playback_timing, playback_policy, order_id FROM orders_spotify_requests WHERE request_source = 'event'");
        assert.equal(eventRequest[0].playback_timing, 'instant');
        assert.equal(eventRequest[0].playback_policy, 'takeover');
        assert.equal(eventRequest[0].order_id, null);
        const preferences = await connection.query("SELECT playback_timing, playback_policy FROM orders_spotify_requests WHERE request_source = 'test' ORDER BY request_id");
        assert.deepEqual(preferences.map(row => [row.playback_timing, row.playback_policy]),
            [['instant', 'standard'], ['next', 'standard'], ['next', 'share'], ['instant', 'takeover']]);
        const testRequests = (await db.dbSpotifyRecentRequests()).filter(item => item.source === 'test');
        assert.equal(testRequests.length, 4);
        assert.equal(testRequests[0].orderId, null);
        await db.dbSpotifyWithLock(async store => {
            const job = await store.next();
            assert.equal(job.source, 'test');
            assert.equal(job.timing, 'instant');
            assert.equal(job.orderId, null);
            assert.equal(await store.update(job, 'done'), true);
        });
        await db.dbSaveSpotifyPlaylist(otherId, null);
        const noPlaylist = await db.dbPlaceLegacyOrder(otherId, 'No playlist', 1);
        assert.equal(await db.dbSpotifyQueueInteraction(Number(noPlaylist.insertId), otherId), false);
        assert.equal(await db.dbSpotifyQueueInteraction(999999, clientId), false);
        const generation = (await db.dbSpotifySettings()).authGeneration;
        await db.dbSpotifyClearData();
        assert.equal((await db.dbSpotifySettings()).authGeneration, generation + 1);
        assert.equal(await db.dbSpotifyPlaylist(clientId), null);
        assert.deepEqual(await db.dbSpotifyRecentRequests(), []);
        await connection.query('DROP TABLE orders_spotify_requests');
        await db.dbPlaceLegacyOrder(clientId, 'Another', 3);
        const rows = await connection.query('SELECT COUNT(*) AS count FROM orders');
        assert.equal(Number(rows[0].count), 6);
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
