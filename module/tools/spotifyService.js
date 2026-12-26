const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { createSpotify } = require('./spotify');

const rootId = createHash('sha256').update(path.resolve(__dirname, '../..')).digest('hex').slice(0, 16);
const defaultDirectory = path.join(os.homedir(), '.config', 'topaythepub', rootId, 'spotify');

function createSpotifyService({ directory = defaultDirectory, env = process.env } = {}) {
    const configFile = path.join(directory, 'config.json');
    let cachedKey;
    let cachedService;
    let warned = false;

    function configuration() {
        if (env.APP_PORT_ROLE === 'agent') return { source: 'disabled' };
        try {
            const stat = fs.lstatSync(configFile);
            if (!stat.isFile() || (stat.mode & 0o077) !== 0 ||
                (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
                throw new Error('Spotify configuration file must be private');
            }
            const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
            if (!config || typeof config.clientId !== 'string' || typeof config.redirectUri !== 'string' ||
                typeof config.tokenFile !== 'string' || path.dirname(config.tokenFile) !== directory ||
                (config.clientSecret !== undefined && (typeof config.clientSecret !== 'string' ||
                    !/^[a-zA-Z0-9]{1,256}$/.test(config.clientSecret))) ||
                !/^token-[a-f0-9-]+\.json$/.test(path.basename(config.tokenFile))) {
                throw new Error('Invalid Spotify configuration file');
            }
            return { ...config, source: 'manager' };
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
        return { clientId: env.SPOTIFY_CLIENT_ID || '', redirectUri: env.SPOTIFY_REDIRECT_URI || '',
            tokenFile: env.SPOTIFY_TOKEN_FILE || '', source: 'environment' };
    }

    function current() {
        let config;
        try {
            config = configuration();
            const key = JSON.stringify(config);
            if (key !== cachedKey) {
                cachedService = createSpotify(config.source === 'disabled' ? {} : config);
                cachedKey = key;
            }
            return { config, service: cachedService };
        } catch (error) {
            if (!warned) {
                console.error('Spotify configuration is invalid or unavailable; update it in Management.');
                warned = true;
            }
            return { config: { source: 'invalid' }, error };
        }
    }

    function requireService() {
        const result = current();
        if (result.error) throw Object.assign(new Error('Spotify configuration is invalid'), { code: 'NOT_CONFIGURED', cause: result.error });
        return result.service;
    }

    async function getConfig() {
        const result = current();
        return { clientId: result.config.clientId || '', redirectUri: result.config.redirectUri || '',
            hasClientSecret: Boolean(result.config.clientSecret),
            source: result.config.source, invalid: Boolean(result.error) };
    }

    async function configure({ clientId, redirectUri, clientSecret = '', removeClientSecret = false } = {}) {
        if (env.APP_PORT_ROLE === 'agent') throw Object.assign(new Error('Spotify is disabled on the agent port'), { code: 'NOT_CONFIGURED' });
        if (typeof clientId !== 'string' || !/^[a-zA-Z0-9]{1,128}$/.test(clientId) ||
            typeof redirectUri !== 'string' || redirectUri.length > 2048 ||
            typeof clientSecret !== 'string' || (clientSecret && !/^[a-zA-Z0-9]{1,256}$/.test(clientSecret)) ||
            typeof removeClientSecret !== 'boolean' || (clientSecret && removeClientSecret)) {
            throw Object.assign(new Error('Invalid Spotify configuration'), { code: 'INVALID_CONFIG' });
        }
        const tokenFile = path.join(directory, `token-${randomUUID()}.json`);
        try {
            createSpotify({ clientId, redirectUri, tokenFile });
        } catch (error) {
            throw Object.assign(new Error('Invalid Spotify configuration'), { code: 'INVALID_CONFIG', cause: error });
        }
        const old = current();
        if (!old.error && old.config.clientSecret && old.config.clientId !== clientId &&
            !clientSecret && !removeClientSecret) {
            throw Object.assign(new Error('Provide or remove the Client Secret when changing Client ID'), { code: 'INVALID_CONFIG' });
        }
        if (!old.error) {
            let state;
            try {
                state = await old.service.status();
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
            }
            if (state && state.connected) {
                throw Object.assign(new Error('Disconnect Spotify before changing configuration'), { code: 'CONNECTED' });
            }
        }
        await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 });
        const stat = await fs.promises.stat(directory);
        if (!stat.isDirectory() || (stat.mode & 0o077) !== 0 ||
            (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
            throw new Error('Spotify configuration directory must be private');
        }
        const realDirectory = await fs.promises.realpath(directory);
        const repository = path.resolve(__dirname, '../..');
        if (realDirectory === repository || realDirectory.startsWith(repository + path.sep)) {
            throw new Error('Spotify configuration directory must be outside the repository');
        }
        const temporary = path.join(directory, `.config-${randomUUID()}.tmp`);
        const savedSecret = clientSecret || (!removeClientSecret && !old.error ? old.config.clientSecret : undefined);
        try {
            await fs.promises.writeFile(temporary, JSON.stringify({ clientId, redirectUri, tokenFile,
                ...(savedSecret ? { clientSecret: savedSecret } : {}) }), { mode: 0o600, flag: 'wx' });
            await fs.promises.rename(temporary, configFile);
        } finally {
            await fs.promises.unlink(temporary).catch(error => {
                if (error.code !== 'ENOENT') throw error;
            });
        }
        cachedKey = undefined;
        warned = false;
    }

    return {
        getConfig, configure,
        status: async () => {
            const result = current();
            if (result.error) return { configured: false, connected: false, expired: false, configError: true };
            return result.service.status();
        },
        authorization: async () => requireService().authorization(),
        complete: (...args) => requireService().complete(...args),
        refresh: (...args) => requireService().refresh(...args),
        disconnect: (...args) => requireService().disconnect(...args),
        request: (...args) => requireService().request(...args)
    };
}

module.exports = createSpotifyService();
module.exports.createSpotifyService = createSpotifyService;
