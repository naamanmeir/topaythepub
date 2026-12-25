const express = require('express');
const { randomUUID } = require('node:crypto');
const { errorLogger } = require('../../logger');
const staffSession = require('../../session/staffSession');

const router = express.Router();
const clients = new Map();
const bots = { chatbot: false, painter: false };
let painterMode = null;
const typingTimeoutMs = 12000;

function sendState(client, count) {
    if (client.res.destroyed || client.res.writableEnded) return;
    const others = count - Number(client.typing);
    const event = client.namedEvents ? 'event: forum-presence\n' : '';
    client.write(`${event}data: ${JSON.stringify({ id: client.id, others, ...bots, painterMode })}\n\n`).catch(error => {
        errorLogger.error(`Forum presence delivery failed: ${error.message}`);
        client.res.destroy();
    });
}

function broadcast() {
    const count = Array.from(clients.values()).filter(client => client.typing).length;
    for (const client of clients.values()) sendState(client, count);
}

function removeClient(client) {
    if (!clients.delete(client.id)) return;
    clearTimeout(client.typingTimer);
    clearInterval(client.heartbeat);
    if (client.typing) broadcast();
}

function register(req, res, namedEvents = false) {
    const client = { id: randomUUID(), sessionId: req.sessionID, res, namedEvents, typing: false, sequence: -1,
        write: staffSession.streamWriter(req, res) };
    clients.set(client.id, client);
    if (!namedEvents) {
        client.heartbeat = setInterval(() => {
            if (!res.destroyed && !res.writableEnded) res.write(': heartbeat\n\n');
        }, 20000);
        client.heartbeat.unref();
    }
    req.on('close', () => removeClient(client));
    res.on('error', error => {
        errorLogger.error(`Forum presence connection failed: ${error.message}`);
        removeClient(client);
    });
    sendState(client, Array.from(clients.values()).filter(other => other.typing).length);
}

router.get('/', (req, res) => {
    if (!req.sessionID) return res.sendStatus(401);
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
    });
    register(req, res);
});

router.post('/typing', (req, res) => {
    let origin;
    try {
        origin = new URL(req.get('origin'));
    } catch (error) {
        return res.status(403).json({ error: 'invalid_origin' });
    }
    const fetchSite = req.get('sec-fetch-site');
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.get('host') ||
        (fetchSite && fetchSite !== 'same-origin') || !req.is('application/json')) {
        return res.status(403).json({ error: 'invalid_origin' });
    }
    const { token, typing, sequence } = req.body || {};
    if (typeof token !== 'string' || typeof typing !== 'boolean' || !Number.isSafeInteger(sequence) || sequence < 0) {
        return res.status(400).json({ error: 'invalid_presence' });
    }
    const client = clients.get(token);
    if (!client || !req.sessionID || client.sessionId !== req.sessionID) {
        return res.status(404).json({ error: 'presence_not_found' });
    }
    if (sequence <= client.sequence) return res.status(204).end();
    client.sequence = sequence;
    const changed = client.typing !== typing;
    client.typing = typing;
    clearTimeout(client.typingTimer);
    if (typing) {
        client.typingTimer = setTimeout(() => {
            client.typing = false;
            broadcast();
        }, typingTimeoutMs);
        client.typingTimer.unref();
    }
    if (changed) broadcast();
    return res.status(204).end();
});

function setBotTyping(bot, typing, mode = 1) {
    if (!Object.hasOwn(bots, bot) || typeof typing !== 'boolean') throw new Error('Invalid forum bot presence');
    if (bot === 'painter' && typing && ![1, 2].includes(mode)) throw new Error('Invalid painter mode');
    const nextMode = bot === 'painter' ? (typing ? mode : null) : painterMode;
    if (bots[bot] === typing && painterMode === nextMode) return;
    bots[bot] = typing;
    painterMode = nextMode;
    broadcast();
}

module.exports = { router, register, setBotTyping };
