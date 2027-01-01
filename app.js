require("dotenv").config();
// Loaded first so every later module sees the process in UTC.
const systemTime = require('./module/tools/systemTime');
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
        errorLogger.error('Rate limit exceeded');
        return res.end();
    }
});

const db = require('./module/database/db.js');
const validateToken = require("./module/session/tokenVal");
const sessionClassMW = require("./module/session/sessionClass.js");
const staffSessionAuth = require("./module/session/staffSession.js");
const validatorClient = require("./module/input/inputValidatorClient.js");
// const rateLimitMiddle = require("./module/input/inputThresh.js");
const { errorLogger } = require('./module/logger');
const auditLog = require('./module/tools/auditLog');
const personalAutomationScheduler = require('./module/tools/personalAutomationScheduler');
const spotifyAutomation = require('./module/tools/spotifyAutomation');
const portConfig = require('./module/tools/portConfig');
const hardwareHub = require('./module/hardware/deviceHub');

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
const imageShare = require('./routes/router_imageShare');
const routerPersonal = require('./routes/router_personal');
const imageDelivery = require('./module/tools/imageDelivery');
const appPackage = require('./package.json');


const portRole = process.env.APP_PORT_ROLE || 'main';
if (!['main', 'agent'].includes(portRole)) throw new Error('APP_PORT_ROLE must be main or agent');
const ports = portConfig.getConfig();
const appPort = portRole === 'agent' ? ports.agentPort : ports.mainPort;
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
app.locals.portRole = portRole;
app.locals.configuredPort = port;

app.set('trust proxy', 1);
app.use(require('./module/middleware/realIp'));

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

app.use('/personal', sessions({
    name: 'pub.personal.sid',
    secret: ACCESS_TOKEN_SECRET,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    store: sessionStore,
    cookie: {
        path: '/personal',
        secure: 'auto',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 365 * 24 * 60 * 60 * 1000
    }
}));

const staffSession = sessions({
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
});
app.use((req, res, next) => {
    if (req.path === '/personal' || req.path.startsWith('/personal/')) return next();
    return staffSession(req, res, next);
});

app.use(auditLog.middleware);

app.use(async (req, res, next) => {
    if (req.path === '/personal' || req.path.startsWith('/personal/') || !req.session?.userid) return next();
    try {
        if (await staffSessionAuth.isCurrent(req.session)) {
            if (req.session.qrVisitId) await db.dbTouchQrVisit(req.session.qrVisitId);
            return next();
        }
        const lang = req.session.lang;
        if (req.session.qrVisitId) await db.dbEndQrVisits(req.session.qrLoginId, req.session.qrVisitId);
        if (req.session.sessionid != null) await db.removeSession(req.session.sessionid);
        req.session.regenerate(error => {
            if (error) return next(error);
            if (lang) req.session.lang = lang;
            return next();
        });
    } catch (error) {
        next(error);
    }
});

app.use(require('./module/tools/liveActivity').middleware);

app.get('/lang/:lang', (req, res) => {
    const lang = req.params.lang;
    if (['he', 'en'].includes(lang)) {
        req.session.lang = lang;
    }
    const referer = req.get('Referer');
    if (referer) {
        res.redirect(referer);
    } else {
        res.redirect('/');
    }
});

if (!production) {
    sessionStore.onReady().catch(error => {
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

app.use('/shared-image', imageShare.publicRouter);
app.use('/forum-image-share', sessionClassMW(100), imageShare.shareRouter);
app.use(express.static(__dirname + 'public'));
app.get('/js/system-time.js', sessionClassMW(100), (req, res) => {
    res.set('Cache-Control', 'no-store').type('js')
        .send(`window.systemTimeZone = ${JSON.stringify(systemTime.getTimeZone())};\n`);
});
app.use('/install', express.static(__dirname + '/public/install'));
app.use('/css', express.static(__dirname + '/public/css'));
app.use('/js', sessionClassMW(100), express.static(__dirname + '/public/js'));
app.use('/image-delivery', require('./routes/router_image_delivery').publicRouter);
app.use('/img', sessionClassMW(100), imageDelivery.middleware(), express.static(__dirname + '/public/img'));
app.use('/photobot', imageDelivery.middleware('photobot'), express.static(__dirname + '/public/img/photobot'));
app.use('/qrCode', sessionClassMW(100), express.static(__dirname + '/public/img/qrCode'));
app.use('/posts', sessionClassMW(100), imageDelivery.middleware('posts'), express.static(__dirname + '/public/img/posts'));
app.use('/fonts', sessionClassMW(100), express.static(__dirname + '/public/fonts'));
// Accounting exports are not part of the kiosk, so QR visitors cannot read them.
app.use('/report', require('./routes/accountingReports').reportAccess,
    express.static(__dirname + '/public/report'));
app.use('/items', sessionClassMW(100), imageDelivery.middleware('items'), express.static(__dirname + '/public/img/items'));
app.use('/posts', sessionClassMW(100), express.static(__dirname + '/public/img/posts'));
app.set('views', './views');
app.set('view engine', 'ejs');

// ---------------------- DB INIT ----------------------------------- //
async function dbInit() {
    try {
        await db.dbInitSchema();
        personalAutomationScheduler.start();
        if (portRole === 'main') {
            spotifyAutomation.start();
            const interactions = require('./module/hardware/interactions');
            interactions.setMessageSender(require('./module/tools/interactionMessages').createMessageSender(sessionStore));
            interactions.setAudioPlayer(require('./module/tools/interactionAudio').createAudioPlayer(sessionStore));
            interactions.startScheduler();
            require('./module/hardware/rgbPresence').start(sessionStore);
        }
    } catch (err) {
        console.error("database init failed. exiting now...");
        process.exit(1);
    }
};

//------------------------------USER SESSION-------------------------------------//
app.get('/', async(req, res) => {
    if (!req || req == null) { res.sendStatus(401).end(); };
    if (sessionClassMW.hasValidSession(req.session)) {
        res.redirect('/app');
        return;
    } else {
        res.render('login.ejs', {
            message: messageUi.loginMessage
        });
        return;
    }
});

app.get("/login", async(req, res) => {
    res.render('login.ejs', {
        message: messageUi.loginMessage
    });
});

app.post("/login", async(req, res, next) => {
    req.auditOutcome = 'denied';
    if (!req.body || typeof req.body.username !== 'string' || typeof req.body.password !== 'string' ||
        !req.body.username || !req.body.password) {
        res.redirect('/login');
        return;
    }
    if (!validator.isAlphanumeric(req.body.username)) {
        res.redirect('/login?' + querystring.stringify({ message: 'username invalid' }));
        return;
    }
    if (!validator.isAlphanumeric(req.body.password)) {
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

async function loginAction(req, res, reply, user) {
    if (reply[0] == 0) {
        const query = querystring.stringify({ "message": "username invalid" });
        res.redirect('/login?' + query);
        return;
    } // WRONG USER
    if (reply[0] == 1) {
        const query = querystring.stringify({ "message": "password invalid" });
        res.redirect('/login?' + query);
        return;
    } // WRONG PASS
    if (reply[0] != 2) throw new Error('Unexpected login result');
    const identity = reply[3];
    if (!identity || !Number.isSafeInteger(identity.userId) || identity.userId <= 0 ||
        !Number.isSafeInteger(identity.sessionVersion) || identity.sessionVersion < 0 ||
        !sessionClassMW.hasValidSession({ userid: user, userclass: identity.userclass })) {
        console.error('Login denied: invalid user access class');
        return res.redirect('/login');
    }
    const previousSessionId = req.session.sessionid;
    const lang = req.session.lang;
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    if (previousSessionId != null) await db.removeSession(previousSessionId);
    const sessionId = await db.storeSession(user, identity.userclass, req.sessionID);
    if (lang) req.session.lang = lang;
    req.session.userid = user;
    req.session.userclass = identity.userclass;
    req.session.sessionid = Number(sessionId);
    req.session.staffUserId = identity.userId;
    req.session.staffSessionVersion = identity.sessionVersion;
    req.auditOutcome = 'authenticated';
    res.redirect('/app');
};

app.get("/logout", async(req, res, next) => {
    if (req.session == null) { res.redirect('/login'); return; }
    try {
        if (req.session.sessionid != null) {
            await db.removeSession(req.session.sessionid);
        }
        req.session.destroy(error => {
            if (error) return next(error);
            res.redirect('/login');
        });
    } catch (error) {
        next(error);
    }
});

// ------------------------ ROUTERS ----------------------- //
app.use('/personal', routerPersonal);
app.use('/q', require('./routes/router_qr_login').createPublicRouter());
app.use('/secretadminpanel', sessionClassMW(0), routerAdmin);
app.use('/manage', sessionClassMW(50), routerManage);
app.use('/accountant', require('./routes/accountingReports').reportAccess, routerAccountant);
app.use('/app', sessionClassMW(100), routerApp);
app.use('/client', sessionClassMW(100), validatorClient(), routerClient);
app.use('/events', sessionClassMW(100), routerClientEvents);
app.use('/mboard', sessionClassMW(100), validatorClient(), routerMessageBoard);


//-------------------------SERVER-----------------------------------//
const server = portRole === 'agent'
    ? app.listen(port, '127.0.0.1', onListening)
    : app.listen(port, onListening);
hardwareHub.attach(server);
function onListening() {
    app.locals.configuredPort = server.address().port;
    console.info(`App ${appName} is listening on port ${server.address().port} (${portRole}) at ${appMode} mode`);
    dbInit();
}
server.on('error', error => {
    if (error.code === 'EADDRINUSE') {
        console.error(`Port ${port} (${portRole}) is already in use. Stop the conflicting process or change ports in the admin panel.`);
    } else {
        console.error('Unable to start the application server:', error);
    }
    process.exit(1);
});

//-------------------------SOME UTILITIES-----------------------------------//

//-----A simple dataSource that changes over time-----------------//
let dataSource = 0;
const updateDataSource = () => {
        const delta = Math.random();
        dataSource += delta;
    }
    // setInterval(() => updateDataSource(), 5000);