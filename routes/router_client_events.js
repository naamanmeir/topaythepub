const express = require('express');
const routerClientEvents = express.Router();
const functions = require('../module/utils/functions');
const db = require('../module/database/db');
const sessionClassMW = require("../module/session/sessionClass");
const {clientLogger, errorLogger} = require('../module/logger');
const { randomUUID } = require('node:crypto');
const forumPresence = require('../module/html/messageBoard/presence');

let clients = [];
let heartbeat;
let eventStatus = 1;

routerClientEvents.get('/status', sessionClassMW(120), (req, res) => res.json({ clients: clients.length }));

routerClientEvents.get('/', sessionClassMW(120), function (req, res) {    
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
    })
    const clientId = randomUUID();
    const newClient = {
        id: clientId,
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
    forumPresence.register(req, res, true);
});

routerClientEvents.get('/refreshClients', function (req, res) {
    routerClientEvents.sendEvents("refresh");
});

routerClientEvents.sendEvents = function (event) {
    // console.log("SENDING SERVER SIDE EVENT: " + JSON.stringify(event));
    clients.forEach(client => client.res.write(`data: ${JSON.stringify(event)}\n\n`))
};

module.exports = routerClientEvents;