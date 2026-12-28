const express = require('express');
const crypto = require('node:crypto');
const db = require('../module/database/db');
const personalSettings = require('../module/tools/personalSettings');
const personalAutomations = require('../module/tools/personalAutomations');
const sessionClass = require('../module/session/sessionClass');
const clientEvents = require('./router_client_events');

const router = express.Router();
router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const userClass = Number(req.session && req.session.userclass);
    if (!sessionClass.hasValidSession(req.session) || userClass > 50) {
        return res.status(403).json({ error: 'Manager access required' });
    }
    if (req.method !== 'GET') {
        let origin;
        try { origin = new URL(req.get('origin')); } catch (error) { return res.status(403).json({ error: 'Invalid origin' }); }
        if (origin.host !== req.get('host') || !req.is('application/json') ||
            (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')) {
            return res.status(403).json({ error: 'Invalid origin' });
        }
    }
    return next();
});

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const validId = id => Number.isSafeInteger(id) && id > 0;
const requireClient = async (id, res) => {
    if (!validId(id)) { res.status(400).json({ error: 'Invalid customer' }); return false; }
    if (!await db.dbPersonalClient(id)) { res.status(404).json({ error: 'Customer not found' }); return false; }
    return true;
};

router.get('/settings', wrap(async (req, res) => res.json((await db.dbPersonalSettings()).settings)));
router.post('/settings', wrap(async (req, res) => {
    try { personalSettings.validate(req.body); } catch (error) { return res.status(400).json({ error: error.message }); }
    await db.dbSavePersonalSettings(req.body);
    return res.json({ ok: true });
}));
router.get('/customers', wrap(async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (query.length < 2 || query.length > 99) return res.status(400).json({ error: 'Invalid search' });
    return res.json(await db.dbPersonalSearchClients(query));
}));
router.get('/customers/:id', wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!validId(id)) return res.status(400).json({ error: 'Invalid customer' });
    const customer = await db.dbPersonalClient(id);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    return res.json({ id: Number(customer.id), name: customer.name, nick: customer.nick });
}));
router.get('/registered', wrap(async (req, res) => {
    const store = req.app.locals.sessionStore;
    if (!store || typeof store.all !== 'function') throw new Error('Session store cannot list personal sessions');
    const [directory, config, sessions] = await Promise.all([
        db.dbPersonalDirectory(), db.dbPersonalSettings(),
        new Promise((resolve, reject) => store.all((error, result) => error ? reject(error) : resolve(result)))
    ]);
    const byId = new Map(directory.map(row => [Number(row.id), row]));
    const counts = new Map();
    const discovered = new Set();
    const now = Date.now();
    for (const session of Object.values(sessions)) {
        const id = session && Number(session.personalClientId);
        const row = byId.get(id);
        if (!row || row.blocked || session.personalPendingRegistration || (session.personalGlobalVersion || 0) !== config.sessionVersion ||
            (session.personalUserVersion || 0) !== Number(row.session_version) ||
            now - (session.personalLastActivity || now) >= config.settings.sessionDays * 86400000 ||
            (session.cookie && session.cookie.expires && Date.parse(session.cookie.expires) <= now)) continue;
        const count = counts.get(id) || { signedIn: 0, recent: 0 };
        count.signedIn++;
        if (Number.isFinite(session.personalPresenceAt) && now - session.personalPresenceAt < 120000) count.recent++;
        counts.set(id, count);
        if (!row.registered) discovered.add(id);
    }
    await Promise.all(Array.from(discovered, id => db.dbRememberPersonalRegistration(id, false)));
    return res.json(directory.filter(row => row.registered || discovered.has(Number(row.id))).map(row => ({
        id: Number(row.id), name: row.name, nick: row.nick, account: Number(row.account),
        registeredAt: row.registered_at || null, lastActivity: row.last_activity || null, blocked: Boolean(row.blocked),
        ...(counts.get(Number(row.id)) || { signedIn: 0, recent: 0 })
    })));
}));
router.get('/customer/:id', wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!await requireClient(id, res)) return;
    const [client, profile, products, messages, directory, details] = await Promise.all([
        db.dbPersonalClient(id), db.dbPersonalProfile(id), db.dbGetProductsAll(), db.dbPersonalMessages(id),
        db.dbPersonalDirectoryEntry(id), db.dbGetClientDetailsById(id)
    ]);
    return res.json({ client: { ...client, account: details[0].account }, directory,
        allowedProducts: profile.allowedProducts,
        products: products.map(product => ({ id: product.itemid, name: product.itemname, stock: product.stock })),
        messages });
}));
router.post('/customer-details', wrap(async (req, res) => {
    const { clientId, name, nick, account } = req.body || {};
    if (!await requireClient(clientId, res)) return;
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 99 ||
        typeof nick !== 'string' || !nick.trim() || nick.trim().length > 99 ||
        !Number.isSafeInteger(account) || account < 0 || account > 2147483647) {
        return res.status(400).json({ error: 'Invalid customer details' });
    }
    if (await db.dbPersonalCustomerConflict(clientId, name.trim(), nick.trim(), account)) {
        return res.status(409).json({ error: 'Customer details already in use' });
    }
    await db.dbUpdatePersonalCustomer(clientId, name.trim(), nick.trim(), account);
    return res.json({ ok: true });
}));
router.post('/customer-policy', wrap(async (req, res) => {
    const { clientId, blocked, notes } = req.body || {};
    if (!await requireClient(clientId, res)) return;
    if (typeof blocked !== 'boolean' || typeof notes !== 'string' || notes.length > 4000) {
        return res.status(400).json({ error: 'Invalid personal policy' });
    }
    await db.dbSetPersonalDetails(clientId, blocked, notes.trim());
    return res.json({ ok: true });
}));
router.post('/products', wrap(async (req, res) => {
    const { clientId, allowedProducts } = req.body || {};
    if (!await requireClient(clientId, res)) return;
    if (allowedProducts !== null && (!Array.isArray(allowedProducts) || allowedProducts.length > 10000 ||
        allowedProducts.some(id => !validId(id)) || new Set(allowedProducts).size !== allowedProducts.length)) {
        return res.status(400).json({ error: 'Invalid products' });
    }
    if (allowedProducts !== null) {
        const products = await db.dbGetProductsAll();
        const ids = new Set(products.map(product => Number(product.itemid)));
        if (allowedProducts.some(id => !ids.has(id))) return res.status(400).json({ error: 'Invalid products' });
    }
    await db.dbSetPersonalProducts(clientId, allowedProducts);
    clientEvents.sendPersonalEvent('reloadItems', clientId);
    return res.json({ ok: true });
}));
router.post('/reset-sessions', wrap(async (req, res) => {
    const { clientId } = req.body || {};
    if (clientId !== null && !await requireClient(clientId, res)) return;
    await db.dbResetPersonalSessions(clientId);
    return res.json({ ok: true });
}));
router.post('/delete-user', wrap(async (req, res) => {
    const { clientId } = req.body || {};
    if (!await requireClient(clientId, res)) return;
    await db.dbDeletePersonalUser(clientId);
    return res.json({ ok: true });
}));
router.post('/invite', wrap(async (req, res) => {
    const { clientId, hours = 24 } = req.body || {};
    if (!await requireClient(clientId, res)) return;
    if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
        return res.status(400).json({ error: 'Invalid invitation lifetime' });
    }
    if ((await db.dbPersonalDirectoryEntry(clientId)).blocked) return res.status(403).json({ error: 'Personal access blocked' });
    const token = crypto.randomBytes(32).toString('base64url');
    await db.dbCreatePersonalInvite(clientId, crypto.createHash('sha256').update(token).digest('hex'), hours);
    return res.json({ token });
}));
router.get('/automations', wrap(async (req, res) => {
    const rules = await db.dbPersonalAutomations();
    return res.json(rules.map(rule => ({ ...rule, id: Number(rule.id), enabled: Boolean(rule.enabled),
        threshold: rule.threshold === null || rule.threshold === undefined ? null : Number(rule.threshold),
        days: typeof rule.days === 'string' ? JSON.parse(rule.days) : rule.days })));
}));
router.get('/automation-options', (req, res) => res.json({
    triggers: personalAutomations.triggers,
    variables: personalAutomations.variables,
    timezone: personalAutomations.timezone
}));
router.post('/automations/save', wrap(async (req, res) => {
    const { id = null, ...input } = req.body || {};
    if (id !== null && !validId(id)) return res.status(400).json({ error: 'Invalid automation' });
    let rule;
    try { rule = personalAutomations.validate(input); } catch (error) {
        return res.status(400).json({ error: error.message });
    }
    const result = await db.dbSavePersonalAutomation(id, rule);
    if (id !== null && Number(result.affectedRows) === 0) return res.status(404).json({ error: 'Automation not found' });
    return res.json({ ok: true });
}));
router.post('/automations/delete', wrap(async (req, res) => {
    const { id } = req.body || {};
    if (!validId(id)) return res.status(400).json({ error: 'Invalid automation' });
    const result = await db.dbDeletePersonalAutomation(id);
    if (Number(result.affectedRows) === 0) return res.status(404).json({ error: 'Automation not found' });
    return res.json({ ok: true });
}));
router.post('/message', wrap(async (req, res) => {
    const { clientId, message } = req.body || {};
    if (!await requireClient(clientId, res)) return;
    if (typeof message !== 'string' || !message.trim() || message.length > 1000) {
        return res.status(400).json({ error: 'Invalid message' });
    }
    await db.dbSendPersonalMessage(clientId, message.trim());
    try {
        await require('../module/hardware/interactions').triggerEvent('manager_personal', { customerId: clientId, text: message.trim() });
    } catch (error) {
        console.error('Unable to trigger personal message interactions');
    }
    clientEvents.sendPersonalEvent('messagesChanged', clientId);
    await clientEvents.sendEventTo({ type: 'sound', cue: 'messageReceived' },
        client => client.personal && client.customerId === clientId);
    return res.json({ ok: true });
}));
router.post('/delete-message', wrap(async (req, res) => {
    const { clientId, messageId } = req.body || {};
    if (!await requireClient(clientId, res)) return;
    if (!validId(messageId)) return res.status(400).json({ error: 'Invalid message' });
    await db.dbDeletePersonalMessage(clientId, messageId);
    return res.json({ ok: true });
}));
router.use((error, req, res, next) => {
    console.error('Personal management error:', error);
    if (res.headersSent) return next(error);
    return res.status(500).json({ error: 'Unable to process personal settings' });
});
module.exports = router;
