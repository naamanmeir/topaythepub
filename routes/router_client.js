const express = require('express');
const routerClient = express.Router();
const functions = require('../module/utils/functions');
const db = require('../module/database/db');
const validatorClient = require("../module/input/inputValidatorClient.js");
const localizationService = require('../module/localization/LocalizationService');
const spotify = require('../module/tools/spotifyService');
const spotifyPlaylists = require('../module/tools/spotifyPlaylists');
const rgbPresence = require('../module/hardware/rgbPresence');

const activeClientLogins = new Map();
const customerOperations = new Map();

function serializeCustomer(handler) {
    return (req, res, next) => {
        const key = req.sessionID;
        const prior = customerOperations.get(key) || Promise.resolve();
        const operation = prior.then(() => handler(req, res, next));
        const tail = operation.catch(() => {});
        customerOperations.set(key, tail);
        tail.then(() => { if (customerOperations.get(key) === tail) customerOperations.delete(key); });
        operation.catch(next);
    };
}

routerClient.get('/rgb-color', async (req, res, next) => {
    const customer = activeClientLogins.get(req.sessionID);
    if (!customer) return res.status(401).json({ error: 'customer_required' });
    try { return res.set('Cache-Control', 'no-store').json({ color: await db.dbCustomerRgbColor(customer.id) }); }
    catch (error) { return next(error); }
});

routerClient.post('/rgb-color', serializeCustomer(async (req, res, next) => {
    const customer = activeClientLogins.get(req.sessionID);
    if (!customer) return res.status(401).json({ error: 'customer_required' });
    let origin;
    try { origin = new URL(req.get('origin')); } catch (error) { return res.status(403).json({ error: 'invalid_origin' }); }
    if (origin.host !== req.get('host') || origin.protocol !== `${req.protocol}:` || !req.is('application/json') ||
        (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')) {
        return res.status(403).json({ error: 'invalid_origin' });
    }
    const color = req.body?.color;
    if (Number(req.body?.customerId) !== customer.id) return res.status(409).json({ error: 'customer_changed' });
    if (color !== null && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))) {
        return res.status(400).json({ error: 'invalid_color' });
    }
    try {
        await db.dbSetCustomerRgbColor(customer.id, color);
        if (activeClientLogins.get(req.sessionID) !== customer) return res.status(409).json({ error: 'customer_changed' });
        rgbPresence.notify();
        return res.json({ color: color && color.toLowerCase() });
    } catch (error) { return next(error); }
}));

routerClient.get('/spotify-playlist', async (req, res, next) => {
    const customer = activeClientLogins.get(req.sessionID);
    if (!customer) return res.status(401).json({ error: 'customer_required' });
    try {
        const details = typeof db.dbSpotifyPlaylistDetails === 'function' ?
            await db.dbSpotifyPlaylistDetails(customer.id) :
            { playlistId: await db.dbSpotifyPlaylist(customer.id), updatedAt: null, lastValidatedAt: null };
        return res.set('Cache-Control', 'no-store').json(details);
    }
    catch (error) { return next(error); }
});

routerClient.post('/spotify-playlist', async (req, res, next) => {
    const customer = activeClientLogins.get(req.sessionID);
    if (!customer) return res.status(401).json({ error: 'customer_required' });
    let origin;
    try { origin = new URL(req.get('origin')); } catch (error) { return res.status(403).json({ error: 'invalid_origin' }); }
    if (origin.host !== req.get('host') || origin.protocol !== `${req.protocol}:` || !req.is('application/json') ||
        (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')) {
        return res.status(403).json({ error: 'invalid_origin' });
    }
    try {
        const id = await spotifyPlaylists.saveForCustomer(db, spotify, customer.id, req.body && req.body.playlist, req.body && req.body.preference);
        return res.json({ playlistId: id });
    } catch (error) {
        if (error.code === 'INVALID_PLAYLIST') return res.status(400).json({ error: 'invalid_playlist' });
        if (error.code === 'INVALID_PREFERENCE') return res.status(400).json({ error: 'invalid_preference' });
        if (error.code === 'PLAYLIST_OWNER_MISMATCH') return res.status(409).json({ error: 'playlist_owner_mismatch' });
        if (error.code === 'NOT_CONNECTED' || error.status === 403 || error.status === 404) {
            return res.status(409).json({ error: 'playlist_unavailable' });
        }
        return next(error);
    }
});

function getMessages(req) {
    const lang = req.session && req.session.lang ? req.session.lang : 'he';
    return localizationService.getMessages(lang);
}

//------------------------CLIENT UI COMMANDS-------------------//

//------------------------CLIENT USER COMMANDS-------------------//

routerClient.post('/searchName/', async(req, res) => {
    try {
        if (!req.body || req.body == null) { res.end(); return; };
        var query = (req.body.name);
        let names = [];
        names = await db.dbGetNameByNick(query);
        const messages = getMessages(req);
        if (names.length == 0) {
            res.send(JSON.stringify({ 'errorClient': messages.client[0].notExist }));
            return;
        };
        res.send(JSON.stringify(names));
        return;
    } catch (err) {
        console.error("Error in searchName:", err);
        res.status(500).send("Server Error");
    }
});

routerClient.post('/userLogin/', serializeCustomer(async(req, res) => {
    try {
        const id = Number(req.body && req.body.id);
        if (!Number.isInteger(id) || id <= 0 || !req.sessionID) {
            return res.status(400).json({ error: 'Valid user ID required' });
        }
        const loggedUserDetails = await db.dbGetClientDetailsById(id);
        if (!loggedUserDetails.length) return res.status(404).json({ error: 'User not found' });
        const user = loggedUserDetails[0];
        await db.dbRecordKioskLogin({ id, name: user.name, nick: user.nick });
        const messages = getMessages(req);
        const response = {
            'id': id,
            'name': user.name,
            'nick': user.nick,
            'account': user.account,
            'message': messages.client[0].logged
        };
        activeClientLogins.set(req.sessionID, {
            ...response,
            loggedInAt: new Date().toISOString()
        });
        req.session.kioskRgbLogin = rgbPresence.kioskLogin(id);
        res.once('finish', () => rgbPresence.notify());
        try {
            await require('../module/hardware/interactions').triggerEvent('kiosk_login', { customerId: id, sessionId: req.sessionID });
        } catch (error) {
            console.error('Unable to trigger kiosk login interactions');
        }
        return res.json(response);
    } catch (err) {
        console.error("Error in userLogin:", err);
        return res.status(500).send("Server Error");
    }
}));

routerClient.post('/userLogout/', serializeCustomer(async(req, res) => {
    const id = Number(req.body && req.body.id);
    if (!Number.isInteger(id) || id <= 0 || !req.sessionID) {
        return res.status(400).json({ error: 'Valid user ID required' });
    }
    const activeLogin = activeClientLogins.get(req.sessionID);
    if (activeLogin && activeLogin.id === id) {
        activeClientLogins.delete(req.sessionID);
        delete req.session.kioskRgbLogin;
        res.once('finish', () => rgbPresence.notify());
        try {
            await require('../module/hardware/interactions').triggerEvent('kiosk_logout', { customerId: id, sessionId: req.sessionID });
        } catch (error) {
            console.error('Unable to trigger kiosk logout interactions');
        }
    }
    return res.json({ message: `userId ${id} logged out` });
}));

routerClient.post('/getUserPage/', async(req, res) => {
    try {
        if (!req.body.id || req.body.id == null) { res.end(); return; }
        let reqId = req.body.id;
        let userPageModule = require("../module/html/content/userPage");
        let loggedUserDetails = [];
        loggedUserDetails = await db.dbGetClientDetailsById(req.body.id);
        if (loggedUserDetails.length < 1) {
            res.end();
            return;
        };
        const messages = getMessages(req);
        loggedUserDetails = JSON.stringify({
            'id': req.body.id,
            'name': loggedUserDetails[0].name,
            'nick': loggedUserDetails[0].nick,
            'account': loggedUserDetails[0].account,
            'message': messages.client[0].logged
        });
        loggedUserDetails = JSON.parse(loggedUserDetails);
        let userDataFromDb = await db.dbGetClientInfoById(reqId);
        let html = JSON.stringify(userPageModule.buildHtml(messages.ui[0], loggedUserDetails, userDataFromDb));
        res.send(html);
        delete require.cache[require.resolve("../module/html/content/userPage")];
        return;
    } catch (err) {
        console.error("Error in getUserPage:", err);
        res.status(500).send("Server Error");
    }
});

routerClient.post('/userAutoLogout/', serializeCustomer(async(req, res) => {
    try {
        const id = Number(req.body && req.body.id);
        if (!Number.isInteger(id) || id <= 0 || !req.sessionID) {
            return res.status(400).json({ error: 'Valid user ID required' });
        }
        const autoLoggedOutUserDetails = await db.dbGetClientDetailsById(id);
        if (!autoLoggedOutUserDetails.length) return res.status(404).json({ error: 'User not found' });
        const user = autoLoggedOutUserDetails[0];
        const messages = getMessages(req);
        if (activeClientLogins.get(req.sessionID)?.id === id) {
            activeClientLogins.delete(req.sessionID);
            delete req.session.kioskRgbLogin;
            res.once('finish', () => rgbPresence.notify());
        }
        const response = {
            'id': id,
            'name': user.name,
            'nick': user.nick,
            'account': user.account,
            'message': autoLoggedOutUserDetails.logged
        };
        return res.json(response);
    } catch (err) {
        console.error("Error in userAutoLogout:", err);
        return res.status(500).send("Server Error");
    }
}));

routerClient.getCurrentLogins = () => Array.from(activeClientLogins.entries(), ([sessionId, user]) => ({
    sessionId,
    ...user
}));
routerClient.removeCurrentLogin = sessionId => activeClientLogins.delete(sessionId);

routerClient.post('/changeNick/', validatorClient(), async(req, res) => {
    try {
        if (!req.body.id || req.body.id == null || req.body.newNick == null || req.body.newNick == "") { res.end(); return; }
        let newNick = req.body.newNick;
        let id = req.body.id;
        let existingUserDetails = await db.dbGetClientDetailsById(id);

        let isNickExist = await db.dbGetNameByNickExact(newNick);

        const messages = getMessages(req);

        if (isNickExist.length != 0) {
            res.json({ 'errorClient': messages.client[0].clientChangeNickExist });
            return;
        };

        let newUserNickNameResults = await db.dbChangeNickById(newNick, id);
        res.json({ 'errorClient': messages.client[0].clientChangeNickOk + newNick });
        return;
    } catch (err) {
        console.error("Error in changeNick:", err);
        res.status(500).send("Server Error");
    }
});
//------------------------CLIENT USER ACTIONS-------------------//

routerClient.post('/requestOrderPage/', async(req, res) => {
    try {
        if (!req.body.order && !req.body.userId) { res.end(); return; };
        let orderDataRaw = req.body;
        let orderData = Object.entries(req.body.order);
        const messages = getMessages(req);
        for (i = 0; i < orderData.length; i++) {
            if (orderData[i][1] < 0 ||
                orderData[i][1] > 99 ||
                !Number.isInteger(orderData[i][1])) {
                res.send(JSON.stringify({ 'errorClient': messages.error[0].orderQuantity }));
                res.end();
                return;
            };
        };
        let userId = req.body.userId;
        let orderConfirmPage = require("../module/html/content/orderConfirm");
        let orderBuiltData = [];
        var orderPriceSum = 0;
        for (i = 0; i < orderData.length; i++) {
            let itemData = await db.dbGetProductDetailsById(orderData[i][0]);
            let itemRaw = [orderData[i][1], itemData[0].itemname, itemData[0].price, (itemData[0].price * orderData[i][1]), itemData[0].itemimgpath];
            orderBuiltData[i] = itemRaw;
            orderPriceSum += (itemData[0].price * orderData[i][1]);
        };
        let loggedUserDetails = [];
        loggedUserDetails = await db.dbGetClientDetailsById(userId);
        loggedUserDetails = JSON.stringify({
            'id': userId,
            'name': loggedUserDetails[0].name,
            'nick': loggedUserDetails[0].nick,
            'account': loggedUserDetails[0].account,
            'message': messages.client[0].orderMessage
        });
        loggedUserDetails = JSON.parse(loggedUserDetails);
        let html = orderConfirmPage.buildHtml(messages.ui[0], loggedUserDetails, orderBuiltData, orderPriceSum);
        orderBuiltData = JSON.stringify(orderBuiltData);
        let htmlOrderData = { "html": html, "orderData": orderDataRaw, "totalSum": orderPriceSum };
        orderBuiltData = JSON.stringify(htmlOrderData);
        res.send(htmlOrderData);
        delete require.cache[require.resolve("../module/html/content/orderConfirm")];
        return;
    } catch (err) {
        console.error("Error in requestOrderPage:", err);
        res.status(500).send("Server Error");
    }
});

routerClient.post('/placeOrder/', async function(req, res) {
    try {
        if (!req.body.order && !req.body.userId) { res.end(); return; };
        let orderData = Object.entries(req.body.order);
        let userId = req.body.userId;
        let orderInfo = '';
        var orderPriceSum = 0;
        for (i = 0; i < orderData.length; i++) {
            let itemData = await db.dbGetProductDetailsById(orderData[i][0]);
            orderInfo += (itemData[0].itemname + " - " + orderData[i][1] + ", ");
            orderPriceSum += (itemData[0].price * orderData[i][1]);
        };
        let loggedUserDetails = [];
        loggedUserDetails = await db.dbGetClientDetailsById(userId);
        const placed = await db.dbPlaceLegacyOrder(Number(userId), orderInfo, orderPriceSum);
        req.auditOrderId = Number(placed.insertId);
        if (req.session?.qrVisitId) {
            try {
                await db.dbRecordQrVisitOrder(req.session.qrVisitId, {
                    orderId: Number(placed.insertId), clientId: Number(userId),
                    client: loggedUserDetails[0]?.name ?? null, info: orderInfo, total: orderPriceSum
                });
            } catch (error) {
                console.error('Unable to record QR visitor order');
            }
        }
        try {
            await require('../module/hardware/interactions').triggerOrder({
                orderId: Number(placed.insertId), customerId: Number(userId), total: orderPriceSum,
                orderCount: placed.orderCount, sessionId: req.sessionID,
                productIds: orderData.map(([id]) => Number(id))
            });
        } catch (error) {
            console.error('Unable to trigger order interactions');
        }
        const messages = getMessages(req);
        let orderResponse = `
        ${messages.client[0].orderResponse1}
        <br>
        ${orderInfo}
        <br>
        ${messages.client[0].orderResponse2}
        ${orderPriceSum}
        ${messages.client[0].orderResponse3}
        <br>
        ${messages.client[0].orderResponse4}
        ${loggedUserDetails[0].name}
        <br>
        ${messages.client[0].orderResponse5}
        `;
        orderResponse = JSON.stringify(orderResponse);
        res.send(orderResponse);
        return;
    } catch (err) {
        console.error("Error in placeOrder:", err);
        res.status(500).send("Server Error");
    }
});

routerClient.post('/deleteLastOrderConfirm/', async(req, res) => {
    try {
        if (!req.body.id || req.body.id == null) { res.end(); return; }
        let userId = JSON.parse(req.body.id);
        let orderInfo;
        orderInfo = await db.dbConfirmDeleteLastOrderById(userId);
        orderInfo = JSON.stringify({
            'sign': orderInfo.sign,
            'orderId': orderInfo.orderid,
            'sum': orderInfo.sum,
            'info': orderInfo.info,
            'time': orderInfo.time
        });
        orderInfo = JSON.parse(orderInfo);
        loggedUserDetails = await db.dbGetClientDetailsById(userId);
        loggedUserDetails = JSON.stringify({
            'id': userId,
            'name': loggedUserDetails[0].name,
            'nick': loggedUserDetails[0].nick,
            'account': loggedUserDetails[0].account
        });
        loggedUserDetails = JSON.parse(loggedUserDetails);
        const messages = getMessages(req);
        let deleteOrderConfirmPage = require("../module/html/content/orderDeleteConfirm");
        let html = JSON.stringify(deleteOrderConfirmPage.buildHtml(messages.client[0], messages.ui[0], loggedUserDetails, orderInfo));
        res.send(html);
        delete require.cache[require.resolve("../module/html/content/orderDeleteConfirm")];
        return;
    } catch (err) {
        console.error("Error in deleteLastOrderConfirm:", err);
        res.status(500).send("Server Error");
    }
});

routerClient.post('/deleteLastOrder/', async(req, res) => {
    try {
        if (!req.body.id || req.body.id == null) { res.end(); return; };
        let clientId = JSON.parse(req.body.id);
        let deletedOrder;
        const result = await db.dbDeleteLastOrderById(clientId,
            { unpaidOnly: true, onDeleted: order => { deletedOrder = order; } });
        req.auditOutcome = deletedOrder ? 'succeeded' : 'failed';
        if (deletedOrder) {
            req.auditOrderId = Number(deletedOrder.orderid);
            try {
                await require('../module/hardware/interactions').triggerEvent('order_delete',
                    { customerId: Number(clientId), orderId: Number(deletedOrder.orderid), sessionId: req.sessionID });
            } catch (error) {
                console.error('Unable to trigger order deletion interactions');
            }
        }
        const messages = getMessages(req);
        let deleteResponse = result === 'no such order' ? messages.client[0].orderDeleteNone :
            result === 'order already paid' ? messages.client[0].orderDeletePaid :
            messages.client[0].orderDeleteFailed;
        if (deletedOrder) {
            const user = (await db.dbGetClientDetailsById(clientId))[0];
            const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
            deleteResponse = `
            ${messages.client[0].orderDeleteResponse1}
            <br>
            ${esc(String(deletedOrder.info ?? '').replace(/,\s*$/, ''))}
            <br>
            ${messages.client[0].orderDeleteResponse2}
            ${esc(deletedOrder.sum)}
            ${messages.client[0].orderDeleteResponse3}
            <br>
            ${messages.client[0].orderDeleteResponse4}
            ${esc(user.name)} (${esc(clientId)})
            <br>
            ${messages.client[0].orderDeleteResponse5}
            `;
        }
        res.send(JSON.stringify(deleteResponse));
        return;
    } catch (err) {
        console.error("Error in deleteLastOrder:", err);
        res.status(500).send("Server Error");
    }
});

//------------------------CLIENT UI ACTIONS-------------------//

routerClient.post('/getDisplayInfo/', async(req, res) => {
    try {
        if (!req.body || !req.body.id) {
            return res.status(400).json({ error: 'Display request id required' });
        }
        let displayInfo = await db.dbGetDisplayPosts();
        res.json(displayInfo);
    } catch (err) {
        console.error("Error in getDisplayInfo:", err);
        res.status(500).send("Server Error");
    }
});

routerClient.get('/windowIsOpen/', async(req, res) => {
    res.end();
});

routerClient.get('/windowIsClose/', async(req, res) => {
    res.end();
});

module.exports = routerClient;