const test = require('node:test');
const assert = require('node:assert/strict');
const { createAutomation } = require('../module/tools/spotifyAutomation');
const { playlistId, randomTrack } = require('../module/tools/spotifyPlaylists');
test.after(() => require('../module/database/db').dbClose());

const playlist = 'A'.repeat(22);
const original = `spotify:track:${'B'.repeat(22)}`;
const chosen = `spotify:track:${'C'.repeat(22)}`;
const next = `spotify:track:${'D'.repeat(22)}`;
const context = `spotify:playlist:${playlist}`;

function fixture() {
    let time = 100000;
    let job = { orderId: '42', clientId: 1, playlistId: playlist, source: 'interaction', status: 'pending', createdMs: time, orderExists: true };
    let playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: original, duration_ms: 60000 }, progress_ms: 12345 };
    const calls = [];
    const audits = [];
    let failPlay = false;
    let failPlayback = false;
    let failRestoreAfter = false;
    let onPlaylist = () => {};
    let settings = { deviceId: 'speaker', normalPlaylist: playlist };
    const store = {
        next: async () => ['pending', 'waiting', 'starting', 'playing', 'restoring'].includes(job.status) ? structuredClone(job) : null,
        update: async (before, status, values = {}) => {
            if (job.status !== before.status) return false;
            job = { ...job, ...values, status };
            return true;
        }
    };
    const database = {
        dbSpotifyWithLock: async callback => { await callback(store); return true; },
        dbSpotifySettings: async () => settings
    };
    const service = {
        status: async () => ({ configured: true, connected: true, expired: false }),
        request: async (url, options) => {
            calls.push([url, options]);
            if (url.startsWith('/playlists/')) {
                onPlaylist();
                return { items: [{ item: { type: 'track', uri: chosen, duration_ms: 30000 } }], next: null };
            }
            if (url === '/me/player') {
                if (failPlayback) throw new Error('connection lost');
                return structuredClone(playback);
            }
            if (url.startsWith('/me/player/play')) {
                const body = JSON.parse(options.body);
                if (body.uris && failPlay) throw new Error('connection lost');
                if (body.uris) playback = { is_playing: true, device: { id: 'speaker' }, context: null, item: { uri: chosen }, progress_ms: 0 };
                else playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: body.context_uri },
                    item: { uri: body.offset && body.offset.uri }, progress_ms: body.position_ms };
                if (!body.uris && failRestoreAfter) throw new Error('connection lost');
                return null;
            }
            throw new Error('Unexpected request');
        }
    };
    const makeAutomation = () => createAutomation({ database, service, audit: { recordAction: async entry => audits.push(entry) }, now: () => time, random: () => 0 });
    const automation = makeAutomation();
    return { automation, makeAutomation, calls, audits, get job() { return job; }, get playback() { return playback; },
        set playback(value) { playback = value; }, set failPlay(value) { failPlay = value; },
        set failPlayback(value) { failPlayback = value; }, set failRestoreAfter(value) { failRestoreAfter = value; },
        set settings(value) { settings = value; }, set source(value) { job.source = value; },
        set onPlaylist(value) { onPlaylist = value; },
        set time(value) { time = value; }, get time() { return time; } };
}

async function beginSong(f) {
    await f.automation.run();
    assert.equal(f.job.status, 'waiting');
    f.time += 47655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await f.automation.run();
}

test('playlist links are restricted to Spotify and random selection skips unplayable entries across pages', async () => {
    assert.equal(playlistId(`https://open.spotify.com/playlist/${playlist}?si=abc`), playlist);
    assert.equal(playlistId(`spotify:playlist:${playlist}`), playlist);
    assert.equal(playlistId(`https://evil.example/playlist/${playlist}`), null);
    const seen = [];
    const track = await randomTrack(async endpoint => {
        seen.push(endpoint);
        return seen.length === 1 ? { items: [{ is_local: true, item: { type: 'track', uri: original, duration_ms: 1 } }], next: 'more' } :
            { items: [{ item: { type: 'track', uri: chosen, duration_ms: 30000 } }], next: null };
    }, playlist, () => 0);
    assert.equal(track.uri, chosen);
    assert.match(seen[1], /offset=1/);
    await assert.rejects(randomTrack(async () => ({ items: [], next: null }), playlist), { code: 'EMPTY_PLAYLIST' });
});

test('only interaction requests play; retired automatic requests are skipped', async () => {
    const interaction = fixture();
    await beginSong(interaction);
    assert.equal(interaction.job.status, 'playing');
    interaction.time += 30000;
    interaction.playback.progress_ms = 30000;
    await interaction.automation.run();
    assert.equal(interaction.job.status, 'done');
    const automatic = fixture();
    automatic.source = 'automatic';
    await automatic.automation.run();
    assert.equal(automatic.job.status, 'skipped');
    assert.equal(automatic.job.error, 'automatic_retired');
    assert.equal(automatic.calls.length, 0);
});

test('a legacy request already playing is still restored', async () => {
    const f = fixture();
    await beginSong(f);
    f.source = 'automatic';
    f.time += 30000;
    f.playback.progress_ms = 30000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 2);
});

test('order plays one selected song then restores the previous context and position', async () => {
    const f = fixture();
    await f.automation.run();
    assert.equal(f.job.status, 'waiting');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
    f.time += 20000;
    f.playback.progress_ms += 20000;
    await f.automation.run();
    assert.equal(f.job.status, 'waiting');
    f.time += 27655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await f.automation.run();
    assert.equal(f.job.status, 'playing');
    assert.equal(f.job.trackUri, chosen);
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
    f.time += 30000;
    f.playback.progress_ms = 30000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    const body = JSON.parse(f.calls.filter(([url]) => url.startsWith('/me/player/play'))[1][1].body);
    assert.deepEqual(body, { context_uri: context, position_ms: 0, offset: { uri: next } });
    assert.ok(f.audits.some(entry => entry.action === '/jobs/spotify-play' && entry.outcome === 'succeeded'));
    assert.ok(f.audits.some(entry => entry.action === '/jobs/spotify-done' && entry.orderId === 42));
});

test('manual playback changes cancel restoration', async () => {
    const f = fixture();
    await beginSong(f);
    f.time += 3000;
    f.playback = { is_playing: true, device: { id: 'speaker' }, item: { uri: original } };
    await f.automation.run();
    assert.equal(f.job.status, 'skipped');
    assert.equal(f.job.error, 'manual_change');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
});

test('playback changes while selecting a track do not get overwritten', async () => {
    const f = fixture();
    f.onPlaylist = () => { f.playback = { is_playing: true, device: { id: 'speaker' }, item: { uri: chosen } }; };
    await f.automation.run();
    assert.equal(f.job.status, 'skipped');
    assert.equal(f.job.error, 'manual_change');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
});

test('a start with an unknown outcome is not blindly repeated', async () => {
    const f = fixture();
    f.failPlay = true;
    await f.automation.run();
    f.time += 47655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await assert.rejects(f.automation.run(), /connection lost/);
    assert.equal(f.job.status, 'starting');
    f.time += 31000;
    await f.automation.run();
    assert.equal(f.job.status, 'failed');
    assert.equal(f.job.error, 'start_uncertain');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
});

test('pending service failures stop after three persisted attempts', async () => {
    const f = fixture();
    f.failPlayback = true;
    for (let attempt = 1; attempt <= 3; attempt++) {
        await assert.rejects(f.automation.run(), /connection lost/);
        assert.equal(f.job.attempts, attempt);
        f.time += 31000;
    }
    assert.equal(f.job.status, 'failed');
    assert.equal(f.job.error, 'service_unavailable');
    await f.automation.run();
    assert.equal(f.calls.length, 3);
});

test('a restore with an uncertain response is recognized without repeating it', async () => {
    const f = fixture();
    await beginSong(f);
    f.time += 30000;
    f.playback.progress_ms = 30000;
    f.failRestoreAfter = true;
    await assert.rejects(f.automation.run(), /connection lost/);
    assert.equal(f.job.status, 'restoring');
    f.time += 31000;
    await f.automation.run();
    assert.equal(f.job.status, 'done');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 2);
});

test('an overdue playing request fails without restoring over later playback', async () => {
    const f = fixture();
    await beginSong(f);
    f.time += 150001;
    await f.automation.run();
    assert.equal(f.job.status, 'failed');
    assert.equal(f.job.error, 'playback_timeout');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 1);
});

test('waiting detects an early skip, pause, or seek without starting the requested song', async () => {
    for (const change of ['skip', 'pause', 'seek']) {
        const f = fixture();
        await f.automation.run();
        f.time += 5000;
        if (change === 'skip') f.playback.item.uri = next;
        if (change === 'pause') f.playback.is_playing = false;
        if (change === 'seek') f.playback.progress_ms = 55000;
        await f.automation.run();
        assert.equal(f.job.status, 'skipped', change);
        assert.equal(f.job.error, 'manual_change');
        assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
    }
});

test('a waiting request survives restart and handles a repeated current track', async () => {
    const f = fixture();
    await f.automation.run();
    f.time += 47655;
    f.playback.progress_ms = 0;
    await f.makeAutomation().run();
    assert.equal(f.job.status, 'playing');
    assert.equal(f.job.snapshot.item, original);
});

test('a natural transition to a queued track without context uses the fallback playlist', async () => {
    const f = fixture();
    await f.automation.run();
    f.time += 47655;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: null,
        item: { uri: next, duration_ms: 60000 }, progress_ms: 0 };
    await f.automation.run();
    assert.equal(f.job.status, 'playing');
    assert.equal(f.job.snapshot.context, context);
    assert.equal(f.job.snapshot.item, null);
});

test('a missed track transition after a long interruption does not overwrite later playback', async () => {
    const f = fixture();
    await f.automation.run();
    f.time += 70000;
    f.playback = { is_playing: true, device: { id: 'speaker' }, context: { uri: context },
        item: { uri: next, duration_ms: 60000 }, progress_ms: 22345 };
    await f.makeAutomation().run();
    assert.equal(f.job.status, 'skipped');
    assert.equal(f.calls.filter(([url]) => url.startsWith('/me/player/play')).length, 0);
});
