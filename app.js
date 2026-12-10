require("dotenv").config();
var favicon = require('serve-favicon');
const express = require('express');
const sessions = require('express-session');
const sqlStore = require('express-mysql-session')(sessions);
const path = require('node:path');
const fs = require('fs');
const readline = require('readline');
const { stringify } = require("csv-stringify");
var formidable = require('formidable');
const bcrypt = require("bcrypt");
const cookieParser = require("cookie-parser");
const helmet = require('helmet');
let ejs = require('ejs');
const querystring = require('querystring');

var validator = require('validator');

var SSE = require('express-sse');
var sse = new SSE(["array", "containing", "initial", "content", "(optional)"]);

//--------------RATE LIMIT------------------------//
const rateLimit = require('express-rate-limit');
const rateLimitMain = rateLimit({
    windowMs: 1 * 15 * 1000,
    max: 1000,
    standardHeaders: true,
    legacyHeaders: false,
    handler: function(req, res) {
        console.log(getTime());
        console.log("--------RATE LIMIT---------");
        return res.end();
    }
});

const startupTools = require('./module/tools/startupClean.js');
const db = require('./module/database/db.js');
const validateToken = require("./module/session/tokenVal");
const sessionClassMW = require("./module/session/sessionClass.js");
const validatorClient = require("./module/input/inputValidatorClient.js");
const clientEvents = require('./routes/router_client_events');
// const rateLimitMiddle = require("./module/input/inputThresh.js");
const { errorLogger, clientLogger, actionsLogger, ordersLogger } = require('./module/logger');

const localizationService = require('./module/localization/LocalizationService');
let messagesJson = localizationService.getMessages();
let messageUi = messagesJson.ui[0];
let messageClient = messagesJson.client[0];
let messageError = messagesJson.error[0];

const routerAdmin = require('./routes/router_admin');
const routerManage = require('./routes/router_manage');
const routerAccountant = require('./routes/router_accountant');
const routerClient = require('./routes/router_client');
const routerClientEvents = require('./routes/router_client_events');
const routerApp = require('./routes/router_app');
const routerMessageBoard = require('./routes/router_messageBoard');
const routerRemoteMessageBoard = require('./routes/router_messageRemote');
const imageShare = require('./routes/router_imageShare');
const appPackage = require('./package.json');


const appPort = process.env.APP_PORT;
const appName = process.env.APP_NAME;
const appMode = process.env.APP_MODE;
const production = process.env.APP_MODE === "production";

const ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET;
const COOKIE_EXPIRATION = Number(process.env.COOKIE_EXPIRATION);
const SESSION_NAME = process.env.SESSION_NAME;

const DEFAULTADMIN = process.env.DEFAULTADMIN;
const DEFAULTADMINPASS = process.env.DEFAULTADMINPASS;

const OPENAI_KEY = process.env.OPENAI_API_KEY;
const appVersion = process.env.APP_VERSION || appPackage.version || '0.0.0';

const app = express();
const port = appPort;

app.locals.appVersion = appVersion;

app.set('trust proxy', 1);

app.use(favicon(path.join(__dirname, 'public/favicon.ico')));

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

//--------------SESSION CONFIG------------------------//

const sqlSessionStoreOptions = {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DB,
};

const sessionStore = new sqlStore(sqlSessionStoreOptions);
app.locals.sessionStore = sessionStore;

app.use(sessions({
    name: SESSION_NAME,
    userid: `userId`,
    sessionid: ``,
    secret: ACCESS_TOKEN_SECRET,
    resave: false,
    saveUninitialized: false,
    store: sessionStore,
    expires: COOKIE_EXPIRATION,
    cookie: {
        name: SESSION_NAME,
        secure: false,
        httpOnly: true,
        maxAge: COOKIE_EXPIRATION
    }
}));

app.get('/lang/:lang', (req, res) => {
    const lang = req.params.lang;
    if (['he', 'en'].includes(lang)) {
        req.session.lang = lang;
        console.log(`Language switched to: ${lang}`);
    }
    const referer = req.get('Referer');
    if (referer) {
        res.redirect(referer);
    } else {
        res.redirect('/');
    }
});

if (!production) {
    sessionStore.onReady().then(() => {
        console.log('MySQLStore ready');
    }).catch(error => {
        console.error(error);
    });
};

let clientsSSE = [];

//--------------HELMET CONFIG------------------------//
app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                ...helmet.contentSecurityPolicy.getDefaultDirectives(),
                "script-src": ["'self'", "'unsafe-inline'", "'unsafe-hashes'"],
                "script-src-attr": ["'self'", "'unsafe-inline'"],
                "img-src": ["'self'", "blob: https: data:"],
            },
        },
    })
);

app.use(rateLimitMain);

var now = new Date();
console.log("System Startup Time : " + Date());

app.use('/shared-image', imageShare.publicRouter);
app.use('/forum-image-share', sessionClassMW(120), imageShare.shareRouter);
app.use(express.static(__dirname + 'public'));
app.use('/install', express.static(__dirname + '/public/install'));
app.use('/css', express.static(__dirname + '/public/css'));
app.use('/js', sessionClassMW(120), express.static(__dirname + '/public/js'));
app.use('/img', sessionClassMW(120), express.static(__dirname + '/public/img'));
app.use('/photobot', express.static(__dirname + '/public/img/photobot'));
app.use('/qrCode', sessionClassMW(120), express.static(__dirname + '/public/img/qrCode'));
app.use('/posts', sessionClassMW(120), express.static(__dirname + '/public/img/posts'));
app.use('/fonts', sessionClassMW(120), express.static(__dirname + '/public/fonts'));
app.use('/report', sessionClassMW(120), express.static(__dirname + '/public/report'));
app.use('/items', sessionClassMW(120), express.static(__dirname + '/public/img/items'));
app.use('/posts', sessionClassMW(120), express.static(__dirname + '/public/img/posts'));
app.set('views', './views');
app.set('view engine', 'ejs');

function getSimpleTime() {
    const now = new Date();
    const simpleTime = now.getHours() + ':' + now.getMinutes() + ':' + now.getSeconds();
    return simpleTime;
};

// ---------------------- DB INIT ----------------------------------- //
async function dbInit() {
    try {
        await db.dbInitSchema();
    } catch (err) {
        console.error("database init failed. exiting now...");
        process.exit(1);
    }
};
dbInit();

//------------------------------USER SESSION-------------------------------------//
app.get('/', async(req, res) => {
    if (!req || req == null) { res.sendStatus(401).end(); };
    const clientIp = req.headers['x-forwarded-for'];
    console.log(`LOGIN PAGE REQUEST FROM ${clientIp}`);
    clientLogger.clientAttempted(`
  LOGIN ATTEMPT FROM ${clientIp}
  `);

    if (sessionClassMW.hasValidSession(req.session)) {
        res.redirect(Number(req.session.userclass) > 100 ? '/remoteMboard/' : '/app');
        return;
    } else {
        res.render('login.ejs', {
            message: messageUi.loginMessage
        });
        return;
    }
});

app.get("/login", async(req, res) => {
    console.log("LOGIN PAGE");
    const clientIp = req.headers['x-forwarded-for'];
    res.render('login.ejs', {
        message: messageUi.loginMessage
    });
});

app.post("/login", async(req, res, next) => {
    
    const clientIp = req.headers['x-forwarded-for'];
    if (!req.body || typeof req.body.username !== 'string' || typeof req.body.password !== 'string' ||
        !req.body.username || !req.body.password) {
        res.redirect('/login');
        clientLogger.clientAttempted(`
    LOGIN ATTAMPTED WITH NO DETAILS
    IP: ${clientIp}
    `);
        return;
    }
    if (!validator.isAlphanumeric(req.body.username)) {
        console.log("USERNAME NOT VALID");
        res.redirect('/login?' + querystring.stringify({ message: 'username invalid' }));
        return;
    }
    if (!validator.isAlphanumeric(req.body.password)) {
        console.log("PASSWORD NOT VALID");
        res.redirect('/login?' + querystring.stringify({ message: 'password invalid' }));
        return;
    }

    const user = req.body.username;
    const password = req.body.password;

    try {
        const dbResponse = await db.userLogin(user, password);
        await loginAction(req, res, dbResponse, user);
    } catch (error) {
        next(error);
    }
});

async function loginAction(req, res, reply, user, remoteBoard = false, onSuccess) {
    const clientIp = req.headers['x-forwarded-for'];
    console.log(req.baseUrl);
    if (reply[0] == 0) {
        // console.log("LOGIN ATTAMPTED WITH WRONG USERNAME");
        clientLogger.clientAttempted(`
    LOGIN ATTAMPTED WITH WRONG USERNAME
    IP: ${clientIp}
    `);
        const query = querystring.stringify({ "message": "username invalid" });
        res.redirect('/login?' + query);
        return;
    } // WRONG USER
    if (reply[0] == 1) {
        // console.log("LOGIN ATTAMPTED WITH WRONG PASSWORD");
        clientLogger.clientAttempted(`
    LOGIN ATTAMPTED WITH WRONG PASSWORD
    IP: ${clientIp}
    `);
        const query = querystring.stringify({ "message": "password invalid" });
        res.redirect('/login?' + query);
        return;
    } // WRONG PASS
    if (reply[0] != 2) throw new Error('Unexpected login result');
    const userClass = await db.getUserClassByName(user);
    if (!sessionClassMW.hasValidSession({ userid: user, userclass: userClass })) {
        console.error('Login denied: invalid user access class');
        return res.redirect('/login');
    }
    const sessionId = await db.storeSession(user, userClass, req.sessionID);
    if (onSuccess) await onSuccess();
    req.session.userid = user;
    req.session.userclass = Number(userClass);
    req.session.sessionid = Number(sessionId);
    res.redirect(remoteBoard || Number(userClass) > 100 ? '/remoteMboard/' : '/app');
};

async function temporaryLogin(req, res, next, user, password, remoteBoard) {
    try {
        const token = req.query.token;
        if (typeof token !== 'string' || !token || !await db.dbFindToken(token)) {
            console.log("FAILED TOKEN ON TEMPORARY LOGIN LINK");
            return res.status(400).send(messageUi.createQrToRemoteBoardLinkExpired);
        }
        if (!user || !password) {
            console.error('Temporary login denied: credentials are not configured');
            return res.redirect('/login');
        }
        const dbResponse = await db.userLogin(user, password);
        await loginAction(req, res, dbResponse, user, remoteBoard, async () => {
            await db.dbRemoveToken(token);
            await db.dbDeletePostByUsername(77);
            sendRefreshPostsEventToAllClients();
        });
    } catch (error) {
        next(error);
    }
}

app.get('/tempLogin', (req, res, next) => {
    return temporaryLogin(req, res, next, process.env.TEMP_BOARD_USER, process.env.TEMP_BOARD_PASS, true);
});

app.get('/tempLoginToApp', (req, res, next) => {
    return temporaryLogin(req, res, next, process.env.TEMP_MASOF_USER, process.env.TEMP_MASOF_PASS, false);
});

app.get("/logout", async(req, res, next) => {
    if (req.session == null) { res.redirect('/login'); return; }
    try {
        const clientIp = req.headers['x-forwarded-for'];
        if (req.session.sessionid != null) {
            await db.removeSession(req.session.sessionid);
        }
        console.log(`USER ${req.session.userid} HAS LOGGED OUT`);
        clientLogger.clientLogout(`
  CLIENT: ${req.session.userid}  
  SESSION ID: ${req.session.sessionid}
  CLIENT IP: ${clientIp}
  `);
        req.session.destroy(error => {
            if (error) return next(error);
            res.redirect('/login');
        });
    } catch (error) {
        next(error);
    }
});

// ------------------------ ROUTERS ----------------------- //
app.use('/secretadminpanel', sessionClassMW(0), routerAdmin);
app.use('/manage', sessionClassMW(50), routerManage);
app.use('/accountant', sessionClassMW(75), routerAccountant);
app.use('/app', sessionClassMW(100), routerApp);
app.use('/client', sessionClassMW(100), validatorClient(), routerClient);
app.use('/events', sessionClassMW(120), routerClientEvents);
app.use('/mboard', sessionClassMW(100), validatorClient(), routerMessageBoard);
app.use('/remoteMboard', sessionClassMW(120), validatorClient(), routerRemoteMessageBoard);


//-------------------------SERVER-----------------------------------//
app.listen(port, () => console.info(`App ${appName} is listening on port ${port} at ${appMode} mode`));

//-------------------------SOME UTILITIES-----------------------------------//

function getTime() {
    return new Date().toLocaleString("HE", { timeZone: "Asia/Jerusalem" });
};

function sendRefreshPostsEventToAllClients() {
    clientEvents.sendEvents("reloadPosts");
    return;
};

//-----A simple dataSource that changes over time-----------------//
let dataSource = 0;
const updateDataSource = () => {
        const delta = Math.random();
        dataSource += delta;
        console.log(dataSource);
    }
    // setInterval(() => updateDataSource(), 5000);