const playlists = require('./spotifyPlaylists');

function command(input) {
    const { action, value, deviceId } = input || {};
    const invalid = message => { throw Object.assign(new Error(message), { code: 'INVALID_CONTROL' }); };
    if (deviceId !== undefined && (typeof deviceId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(deviceId))) {
        invalid('Invalid device');
    }
    let endpoint;
    let method = 'PUT';
    let body;
    const device = deviceId ? `device_id=${encodeURIComponent(deviceId)}` : '';
    const query = valueParam => [valueParam, device].filter(Boolean).join('&');
    switch (action) {
        case 'play': case 'pause':
            endpoint = `/me/player/${action}${device ? `?${device}` : ''}`; break;
        case 'next': case 'previous':
            method = 'POST'; endpoint = `/me/player/${action}${device ? `?${device}` : ''}`; break;
        case 'volume':
            if (!Number.isInteger(value) || value < 0 || value > 100) invalid('Invalid volume');
            endpoint = `/me/player/volume?${query(`volume_percent=${value}`)}`; break;
        case 'seek':
            if (!Number.isSafeInteger(value) || value < 0) invalid('Invalid position');
            endpoint = `/me/player/seek?${query(`position_ms=${value}`)}`; break;
        case 'shuffle':
            if (typeof value !== 'boolean') invalid('Invalid shuffle state');
            endpoint = `/me/player/shuffle?${query(`state=${value}`)}`; break;
        case 'repeat':
            if (!['off', 'track', 'context'].includes(value)) invalid('Invalid repeat mode');
            endpoint = `/me/player/repeat?${query(`state=${value}`)}`; break;
        case 'transfer':
            if (!deviceId) invalid('Device required');
            endpoint = '/me/player'; body = { device_ids: [deviceId], play: false }; break;
        case 'context': {
            const id = playlists.playlistId(value);
            if (!id) invalid('Invalid playlist');
            endpoint = `/me/player/play${device ? `?${device}` : ''}`;
            body = { context_uri: `spotify:playlist:${id}` }; break;
        }
        case 'queue':
            if (typeof value !== 'string' || !/^spotify:track:[a-zA-Z0-9]{22}$/.test(value)) invalid('Invalid track');
            method = 'POST'; endpoint = `/me/player/queue?${query(`uri=${encodeURIComponent(value)}`)}`; break;
        default: invalid('Invalid playback action');
    }
    const options = { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) };
    return { endpoint, options };
}

async function execute(control, { database, service, audit, refresh = false, check = () => {} }) {
    const { endpoint, options } = command(control);
    async function record(action, outcome) {
        try { await audit.recordAction({ action, outcome }); } catch (error) {
            console.error('Unable to write Spotify audit record');
            throw Object.assign(new Error('Audit write failed', { cause: error }), { code: 'AUDIT_FAILED' });
        }
    }
    const locked = await database.dbSpotifyWithLock(async store => {
        check();
        if (control.action === 'volume' && control.value > (await database.dbSpotifySettings()).maxVolume) {
            throw Object.assign(new Error('Volume exceeds configured limit'), { code: 'VOLUME_LIMIT' });
        }
        if (refresh) {
            const status = await service.status();
            if (!status.configured || !status.connected) throw Object.assign(new Error('Spotify is not connected'), { code: 'NOT_CONNECTED' });
            if (status.expired) {
                check();
                try { await service.refresh(); } catch (error) {
                    await record('/jobs/spotify-refresh', 'failed');
                    throw error;
                }
                await record('/jobs/spotify-refresh', 'succeeded');
            }
        }
        check();
        const job = await store.next();
        check();
        if (job && job.status !== 'pending' && control.action !== 'volume' && control.action !== 'queue') {
            let updated;
            if (refresh) {
                try { updated = await store.update(job, 'skipped', { error: 'manual_change' }); } catch (error) {
                    await record('/jobs/spotify-manual-change', 'failed');
                    throw error;
                }
                if (updated) await record('/jobs/spotify-manual-change', 'succeeded');
            } else {
                await store.update(job, 'skipped', { error: 'manual_change' });
            }
        }
        check();
        await service.request(endpoint, options);
    });
    if (!locked) throw Object.assign(new Error('Spotify is busy'), { code: 'SPOTIFY_BUSY' });
}

module.exports = { command, execute };
