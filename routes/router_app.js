const express = require('express');
const routerApp = express.Router();
const functions = require('../module/utils/functions');
const db = require('../module/database/db');
const {actionsLogger, ordersLogger} = require('../module/logger');
// const { json } = require('stream/consumers');
const uiConfigStore = require('../module/tools/uiConfigStore');
const localImages = require('../module/utils/localImages');
const loaderConfig = require('../module/tools/loaderConfig');
const themeScenes = require('../module/tools/themeScenes');

const localizationService = require('../module/localization/LocalizationService');

function getMessages(req) {
    const lang = req.session && req.session.lang ? req.session.lang : 'he';
    return localizationService.getMessages(lang);
}

var now = new Date();

//--------------------------------UI-------------------------------//

routerApp.get('/', async function (req, res) {
    // let session = req.session;
    // console.log("LOGIN TO APP ON: " + Date());
    const lang = req.session?.lang || 'he';
    const messages = getMessages(req);
    const ui = messages.ui[0];
    const config = publicUiConfig(req);
    const loader = loaderConfig.resolve(config.loader);
    res.render('index', {
        lang,
        headerHtml: require('../module/html/main/header').buildHtml(ui),
        topMenuHtml: require('../module/html/main/topMenu').buildHtml(ui),
        footerHtml: require('../module/html/main/footer').buildHtml(ui),
        labels: {
            placeholder: config.shopText?.[lang === 'en' ? 'placeholderEn' : 'placeholderHe'] ||
                messages.client[0].inputPlaceholder,
            order: ui.buttonOrder,
            cancel: ui.buttonCancel,
            scrollMore: ui.scrollMoreItems,
            scrollBack: ui.scrollBackItems,
            muteMessages: ui.muteDisplayMessages,
            showMessages: ui.showDisplayMessages,
            messageMuteLoadError: ui.messageMuteLoadError,
            messageMuteSaveError: ui.messageMuteSaveError
        },
        loader,
        loaderText: loaderConfig.pickText(lang === 'he' ? loader.textHe : loader.textEn),
        uiConfigJson: JSON.stringify(config).replace(/</g, '\\u003c')
    });
});

routerApp.get('/messages', async function (req, res) {
    const messages = getMessages(req);
    const lang = req.session?.lang === 'en' ? 'En' : 'He';
    const text = uiConfigStore.getConfig().shopText || {};
    res.set('Cache-Control', 'no-store').send({
        ...messages,
        client: [{ ...messages.client[0],
            inputPlaceholder: text['placeholder' + lang] || messages.client[0].inputPlaceholder,
            inputPlaceholderFocus: text['placeholderFocus' + lang] || messages.client[0].inputPlaceholderFocus,
            notExist: text['unknownName' + lang] || messages.client[0].notExist }],
        error: [{ ...messages.error[0], orderNoOrderData: text['emptyOrder' + lang] || messages.error[0].orderNoOrderData }]
    });
});

routerApp.get('/theme', async function (req, res) {
    const config = publicUiConfig(req);
    res.set('Cache-Control', 'no-store').json({
        theme: config.theme,
        backgroundMode: config.backgroundMode
    });
});

function publicUiConfig(req) {
    const { themeScenes: scenes, productCardSets, ...config } =
        themeScenes.forUser(uiConfigStore.getConfig(), req.cookies?.shopStyle);
    return {
        ...config,
        backgroundImage: localImages.backgroundImage(config.backgroundImage) ? config.backgroundImage : '',
        backgroundRandomPool: Array.isArray(config.backgroundRandomPool)
            ? config.backgroundRandomPool.filter(localImages.backgroundImage) : []
    };
}

routerApp.get('/ui-config', async function (req, res) {
    res.set('Cache-Control', 'no-store');
    res.json(publicUiConfig(req));
});

routerApp.get('/header', function (req, res) {
    // console.log("SEND HEADER");
    // res.render('header');
    const messages = getMessages(req);
    let renderHeader = require("../module/html/main/header");
    let html = renderHeader.buildHtml(messages.ui[0]);
    res.send(html);
});

routerApp.get('/topMenu', function (req, res) {
    // console.log("SEND SIDEMENU");    
    // res.render('topMenu');
    const messages = getMessages(req);
    let renderTopMenu = require("../module/html/main/topMenu");
    let html = renderTopMenu.buildHtml(messages.ui[0]);
    res.send(html);
});

routerApp.get('/sideMenu', function (req, res) {
    // console.log("SEND TOPMENU");
    // res.render('sideMenu');
    const messages = getMessages(req);
    let renderSideMenu = require("../module/html/main/sideMenu");
    let html = renderSideMenu.buildHtml(messages.ui[0], req.session.userclass, req.session.lang);
    res.send(html);
});

routerApp.get('/floatMenu', function (req, res) {
    // console.log("SEND FLOATMENU");
    // res.render('floatMenu');
    const messages = getMessages(req);
    let renderFloatMenu = require("../module/html/main/floatMenu");
    let html = renderFloatMenu.buildHtml(messages.ui[0]);
    res.send(html);
});

routerApp.get('/content', function (req, res) {
    // console.log("SEND CONTENT DIV");
    res.render('content');
});

routerApp.get('/contentScript', function (req, res) {
    // console.log("SEND CONTENT SCRIPT");
    res.render('contentScript');
});

routerApp.get('/about', function (req, res) {
    // console.log("SEND ABOUT");
    // res.render('about');
    const messages = getMessages(req);
    let renderAbout = require("../module/html/main/about");
    let html = renderAbout.buildHtml(messages.ui[0]);
    res.send(html);
});

routerApp.get('/footer', function (req, res) {
    // console.log("SEND FOOTER");
    // res.render('footer');
    const messages = getMessages(req);
    let renderFooter = require("../module/html/main/footer");
    let html = renderFooter.buildHtml(messages.ui[0]);
    res.send(html);
});

//--------------------------------ELEMENTS-------------------------------//

routerApp.get('/getProducts/', async (req, res) => {
    try {
        let itemArrayToHtml = require("../module/html/content/productItem");
        let listFromDb = await db.dbGetProducts();
        const messages = getMessages(req);
        let html = itemArrayToHtml.buildHtml(messages.ui[0],listFromDb);
        res.send(html);
        // console.log("SENT PRODUCTS")
        delete require.cache[require.resolve("../module/html/content/productItem")];
        return;
    } catch (err) {
        console.error("Error in getProducts:", err);
        res.status(500).send("Server Error");
    }
});

routerApp.get('/getProductsJson/', async (req, res) => {
    try {
        let products = [];
        let listFromDb;
        listFromDb = await db.dbGetProducts();
        listFromDb.forEach(item => {
            let row = [item.itemid, item.itemname, item.price, item.itemimgpath];
            products.push(JSON.parse(JSON.stringify(row)));
        });
        res.send(products);
    } catch (err) {
        console.error("Error in getProductsJson:", err);
        res.status(500).send("Server Error");
    }
});

//--------------------------------USERS-------------------------------//

module.exports = routerApp;