function playlistId(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (/^[a-zA-Z0-9]{22}$/.test(text)) return text;
    const uri = /^spotify:playlist:([a-zA-Z0-9]{22})$/.exec(text);
    if (uri) return uri[1];
    let url;
    try { url = new URL(text); } catch (error) { return null; }
    if (url.protocol !== 'https:' || url.hostname !== 'open.spotify.com' || url.port || url.username || url.password) return null;
    const match = /^\/playlist\/([a-zA-Z0-9]{22})\/?$/.exec(url.pathname);
    return match ? match[1] : null;
}

async function randomTrack(request, id, random = Math.random) {
    if (!/^[a-zA-Z0-9]{22}$/.test(id)) throw new Error('Invalid playlist ID');
    let offset = 0;
    let count = 0;
    let chosen = null;
    for (;;) {
        const page = await request(`/playlists/${id}/items?limit=100&offset=${offset}`);
        if (!page || !Array.isArray(page.items) || (page.next && !page.items.length)) {
            throw new Error('Invalid Spotify playlist response');
        }
        for (const entry of page.items) {
            const track = entry && (entry.item || entry.track);
            if (!track || entry.is_local || track.is_local || track.type !== 'track' ||
                track.is_playable === false || (track.restrictions && track.restrictions.reason) ||
                !/^spotify:track:[a-zA-Z0-9]{22}$/.test(track.uri || '') ||
                !Number.isSafeInteger(track.duration_ms) || track.duration_ms <= 0 || track.duration_ms > 86400000) continue;
            count++;
            if (random() < 1 / count) chosen = { uri: track.uri, durationMs: track.duration_ms };
        }
        offset += page.items.length;
        if (!page.next) break;
        if (offset >= 10000) throw new Error('Spotify playlist exceeds supported size');
    }
    if (!chosen) {
        const error = new Error('Spotify playlist has no playable tracks');
        error.code = 'EMPTY_PLAYLIST';
        throw error;
    }
    return chosen;
}

async function validateAccess(service, id) {
    const state = await service.status();
    if (!state.configured || !state.connected) {
        const error = new Error('Spotify is not connected');
        error.code = 'NOT_CONNECTED';
        throw error;
    }
    if (state.expired) await service.refresh();
    const profile = await service.request('/me');
    const details = await service.request(`/playlists/${id}`);
    if (profile && typeof profile.id === 'string' && details && details.owner &&
        typeof details.owner.id === 'string' && details.owner.id !== profile.id) {
        throw Object.assign(new Error('Spotify playlist is not owned by the connected account'), { code: 'PLAYLIST_OWNER_MISMATCH' });
    }
    const page = await service.request(`/playlists/${id}/items?limit=1&offset=0`);
    if (!page || !Array.isArray(page.items)) throw new Error('Invalid Spotify playlist response');
}

async function saveForCustomer(database, service, clientId, value, preference) {
    if (typeof value !== 'string' || value.length > 500) {
        throw Object.assign(new Error('Invalid playlist'), { code: 'INVALID_PLAYLIST' });
    }
    const id = value.trim() ? playlistId(value) : null;
    if (value.trim() && !id) throw Object.assign(new Error('Invalid playlist'), { code: 'INVALID_PLAYLIST' });
    if (preference !== undefined && !['share', 'takeover'].includes(preference)) {
        throw Object.assign(new Error('Invalid playback preference'), { code: 'INVALID_PREFERENCE' });
    }
    if (id) await validateAccess(service, id);
    await database.dbSaveSpotifyPlaylist(clientId, id, preference);
    return id;
}

module.exports = { playlistId, randomTrack, validateAccess, saveForCustomer };
