const express = require('express');
const routerClientEvents = express.Router();
const functions = require('../module/utils/functions');
const db = require('../module/database/db');
const sessionClassMW = require("../module/session/sessionClass");
const staffSession = require('../module/session/staffSession');
const {clientLogger, errorLogger} = require('../module/logger');
const { randomUUID } = require('node:crypto');
const forumPresence = require('../module/html/messageBoard/presence');
const audioClips = require('../module/tools/audioClips');
const audioLibrary = require('../module/tools/audioLibrary');
const audioCompression = require('../module/tools/audioCompression');
const liveActivity = require('../module/tools/liveActivity');

let clients = [];
const personalClients = new Set();
const personalEvents = new Set(['reloadItems', 'reloadPosts', 'reloadPostsNoScroll', 'uiConfig', 'refresh', 'messagesChanged', 'soundConfig']);
let heartbeat;
let eventStatus = 1;

routerClientEvents.get('/status', sessionClassMW(100), (req, res) => res.json({ clients: clients.length + personalClients.size }));

routerClientEvents.get('/sound-config', sessionClassMW(100), async (req, res, next) => {
    try { return res.set('Cache-Control', 'no-store').json((await audioLibrary.list()).events); }
    catch (error) { return next(error); }
});

routerClientEvents.get('/sound/:id', sessionClassMW(100), async (req, res, next) => {
    try {
        const audio = await audioLibrary.read(req.params.id, true);
        if (!audio) return res.sendStatus(404);
        return await audioCompression.send(req, res, audio, { cache: true });
    } catch (error) { return next(error); }
});

routerClientEvents.get('/audio/:id', sessionClassMW(100), async (req, res, next) => {
    try {
        const audio = audioClips.read(req.params.id, `staff:${req.sessionID}`);
        if (!audio) return res.sendStatus(404);
        res.set('Cache-Control', 'no-store');
        return await audioCompression.send(req, res, audio);
    } catch (error) { return next(error); }
});

routerClientEvents.get('/', sessionClassMW(100), function (req, res) {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
    })
    const clientId = randomUUID();
    const page = (() => {
        try {
            return req.get('referer') ? new URL(req.get('referer')).pathname : req.originalUrl;
        } catch (error) {
            return req.originalUrl;
        }
    })();
    const newClient = {
        id: clientId,
        user: req.session && req.session.userid,
        userClass: req.session && Number(req.session.userclass),
        sessionId: req.sessionID,
        page,
        shop: req.query.channel === 'shop' || page === '/app' || page === '/app/',
        connectedAt: new Date().toISOString(),
        write: staffSession.streamWriter(req, res),
        res
    };
    clients.push(newClient);
    // console.log(`Client registered for SSE : ${clientId}`);
    clientLogger.clientRegistered(`  
    SESSION ID: ${clientId} REGISTERED FOR SERVER EVENTS    
    `);
    const removeClient = () => {
        if (!clients.includes(newClient)) return;
        // console.log(`${clientId} Connection closed`);
        clientLogger.clientUnregistered(`  
        SESSION ID: ${clientId} CLOSED SESSION AND DISCONNECTED    
        `);
        clients = clients.filter(client => client !== newClient);
        liveActivity.changed();
        if (!clients.length) {
            clearInterval(heartbeat);
            heartbeat = null;
        }
    };
    req.on('close', removeClient);
    res.on('error', error => {
        errorLogger.error(`Client event connection failed: ${error.message}`);
        removeClient();
    });
    if (!heartbeat) {
        heartbeat = setInterval(() => {
            routerClientEvents.sendEvents(String(eventStatus));
            eventStatus = 1 - eventStatus;
        }, 20000);
        heartbeat.unref();
    }
    res.write(': connected\n\n');
    liveActivity.changed();
    forumPresence.register(req, res, true);
});

routerClientEvents.get('/refreshClients', function (req, res) {
    routerClientEvents.sendEvents("refresh");
    res.sendStatus(204);
});

routerClientEvents.sendEvents = function (event) {
    // console.log("SENDING SERVER SIDE EVENT: " + JSON.stringify(event));
    clients.forEach(client => {
        client.write(`data: ${JSON.stringify(event)}\n\n`).catch(error => {
            errorLogger.error(`Staff event delivery failed: ${error.message}`);
            client.res.destroy();
        });
    });
    routerClientEvents.sendPersonalEvent(event);
};

routerClientEvents.registerPersonal = function (req, res) {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
    });
    const client = {
        id: randomUUID(), customerId: Number(req.personalClient.id),
        customer: req.personalClient.nick || req.personalClient.name,
        sessionId: req.sessionID, page: '/personal/', shop: true, personal: true,
        connectedAt: new Date().toISOString(), res
    };
    personalClients.add(client);
    const heartbeat = setInterval(() => {
        if (!res.destroyed && !res.writableEnded) res.write(': heartbeat\n\n');
    }, 15000);
    heartbeat.unref();
    const timer = setTimeout(() => res.end('retry: 500\nevent: reconnect\ndata: {}\n\n'), 30000);
    timer.unref();
    const remove = () => {
        clearTimeout(timer);
        clearInterval(heartbeat);
        if (personalClients.delete(client)) liveActivity.changed();
    };
    req.on('close', remove);
    res.on('error', error => {
        errorLogger.error(`Personal event connection failed: ${error.message}`);
        remove();
    });
    res.write(': connected\n\n');
    liveActivity.changed();
};

routerClientEvents.sendPersonalEvent = function (event, clientId = null) {
    if (!personalEvents.has(event)) return;
    for (const client of personalClients) {
        if ((clientId !== null && client.customerId !== clientId) || client.res.destroyed || client.res.writableEnded) continue;
        try {
            client.res.write(`data: ${JSON.stringify(event)}\n\n`);
        } catch (error) {
            errorLogger.error(`Personal event delivery failed: ${error.message}`);
        }
    }
};

routerClientEvents.getConnectedClients = function () {
    return [...clients, ...personalClients].map(({ id, user, userClass, page, connectedAt, sessionId, shop, personal, customerId, customer }) => ({
        id, user, userClass, page, connectedAt, sessionId, shop, personal, customerId, customer
    }));
};

// Sends an event only to connections accepted by the filter; returns the number reached.
routerClientEvents.sendEventTo = async function (event, filter) {
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    const selected = [...clients, ...personalClients].filter(client =>
        filter(client) && !client.res.destroyed && !client.res.writableEnded);
    const results = await Promise.all(selected.map(client =>
        client.personal ? Promise.resolve(client.res.write(payload)).then(() => true) : client.write(payload)));
    return results.filter(Boolean).length;
};

module.exports = routerClientEvents;