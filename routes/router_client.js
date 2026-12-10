const express = require('express');
const routerClient = express.Router();
const functions = require('../module/utils/functions');
const db = require('../module/database/db');
const { actionsLogger, ordersLogger, errorLogger } = require('../module/logger');
const validatorClient = require("../module/input/inputValidatorClient.js");
const localizationService = require('../module/localization/LocalizationService');

const activeClientLogins = new Map();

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

routerClient.post('/userLogin/', async(req, res) => {
    try {
        const id = Number(req.body && req.body.id);
        if (!Number.isInteger(id) || id <= 0 || !req.sessionID) {
            return res.status(400).json({ error: 'Valid user ID required' });
        }
        const loggedUserDetails = await db.dbGetClientDetailsById(id);
        if (!loggedUserDetails.length) return res.status(404).json({ error: 'User not found' });
        const user = loggedUserDetails[0];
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
        return res.json(response);
    } catch (err) {
        console.error("Error in userLogin:", err);
        return res.status(500).send("Server Error");
    }
});

routerClient.post('/userLogout/', async(req, res) => {
    const id = Number(req.body && req.body.id);
    if (!Number.isInteger(id) || id <= 0 || !req.sessionID) {
        return res.status(400).json({ error: 'Valid user ID required' });
    }
    const activeLogin = activeClientLogins.get(req.sessionID);
    if (activeLogin && activeLogin.id === id) activeClientLogins.delete(req.sessionID);
    return res.json({ message: `userId ${id} logged out` });
});

routerClient.post('/getUserPage/', async(req, res) => {
    try {
        if (!req.body.id || req.body.id == null) { res.end(); return; }
        let reqId = req.body.id;
        let userPageModule = require("../module/html/content/userPage");
        let loggedUserDetails = [];
        loggedUserDetails = await db.dbGetClientDetailsById(req.body.id);
        if (loggedUserDetails.length < 1) {
            console.log("ATTEMPTED INFO FOR INVALID USER ID");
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

routerClient.post('/userAutoLogout/', async(req, res) => {
    try {
        const id = Number(req.body && req.body.id);
        if (!Number.isInteger(id) || id <= 0 || !req.sessionID) {
            return res.status(400).json({ error: 'Valid user ID required' });
        }
        const autoLoggedOutUserDetails = await db.dbGetClientDetailsById(id);
        if (!autoLoggedOutUserDetails.length) return res.status(404).json({ error: 'User not found' });
        const user = autoLoggedOutUserDetails[0];
        // actionsLogger.userAction(`
        // message: AUTOLOGGEDOUT FROM USER : 
        // name:${autoLoggedOutUserDetails[0].name}
        // nick:${autoLoggedOutUserDetails[0].nick}
        // account:${autoLoggedOutUserDetails[0].account}
        // `);

        const messages = getMessages(req);
        activeClientLogins.delete(req.sessionID);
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
});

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
        console.log(messages.client[0].clientChangeNickOk + '' + newNick)
        res.json({ 'errorClient': messages.client[0].clientChangeNickOk + newNick });
        actionsLogger.userAction(`
        message: CHANGE NICKNAME OF USER : 
        id: ${req.body.id} ,
        name:${existingUserDetails[0].name},
        nick:${existingUserDetails[0].nick},
        account:${existingUserDetails[0].account}
        TO NEW NICKNAME: ${newNick}
        `);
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
                console.log("ERROR WITH ITEMS QUANTITY");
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
        var orderTime = new Date().toLocaleString("HE", { timeZone: "Asia/Jerusalem" });
        orderTime = orderTime.slice(0, 19).replace('T', ' ');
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
        let orderResult;
        orderResult = await db.dbInsertOrderToOrders(orderTime, userId, orderInfo, orderPriceSum);
        let orderClient;
        orderClient = await db.dbInsertOrderToClient(orderTime, userId, orderPriceSum);
        ordersLogger.order(`
            time: ${orderTime} 
            user: ${userId} 
            sum: ${orderPriceSum} 
            contains: ${orderInfo}
            `);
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
        ordersLogger.orderDelete(`
        user: ${userId} 
        contains: ${orderInfo.info}
        `);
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
        let deleteLastOrderResponse;
        deleteLastOrderResponse = JSON.stringify(await db.dbDeleteLastOrderById(clientId));
        res.send(deleteLastOrderResponse);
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
    var funcTime = new Date().toLocaleString("HE", { timeZone: "Asia/Jerusalem" });
    // actionsLogger.userAction(`
    // time: ${funcTime} 
    // "WINDOW IS OPEN"
    // `);    
    res.end();
});

routerClient.get('/windowIsClose/', async(req, res) => {
    var funcTime = new Date().toLocaleString("HE", { timeZone: "Asia/Jerusalem" });
    // actionsLogger.userAction(`
    // time: ${funcTime} 
    // "WINDOW IS CLOSE"
    // `);    
    res.end();
});

module.exports = routerClient;