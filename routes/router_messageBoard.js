const express = require('express');
const routerMessageBoard = express.Router();
const functions = require('../module/utils/functions');
const db = require('../module/database/db');
const boardImageUpload = require('../module/html/messageBoard/imageUpload');
const { messageBoardLogger, actionsLogger, errorLogger } = require('../module/logger');
const localizationService = require('../module/localization/LocalizationService');
const botConfigStore = require('../module/tools/botConfigStore');
const boardInstructions = require('../module/tools/boardInstructions');
const adminEvents = require('../module/tools/adminEvents');
const botErrors = require('../module/tools/botErrors');
const forumPresence = require('../module/html/messageBoard/presence');
const busyNotice = require('../module/html/messageBoard/busyNotice');
const chatFollowUp = require('../module/html/messageBoard/chatFollowUp');

function getMessages(req) {
    const lang = req.session && req.session.lang ? req.session.lang : 'he';
    return localizationService.getMessages(lang);
}

function visiblePosts(req, posts) {
    return req.personalClient ? posts.filter(post => Number(post.user) !== 77) : posts;
}

const clientEvents = require('./router_client_events');

const MaxPostLength = 400;
routerMessageBoard.use('/presence', forumPresence.router);

let chatbot = require("../module/outsource/chatbot");
let photobot = require("../module/outsource/photobot")
let qrTools = require("../module/tools/qrTools");

//------------------------REMOTE CLIENT BOARD-------------------//

// routerMessageBoard.get('/remoteMboard/', async function (req, res) {
//     res.render('remoteMessage',{
//         msgHeader:messageUi.remoteMessageBoardHeader,
//         msgButtonSend:messageUi.remoteMessageBoardButtonSendMessage,
//         msgButtonSendError:messageUi.remoteMessageBoardButtonErrorMessage,
//         msgInputPlaceholder:messageUi.remoteMessageBoardPlaceholder,
//         msgOtherSideIsTypingMessage:messageUi.otherSideIsTypingMessage,
//         msgButtonAddPicture:messageUi.remoteMessageBoardButtonAddPicture,
//         msgButtonRemovePicture:messageUi.remoteMessageBoardButtonRemovePicture,
//         msgButtonSendError:messageUi.remoteMessageBoardButtonErrorMessage
//     });
// });


//------------------------CLIENT MESSAGEBOARD UI-------------------//

routerMessageBoard.get('/openBoard', async function(req, res) {
    let posts = await db.dbGetAllPosts();
    const messages = getMessages(req);
    let renderMessageBoard = require("../module/html/messageBoard/boardWindow");
    let html = renderMessageBoard.buildHtml(messages.ui[0], visiblePosts(req, posts));
    res.send(html);
    var funcTime = new Date().toLocaleString("HE", { timeZone: "Asia/Jerusalem" });
    // messageBoardLogger.clientMessageBoard(`
    // time: ${funcTime} 
    // "OPEN BOARD WINDOW"
    // `); 
    return;
});

//------------------------CLIENT MESSAGEBOARD ACTIONS COMMANDS-------------------//

routerMessageBoard.post('/insertPost/', async(req, res) => {
    if (!req.body.post || req.body.post == null || req.body.post == "") { res.end(); return; };
    var post = (req.body.post);
    if (post.length > MaxPostLength) { res.end(); return; };
    
    const messages = getMessages(req);
    let botSettings;
    try {
        botSettings = botConfigStore.getBoardSettings(messages.ui[0], req.session?.lang || 'he');
    } catch (error) {
        botErrors.logBotError('configuration', error);
        return res.status(500).send('Unable to load bot settings');
    }
    const messageUi = botSettings.ui;
    if (req.personalClient && (findReferences(post, messageUi.createQrToRemoteBoard) ||
        findReferences(post, messageUi.createQrToRemoteApp))) {
        return res.status(403).json({ error: 'staff_only' });
    }
    const chatBusyAtArrival = chatbot.chatbotIsBusy == 1;
    const chatGeneration = busyNotice.current('chatbot');
    const painterBusyAtArrival = photobot.photobotIsBusy == 1;
    const painterGeneration = busyNotice.current('painter');

    const instruction = boardInstructions.findInstruction(post, botSettings.instructions);
    if (findReferences(post, messageUi.createQrToRemoteBoard) == true) {
        createQrToRemoteBoard(messageUi);
        req.body.user = 77;
    };
    if (findReferences(post, messageUi.createQrToRemoteApp) == true) {
        createQrToRemoteApp(messageUi);
        req.body.user = 77;
    };
    var img;
    let user = req.body.user;
    let dbResponse = await db.dbInsertPost(post, user, img);
    const painterCommand = [messageUi.photobotCodeActivate, messageUi.photobotCodeActivatePainting, messageUi.photobotCodeActivateItemImage]
        .some(code => findReferences(post, code));
    const explicitChat = findReferences(post, messageUi.chatbotName1Variations);
    let chatRequested = explicitChat;
    try {
        if (botSettings.chatbotEnabled && !chatRequested && !painterCommand && !instruction) {
            chatRequested = await chatFollowUp.shouldReply(req.sessionID, dbResponse?.insertId, botSettings.chatbotFollowUp);
        }
    } catch (error) {
        botErrors.logBotError('chatbot-follow-up', error);
        sendRefreshPostsEventToAllClients();
        return res.status(500).send('Unable to check chatbot conversation');
    }
    if (botSettings.chatbotEnabled && chatRequested) {
        if (chatBusyAtArrival) busyNotice.notify('chatbot', botSettings.chatbotBusy, messageUi.chatbotBusy, botSettings.lang, chatGeneration);
        else sendPostToChatbot(post, messageUi, botSettings, req.sessionID, !explicitChat, dbResponse?.insertId);
    }
    if (botSettings.painterEnabled) {
        const command = [
            { code: messageUi.photobotCodeActivate, mode: 1 },
            { code: messageUi.photobotCodeActivatePainting, mode: 2 },
            { code: messageUi.photobotCodeActivateItemImage, item: true }
        ].filter(entry => findReferences(post, entry.code)).sort((a, b) => b.code.length - a.code.length)[0];
        if (command && painterBusyAtArrival) busyNotice.notify('painter', botSettings.painterBusy, messageUi.photobotBusy, botSettings.lang, painterGeneration);
        else if (command?.item) sendPostToPhotobotItemPhoto(post, messageUi, botSettings);
        else if (command) sendPostToPhotobot(command.mode, post, messageUi, botSettings);
    }
    if (instruction) sendInstructionAsChatbot(instruction);
    var funcTime = getTime();
    // messageBoardLogger.clientMessageBoard(`
    // time: ${funcTime} 
    // "INSERTED POST"
    // `); 
    let posts = await db.dbGetAllPosts();
    let renderMessageBoard = require("../module/html/messageBoard/boardWindow");
    let html = renderMessageBoard.buildHtml(messageUi, visiblePosts(req, posts));
    res.json(html);
    res.end();
    notifyNewPost(req.sessionID, Number(user) === 77);
    return;
});

routerMessageBoard.post('/pinPost/', async(req, res) => {
    if (!req.body.postid || req.body.postid == null) { res.end(); return; };
    let postid = JSON.parse(req.body.postid);
    if (!Number.isInteger(postid)) { res.end(); return; };
    let dbResponse = await db.dbIsPostPindById(postid);
    let dbAction;
    let currentPin = dbResponse[0].pin;
    let newPin;
    if (currentPin == null) {
        currentPin = 0;
        newPin = 1
    };
    newPin = currentPin == 0 ? 1 : 0;
    dbAction = await db.dbPinPostById(newPin, postid);
    // messageBoardLogger.clientMessageBoard(`
    // set ${postid} pin value to ${newPin}
    // `);
    res.json('ok post pind');
    res.end();
    sendRefreshPostsNoScrollEventToAllClients();
    return;
});

routerMessageBoard.post('/deletePost/', async(req, res) => {
    if (!req.body.postid || req.body.postid == null) { res.end(); return; };
    let postid = JSON.parse(req.body.postid);
    if (!Number.isInteger(postid)) { res.end(); return; };
    if (req.body.postContent) {  return; };
    let dbResponse = await db.dbDeletePostById(postid);
    var funcTime = getTime();
    // messageBoardLogger.clientMessageBoard(`
    // time: ${funcTime} 
    // "DELETED POST"
    // `); 
    let posts = await db.dbGetAllPosts();
    const messages = getMessages(req);
    let renderMessageBoard = require("../module/html/messageBoard/postsDiv");
    let html = renderMessageBoard.buildHtml(messages.ui[0], visiblePosts(req, posts));
    res.json(html);
    res.end();
    sendRefreshPostsNoScrollEventToAllClients();
    return;
});

routerMessageBoard.post('/insertImage', async(req, res) => {
    const messageUi = getMessages(req).ui[0];
    const chatBusyAtArrival = chatbot.chatbotIsBusy == 1;
    const chatGeneration = busyNotice.current('chatbot');
    let settings;
    let post;
    let postId;
    try {
        post = await boardImageUpload.receiveImage(req, async (text, image) => {
            settings = botConfigStore.getBoardSettings(messageUi, req.session?.lang || 'he');
            const result = await db.dbInsertPost(text, null, image);
            postId = result?.insertId;
        });
    } catch (error) {
        return boardImageUpload.respondToError(res, error);
    }
    const explicitChat = findReferences(post, settings.ui.chatbotName1Variations);
    let chatRequested = explicitChat;
    try {
        const painterCommand = [settings.ui.photobotCodeActivate, settings.ui.photobotCodeActivatePainting, settings.ui.photobotCodeActivateItemImage]
            .some(code => findReferences(post, code));
        if (settings.chatbotEnabled && post.trim() && !chatRequested && !painterCommand) {
            chatRequested = await chatFollowUp.shouldReply(req.sessionID, postId, settings.chatbotFollowUp);
        }
    } catch (error) {
        botErrors.logBotError('chatbot-follow-up', error);
        sendRefreshPostsEventToAllClients();
        return res.status(500).send('Unable to check chatbot conversation');
    }
    if (settings.chatbotEnabled && chatRequested) {
        if (chatBusyAtArrival) busyNotice.notify('chatbot', settings.chatbotBusy, settings.ui.chatbotBusy, settings.lang, chatGeneration);
        else sendPostToChatbot(post, settings.ui, settings, req.sessionID, !explicitChat, postId);
    }
    res.status(201).json({ ok: true });
    notifyNewPost(req.sessionID);
});

async function insertPostDirect(post, image, user) {
    if (user == null) { user = 77; }
    if (post == null) { post = ''; }
    if (image != null){
        image = JSON.stringify(image);
    };    
    let dbResponse = await db.dbInsertPost(post, user, image);
    var funcTime = getTime();
    // messageBoardLogger.clientMessageBoard(`
    // time: ${funcTime} 
    // "INSERTED POST DIRECTLY TO BOARD"
    // `);     
    notifyNewPost(undefined, Number(user) === 77);
    return;
};

async function insertImageDirect(image, user) {
    if (user == null) { user = 77; }
    if (post == null) { post = ''; }
    if (image == null) { image = ''; }
    image = JSON.stringify(image);
    let dbResponse = await db.dbInsertPost(post, user, image);
    var funcTime = getTime();
    // messageBoardLogger.clientMessageBoard(`
    // time: ${funcTime} 
    // "INSERTED IMAGE DIRECTLY TO BOARD"
    // `);     
    notifyNewPost(undefined, Number(user) === 77);
    return;
};

async function removePostDirectByUser(user) {
    if (user == null) { return; }
    let dbResponse = await db.dbDeletePostByUsername(user);
    var funcTime = getTime();
    // messageBoardLogger.clientMessageBoard(`
    // time: ${funcTime} 
    // "DELETE POST DIRECTLY FROM BOARD"
    // `);     
    sendRefreshPostsEventToAllClients();
    return;
};

function findReferences(source, target) {
    return (Array.isArray(target) ? target : [target]).some(value => source.includes(value));
};

function findReferencesWithIndex(source, target) {
    if (Array.isArray(target)) {
        for (let i = 0; i < target.length; i++) {
            let find = source.indexOf(target[i]);
            if (find >= 0) {
                return find;
            };
        };
    };
    let find = source.indexOf(target);
    if (find >= 0) {
        return find;
    };
    return -1;
};

async function sendPostToPhotobot(mode, post, messageUi, settings) {
    if (photobot.photobotIsBusy == 1) {
        busyNotice.notify('painter', settings.painterBusy, messageUi.photobotBusy, settings.lang);
        return;
    }
    const code = mode == 2 ? messageUi.photobotCodeActivatePainting : messageUi.photobotCodeActivate;
    post = post.substring(findReferencesWithIndex(post, code) + code.length).trim();
    photobot.photobotIsBusy = 1;
    busyNotice.begin('painter');
    forumPresence.setBotTyping('painter', true, mode);
    try {
        sendPhotobotIsNotPaintingToAllClients();
        if (mode == 1) sendPhotobotIsPaintingToAllClients();
        else sendPhotobotIsPaintingApaintingToAllClients();
        const photo = await photobot.askForPhoto(mode, post);
        await db.dbInsertPost('', 76, JSON.stringify(photo));
        notifyNewPost();
    } catch (error) {
        await reportBotError(error, messageUi.photobotError, 76);
    } finally {
        photobot.photobotIsBusy = 0;
        forumPresence.setBotTyping('painter', false);
        busyNotice.finished('painter');
        sendPhotobotIsNotPaintingToAllClients();
    }
    return;
};

async function sendPostToPhotobotItemPhoto(post, messageUi, settings) {
    if (photobot.photobotIsBusy == 1) {
        busyNotice.notify('painter', settings.painterBusy, messageUi.photobotBusy, settings.lang);
        return;
    }
    let messageStart = findReferencesWithIndex(post, messageUi.photobotCodeActivateItemImage);
    messageStart = messageStart + messageUi.photobotCodeActivateItemImage.length;
    post = post.substring(messageStart);
    post = post.indexOf(' ') == 0 ? post.substring(1) : post;
    let isPainting = findReferencesWithIndex(post, messageUi.photobotCodeActivateItemImagePainting);
    let mode = (isPainting >= 0) ? 2 : 1;
    photobot.photobotIsBusy = 1;
    busyNotice.begin('painter');
    forumPresence.setBotTyping('painter', true, mode);
    try {
        sendPhotobotIsNotPaintingToAllClients();
        if (mode == 1) sendPhotobotIsPaintingToAllClients();
        else sendPhotobotIsPaintingApaintingToAllClients();
        const photo = await photobot.askForPhoto(mode, post, 1);
        await db.dbInsertPost('', 76, JSON.stringify(photo));
        notifyNewPost();
    } catch (error) {
        await reportBotError(error, messageUi.photobotError, 76);
    } finally {
        photobot.photobotIsBusy = 0;
        forumPresence.setBotTyping('painter', false);
        busyNotice.finished('painter');
        sendPhotobotIsNotPaintingToAllClients();
    }
    return;
};

let instructionsInProgress = 0;
const INSTRUCTION_MIN_TYPING_MS = 1500;

async function sendInstructionAsChatbot(instruction) {
    instructionsInProgress++;
    forumPresence.setBotTyping('chatbot', true);
    try {
        // Cached or fallback replies are instant, so hold the indicator long enough to be seen.
        const [reply] = await Promise.all([
            boardInstructions.sayInstruction(instruction),
            new Promise(resolve => setTimeout(resolve, INSTRUCTION_MIN_TYPING_MS))
        ]);
        await db.dbInsertPost(reply, 75);
        notifyNewPost();
    } catch (error) {
        botErrors.logBotError('instructions', error);
    } finally {
        if (--instructionsInProgress === 0 && chatbot.chatbotIsBusy != 1) forumPresence.setBotTyping('chatbot', false);
    }
}

routerMessageBoard.get('/instructions', (req, res) => {
    try {
        const settings = botConfigStore.getSettings().instructions;
        res.set('Cache-Control', 'no-store').json(boardInstructions.publicInstructions(settings));
    } catch (error) {
        botErrors.logBotError('configuration', error);
        res.status(500).json({ error: 'Unable to load instructions' });
    }
});

async function sendPostToChatbot(post, messageUi, settings, sessionId, followUp, postId) {
    if (chatbot.chatbotIsBusy == 1) {
        busyNotice.notify('chatbot', settings.chatbotBusy, messageUi.chatbotBusy, settings.lang);
        return;
    }
    chatbot.chatbotIsBusy = 1;
    busyNotice.begin('chatbot');
    forumPresence.setBotTyping('chatbot', true);
    try {
        const remember = findReferencesWithIndex(post, messageUi.chatbotRememberCode);
        const forget = findReferencesWithIndex(post, messageUi.chatbotForgetCode);
        const forgetEverything = findReferencesWithIndex(post, messageUi.chatbotForgetEverythingCode);
        if (remember >= 0) await sendFactToChatbot(post.substring(remember + messageUi.chatbotRememberCode.length));
        if (forget >= 0 && forgetEverything < 0) await sendRemoveFactToChatbot(post.substring(forget + messageUi.chatbotForgetCode.length));
        if (forgetEverything >= 0) await sendRemoveAllFactsToChatbot();
        sendChatBotIsNotTypingToAllClients();
        sendChatBotIsTypingToAllClients();
        const chatbotPost = await chatbot.talkToDavid(post, { followUp, postId });
        const result = await db.dbInsertPost(chatbotPost, 75);
        chatFollowUp.recordReply(sessionId, result?.insertId);
        notifyNewPost();
    } catch (error) {
        await reportBotError(error, messageUi.chatbotError, 75);
    } finally {
        chatbot.chatbotIsBusy = 0;
        if (instructionsInProgress === 0) forumPresence.setBotTyping('chatbot', false);
        busyNotice.finished('chatbot');
        sendChatBotIsNotTypingToAllClients();
    }
    return;
};

async function reportBotError(error, message, user) {
    botErrors.logBotError(user === 75 ? 'chatbot' : 'painter', error);
    try {
        await db.dbInsertPost(message, user);
        notifyNewPost();
    } catch (postError) {
        botErrors.logBotError('error-notification', postError);
    }
}

async function sendFactToChatbot(fact) {
    let dbResponse = await db.dbInsertFact(fact);
    adminEvents.notify('factsChanged');
    return dbResponse;
};

async function sendRemoveFactToChatbot(fact) {
    let dbResponse = await db.dbRemoveFact(fact);
    adminEvents.notify('factsChanged');
    return dbResponse;
};

async function sendRemoveAllFactsToChatbot() {
    let dbResponse = await db.dbRemoveAllFacts();
    adminEvents.notify('factsChanged');
    return dbResponse;
};

async function createQrToRemoteBoard(messageUi) {
    let qrImg = await qrTools.createQrToRemoteBoard();
    qrImg = '../qrCode/' + qrImg;
    let qRpost = messageUi.qRmessageToRemoteBoard;
    insertPostDirect(qRpost, qrImg, 77);
    let time = 3 * 60 * 1000;
    let timer = setTimeout(() => {
        removePostDirectByUser(77)
    }, time);
    return;
};

async function createQrToRemoteApp(messageUi) {
    let qrData = await qrTools.createQrToRemoteApp();    
    let link = qrData.link;
    let qrImg = qrData.filename;
    qrImg = '../qrCode/' + qrImg;
    let qrPost = messageUi.qRmessageToRemoteBoard;
    insertPostDirect(link, qrImg, 77);
    insertPostDirect(qrPost, null, 77);
    let time = 3 * 60 * 1000;
    let timer = setTimeout(() => {
        removePostDirectByUser(77)
    }, time);
    return;
};

function notifyNewPost(senderSessionId, staffOnly = false) {
    sendRefreshPostsEventToAllClients();
    clientEvents.sendEventTo({ type: 'sound', cue: 'postReceived' }, client =>
        (senderSessionId === undefined || client.sessionId !== senderSessionId) && (!staffOnly || !client.personal));
}

function sendRefreshPostsEventToAllClients() {
    clientEvents.sendEvents("reloadPosts");
    return;
};

function sendRefreshPostsNoScrollEventToAllClients() {
    clientEvents.sendEvents("reloadPostsNoScroll");
    return;
};

function sendChatBotIsTypingToAllClients() {
    // console.log("SENDING EVENT CHATBOTISTYPING");
    clientEvents.sendEvents("chatbotIsTyping");
    return;
};

function sendChatBotIsNotTypingToAllClients() {
    // console.log("SENDING EVENT CHATBOTISNOTTYPING");
    clientEvents.sendEvents("chatbotIsNotTyping");
    return;
};

function sendPhotobotIsPaintingToAllClients() {
    // console.log("SENDING EVENT photobotIsPainting");
    clientEvents.sendEvents("photobotIsPainting");
    return;
};

function sendPhotobotIsPaintingApaintingToAllClients() {
    // console.log("SENDING EVENT photobotIsPaintingApainting");
    clientEvents.sendEvents("photobotIsPaintingApainting");
    return;
};

function sendPhotobotIsNotPaintingToAllClients() {
    // console.log("SENDING EVENT photobotIsNotPainting");
    clientEvents.sendEvents("photobotIsNotPainting");
    return;
};

routerMessageBoard.get('/reloadPosts/', async(req, res) => {
    let posts = await db.dbGetAllPosts();
    var funcTime = getTime();
    // messageBoardLogger.clientMessageBoard(`
    // time: ${funcTime} 
    // "SENT ALL POSTS TO CLIENT"
    // `); 
    const messages = getMessages(req);
    let renderMessageBoard = require("../module/html/messageBoard/postsDiv");
    let html = renderMessageBoard.buildHtml(messages.ui[0], visiblePosts(req, posts));
    res.json(html);
    res.end();
    return;
});

//------------------------CLIENT MESSAGEBOARD UI ACTIONS-------------------//

routerMessageBoard.get('/windowIsOpen/', async(req, res) => {
    var funcTime = getTime();
    // messageBoardLogger.clientMessageBoard(`
    // time: ${funcTime} 
    // "WINDOW IS OPEN"
    // `);    
    res.end();
});

routerMessageBoard.get('/windowIsClose/', async(req, res) => {
    var funcTime = getTime();
    // messageBoardLogger.clientMessageBoard(`
    // time: ${funcTime} 
    // "WINDOW IS CLOSE"
    // `);    
    res.end();
});

function getTime() {
    return new Date().toLocaleString("HE", { timeZone: "Asia/Jerusalem" });
};

module.exports = routerMessageBoard;