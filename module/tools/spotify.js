const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const scopes = ['user-read-playback-state', 'user-modify-playback-state', 'playlist-read-private'];

function createSpotify({ clientId, clientSecret, redirectUri, tokenFile, fetchImpl = fetch, now = Date.now } = {}) {
    const configured = Boolean(clientId && redirectUri && tokenFile);
    const repository = path.resolve(__dirname, '../..');
    if (!configured && (clientId || redirectUri || tokenFile)) {
        throw new Error('All Spotify settings must be provided together');
    }
    if (configured) {
        const redirect = new URL(redirectUri);
        const resolvedTokenFile = path.resolve(tokenFile);
        if ((redirect.protocol !== 'https:' && !(redirect.protocol === 'http:' && redirect.hostname === '127.0.0.1')) ||
            redirect.username || redirect.password ||
            redirect.pathname !== '/manage/spotify/callback' || redirect.search || redirect.hash ||
            !path.isAbsolute(tokenFile) || resolvedTokenFile === repository ||
            resolvedTokenFile.startsWith(repository + path.sep)) {
            throw new Error('Invalid Spotify redirect URI or token file');
        }
        tokenFile = resolvedTokenFile;
    }

    function requireConfig() {
        if (!configured) {
            const error = new Error('Spotify is not configured');
            error.code = 'NOT_CONFIGURED';
            throw error;
        }
    }

    async function validateDirectory() {
        const dir = await fs.realpath(path.dirname(tokenFile));
        if (dir === repository || dir.startsWith(repository + path.sep)) {
            throw new Error('Spotify token directory must be outside the repository');
        }
        const stat = await fs.stat(dir);
        if (!stat.isDirectory() || (stat.mode & 0o077) !== 0 ||
            (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
            throw new Error('Spotify token directory must be owned by the application user and private');
        }
        return dir;
    }

    async function readToken() {
        requireConfig();
        await validateDirectory();
        let stat;
        try {
            stat = await fs.lstat(tokenFile);
        } catch (error) {
            if (error.code === 'ENOENT') return null;
            throw error;
        }
        if (!stat.isFile() || (stat.mode & 0o077) !== 0 ||
            (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
            throw new Error('Spotify token file must be owned by the application user and private');
        }
        let token;
        try { token = JSON.parse(await fs.readFile(tokenFile, 'utf8')); }
        catch (error) {
            if (error instanceof SyntaxError) throw new Error('Invalid Spotify token file');
            throw error;
        }
        if (!token || typeof token.access_token !== 'string' || typeof token.refresh_token !== 'string' ||
            !Number.isFinite(token.expires_at)) throw new Error('Invalid Spotify token file');
        return token;
    }

    async function writeToken(token) {
        const dir = await validateDirectory();
        const temporary = path.join(dir, `.spotify-${crypto.randomUUID()}.tmp`);
        try {
            await fs.writeFile(temporary, JSON.stringify(token), { mode: 0o600, flag: 'wx' });
            await fs.rename(temporary, tokenFile);
        } finally {
            await fs.unlink(temporary).catch(error => {
                if (error.code !== 'ENOENT') throw error;
            });
        }
    }

    function authorization() {
        requireConfig();
        const verifier = clientSecret ? undefined : crypto.randomBytes(64).toString('base64url');
        const state = crypto.randomBytes(32).toString('base64url');
        const url = new URL('https://accounts.spotify.com/authorize');
        url.search = new URLSearchParams({
            client_id: clientId, response_type: 'code', redirect_uri: redirectUri,
            ...(verifier ? { code_challenge_method: 'S256',
                code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url') } : {}),
            state, scope: scopes.join(' ')
        });
        return { url: url.toString(), state, verifier, expiresAt: now() + 10 * 60 * 1000 };
    }

    async function tokenRequest(params, previousRefreshToken) {
        const response = await fetchImpl('https://accounts.spotify.com/api/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded',
                ...(clientSecret ? { Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}` } : {}) },
            body: new URLSearchParams({ ...(clientSecret ? {} : { client_id: clientId }), ...params }),
            signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error(`Spotify token request failed (${response.status})`);
        let data;
        try { data = await response.json(); }
        catch (error) {
            if (error instanceof SyntaxError) throw new Error('Invalid Spotify token response');
            throw error;
        }
        const refreshToken = data.refresh_token || previousRefreshToken;
        if (typeof data.access_token !== 'string' || !data.access_token ||
            typeof refreshToken !== 'string' || !refreshToken ||
            !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
            throw new Error('Invalid Spotify token response');
        }
        await writeToken({
            access_token: data.access_token, refresh_token: refreshToken,
            expires_at: now() + data.expires_in * 1000
        });
    }

    let pending = Promise.resolve();
    function serialize(operation) {
        const result = pending.then(operation, operation);
        pending = result.catch(() => {});
        return result;
    }

    function complete(code, verifier) {
        requireConfig();
        return serialize(() => tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri,
            ...(clientSecret ? {} : { code_verifier: verifier }) }));
    }

    function refresh() {
        requireConfig();
        return serialize(async () => {
            const token = await readToken();
            if (!token) throw new Error('Spotify is not connected');
            await tokenRequest({ grant_type: 'refresh_token', refresh_token: token.refresh_token }, token.refresh_token);
        });
    }

    async function status() {
        if (!configured) return { configured: false, connected: false, expired: false };
        const token = await readToken();
        return { configured: true, connected: Boolean(token), expired: Boolean(token && token.expires_at <= now() + 30000) };
    }

    function disconnect() {
        requireConfig();
        return serialize(async () => {
            await validateDirectory();
            await fs.unlink(tokenFile).catch(error => {
                if (error.code !== 'ENOENT') throw error;
            });
        });
    }

    async function request(endpoint, options = {}) {
        const token = await readToken();
        if (!token) throw new Error('Spotify is not connected');
        if (token.expires_at <= now() + 30000) {
            const error = new Error('Spotify authorization needs refreshing');
            error.code = 'TOKEN_EXPIRED';
            throw error;
        }
        let response;
        try {
            response = await fetchImpl(`https://api.spotify.com/v1${endpoint}`, {
                ...options, headers: { Authorization: `Bearer ${token.access_token}`, ...options.headers },
                signal: AbortSignal.timeout(10000)
            });
        } catch (error) {
            throw Object.assign(new Error('Spotify request could not be completed', { cause: error }),
                { code: 'SPOTIFY_NETWORK_ERROR' });
        }
        if (!response.ok) {
            const error = new Error(`Spotify request failed (${response.status})`);
            error.status = response.status;
            error.spotifyStatus = response.status;
            const retryAfter = Number(response.headers.get('retry-after'));
            if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfter = retryAfter;
            throw error;
        }
        if (response.status === 204) return null;
        const body = await response.text();
        if (!body && ['PUT', 'POST', 'DELETE'].includes((options.method || 'GET').toUpperCase())) return null;
        try { return JSON.parse(body); }
        catch (error) {
            if (error instanceof SyntaxError) throw new Error('Invalid Spotify response');
            throw error;
        }
    }

    return { authorization, complete, refresh, status, disconnect, request };
}

module.exports = { createSpotify };
