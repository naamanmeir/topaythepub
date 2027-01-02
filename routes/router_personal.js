const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const rateLimit = require('express-rate-limit');
const db = require('../module/database/db');
const systemTime = require('../module/tools/systemTime');
const localImages = require('../module/utils/localImages');
const { productImage } = localImages;
const boardRouter = require('./router_messageBoard');
const { shareRouter } = require('./router_imageShare');
const localizationService = require('../module/localization/LocalizationService');
const uiConfigStore = require('../module/tools/uiConfigStore');
const imageDelivery = require('../module/tools/imageDelivery');
const clientEvents = require('./router_client_events');
const audioClips = require('../module/tools/audioClips');
const audioLibrary = require('../module/tools/audioLibrary');
const audioCompression = require('../module/tools/audioCompression');
const spotify = require('../module/tools/spotifyService');
const spotifyPlaylists = require('../module/tools/spotifyPlaylists');
const rgbPresence = require('../module/hardware/rgbPresence');
const ejs = require('ejs');
const themeScenes = require('../module/tools/themeScenes');
const headerHtml = require('../module/html/main/header');
const topMenuHtml = require('../module/html/main/topMenu');
const sideMenuHtml = require('../module/html/main/sideMenu');
const userWindowConfig = require('../module/tools/userWindowConfig');
const userGameScores = require('../module/html/content/userGameScores');
const orderConfirmHtml = require('../module/html/content/orderConfirm');
const loaderConfig = require('../module/tools/loaderConfig');
const gameScoring = require('../module/tools/gameScoring');
const nameInvite = require('../public/js/name-invite');

const router = express.Router();
const assets = path.join(__dirname, '../public/personal');
const registrationLimit = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });

router.get(['/', '/index.html'], async (req, res, next) => {
    try {
        const lang = req.query.lang === 'en' ? 'en' : 'he';
        const ui = localizationService.getMessages(lang).ui[0];
        const config = themeScenes.forUser(uiConfigStore.getConfig(), req.cookies?.shopStyle);
        const { settings } = await db.dbPersonalSettings();
        const initialConfig = personalAppearance(config);
        if (settings.useCustomColors) initialConfig.personalColors = {
            background: settings.backgroundColor, primary: settings.primaryColor
        };
        const loader = loaderConfig.resolve(config.loader);
        ejs.renderFile(path.join(assets, 'index.html'), {
            headerHtml: headerHtml.buildHtml(ui),
            topMenuHtml: topMenuHtml.buildHtml(ui, true),
            sideMenuHtml: sideMenuHtml.buildHtml(ui, 100, lang, true),
            orderConfirmHtml: orderConfirmHtml.buildHtml(ui, {}, [], 0),
            initialUiConfigJson: JSON.stringify(initialConfig).replace(/</g, '\\u003c'),
            lang, loader, loaderText: loaderConfig.pickText(lang === 'he' ? loader.textHe : loader.textEn)
        }, (error, html) => error ? next(error) : res.send(html));
    } catch (error) { return next(error); }
});
router.use(express.static(assets, { index: false }));
router.get('/shared/:script', (req, res) => {
    if (!['power-saver.js', 'page-loader.js', 'initial-appearance.js', 'order-receipt.js', 'order-confirm.js', 'user-account.js', 'side-menu.js', 'style-picker.js', 'about-window.js', 'board-composer.js', 'board-tools.js', 'board-actions.js', 'ui-dialogs.js', 'ui-elements.js', 'product-card.js', 'product-cards.js', 'product-image-zoom.js', 'product-scroll.js', 'forum-look.js', 'board-upload.js', 'board-presence.js', 'display-messages.js', 'theme-presets.js', 'shop-appearance.js', 'message-window.js', 'audio-tone.js', 'sound.js', 'rgb-picker.js', 'view-prefs.js', 'image-delivery.js', 'name-invite.js', 'touch-nag.js', 'touch-forest.js', 'game-registry.js', 'badge-pick.js'].includes(req.params.script)) {
        return res.sendStatus(404);
    }
    return res.sendFile(path.join(__dirname, '../public/js', req.params.script));
});

const imageDirectory = path.resolve(__dirname, '../public/img');

function localBackground(image) {
    if (!localImages.backgroundImage(image) || /^https?:\/\//i.test(image)) return null;
    const relative = image.replace(/^\/?img\//, '');
    try {
        const realPath = fs.realpathSync(path.join(imageDirectory, relative));
        const realRelative = path.relative(imageDirectory, realPath);
        if (realRelative.startsWith('..' + path.sep) || path.isAbsolute(realRelative) ||
            realRelative.split(path.sep)[0].toLowerCase() === 'qrcode') return null;
        return realPath;
    } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
        throw error;
    }
}

function personalBackground(image, choice) {
    if (typeof image !== 'string') return '';
    if (/^https?:\/\//i.test(image)) return image;
    const version = crypto.createHash('sha256').update(image).digest('hex').slice(0, 16);
    return localBackground(image) ? `personal/background/${choice}/${version}` : '';
}

router.get('/background/:choice/:version', (req, res, next) => {
    try {
        const config = themeScenes.forUser(uiConfigStore.getConfig(), req.cookies?.shopStyle);
        const match = /^pool-(0|[1-9]\d*)$/.exec(req.params.choice);
        const image = req.params.choice === 'current' ? config.backgroundImage
            : match && Array.isArray(config.backgroundRandomPool) ? config.backgroundRandomPool[Number(match[1])] : null;
        const file = localBackground(image);
        if (!file || personalBackground(image, req.params.choice).split('/').pop() !== req.params.version) return res.sendStatus(404);
        return res.sendFile(file);
    } catch (error) { return next(error); }
});

router.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'GET') return next();
    let origin;
    try {
        origin = new URL(req.get('origin'));
    } catch (error) {
        return res.status(403).json({ error: 'invalid_origin' });
    }
    const fetchSite = req.get('sec-fetch-site');
    const boardUpload = req.path === '/board/insertImage' && req.is('multipart/form-data');
    if (origin.host !== req.get('host') || origin.protocol !== `${req.protocol}:` ||
        (fetchSite && fetchSite !== 'same-origin') || (!req.is('application/json') && !boardUpload)) {
        return res.status(403).json({ error: 'invalid_origin' });
    }
    return next();
});

router.use('/api', async (req, res, next) => {
    try {
        const { settings, sessionVersion } = await db.dbPersonalSettings();
        req.personalSettings = settings;
        if (req.path === '/config') return next();
        if (!settings.enabled && req.path !== '/logout') return res.status(503).json({ error: 'personal_disabled' });
        if (req.session.personalPendingRegistration && req.path !== '/logout') {
            return res.status(401).json({ error: 'registration_pending' });
        }
        if (req.session.personalClientId) {
            const [profile, directory] = await Promise.all([
                db.dbPersonalProfile(req.session.personalClientId), db.dbPersonalDirectoryEntry(req.session.personalClientId)
            ]);
            const now = Date.now();
            const lastActivity = req.session.personalLastActivity || now;
            if (directory.blocked && req.path !== '/logout') {
                return req.session.destroy(error => {
                    if (error) return next(error);
                    return res.status(403).json({ error: 'personal_blocked' });
                });
            }
            if ((req.session.personalGlobalVersion || 0) !== sessionVersion ||
                (req.session.personalUserVersion || 0) !== profile.sessionVersion ||
                now - lastActivity >= settings.sessionDays * 86400000) {
                return req.session.destroy(error => {
                    if (error) return next(error);
                    return res.status(401).json({ error: 'session_expired' });
                });
            }
            req.personalProfile = profile;
            if (req.path !== '/messages' && req.path !== '/messages/unread' && req.path !== '/game-scores' && req.path !== '/picking-scores' && req.path !== '/display' && req.path !== '/events' &&
                req.path !== '/sound-config' && !req.path.startsWith('/sound/') && !req.path.startsWith('/audio/') &&
                !/^\/messages\/\d+\/audio$/.test(req.path) &&
                !(req.path === '/products' && req.query.live === '1') &&
                req.path !== '/board/reloadPosts' && req.path !== '/board/presence') {
                req.session.personalLastActivity = now;
            }
            if (req.path === '/messages' || req.path === '/messages/unread' || req.path === '/session') {
                req.session.personalPresenceAt = now;
                await db.dbPersonalActivity(req.session.personalClientId);
            }
            req.session.cookie.maxAge = settings.sessionDays * 86400000;
        }
        return next();
    } catch (error) {
        return next(error);
    }
});

function personalScroll(config) {
    return Object.fromEntries(themeScenes.configParts.ticker.map(key => [key, config[key]]));
}

function personalAppearance(config) {
    return {
        theme: typeof config.theme === 'string' && /^[a-z0-9-]+$/.test(config.theme) ? config.theme : 'main',
        themeOverrides: config.themeOverrides,
        userTheme: config.userTheme,
        pubTheme: config.pubTheme,
        userThemesHidden: config.userThemesHidden,
        backgroundMode: config.backgroundMode,
        touchAnimation: config.touchAnimation,
        forumLook: config.forumLook,
        uiElements: config.uiElements,
        productCards: config.productCards,
        power: config.power,
        gaming: config.gaming,
        nameInvite: Object.fromEntries(['tips', 'frame', 'font', 'fontScale', 'size', 'speed', 'strength', 'motion',
            'tipSize', 'tipAppear', 'tipTime',
            'pick', 'pickCount', 'pickText', 'pickLevels', 'pickHearts']
            .map(key => [key, config.nameInvite?.[key] ?? nameInvite.defaults[key]])),
        backgroundImage: personalBackground(config.backgroundImage, 'current'),
        backgroundImageOpacity: config.backgroundImageOpacity,
        backgroundOverlayColor: config.backgroundOverlayColor,
        backgroundPattern: config.backgroundPattern,
        backgroundRandomEnabled: config.backgroundRandomEnabled,
        backgroundRandomIntervalMin: config.backgroundRandomIntervalMin,
        backgroundRandomPool: Array.isArray(config.backgroundRandomPool)
            ? config.backgroundRandomPool.map((image, index) => personalBackground(image, `pool-${index}`)).filter(Boolean) : [],
        ...personalScroll(config)
    };
}

router.get('/api/config', (req, res) => {
    const { enabled, orderingEnabled, welcomeHeadingHe, welcomeHeadingEn,
        welcomeTitleHe, welcomeTitleEn, welcomeHe, welcomeEn,
        announcementHe, announcementEn, useCustomColors, primaryColor, backgroundColor } = req.personalSettings;
    const config = themeScenes.forUser(uiConfigStore.getConfig(), req.cookies?.shopStyle);
    const ui = localizationService.getMessages(req.query.lang === 'en' ? 'en' : 'he').ui[0];
    const client = localizationService.getMessages(req.query.lang === 'en' ? 'en' : 'he').client[0];
    return res.json({ enabled, orderingEnabled, welcomeHeadingHe, welcomeHeadingEn,
            welcomeTitleHe, welcomeTitleEn, welcomeHe, welcomeEn,
        announcementHe, announcementEn, useCustomColors, primaryColor, backgroundColor,
        appearance: personalAppearance(config),
        client: Object.fromEntries(['orderResponse1', 'orderResponse2', 'orderResponse3', 'orderResponse4',
            'orderResponse5', 'orderDeleteResponse1', 'orderDeleteResponse2', 'orderDeleteResponse3',
            'orderDeleteResponse4', 'orderDeleteResponse5', 'orderDeleteNone', 'orderDeletePaid'].map(key => [key, client[key]])),
        ui: Object.fromEntries(['headerText', 'userPageLable', 'sideMenuStyle', 'sideMenuOpenAbout',
            'orderConfirmTitle', 'orderConfirmHello', 'orderConfirmHelloSign', 'orderConfirmPleaseAprove',
            'orderConfirmCurrency', 'orderConfirmPrice', 'orderConfirmTotalSum', 'orderConfirmToName',
            'orderConfirmToAccount', 'orderConfirmButtonYes', 'orderConfirmButtonNo',
            'deleteorderConfirmTitle', 'deleteorderConfirmButtonBack', 'deleteorderConfirmButtonNo', 'deleteorderConfirmButtonYes',
            'deleteorderPaidDate', 'deleteorderConfirmDate', 'deleteorderConfirmInfo', 'deleteorderConfirmSum',
            'deleteorderConfirmAccount', 'deleteorderConfirmClient',
            'sideMenuFullScreen', 'muteDisplayMessages', 'showDisplayMessages', 'messageMuteLoadError',
            'messageMuteSaveError', 'stylePub', 'styleTitle', 'styleHint', 'close', 'themeNames'].map(key => [key, ui[key]])),
        scroll: personalScroll(config) });
});

router.get('/api/about', (req, res) => {
    const lang = req.query.lang === 'en' ? 'en' : 'he';
    const ui = localizationService.getMessages(lang).ui[0];
    return res.json({ title: `${ui.appName} - ${ui.appVersion}`,
        lines: [ui.aboutLine1, ui.aboutLine2, ui.aboutLine3, ui.aboutLine4, ui.aboutLine5, ui.aboutLine6, ui.aboutLine7],
        link: ui.aboutLink1, linkText: ui.aboutLink1Text,
        html: require('../module/html/main/about').buildHtml(ui) });
});

function invitationHash(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    return crypto.createHash('sha256').update(token).digest('hex');
}

router.post('/api/invite-preview', registrationLimit, async (req, res, next) => {
    const hash = invitationHash(req.body && req.body.token);
    if (!hash) return res.status(400).json({ error: 'invalid_invite' });
    try {
        const id = await db.dbPersonalInvite(hash);
        const client = id && await db.dbPersonalClient(id);
        if (!client) return res.status(404).json({ error: 'invalid_invite' });
        return res.json({ name: client.name });
    } catch (error) { return next(error); }
});

router.post('/api/invite-register', registrationLimit, async (req, res, next) => {
    const hash = invitationHash(req.body && req.body.token);
    if (!hash) return res.status(400).json({ error: 'invalid_invite' });
    if (req.session.personalClientId) return res.status(409).json({ error: 'already_registered' });
    try {
        const id = await db.dbPersonalInvite(hash);
        const client = id && await db.dbPersonalClient(id);
        if (!client) return res.status(404).json({ error: 'invalid_invite' });
        if ((await db.dbPersonalDirectoryEntry(id)).blocked) return res.status(403).json({ error: 'personal_blocked' });
        if (!await db.dbConsumePersonalInvite(hash, id)) return res.status(404).json({ error: 'invalid_invite' });
        const [{ sessionVersion }, profile] = await Promise.all([db.dbPersonalSettings(), db.dbPersonalProfile(id)]);
        req.session.regenerate(error => {
            if (error) return next(error);
            req.session.personalClientId = id;
            req.session.personalGlobalVersion = sessionVersion;
            req.session.personalUserVersion = profile.sessionVersion;
            req.session.personalLastActivity = Date.now();
            req.session.personalPresenceAt = Date.now();
            req.session.rgbLoginAt = rgbPresence.timestamp();
            req.session.personalPendingRegistration = true;
            req.session.cookie.maxAge = req.personalSettings.sessionDays * 86400000;
            const failRegistration = registrationError => req.session.destroy(destroyError => {
                if (destroyError) return next(new AggregateError([registrationError, destroyError], 'Registration and session cleanup failed'));
                if (registrationError.code === 'PERSONAL_BLOCKED') return res.status(403).json({ error: 'personal_blocked' });
                return next(registrationError);
            });
            req.session.save(async saveError => {
                if (saveError) return failRegistration(saveError);
                try {
                    const registration = await db.dbRegisterPersonalClient(client);
                    delete req.session.personalPendingRegistration;
                    return req.session.save(async finalSaveError => {
                        if (finalSaveError) return failRegistration(finalSaveError);
                        if (registration?.firstRegistration) {
                            try {
                                await require('../module/hardware/interactions').triggerEvent('first_registration', { customerId: Number(client.id) });
                            } catch (error) {
                                console.error('Unable to trigger registration interactions');
                            }
                        }
                        rgbPresence.notify();
                        return res.json({ client });
                    });
                } catch (registrationError) {
                    return failRegistration(registrationError);
                }
            });
        });
    } catch (error) { return next(error); }
});

router.get('/api/session', async (req, res, next) => {
    if (!req.session.personalClientId) return res.json({ client: null });
    try {
        const client = await db.dbPersonalClient(req.session.personalClientId);
        if (!client) {
            delete req.session.personalClientId;
            return res.status(401).json({ error: 'customer_not_found' });
        }
        return res.json({ client });
    } catch (error) {
        return next(error);
    }
});

router.use('/api', async (req, res, next) => {
    if (!req.session.personalClientId) return res.status(401).json({ error: 'not_registered' });
    try {
        const client = await db.dbPersonalClient(req.session.personalClientId);
        if (!client) {
            delete req.session.personalClientId;
            return res.status(401).json({ error: 'customer_not_found' });
        }
        req.personalClient = client;
        return next();
    } catch (error) {
        return next(error);
    }
});

router.get('/api/display', async (req, res, next) => {
    try { return res.json(await db.dbGetDisplayPosts(true)); } catch (error) { return next(error); }
});

router.get('/api/rgb-color', async (req, res, next) => {
    try { return res.json({ color: await db.dbCustomerRgbColor(Number(req.personalClient.id)) }); }
    catch (error) { return next(error); }
});

router.post('/api/rgb-color', async (req, res, next) => {
    const color = req.body?.color;
    if (Number(req.body?.customerId) !== Number(req.personalClient.id)) return res.status(409).json({ error: 'customer_changed' });
    if (color !== null && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))) {
        return res.status(400).json({ error: 'invalid_color' });
    }
    try {
        await db.dbSetCustomerRgbColor(Number(req.personalClient.id), color);
        rgbPresence.notify();
        return res.json({ color: color && color.toLowerCase() });
    } catch (error) { return next(error); }
});

router.get('/api/spotify-playlist', async (req, res, next) => {
    try {
        const details = typeof db.dbSpotifyPlaylistDetails === 'function' ?
            await db.dbSpotifyPlaylistDetails(req.personalClient.id) :
            { playlistId: await db.dbSpotifyPlaylist(req.personalClient.id), updatedAt: null, lastValidatedAt: null };
        return res.json(details);
    }
    catch (error) { return next(error); }
});

router.post('/api/spotify-playlist', async (req, res, next) => {
    const value = req.body && req.body.playlist;
    try {
        const id = await spotifyPlaylists.saveForCustomer(db, spotify, req.personalClient.id, value, req.body && req.body.preference);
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

router.get('/api/events', (req, res) => clientEvents.registerPersonal(req, res));

router.get('/api/sound-config', async (req, res, next) => {
    try { return res.json((await audioLibrary.list()).events); } catch (error) { return next(error); }
});

router.get('/api/sound/:id', async (req, res, next) => {
    try {
        const audio = await audioLibrary.read(req.params.id, true);
        if (!audio) return res.sendStatus(404);
        return await audioCompression.send(req, res, audio, { cache: true });
    } catch (error) { return next(error); }
});

router.get('/api/audio/:id', async (req, res, next) => {
    try {
        const audio = audioClips.read(req.params.id, `personal:${req.sessionID}`);
        if (!audio) return res.sendStatus(404);
        return await audioCompression.send(req, res, audio);
    } catch (error) { return next(error); }
});

router.get('/api/messages/unread', async (req, res, next) => {
    try {
        const messages = await db.dbPersonalUnreadMessages(req.personalClient.id);
        return res.json(messages.map(({ id, message, created_at, audio_file }) =>
            ({ id, message, created_at: created_at && systemTime.format(created_at, 'DD/MM/YY HH:mm'), hasAudio: Boolean(audio_file) })));
    }
    catch (error) { return next(error); }
});

router.get('/api/messages/:id/audio', async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.sendStatus(400);
    try {
        const audioId = await db.dbPersonalAudioMessage(req.personalClient.id, id);
        if (!audioId) return res.sendStatus(404);
        const audio = await audioLibrary.readSaved(audioId);
        if (!audio) return res.sendStatus(404);
        return await audioCompression.send(req, res, audio);
    } catch (error) { return next(error); }
});

router.post('/api/messages/:id/dismiss', async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid_message' });
    try {
        await db.dbDismissPersonalMessage(req.personalClient.id, id);
        clientEvents.sendPersonalEvent('messagesChanged', Number(req.personalClient.id));
        return res.json({ ok: true });
    } catch (error) { return next(error); }
});

router.get('/api/game-scores', async (req, res, next) => {
    try {
        const config = themeScenes.forUser(uiConfigStore.getConfig(), req.cookies?.shopStyle);
        const look = userWindowConfig.resolve(config.userWindow);
        const scores = look.showGameScores ? await db.dbGetGameScores(req.personalClient.id) : [];
        const ui = localizationService.getMessages(req.query.lang === 'en' ? 'en' : 'he').ui[0];
        return res.json({ html: userGameScores.buildHtml(ui, scores, look) });
    } catch (error) { return next(error); }
});

router.get('/api/picking-scores', async (req, res, next) => {
    try {
        return res.json((await db.dbGetGameScores(req.personalClient.id)).filter(score => score.game === 'picking'));
    } catch (error) { return next(error); }
});

router.post('/api/game-score', async (req, res, next) => {
    if (Number(req.body?.customerId) !== req.personalClient.id) return res.status(409).json({ error: 'customer_changed' });
    if (req.body?.game !== 'picking') return res.status(400).json({ error: 'invalid_game' });
    try {
        const config = themeScenes.forUser(uiConfigStore.getConfig(), req.cookies?.shopStyle);
        const result = await gameScoring.record(db, config, req.personalClient.id, 'picking', req.body.round);
        req.auditOutcome = result.status === 200 ? 'succeeded' : 'failed';
        return res.status(result.status).json(result.body);
    } catch (error) { return next(error); }
});

router.get('/api/account', async (req, res, next) => {
    try {
        const [details, orders] = await Promise.all([
            db.dbGetClientDetailsById(req.personalClient.id), db.dbGetClientInfoById(req.personalClient.id)
        ]);
        if (!details.length) return res.status(401).json({ error: 'customer_not_found' });
        const ui = localizationService.getMessages(req.query.lang === 'en' ? 'en' : 'he').ui[0];
        const config = themeScenes.forUser(uiConfigStore.getConfig(), req.cookies?.shopStyle);
        const { id, name, nick, balance } = req.personalClient;
        return res.json({ account: details[0].account, client: { id, name, nick, balance },
            windowSettings: userWindowConfig.resolve(config.userWindow),
            labels: Object.fromEntries(['userPageName', 'userPageAccount', 'userPageId', 'userPageTableId',
                'userPageTableDetails', 'userPageTableSum', 'userPageTableSign', 'userPageTableDate',
                'userPageOrderSignYes', 'userPageOrderSignNo'].map(key => [key, ui[key]])),
            orders: orders.map(order => ({
            id: Number(order.orderid), sign: Number(order.sign), sum: Number(order.sum),
            info: order.info, time: order.formatted_date
        })) });
    } catch (error) { return next(error); }
});

router.post('/api/nickname', async (req, res, next) => {
    const nick = req.body && req.body.nick;
    if (typeof nick !== 'string' || !nick.trim() || nick.trim().length > 30 || /[\u0000-\u001f\u007f]/.test(nick)) {
        return res.status(400).json({ error: 'invalid_nickname' });
    }
    try {
        if (await db.dbPersonalNickConflict(req.personalClient.id, nick.trim())) {
            return res.status(409).json({ error: 'nickname_taken' });
        }
        await db.dbChangeNickById(nick.trim(), req.personalClient.id);
        return res.json({ nick: nick.trim() });
    } catch (error) { return next(error); }
});

router.post('/api/delete-last-order', async (req, res, next) => {
    const orderId = req.body && req.body.orderId;
    if (!Number.isSafeInteger(orderId) || orderId <= 0) return res.status(400).json({ error: 'invalid_order' });
    try {
        const deleted = await db.dbDeletePersonalLastOrder(req.personalClient.id, orderId,
            req.session.personalGlobalVersion || 0, req.session.personalUserVersion || 0);
        try {
            await require('../module/hardware/interactions').triggerEvent('order_delete',
                { customerId: Number(req.personalClient.id), orderId, sessionId: req.sessionID });
        } catch (error) {
            console.error('Unable to trigger order deletion interactions');
        }
        return res.json({ ok: true, ...deleted });
    } catch (error) {
        if (error.code === 'ORDER_CHANGED') return res.status(409).json({ error: 'order_changed' });
        if (error.code === 'INVALID_BALANCE') return res.status(409).json({ error: 'invalid_balance' });
        if (error.code === 'SESSION_EXPIRED') return res.status(401).json({ error: 'session_expired' });
        return next(error);
    }
});

router.use('/api/board', async (req, res, next) => {
    if (req.query.lang === 'he' || req.query.lang === 'en') req.session.lang = req.query.lang;
    const boardPath = req.path.replace(/\/+$/, '');
    if (req.method === 'GET' && boardPath === '/presence') {
        const timer = setTimeout(() => res.end(), 30000);
        timer.unref();
        res.on('close', () => clearTimeout(timer));
    }
    if (req.method === 'POST' && boardPath === '/insertPost') {
        if (!req.body || typeof req.body.post !== 'string' || !req.body.post.trim() || req.body.post.length > 400) {
            return res.status(400).json({ error: 'invalid_post' });
        }
        delete req.body.user;
    }
    if (req.method === 'POST' && (boardPath === '/pinPost' || boardPath === '/deletePost')) {
        const postId = Number(req.body && req.body.postid);
        if (!Number.isSafeInteger(postId) || postId <= 0) return res.status(400).json({ error: 'invalid_post' });
        try {
            const posts = await db.dbGetPostById(postId);
            if (!posts.length || Number(posts[0].user) === 77) return res.status(404).json({ error: 'post_not_found' });
        } catch (error) { return next(error); }
        req.body = { postid: String(postId) };
    }
    return next();
}, boardRouter);
router.use('/api/board-share', shareRouter);
for (const folder of ['posts', 'photobot']) {
    router.use(`/api/board-images/${folder}`, imageDelivery.middleware(folder), express.static(path.join(__dirname, '../public/img', folder), {
        fallthrough: false, dotfiles: 'deny'
    }));
}

router.get('/api/products', async (req, res, next) => {
    try {
        let products = await db.dbGetProducts();
        if (req.personalProfile.allowedProducts !== null) {
            products = products.filter(product => req.personalProfile.allowedProducts.includes(Number(product.itemid)));
        }
        return res.json(products.map(product => ({
            id: product.itemid,
            name: product.itemname,
            price: product.price,
            image: productImage(product.itemimgpath) ? `/personal/api/product-image/${product.itemid}` : null
        })));
    } catch (error) {
        return next(error);
    }
});

router.get('/api/product-image/:id', async (req, res, next) => {
    try {
        if (req.personalProfile.allowedProducts !== null &&
            !req.personalProfile.allowedProducts.includes(Number(req.params.id))) return res.sendStatus(404);
        const products = await db.dbGetProducts();
        const product = products.find(item => String(item.itemid) === req.params.id);
        const image = product && productImage(product.itemimgpath);
        if (!image) return res.sendStatus(404);
        const name = decodeURIComponent(image.split('/').pop());
        // The address stays the same when a product's picture changes, so it is cached briefly.
        if (await imageDelivery.send(req, res, `items/${name}`, { maxAgeLimit: 300 })) return undefined;
        return res.sendFile(path.join(__dirname, '../public/img/items', name));
    } catch (error) {
        return next(error);
    }
});

router.get('/api/messages', async (req, res, next) => {
    const raw = req.query.before;
    if (raw !== undefined && (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)))) {
        return res.status(400).json({ error: 'invalid_cursor' });
    }
    try {
        const messages = await db.dbPersonalMessages(req.personalClient.id, raw === undefined ? null : Number(raw));
        return res.json(messages.map(({ id, message, created_at, audio_file }) =>
            ({ id, message, created_at: created_at && systemTime.format(created_at, 'DD/MM/YY HH:mm'), hasAudio: Boolean(audio_file) })));
    } catch (error) { return next(error); }
});

router.post('/api/order', async (req, res, next) => {
    const { requestId, items, expectedTotal } = req.body || {};
    if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
        !Number.isSafeInteger(expectedTotal) || expectedTotal < 0 ||
        !Array.isArray(items) || items.length < 1 || items.length > 30 ||
        items.some(item => !item || !Number.isSafeInteger(item.id) || item.id <= 0 ||
            !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99 ||
            !Number.isSafeInteger(item.expectedPrice) || item.expectedPrice < 0) ||
        new Set(items.map(item => item.id)).size !== items.length) {
        return res.status(400).json({ error: 'invalid_order' });
    }
    const normalized = items.map(({ id, quantity, expectedPrice }) => ({ id, quantity, expectedPrice })).sort((a, b) => a.id - b.id);
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ items: normalized, expectedTotal })).digest('hex');
    try {
        const result = await db.dbPlacePersonalOrder(req.personalClient.id, requestId, fingerprint, normalized, expectedTotal,
            (orderId, orderCount) => require('../module/hardware/interactions').triggerOrder({
                orderId, orderCount, total: expectedTotal, customerId: Number(req.personalClient.id),
                productIds: normalized.map(item => item.id), sessionId: req.sessionID
            }));
        return res.json(result);
    } catch (error) {
        if (error.code === 'CUSTOMER_NOT_FOUND') return res.status(401).json({ error: 'customer_not_found' });
        if (error.code === 'ORDER_CHANGED') return res.status(409).json({ error: 'order_changed' });
        if (error.code === 'ORDER_PAUSED') return res.status(403).json({ error: 'ordering_paused' });
        if (error.code === 'PERSONAL_BLOCKED') return res.status(403).json({ error: 'personal_blocked' });
        if (error.code === 'ORDER_CONFLICT') return res.status(409).json({ error: 'order_conflict' });
        if (error.code === 'INVALID_ORDER') return res.status(400).json({ error: 'invalid_order' });
        return next(error);
    }
});

router.post('/api/logout', (req, res, next) => {
    req.session.destroy(error => {
        if (error) return next(error);
        rgbPresence.notify();
        res.clearCookie('pub.personal.sid', { path: '/personal' });
        return res.json({ ok: true });
    });
});

router.use((error, req, res, next) => {
    console.error('Personal mode error:', error);
    if (res.headersSent) return next(error);
    return res.status(500).json({ error: 'server_error' });
});

module.exports = router;
