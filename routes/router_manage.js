const express = require('express');
const routerManage = express.Router();
const db = require('../module/database/db.js');
const functions = require('../module/utils/functions');
const sessionClassMW = require("../module/session/sessionClass");
const fs = require('fs');
const path = require('path');
const getItemImgs = require("../module/html/elements/manageGetItemImg.js");
const formidable = require('formidable');
const { stringify } = require("csv-stringify");
const clientEvents = require('./router_client_events');
const uiConfigStore = require('../module/tools/uiConfigStore');
const loaderConfig = require('../module/tools/loaderConfig');
const touchAnimationConfig = require('../module/tools/touchAnimationConfig');
const forumLookConfig = require('../module/tools/forumLookConfig');
const nameInviteConfig = require('../module/tools/nameInviteConfig');
const productCardsConfig = require('../module/tools/productCardsConfig');
const userWindowConfig = require('../module/tools/userWindowConfig');
const usageCoachConfig = require('../module/tools/usageCoachConfig');
const uiElementsConfig = require('../module/tools/uiElementsConfig');
const gameRegistry = require('../public/js/game-registry');
const powerSaver = require('../public/js/power-saver');
const themeScenes = require('../module/tools/themeScenes');
const audioLibrary = require('../module/tools/audioLibrary');
const shopThemes = require('../public/js/theme-presets');
const botConfigStore = require('../module/tools/botConfigStore');
const botErrors = require('../module/tools/botErrors');
const botAlerts = require('../module/tools/botAlerts');
const botFacts = require('../module/tools/facts');
const adminEvents = require('../module/tools/adminEvents');
const systemTime = require('../module/tools/systemTime');
const statusRouter = require('./router_manage_status');
const localImages = require('../module/utils/localImages');

adminEvents.onChange(name => clientEvents.sendEvents(name));
const chatbot = require('../module/outsource/chatbot');

// Marks the orders that were placed from a phone that entered with a QR code.
async function tagQrOrders(rows, clientOf) {
    try {
        const sources = await db.dbGetQrOrderSources(rows.map(row => row.orderid));
        const key = (orderId, clientId, total) => `${orderId}/${clientId}/${total}`;
        const byOrder = new Map(sources.map(source =>
            [key(source.order_id, source.client_id, source.total), source]));
        for (const row of rows) {
            const source = byOrder.get(key(row.orderid, clientOf(row), row.sum));
            row.qr = source ?
                `📱 #${source.visit_id} · ${source.label} · ${source.device} · ${source.ip}` : '';
        }
    } catch (error) {
        console.error('Unable to mark QR orders:', error.message);
        for (const row of rows) row.qr = '';
    }
    return rows;
}

const publicDir = path.join(__dirname, '../public');
const imgDir = path.join(publicDir, 'img');
const allowedImageExts = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg']);
const rootFolderKey = '__root__';

routerManage.use('/status', statusRouter);
routerManage.use('/personal', require('./router_personal_manage'));
routerManage.use('/media', require('./router_manage_media'));
routerManage.use('/image-delivery', require('./router_image_delivery').manageRouter);
routerManage.use('/audio', require('./router_manage_audio'));
routerManage.use('/hardware', require('./router_manage_hardware'));
routerManage.use('/interactions', require('./router_manage_interactions'));
routerManage.use('/spotify', require('./router_manage_spotify'));
routerManage.use('/qr-login', require('./router_qr_login').createManageRouter());
routerManage.use('/supply', require('./router_manage_supply'));

function listBackgroundImages(dirPath) {
    let results = [];
    if (!fs.existsSync(dirPath)) {
        return results;
    }
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    entries.forEach((entry) => {
        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            // Loading-screen art is not a background.
            if (fullPath !== path.join(imgDir, 'loaders')) results = results.concat(listBackgroundImages(fullPath));
            return;
        }
        const ext = path.extname(entry.name).toLowerCase();
        if (!allowedImageExts.has(ext)) {
            return;
        }
        const relative = path.relative(publicDir, fullPath).split(path.sep).join('/');
        results.push(relative);
    });
    return results;
}

async function imageMetadata(paths) {
    const images = [];
    for (let offset = 0; offset < paths.length; offset += 32) {
        const batch = paths.slice(offset, offset + 32);
        const stats = await Promise.all(batch.map(image => fs.promises.stat(path.join(publicDir, ...image.split('/')))
            .catch(error => {
                if (error.code === 'ENOENT') return null;
                throw error;
            })));
        batch.forEach((image, index) => {
            if (stats[index] && stats[index].isFile()) {
                images.push({ path: image, name: path.basename(image), modified: stats[index].mtimeMs, bytes: stats[index].size });
            }
        });
    }
    return images;
}

function listBackgroundFolders() {
    const folders = new Set();
    let hasRootImages = false;
    if (!fs.existsSync(imgDir)) {
        return [];
    }
    const entries = fs.readdirSync(imgDir, { withFileTypes: true });
    entries.forEach((entry) => {
        if (entry.isDirectory()) {
            if (entry.name !== 'loaders') folders.add(entry.name);
            return;
        }
        const ext = path.extname(entry.name).toLowerCase();
        if (allowedImageExts.has(ext)) {
            hasRootImages = true;
        }
    });
    const sorted = Array.from(folders).sort();
    if (hasRootImages) {
        sorted.unshift(rootFolderKey);
    }
    return sorted;
}

//---------------------MANAGE MAIN PAGE-----------------------------//

routerManage.get('/', (req, res) => {
    let itemImgArray = functions.itemImgArray();
    let session = req.session;
    res.render('manage', {
        imgArray: itemImgArray
    })
});

routerManage.get(['/instructions/personal-user-guide', '/instructions/personal-user-guide.html'], (req, res) => {
    res.sendFile(path.join(__dirname, '../docs/instructions/personal-user-guide.html'));
});

function requireBotAdmin(req, res, next) {
    const userClass = Number(req.session && req.session.userclass);
    if (!req.session || !req.session.userid || !Number.isInteger(userClass) || userClass < 0 || userClass > 50) {
        return res.status(403).json({ error: 'Administrator access required' });
    }
    next();
}

// Compare hosts only: behind a proxy the protocol seen by Express may differ from the browser's.
function isSameOrigin(req) {
    try {
        return new URL(req.get('origin')).host === req.get('host');
    } catch (error) {
        return false;
    }
}

routerManage.get('/bot-config', requireBotAdmin, (req, res) => {
    try {
        res.set('Cache-Control', 'no-store').json(botConfigStore.getPublicConfig());
    } catch (error) {
        console.error('Unable to load bot settings:', error.message);
        res.status(500).json({ error: 'Unable to load bot settings' });
    }
});

routerManage.post('/bot-config', requireBotAdmin, (req, res) => {
    if (!isSameOrigin(req) || !req.is('application/json')) {
        return res.status(403).json({ error: 'Invalid request origin' });
    }
    try {
        const { settings, credentials, clearCredentials } = req.body;
        const result = botConfigStore.save(settings, credentials, clearCredentials);
        res.set('Cache-Control', 'no-store').json(result);
    } catch (error) {
        if (error.message.startsWith('Invalid ')) return res.status(400).json({ error: error.message });
        console.error('Unable to save bot settings:', error.message);
        res.status(500).json({ error: 'Unable to save bot settings' });
    }
});

routerManage.post('/bot-test', requireBotAdmin, async (req, res) => {
    if (!isSameOrigin(req) || !req.is('application/json')) {
        return res.status(403).json({ error: 'Invalid request origin' });
    }
    const { message, history = [] } = req.body || {};
    const validTurn = turn => turn && ['user', 'assistant'].includes(turn.role)
        && typeof turn.content === 'string' && turn.content.length > 0 && turn.content.length <= 4000;
    if (typeof message !== 'string' || !message.trim() || message.length > 2000
        || !Array.isArray(history) || history.length > 20 || !history.every(validTurn)) {
        return res.status(400).json({ error: 'Invalid test message' });
    }
    const started = Date.now();
    try {
        const settings = botConfigStore.getSettings().chatbot;
        const reply = await chatbot.talkToDavid(message.trim(), { history });
        botAlerts.resolve('chatbot');
        res.set('Cache-Control', 'no-store').json({ reply, provider: settings.provider, ms: Date.now() - started });
    } catch (error) {
        botErrors.logBotError('chatbot-test', error);
        res.status(502).json({ error: botConfigStore.redactSecrets(error.message || 'Chatbot test failed').slice(0, 1000), ms: Date.now() - started });
    }
});

const validFactId = value => /^\d{1,9}$/.test(value) && Number(value) > 0;
const validFactText = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 1000;
const validFactLevel = value => Number.isSafeInteger(value) && value >= 0 && value <= 100;
const validFactOrder = value => Array.isArray(value) && value.every(id => Number.isSafeInteger(id) && id > 0)
    && new Set(value).size === value.length;
const writeGuard = (req, res, next) => (isSameOrigin(req) && (req.method === 'DELETE' || req.is('application/json')) ? next() : res.status(403).json({ error: 'Invalid request origin' }));

routerManage.use('/presets', (req, res, next) => (req.method === 'GET' ? next() : writeGuard(req, res, next)),
    require('./router_manage_presets'));

async function respondFacts(res, action) {
    try {
        await action();
        adminEvents.notify('factsChanged');
        res.set('Cache-Control', 'no-store').json({ facts: await botFacts.listFacts() });
    } catch (error) {
        console.error('Unable to update bot facts:', error.message);
        res.status(500).json({ error: 'Unable to update facts' });
    }
}

routerManage.get('/bot-facts', requireBotAdmin, (req, res) => respondFacts(res, async () => {}));

routerManage.post('/bot-facts', requireBotAdmin, writeGuard, (req, res) => {
    const fact = req.body && req.body.fact;
    const level = req.body && req.body.level;
    if (!validFactText(fact) || (level !== undefined && !validFactLevel(level))) return res.status(400).json({ error: 'Invalid fact' });
    respondFacts(res, () => db.dbInsertFact(fact.trim(), level ?? 50));
});

routerManage.post('/bot-facts/cleanup-empty', requireBotAdmin, writeGuard, (req, res) => {
    respondFacts(res, async () => {
        const emptyIds = (await db.dbGetFactsList())
            .filter(row => typeof row.fact !== 'string' || !row.fact.trim())
            .map(row => Number(row.id));
        await db.dbRemoveEmptyFacts();
        botConfigStore.removeDisabledFactIds(emptyIds);
    });
});

routerManage.put('/bot-facts/order', requireBotAdmin, writeGuard, async (req, res) => {
    const ids = req.body && req.body.ids;
    if (!validFactOrder(ids)) return res.status(400).json({ error: 'Invalid fact order' });
    try {
        const currentIds = new Set((await db.dbGetFactsList()).map(row => Number(row.id)));
        if (ids.length !== currentIds.size || ids.some(id => !currentIds.has(id))) {
            return res.status(400).json({ error: 'Invalid fact order' });
        }
    } catch (error) {
        console.error('Unable to validate bot fact order:', error.message);
        return res.status(500).json({ error: 'Unable to update facts' });
    }
    respondFacts(res, () => db.dbReorderFacts(ids));
});

routerManage.put('/bot-facts/:id', requireBotAdmin, writeGuard, (req, res) => {
    const fact = req.body && req.body.fact;
    const level = req.body && req.body.level;
    const hasLevel = req.body && Object.hasOwn(req.body, 'level');
    if (!validFactId(req.params.id) || !validFactText(fact) || (hasLevel && !validFactLevel(level))) {
        return res.status(400).json({ error: 'Invalid fact' });
    }
    respondFacts(res, () => db.dbUpdateFactById(Number(req.params.id), fact.trim(), hasLevel ? level : undefined));
});

routerManage.patch('/bot-facts/:id/enabled', requireBotAdmin, writeGuard, (req, res) => {
    const enabled = req.body && req.body.enabled;
    if (!validFactId(req.params.id) || typeof enabled !== 'boolean') return res.status(400).json({ error: 'Invalid fact' });
    respondFacts(res, async () => botConfigStore.setFactEnabled(Number(req.params.id), enabled));
});

routerManage.delete('/bot-facts/:id', requireBotAdmin, writeGuard, (req, res) => {
    if (!validFactId(req.params.id)) return res.status(400).json({ error: 'Invalid fact' });
    respondFacts(res, () => db.dbRemoveFactById(Number(req.params.id)));
});

routerManage.get('/bot-alerts', requireBotAdmin, (req, res) => {
    try {
        res.set('Cache-Control', 'no-store').json({ alerts: botAlerts.list() });
    } catch (error) {
        console.error('Unable to load bot alerts:', error.message);
        res.status(500).json({ error: 'Unable to load bot alerts' });
    }
});

routerManage.post('/bot-alerts/dismiss', requireBotAdmin, writeGuard, (req, res) => {
    const provider = req.body && req.body.provider;
    try {
        if (typeof provider !== 'string' || !botAlerts.dismiss(provider)) return res.status(404).json({ error: 'Unknown alert' });
        res.json({ ok: true });
    } catch (error) {
        console.error('Unable to dismiss bot alert:', error.message);
        res.status(500).json({ error: 'Unable to dismiss bot alert' });
    }
});

routerManage.get('/bot-errors', requireBotAdmin, async (req, res) => {
    const raw = req.query.before;
    if (raw !== undefined && (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))) {
        return res.status(400).json({ error: 'Invalid log position' });
    }
    try {
        const result = await botErrors.listBotErrors(raw === undefined ? undefined : Number(raw));
        res.set('Cache-Control', 'no-store').json(result);
    } catch (error) {
        console.error('Unable to load bot errors:', error.message);
        res.status(500).json({ error: 'Unable to load bot errors' });
    }
});

async function currentSounds() {
    try {
        return (await audioLibrary.list()).events;
    } catch (error) {
        console.error('Unable to read theme sounds:', error);
    }
}

// Saves new settings; switching themes brings the new theme's linked parts with it.
async function saveThemedConfig(current, next) {
    if (next.theme === current.theme) {
        const linkedSounds = next.themeScenes?.[next.theme]?.sounds;
        return uiConfigStore.setConfig(themeScenes.sync(next, linkedSounds ? await currentSounds() : undefined));
    }
    const scene = next.themeScenes?.[next.theme];
    const saved = uiConfigStore.setConfig({ ...next, ...themeScenes.patch(scene) });
    if (scene?.sounds) {
        try {
            await audioLibrary.saveEvents(scene.sounds);
            clientEvents.sendEvents('soundConfig');
        } catch (error) {
            // A linked clip may have been deleted since; the look still applies.
            console.error('Unable to apply theme sounds:', error.message);
        }
    }
    return { ...saved, sceneApplied: Boolean(scene) };
}

routerManage.post('/theme-scene', writeGuard, async (req, res) => {
    const { theme, parts, refresh } = req.body || {};
    if (!Object.hasOwn(shopThemes.presets, theme) || !Array.isArray(parts) ||
        parts.some(part => !themeScenes.parts.includes(part)) || (refresh !== undefined && typeof refresh !== 'boolean')) {
        return res.status(400).json({ error: 'Invalid theme settings' });
    }
    try {
        const sounds = parts.includes('sounds') ? await currentSounds() : undefined;
        if (parts.includes('sounds') && !sounds) return res.status(503).json({ error: 'Sounds unavailable' });
        const config = uiConfigStore.getConfig();
        const scenes = themeScenes.link(config, theme, parts, sounds, refresh || theme === config.theme);
        res.json(uiConfigStore.setConfig({ ...config, themeScenes: scenes }));
    } catch (error) {
        console.error('Unable to save theme parts:', error);
        res.status(500).json({ error: 'Unable to save theme parts' });
    }
});

routerManage.get('/theme', (req, res) => {
    const config = uiConfigStore.getConfig();
    res.json({
        theme: config.theme,
        backgroundMode: config.backgroundMode
    });
});

routerManage.post('/theme', async (req, res) => {
    const theme = req.body && req.body.theme ? String(req.body.theme) : 'default';
    const backgroundMode = req.body && req.body.backgroundMode
        ? String(req.body.backgroundMode)
        : 'none';
    try {
        const current = uiConfigStore.getConfig();
        const saved = await saveThemedConfig(current, { ...current, theme, backgroundMode });
        clientEvents.sendEvents("uiConfig");
        res.json(saved);
    } catch (error) {
        console.error('Unable to save theme:', error);
        res.status(500).json({ error: 'Unable to save theme' });
    }
});

routerManage.get('/ui-config', (req, res) => {
    res.json(uiConfigStore.getConfig());
});

const shopTextKeys = ['placeholderHe', 'placeholderFocusHe', 'emptyOrderHe', 'unknownNameHe',
    'placeholderEn', 'placeholderFocusEn', 'emptyOrderEn', 'unknownNameEn'];
routerManage.get('/shop-text', (req, res) => {
    const text = uiConfigStore.getConfig().shopText || {};
    res.set('Cache-Control', 'no-store').json(Object.fromEntries(shopTextKeys.map(key => [key, text[key] || ''])));
});
routerManage.post('/shop-text', writeGuard, (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) ||
        Object.keys(req.body).length !== shopTextKeys.length ||
        shopTextKeys.some(key => typeof req.body[key] !== 'string' || req.body[key].length > 160 ||
            /[\u0000-\u001f\u007f]/.test(req.body[key]))) {
        return res.status(400).json({ error: 'Invalid shop text' });
    }
    const shopText = Object.fromEntries(shopTextKeys.map(key => [key, req.body[key].trim()]));
    uiConfigStore.setConfig({ ...uiConfigStore.getConfig(), shopText });
    clientEvents.sendEvents('uiConfig');
    res.json(shopText);
});

routerManage.get('/background-images', async (req, res) => {
    try {
        const images = listBackgroundImages(imgDir).sort();
        res.set('Cache-Control', 'no-store').json(req.query.metadata === '1' ? await imageMetadata(images) : images);
    } catch (error) {
        console.error('Error listing background images:', error);
        res.status(500).json([]);
    }
});

routerManage.get('/background-folders', (req, res) => {
    try {
        res.json(listBackgroundFolders());
    } catch (error) {
        console.error('Error listing background folders:', error);
        res.status(500).json([]);
    }
});

routerManage.post('/ui-config', async (req, res) => {
    if (Object.hasOwn(req.body || {}, 'themeScenes')) {
        return res.status(400).json({ error: 'Use theme parts settings' });
    }
    if (Object.hasOwn(req.body || {}, 'shopText')) {
        return res.status(400).json({ error: 'Use shop text settings' });
    }
    if (Object.hasOwn(req.body || {}, 'qrLoginTitleHe') || Object.hasOwn(req.body || {}, 'qrLoginTitleEn')) {
        return res.status(400).json({ error: 'QR page titles must be changed in QR settings' });
    }
    if (Object.hasOwn(req.body || {}, 'forumAutoCloseSeconds')) {
        return res.status(400).json({ error: 'Forum settings must be changed in the admin panel' });
    }
    if (Object.hasOwn(req.body || {}, 'imageDelivery')) {
        return res.status(400).json({ error: 'Use the image delivery settings' });
    }
    if (Object.hasOwn(req.body || {}, 'themeOverrides')) {
        return res.status(400).json({ error: 'Use themeEdit to change theme settings' });
    }
    if (Object.hasOwn(req.body || {}, 'userThemesHidden') && !(Array.isArray(req.body.userThemesHidden) &&
        req.body.userThemesHidden.every(name => Object.hasOwn(shopThemes.presets, name)))) {
        return res.status(400).json({ error: 'Invalid user theme list' });
    }
    if (Object.hasOwn(req.body || {}, 'loader') && !loaderConfig.valid(req.body.loader)) {
        return res.status(400).json({ error: 'Invalid loader settings' });
    }
    if (Object.hasOwn(req.body || {}, 'touchAnimation') && !touchAnimationConfig.valid(req.body.touchAnimation)) {
        return res.status(400).json({ error: 'Invalid animation settings' });
    }
    if (Object.hasOwn(req.body || {}, 'forumLook') && !forumLookConfig.valid(req.body.forumLook)) {
        return res.status(400).json({ error: 'Invalid forum look settings' });
    }
    if (Object.hasOwn(req.body || {}, 'nameInvite') && !nameInviteConfig.valid(req.body.nameInvite)) {
        return res.status(400).json({ error: 'Invalid name invitation settings' });
    }
    if (Object.hasOwn(req.body || {}, 'productCards') && !productCardsConfig.valid(req.body.productCards)) {
        return res.status(400).json({ error: 'Invalid product card settings' });
    }
    if (Object.hasOwn(req.body || {}, 'productCardSets') && !productCardsConfig.validPresets(req.body.productCardSets)) {
        return res.status(400).json({ error: 'Invalid product card presets' });
    }
    if (Object.hasOwn(req.body || {}, 'userWindow') && !userWindowConfig.valid(req.body.userWindow)) {
        return res.status(400).json({ error: 'Invalid user window settings' });
    }
    if (Object.hasOwn(req.body || {}, 'uiElements') && !uiElementsConfig.valid(req.body.uiElements)) {
        return res.status(400).json({ error: 'Invalid element pack settings' });
    }
    if (Object.hasOwn(req.body || {}, 'usageCoach') && !usageCoachConfig.valid(req.body.usageCoach)) {
        return res.status(400).json({ error: 'Invalid usage guide settings' });
    }
    if (Object.hasOwn(req.body || {}, 'gaming') && !gameRegistry.valid(req.body.gaming)) {
        return res.status(400).json({ error: 'Invalid game settings' });
    }
    if (Object.hasOwn(req.body || {}, 'power') && !powerSaver.valid(req.body.power)) {
        return res.status(400).json({ error: 'Invalid power saving settings' });
    }
    if (Object.hasOwn(req.body || {}, 'scrollBorder') && !shopThemes.validBorder(req.body.scrollBorder)) {
        return res.status(400).json({ error: 'Invalid border settings' });
    }
    const current = uiConfigStore.getConfig();
    const { themeEdit, ...updates } = req.body || {};
    if (themeEdit !== undefined && (!themeEdit || typeof themeEdit !== 'object' ||
        !Object.hasOwn(shopThemes.presets, themeEdit.theme) ||
        (themeEdit.values !== null && !shopThemes.validEdit(themeEdit.values)) ||
        Object.keys(themeEdit).some(key => !['theme', 'values'].includes(key)))) {
        return res.status(400).json({ error: 'Invalid theme settings' });
    }
    const next = {
        ...current,
        ...updates
    };
    if (themeEdit !== undefined) {
        const overrides = { ...current.themeOverrides };
        if (themeEdit.values === null) delete overrides[themeEdit.theme];
        else overrides[themeEdit.theme] = themeEdit.values;
        next.themeOverrides = overrides;
    }
    try {
        const saved = await saveThemedConfig(current, next);
        clientEvents.sendEvents("uiConfig");
        res.json(saved);
    } catch (error) {
        console.error('Unable to save UI settings:', error);
        res.status(500).json({ error: 'Unable to save settings' });
    }
});

//---------------------MESSAGE DISPLAY MANAGEMENT-----------------------------//

routerManage.get('/message-board/posts', async (req, res) => {
    try {
        const posts = await db.dbGetManagePosts();
        res.json(posts.map(post => ({ ...post, imageAvailable: Boolean(localImages.postImage(post)) })));
    } catch (err) {
        console.error('Error loading manage posts:', err);
        res.status(500).json({ ok: false, error: 'Unable to load messages' });
    }
});

routerManage.post('/message-board/pinned-text', async (req, res) => {
    const { postid, previousText, text } = req.body || {};
    if (!Number.isSafeInteger(postid) || postid <= 0 ||
        (previousText !== null && typeof previousText !== 'string') || typeof text !== 'string' ||
        !text.trim() || text.length > 400) {
        return res.status(400).json({ ok: false, error: 'Invalid message' });
    }
    try {
        const result = await db.dbUpdatePinnedPostText(postid, previousText, text.trim());
        if (!result.affectedRows) return res.status(409).json({ ok: false, error: 'Message changed or no longer pinned' });
        clientEvents.sendEvents('reloadPosts');
        res.json({ ok: true });
    } catch (error) {
        console.error('Error updating pinned message:', error);
        res.status(500).json({ ok: false });
    }
});

routerManage.post('/message-board/post', async (req, res) => {
    try {
        const postid = Number(req.body && req.body.postid);
        if (!Number.isSafeInteger(postid) || postid <= 0) {
            res.status(400).json({ error: 'Invalid post id' });
            return;
        }
        const post = req.body.post;
        if (post !== undefined && (typeof post !== 'string' || !post.trim() || post.length > 400)) {
            return res.status(400).json({ ok: false, error: 'Invalid message' });
        }
        const displayEnabled = req.body && req.body.display_enabled ? 1 : 0;
        const displayTemporary = req.body && req.body.display_is_temporary ? 1 : 0;
        const rawDuration = Number(req.body && req.body.display_duration_min);
        const durationMin = Number.isFinite(rawDuration)
            ? Math.min(180, Math.max(1, Math.round(rawDuration)))
            : 5;
        const rawOrder = Number(req.body && req.body.display_order);
        const displayOrder = Number.isFinite(rawOrder) ? Math.round(rawOrder) : 0;
        const rawPriority = Number(req.body && req.body.display_priority);
        const displayPriority = Number.isFinite(rawPriority)
            ? Math.min(2, Math.max(0, Math.round(rawPriority)))
            : 1;
        const pinValue = Number.isInteger(Number(req.body && req.body.pin))
            ? Number(req.body.pin)
            : null;
        const result = await db.dbUpdateDisplayPost(postid, displayEnabled, displayTemporary, durationMin, displayOrder, displayPriority, pinValue, post === undefined ? undefined : post.trim());
        if (!result.affectedRows) return res.status(404).json({ ok: false, error: 'Message not found' });
        clientEvents.sendEvents('reloadPosts');
        res.json({ ok: true });
    } catch (err) {
        console.error('Error updating manage post:', err);
        res.status(500).json({ ok: false });
    }
});

routerManage.post('/message-board/custom', async (req, res) => {
    try {
        const text = req.body && req.body.text ? String(req.body.text).trim() : '';
        if (!text || text.length > 400) {
            res.status(400).json({ ok: false, error: 'Invalid message' });
            return;
        }
        const rawDuration = Number(req.body && req.body.display_duration_min);
        const durationMin = Number.isFinite(rawDuration)
            ? Math.min(180, Math.max(1, Math.round(rawDuration)))
            : 5;
        const rawOrder = Number(req.body && req.body.display_order);
        const displayOrder = Number.isFinite(rawOrder) ? Math.round(rawOrder) : 0;
        const rawPriority = Number(req.body && req.body.display_priority);
        const displayPriority = Number.isFinite(rawPriority)
            ? Math.min(2, Math.max(0, Math.round(rawPriority)))
            : 1;
        const displayTemporary = req.body && req.body.display_is_temporary ? 1 : 0;
        await db.dbInsertManagePost(text, durationMin, displayOrder, displayPriority, displayTemporary);
        try {
            await require('../module/hardware/interactions').triggerEvent('manager_board', { text });
        } catch (error) {
            console.error('Unable to trigger message-board interactions');
        }
        clientEvents.sendEvents('reloadPosts');
        res.json({ ok: true });
    } catch (err) {
        console.error('Error adding custom post:', err);
        res.status(500).json({ ok: false });
    }
});

routerManage.post('/message-board/delete', async (req, res) => {
    try {
        const postid = Number(req.body && req.body.postid);
        if (!Number.isSafeInteger(postid) || postid <= 0) {
            res.status(400).json({ ok: false });
            return;
        }
        const result = await db.dbDeletePostById(postid);
        if (!result.affectedRows) return res.status(404).json({ ok: false, error: 'Message not found' });
        clientEvents.sendEvents('reloadPosts');
        res.json({ ok: true });
    } catch (err) {
        console.error('Error deleting post:', err);
        res.status(500).json({ ok: false });
    }
});

routerManage.post('/message-board/delete-many', async (req, res) => {
    const postids = req.body && req.body.postids;
    if (!Array.isArray(postids) || postids.length === 0 || postids.length > 10000 ||
        postids.some(id => !Number.isSafeInteger(id) || id <= 0) ||
        new Set(postids).size !== postids.length) {
        return res.status(400).json({ ok: false, error: 'Invalid post ids' });
    }
    try {
        const result = await db.dbDeletePostsByIds(postids);
        if (result.affectedRows) clientEvents.sendEvents('reloadPosts');
        res.json({ ok: true, deleted: result.affectedRows });
    } catch (err) {
        console.error('Error deleting posts:', err);
        res.status(500).json({ ok: false, error: 'Unable to delete messages' });
    }
});

routerManage.post('/message-board/remove-image', async (req, res) => {
    try {
        const postid = Number(req.body && req.body.postid);
        if (!Number.isSafeInteger(postid) || postid <= 0) {
            return res.status(400).json({ ok: false, error: 'Invalid post id' });
        }
        const result = await db.dbRemovePostImage(postid);
        if (!result.affectedRows) return res.status(404).json({ ok: false, error: 'Image not found' });
        clientEvents.sendEvents('reloadPosts');
        res.json({ ok: true });
    } catch (err) {
        console.error('Error removing post image:', err);
        res.status(500).json({ ok: false, error: 'Unable to remove image' });
    }
});

routerManage.get('/getItemImgs', async (req, res) => {
    try {
        const paths = functions.itemImgArray().map(filename => `img/items/${filename}`);
        const images = await imageMetadata(paths);
        res.set('Cache-Control', 'no-store').send(getItemImgs.buildHtml(images));
    } catch (error) {
        console.error('Error listing product images:', error);
        res.status(500).send('Unable to load product images');
    }
});

//---------------------UI FUNCTIONS-----------------------------//

routerManage.post('/searchNameManage/:data', async (req, res) => {
    try {
        var clientName = (req.params.data).replace(/\"/g, '');
        clientName = clientName.replace(/\'/g, "''");
        if (clientName == "-") {
            res.send(JSON.stringify("clear"));
            return;
        };
        let clientsFound = [];
        clientsFound = (await db.dbGetNameBySearchName(clientName));
        res.send(clientsFound);
    } catch (err) {
        console.error("Error in searchNameManage:", err);
        res.status(500).send("Server Error");
    }
});

routerManage.get('/getProducts/', async (req, res) => {
    try {
        let products = [];
        let listFromDb;
        listFromDb = await db.dbGetProductsAll();
        listFromDb.forEach(element => {
            products.push([JSON.parse(JSON.stringify(element.itemname))]);
        });
        // console.log(JSON.stringify(listFromDb));
        // console.log(listFromDb);
        res.send(listFromDb.map(product => ({
            ...product, imageAvailable: Boolean(localImages.productImage(product.itemimgpath))
        })));
    } catch (err) {
        console.error("Error in getProducts:", err);
        res.status(500).send("Server Error");
    }
});

//---------------------DATA QUERY FUNCTIONS-----------------------------//

routerManage.post('/getAllData/:data', async (req, res) => {
    try {
        let scope = JSON.parse(req.params.data);
        // let itemsBought;
        // itemsBought = await db.dbGetItemsBought().then((dbData) => {return (dbData)});
        // console.log(itemsBought);
        let dbData;
        dbData = await db.dbGetDataByScope(scope);
        // console.log(dbData);
        if (scope == 1) await tagQrOrders(dbData, row => row.clientid);
        res.send(dbData)
    } catch (err) {
        console.error("Error in getAllData:", err);
        res.status(500).send("Server Error");
    }
});

routerManage.get('/getItemsBought/', async (req, res) => {
    try {
        let itemsBought;
        itemsBought = await db.dbGetItemsBought();
        res.send(itemsBought);
    } catch (err) {
        console.error("Error in getItemsBought:", err);
        res.status(500).send("Server Error");
    }
});

routerManage.post('/requestReportArchive/:data', async (req, res) => {
    try {
        let tableName = req.params.data;
        dbData = await db.dbGetDataFromArchiveByDate(tableName);
        res.send(dbData);
    } catch (err) {
        console.error("Error in requestReportArchive:", err);
        res.status(500).send("Server Error");
    }
});

routerManage.post('/getUserOrders/:data', async (req, res) => {
    try {
        if (req.params.data == null || isNaN(req.params.data)) {  return; };
        let clientId = JSON.parse(req.params.data);
        let dbData;
        dbData = await db.dbGetClientOrdersById(clientId);
        await tagQrOrders(dbData, () => clientId);
        res.send(dbData)
    } catch (err) {
        console.error("Error in getUserOrders:", err);
        res.status(500).send("Server Error");
    }
});

routerManage.get('/getListOfArchiveReport/', async (req, res) => {
    try {
        let archiveList = [];
        let listFromDb;
        listFromDb = await db.dbGetListOfArchiveReport();
        listFromDb.forEach(element => {
            // console.log(JSON.parse(JSON.stringify(element).split(':')[1].replace('}','')));  
            archiveList.push(JSON.parse(JSON.stringify(element).split(':')[1].replace('}', '')));
        });
        // console.log(archiveList);
        res.send(archiveList);
    } catch (err) {
        console.error("Error in getListOfArchiveReport:", err);
        res.status(500).send("Server Error");
    }
});

//-------------------------PRODUCTS-----------------------------------------//
routerManage.post('/insertProduct/:data', async (req, res, next) => {
    let newItem = JSON.parse(req.params.data);
    var response;
    response = await db.dbInsertProduct(newItem).then((res) => { return (res) })
    clientEvents.sendEvents("reloadItems");
    res.send(response);
});

routerManage.post('/editProduct/:data', async (req, res) => {
    let newData = (req.params.data);
    let newArray = newData.split(',');
    // let productID = newArray[0];
    var response;
    let interactionFailed = false;
    response = await db.dbEditProduct(newArray, async (productId, stock) => {
        try {
            await require('../module/hardware/interactions').triggerEvent('low_stock', { productId, stock });
        } catch (error) {
            interactionFailed = true;
            console.error('Unable to trigger low-stock interactions');
        }
    }).then((res) => { return (res) })
    clientEvents.sendEvents("reloadItems");
    res.send(interactionFailed ? `${response} — עדכון המלאי נשמר, אך האינטראקציה נכשלה.` : response);
});

routerManage.post('/product-image/:id', async (req, res) => {
    const productId = Number(req.params.id);
    const filename = req.body && req.body.filename;
    try {
        if (!Number.isSafeInteger(productId) || productId <= 0 ||
            typeof filename !== 'string' || !functions.itemImgArray().includes(filename)) {
            return res.status(400).json({ ok: false, message: 'תמונה או מוצר לא תקינים' });
        }
        const result = await db.dbEditProductImage(productId, filename);
        if (!result.affectedRows) {
            return res.status(404).json({ ok: false, message: 'המוצר לא נמצא' });
        }
        clientEvents.sendEvents("reloadItems");
        return res.json({ ok: true, message: 'תמונת המוצר עודכנה' });
    } catch (err) {
        console.error('Error updating product image:', err);
        return res.status(500).json({ ok: false, message: 'לא ניתן לעדכן את תמונת המוצר' });
    }
});

routerManage.post('/deleteProduct/:data', async (req, res, next) => {
    let productID = JSON.parse(req.params.data);
    var response;
    response = await db.dbDeleteProduct(productID).then((res) => { return (res) })
    clientEvents.sendEvents("reloadItems");
    res.send(response);
});

routerManage.post('/uploadItemImgOld', async (req, res) => {
    const options = {
        uploadDir: __dirname + '/../public/img/items',
        filter: function ({ name, originalFilename, mimetype }) {
            return mimetype && mimetype.includes("image");
        }
    };
    const form = formidable(options);
    let newName;
    let originalName;
    form.parse(req, function (err, fields, files) {
        newName = files.imgUpload.filepath;
        originalName = (__dirname + '../public/img/items/') + (files.imgUpload.originalFilename);
        fs.rename(newName, originalName, () => {

        });
    });
    functions.itemImgArray();
    // res.send('עלה אבל יש תקלה אז צריך לחזור דף אחורה זהו התמונה שם');
    res.redirect('referer');
    res.end();
});

function renameFileIfExist(file){
    if(fs.existsSync(file)){
        let fileNameDir = path.parse(file).dir;
        let fileNameBase = path.parse(file).name;
        let fileNameExt = path.parse(file).ext;
        let currentTime = Date.now();
        let nameAfterRename = fileNameDir + "/" + fileNameBase + currentTime + fileNameExt;        
        return nameAfterRename;
        }else{        
        return file;
        }
    };

routerManage.post('/uploadItemImg', async (req, res) => {
    // console.log("start upload");
    // console.log(req);
    let maxFileSize = 70 * 1024 * 1024;;    
    const options = {
        uploadDir: __dirname + '/../public/img/items/',
        maxFileSize: maxFileSize,
        keepExtensions: true,
        filter: function ({ name, originalFilename, mimetype }) {
            return mimetype && mimetype.includes("image");
        }
    };
    const form = formidable(options);
    let newName;
    let originalName;
    let finalImageName;
    form.parse(req, function (err, fields, files) {
        // console.log("start image upload form parse")
        // console.log(fields);
        // console.log(files);        
        newName = files.img.filepath;
        // console.log(newName)
        originalName = (__dirname + '/../public/img/items/') + (files.img.originalFilename);
        originalName = renameFileIfExist(originalName);
        // console.log(originalName)
        fs.rename(newName, originalName, function(err) {
            if (err) console.error('Unable to rename uploaded image:', err);
        });
        // console.log(files.img.originalFilename);
        // console.log(originalName);        
        finalImageName = (path.parse(originalName).name)+path.parse(originalName).ext;        
        finalImageName = JSON.stringify(finalImageName);
    });
    res.redirect('/manage');
});

//-------------------------------------USERS---------------------------------------------//
routerManage.post('/insertClient/:data', async (req, res, next) => {
    let newClient = JSON.parse(req.params.data);
    var insertClientResponse;
    insertClientResponse = await db.dbInsertClient(newClient).then((res) => { return (res) })
    res.send(insertClientResponse);
});

routerManage.post('/deleteClient/:data', async (req, res, next) => {
    let clientId = JSON.parse(req.params.data);
    var response;
    response = await db.dbDeleteClient(clientId).then((res) => { return (res) })
    res.send(response);
});

routerManage.post('/editClientFields/:data', async (req, res, next) => {
    let newFields = (req.params.data).split(",");
    let clientId = newFields[0].replace(/\'/g, "''");;
    let field = newFields[1].replace(/\'/g, "''");;
    let value = newFields[2].replace(/\'/g, "''");;
    if (field == 1) {
        field = "name";
    }
    if (field == 2) {
        field = "nick";
    }
    if (field == 3) {
        field = "account";
    }
    var clientFieldsEdited;
    clientFieldsEdited = await db.dbEditClient(clientId, field, value).then((res) => { return (res) })
    res.send(clientFieldsEdited);
});

routerManage.post('/getUserDetails/:data', async (req, res, next) => {
    let clientId = (req.params.data);
    var clientFields;
    clientFields = await db.dbGetClientDetailsById(clientId).then((res) => { return (res) })
    res.send(clientFields);
});

routerManage.post('/deleteLastOrder/:data', async (req, res) => {
    let clientID = JSON.parse(req.params.data);
    var deleteLastOrderResponse;
    deleteLastOrderResponse = await db.dbDeleteLastOrderById(clientID).then((res) => { return (res) })
    res.send(deleteLastOrderResponse);
});


//--------------------- UTILS -------------------------------------------------//

routerManage.get('/removeOldBackups/', require('../controllers/accounting/maintenanceController').removeOldBackups);
routerManage.get('/resetClientsDataAfterRead/', require('../controllers/accounting/maintenanceController').resetClientsData);

routerManage.get('/infotables', async function (req, res) {
    res.render('infotables', {})
});

routerManage.get('/retable/', async function (req, res) {
    let createTableClients;
    let createTableOrders;
    let createTableProducts;
    let createTableUsers;
    createTableClients = await db.dbCreateTableClients().then((res) => { return (res) });
    createTableOrders = await db.dbCreateTableOrders().then((res) => { return (res) });
    createTableProducts = await db.dbCreateTableProducts().then((res) => { return (res) });
    createTableUsers = await db.dbCreateTableUsers().then((res) => { return (res) });
    res.send(createTableOrders);
});

routerManage.post('/updateNameList/', async (req, res) => {
    const fileStream = fs.createReadStream('namelist.csv', 'utf8');
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });
    for await (const line of rl) {
        let number = (line.split('\t'))[0];
        let name = (line.split('\t'))[1];
        let nick = name;
        let newClient = [name, nick, number];
        var insertClientResponse;
        insertClientResponse = await db.dbInsertClient(newClient).then((res) => { return (res) })
    }
});

routerManage.post('/backupTable/', require('../controllers/accounting/maintenanceController').createBackup);

module.exports = routerManage;