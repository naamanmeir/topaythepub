const express = require('express');
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const db = require('../module/database/db');
const qrLogin = require('../module/tools/qrLogin');
const systemTime = require('../module/tools/systemTime');
const sessionClass = require('../module/session/sessionClass');
const localizationService = require('../module/localization/LocalizationService');
const auditLog = require('../module/tools/auditLog');
const uiConfigStore = require('../module/tools/uiConfigStore');
const staffSession = require('../module/session/staffSession');
const liveActivity = require('../module/tools/liveActivity');

const entryMessageKeys = ['Invalid', 'Paused', 'Closed', 'Full', 'Busy', 'Failed', 'Offline'];
function entryTextSettings(config) {
    return Object.fromEntries(entryMessageKeys.flatMap(key => ['He', 'En'].map(lang =>
        [key[0].toLowerCase() + key.slice(1) + lang, config['qrLogin' + key + lang] || ''])));
}

function sameOriginJson(req) {
    let origin;
    try { origin = new URL(req.get('origin')); } catch (error) { return false; }
    return ['http:', 'https:'].includes(origin.protocol) && origin.host === req.get('host') &&
        Boolean(req.is('application/json')) &&
        (!req.get('sec-fetch-site') || req.get('sec-fetch-site') === 'same-origin');
}

const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const validId = id => Number.isSafeInteger(id) && id > 0;
const session = (req, method) => new Promise((resolve, reject) =>
    req.session[method](error => error ? reject(error) : resolve()));
const displayTime = value => value ? systemTime.format(value, 'DD/MM/YYYY HH:mm') : null;

function summary(row) {
    let status = qrLogin.linkState(row);
    if (status === 'active' && Number(row.max_entries) && Number(row.uses) >= Number(row.max_entries)) status = 'full';
    return {
        id: Number(row.id), label: row.label, createdBy: row.created_by, status,
        createdAt: displayTime(row.created_at), expiresAt: displayTime(row.expires_at),
        lastUsedAt: displayTime(row.last_used_at), uses: Number(row.uses), paused: Boolean(Number(row.paused)),
        maxEntries: Number(row.max_entries || 0), sessionMinutes: Number(row.session_minutes || 0),
        openFrom: row.open_from || '', openTo: row.open_to || '', openDays: row.open_days ?? '0123456',
        online: Number(row.online || 0), orders: Number(row.orders || 0), total: Number(row.total || 0)
    };
}
const ended = row => row.status === 'revoked' || row.status === 'expired';

function visitSummary(row) {
    return {
        id: Number(row.id), linkId: Number(row.link_id), label: row.label, result: row.result,
        ip: row.ip, device: row.device, deviceId: row.device_id,
        enteredAt: displayTime(row.entered_at), lastSeenAt: displayTime(row.last_seen_at),
        endedAt: displayTime(row.ended_at), online: !row.ended_at && Boolean(Number(row.recent)),
        orders: Number(row.orders), total: Number(row.total)
    };
}

const orderSummary = row => ({
    id: Number(row.id), visitId: Number(row.visit_id), orderId: Number(row.order_id), client: row.client,
    info: row.info, total: Number(row.total), time: displayTime(row.created_at), label: row.label,
    ip: row.ip, device: row.device, deviceId: row.device_id, state: row.state
});

function logFilter(query) {
    const day = (value, end) => /^\d{4}-\d{2}-\d{2}$/.test(value) ?
        systemTime.dayRange(new Date(`${value}T12:00:00Z`))[end] : null;
    const id = value => validId(Number(value)) ? Number(value) : null;
    const search = typeof query.q === 'string' ? query.q.trim().slice(0, 80) : '';
    // "#12" finds login number 12, the number shown next to QR orders.
    const visit = /^#(\d+)$/.exec(search);
    return {
        linkId: id(query.link), before: id(query.before), from: day(query.from, 0), to: day(query.to, 1),
        visitId: visit ? id(visit[1]) : null, search: visit && id(visit[1]) ? '' : search
    };
}

// What a visitor did, taken from the action audit log, with names instead of numbers.
async function activity(visitId, entries = null) {
    if (!entries) entries = await auditLog.forVisit(visitId);
    const names = new Map();
    const lookup = async (key, find) => {
        if (!names.has(key)) names.set(key, (await find())[0] || null);
        return names.get(key);
    };
    const result = [];
    for (const entry of entries) {
        const customer = entry.subjectId && entry.action.startsWith('/client/') ?
            (await lookup(`c${entry.subjectId}`, () => db.dbGetClientDetailsById(entry.subjectId)))?.name : null;
        const items = [];
        for (const item of entry.items || []) {
            const product = await lookup(`p${item.id}`, () => db.dbGetProductDetailsById(item.id));
            items.push(`${product?.itemname || '#' + item.id} × ${item.quantity}`);
        }
        result.push({
            time: systemTime.format(entry.time, 'DD/MM/YYYY HH:mm:ss'), action: entry.action,
            customer: customer || null, customerId: entry.subjectId || null, orderId: entry.orderId || null,
            items: items.join(', '), status: entry.status
        });
    }
    return result;
}

// The public side: GET only shows a page, so link previews cannot create sessions.
function createPublicRouter() {
    const router = express.Router();
    router.use((req, res, next) => {
        res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
        next();
    });
    router.get('/', (req, res) => {
        const lang = req.session?.lang === 'en' ? 'en' : 'he';
        const text = localizationService.getMessages(lang).ui[0];
        const config = uiConfigStore.getConfig();
        const title = config[lang === 'en' ? 'qrLoginTitleEn' : 'qrLoginTitleHe'];
        const messages = Object.fromEntries(entryMessageKeys.map(key => {
            const value = config['qrLogin' + key + (lang === 'en' ? 'En' : 'He')];
            return ['qrLogin' + key, typeof value === 'string' && value.trim() ? value : text['qrLogin' + key]];
        }));
        res.render('qrLogin', { lang, text: { ...text,
            ...messages,
            qrLoginTitle: typeof title === 'string' && title.trim() ? title : text.qrLoginTitle } });
    });
    // Only failures count: many customers can share the pub's network address.
    const limit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, skipSuccessfulRequests: true,
        standardHeaders: true, legacyHeaders: false, message: { error: 'too_many_attempts' } });
    router.post('/login', limit, wrap(async (req, res) => {
        req.auditOutcome = 'denied';
        if (!sameOriginJson(req)) return res.status(403).json({ error: 'invalid_origin' });
        const code = req.body?.code;
        if (!qrLogin.isCode(code)) return res.status(404).json({ error: 'invalid_link' });
        const link = await db.dbFindQrLogin(qrLogin.hashCode(code));
        if (!link || qrLogin.deriveCode(link.nonce) !== code) return res.status(404).json({ error: 'invalid_link' });
        const linkId = Number(link.id);
        // Anyone already signed in (staff, manager, admin or this same code) keeps their session.
        if (sessionClass.hasValidSession(req.session) &&
            (!req.session.qrLoginId || req.session.qrLoginId === linkId)) {
            req.auditOutcome = 'succeeded';
            return res.json({ redirect: '/app' });
        }
        const device = qrLogin.deviceName(req.get('user-agent'));
        const client = { label: link.label, ...qrLogin.clientDetails(req.body.device, req.headers) };
        let state = qrLogin.linkState(link);
        if (state === 'active' && !await db.dbCountQrLoginEntry(linkId)) state = 'full';
        if (state !== 'active') {
            await db.dbAddQrVisit(linkId, state, req.ip, device, client);
            return ended({ status: state }) ? res.status(404).json({ error: 'invalid_link' }) :
                res.status(403).json({ error: state });
        }
        const lang = req.session.lang;
        if (req.session.qrLoginId) await db.dbEndQrVisits(req.session.qrLoginId, req.session.qrVisitId);
        if (req.session.sessionid != null) await db.removeSession(req.session.sessionid);
        await session(req, 'regenerate');
        const sessionId = await db.storeSession(qrLogin.USERNAME, 100, req.sessionID);
        if (lang) req.session.lang = lang;
        req.session.userid = qrLogin.USERNAME;
        req.session.userclass = 100;
        req.session.sessionid = Number(sessionId);
        req.session.qrLoginId = linkId;
        req.session.qrVisitId = await db.dbAddQrVisit(linkId, 'entered', req.ip, device, client);
        req.auditOutcome = 'authenticated';
        return res.json({ redirect: '/app' });
    }));
    return router;
}

function createManageRouter() {
    const router = express.Router();
    router.use((req, res, next) => {
        res.set('Cache-Control', 'no-store');
        if (!sessionClass.hasValidSession(req.session) || Number(req.session.userclass) > 50) {
            return res.status(403).json({ error: 'Manager access required' });
        }
        if (req.method !== 'GET' && !sameOriginJson(req)) return res.status(403).json({ error: 'Invalid origin' });
        return next();
    });
    const notFound = res => res.status(404).json({ error: 'Link not found' });
    router.get('/live', (req, res) => {
        res.writeHead(200, {
            'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform',
            'Connection': 'keep-alive', 'X-Accel-Buffering': 'no'
        });
        const write = staffSession.streamWriter(req, res);
        let timer = null;
        let sending = false;
        let dirty = false;
        const schedule = () => {
            if (res.destroyed || res.writableEnded) return;
            dirty = true;
            if (!timer && !sending) timer = setTimeout(send, 100);
        };
        async function send() {
            timer = null;
            dirty = false;
            sending = true;
            try {
                await write(`data: ${JSON.stringify({ capturedAt: new Date().toISOString() })}\n\n`);
            } catch (error) {
                console.error('Unable to send live QR usage:', error);
                res.end();
            } finally {
                sending = false;
                if (dirty) schedule();
            }
        }
        const unsubscribeAudit = auditLog.onChange(entry => {
            if (entry.visitId || entry.action.startsWith('/manage/qr-login/') || entry.action === '/q/login') schedule();
        });
        const unsubscribeActivity = liveActivity.onChange(schedule);
        const heartbeat = setInterval(schedule, 10000);
        res.once('close', () => {
            unsubscribeAudit();
            unsubscribeActivity();
            clearInterval(heartbeat);
            clearTimeout(timer);
        });
        res.write('retry: 3000\n\n');
        send();
    });
    router.get('/page-title', (req, res) => {
        const config = uiConfigStore.getConfig();
        return res.json({ he: config.qrLoginTitleHe || '', en: config.qrLoginTitleEn || '',
            ...entryTextSettings(config) });
    });
    router.post('/page-title', (req, res) => {
        const { he, en } = req.body || {};
        if ([he, en].some(value => typeof value !== 'string' || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value))) {
            return res.status(400).json({ error: 'Invalid page title' });
        }
        const fields = entryTextSettings({});
        if (Object.keys(fields).some(key => {
            const value = req.body[key];
            return value !== undefined && (typeof value !== 'string' || value.length > 1000 ||
                /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value));
        })) {
            return res.status(400).json({ error: 'Invalid entry message' });
        }
        const updates = Object.fromEntries(Object.keys(fields).filter(key => req.body[key] !== undefined)
            .map(key => ['qrLogin' + key[0].toUpperCase() + key.slice(1), req.body[key].trim()]));
        const config = uiConfigStore.setConfig({ ...uiConfigStore.getConfig(),
            ...updates,
            qrLoginTitleHe: he.trim(), qrLoginTitleEn: en.trim() });
        return res.json({ he: config.qrLoginTitleHe, en: config.qrLoginTitleEn,
            ...entryTextSettings(config) });
    });
    // Each change names one link by body.id.
    const change = (path, apply) => router.post(path, wrap(async (req, res) => {
        const id = req.body?.id;
        if (!validId(id) || await apply(id, req) === false) return notFound(res);
        return res.json({ ok: true });
    }));
    router.get('/links', wrap(async (req, res) => res.json((await db.dbListQrLogins()).map(summary))));
    router.post('/links', wrap(async (req, res) => {
        const label = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
        const hours = req.body?.hours;
        if (!label || label.length > 80 || !qrLogin.validHours(hours)) {
            return res.status(400).json({ error: 'Invalid name or duration' });
        }
        const nonce = qrLogin.createNonce();
        const id = await db.dbCreateQrLogin(nonce, qrLogin.hashCode(qrLogin.deriveCode(nonce)), label, hours,
            req.session.userid);
        return res.status(201).json({ id });
    }));
    // Returns the link, its poster design and the QR modules for the given site address.
    router.get('/links/:id', wrap(async (req, res) => {
        const id = Number(req.params.id);
        let base;
        try { base = new URL(req.query.base); } catch (error) { base = null; }
        if (!validId(id) || !base || !['http:', 'https:'].includes(base.protocol)) {
            return res.status(400).json({ error: 'Invalid link or site address' });
        }
        const row = await db.dbGetQrLogin(id);
        if (!row) return notFound(res);
        const result = { ...summary(row), design: row.design ? JSON.parse(row.design) : null };
        if (!ended(result)) {
            const code = qrLogin.deriveCode(row.nonce);
            // A changed server secret invalidates previously printed codes.
            if (qrLogin.hashCode(code) !== row.code_hash) result.status = 'expired';
            else {
                result.url = `${base.origin}/q#${code}`;
                const { modules } = QRCode.create(result.url, { errorCorrectionLevel: 'H' });
                result.qr = { size: modules.size, data: Array.from(modules.data, bit => bit ? '1' : '0').join('') };
            }
        }
        return res.json(result);
    }));
    router.get('/links/:id/visits', wrap(async (req, res) => {
        const id = Number(req.params.id);
        if (!validId(id)) return notFound(res);
        const [stats, rows] = await Promise.all([db.dbGetQrVisitStats(id), db.dbListQrVisitLog({ linkId: id })]);
        return res.json({ stats, visits: rows.map(visitSummary) });
    }));
    router.get('/visits', wrap(async (req, res) =>
        res.json((await db.dbListQrVisitLog(logFilter(req.query))).map(visitSummary))));
    router.get('/orders', wrap(async (req, res) =>
        res.json((await db.dbListQrOrders(logFilter(req.query))).map(orderSummary))));
    router.get('/actions', wrap(async (req, res) => {
        const filter = logFilter(req.query);
        // Match devices/codes independently of when their login started.
        const rows = await db.dbListQrVisitLog({ ...filter, from: null, to: null, before: null });
        const visits = new Map(rows.map(row => [Number(row.id), row]));
        const entries = await auditLog.forVisits([...visits.keys()], 200, filter);
        const actions = await activity(null, entries);
        return res.json(actions.map((action, index) => {
            const visitId = entries[index].visitId;
            const visit = visits.get(visitId);
            return { ...action, visitId, label: visit.label, device: visit.device, ip: visit.ip };
        }).reverse());
    }));
    router.get('/visits/:id', wrap(async (req, res) => {
        const id = Number(req.params.id);
        const row = validId(id) ? await db.dbGetQrVisitDetails(id) : null;
        if (!row) return notFound(res);
        return res.json({
            ...visitSummary(row), userAgent: row.user_agent, details: row.details ? JSON.parse(row.details) : {},
            orderList: (await db.dbListQrOrders({ visitId: id })).map(orderSummary),
            activity: await activity(id)
        });
    }));
    router.post('/settings', wrap(async (req, res) => {
        const id = req.body?.id;
        let settings;
        try { settings = qrLogin.validateSettings(req.body); }
        catch (error) { return res.status(400).json({ error: error.message }); }
        if (!validId(id) || !await db.dbUpdateQrLogin(id, settings)) return notFound(res);
        return res.json({ ok: true });
    }));
    router.post('/design', wrap(async (req, res) => {
        const id = req.body?.id;
        let design;
        try { design = qrLogin.validateDesign(req.body?.design); }
        catch (error) { return res.status(400).json({ error: error.message }); }
        if (!validId(id) || !await db.dbSaveQrLoginDesign(id, JSON.stringify(design))) return notFound(res);
        return res.json({ ok: true });
    }));
    // Pausing and revoking sign visitors out, so their visits are closed too.
    const stop = apply => async id => {
        if (!await apply(id)) return false;
        await db.dbEndQrVisits(id);
        return true;
    };
    change('/pause', stop(id => db.dbSetQrLoginPaused(id, true)));
    change('/resume', id => db.dbSetQrLoginPaused(id, false));
    change('/revoke', stop(id => db.dbRevokeQrLogin(id)));
    change('/delete', id => db.dbDeleteQrLogin(id));
    change('/disconnect', (id, req) => {
        const visitId = req.body.visitId ?? null;
        return visitId === null || validId(visitId) ? db.dbEndQrVisits(id, visitId) : false;
    });
    // A new code makes printed copies of the old one useless and signs its visitors out.
    change('/new-code', async id => {
        const nonce = qrLogin.createNonce();
        if (!await db.dbReplaceQrLoginCode(id, nonce, qrLogin.hashCode(qrLogin.deriveCode(nonce)))) return false;
        await db.dbEndQrVisits(id);
        return true;
    });
    return router;
}

module.exports = { createPublicRouter, createManageRouter };
