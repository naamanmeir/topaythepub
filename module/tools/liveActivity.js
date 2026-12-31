// What connected clients are doing right now. Held in memory only: this is a live view, not the
// audit log, and it keeps no request bodies (beyond numeric IDs), queries or message text.
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { actionPath } = require('./auditLog');
const { deviceName } = require('./qrLogin');

const MAX_ACTIONS = 30;
const MAX_ENTRIES = 500;
const RECENT_MS = 2 * 60 * 1000;
const KEEP_MS = 30 * 60 * 1000;

const TRACKED = /^\/(app|client|manage|accountant|mboard|events|personal|q|login|logout|report|secretadminpanel|forum-image-share|shared-image|lang)(\/|$)/;
// The viewer's own polling must not make the view update itself.
const IGNORED = /^\/manage\/status(\/|$)/;
// Page reads worth listing; other GETs only refresh "last seen".
const LISTED_GETS = new Set(['/app', '/app/about', '/mboard/openBoard', '/mboard/instructions', '/logout', '/lang',
    '/manage', '/accountant', '/personal', '/personal/api/account', '/personal/api/messages',
    '/personal/api/products']);
const BACKGROUND_POSTS = new Set(['/client/getDisplayInfo', '/mboard/presence', '/personal/api/board',
    '/manage/getAllData']);

const positiveId = value => {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
};
const clean = (value, limit) => typeof value === 'string' ?
    value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : '';
// Identifies a session to the browser without revealing its ID.
const sessionKey = sessionId => crypto.createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 16);

function orderItems(body) {
    const items = Array.isArray(body.items) ? body.items.map(item => [item?.id, item?.quantity]) :
        body.order && typeof body.order === 'object' ? Object.entries(body.order) : [];
    return items.slice(0, 30).map(([id, quantity]) => ({ id: positiveId(id), quantity: positiveId(quantity) }))
        .filter(item => item.id && item.quantity);
}

function createLiveActivity(now = Date.now) {
    const entries = new Map();
    const events = new EventEmitter().setMaxListeners(0);
    const changed = () => events.emit('change');

    function identity(session) {
        if (typeof session?.userid === 'string' && session.userid) {
            return { user: session.userid.slice(0, 100), userClass: Number(session.userclass), personalId: null,
                visitId: positiveId(session.qrVisitId) };
        }
        const personalId = positiveId(session?.personalClientId);
        return personalId ? { user: null, userClass: null, personalId, visitId: null } : null;
    }

    function prune() {
        for (const [id, entry] of entries) if (now() - entry.lastSeen > KEEP_MS) entries.delete(id);
        while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
    }

    function touch(req, who) {
        let entry = entries.get(req.sessionID);
        const isNew = !entry;
        if (isNew) {
            entry = { firstSeen: now(), requests: 0, actions: [] };
            prune();
        }
        Object.assign(entry, who, {
            lastSeen: now(), ip: clean(req.ip, 100),
            forwardedFor: clean(req.get('x-forwarded-for'), 200),
            userAgent: clean(req.get('user-agent'), 400),
            device: deviceName(req.get('user-agent')),
            language: clean(req.get('accept-language'), 100)
        });
        // Re-inserting keeps the map ordered by last use.
        entries.delete(req.sessionID);
        entries.set(req.sessionID, entry);
        return { entry, isNew };
    }

    function middleware(req, res, next) {
        const url = req.originalUrl.split('?')[0];
        if (!TRACKED.test(url) || IGNORED.test(url)) return next();
        const startId = req.sessionID;
        const before = identity(req.session);
        if (before && touch(req, before).isNew) changed();
        res.once('finish', () => {
            const path = actionPath(url).replace(/^\/lang\/.*/, '/lang').replace(/(.)\/$/, '$1');
            const after = identity(req.session);
            if (path === '/logout' || path === '/personal/api/logout') {
                if (entries.delete(startId)) changed();
                return;
            }
            if (req.sessionID !== startId) entries.delete(startId);
            const who = after || before;
            if (!who) return;
            const { entry } = touch(req, who);
            entry.requests++;
            const listed = req.method === 'GET' ? LISTED_GETS.has(path) : !BACKGROUND_POSTS.has(path);
            if (!listed) return;
            const action = { time: now(), method: req.method, path, status: res.statusCode };
            const body = req.body || {};
            const customerId = path.startsWith('/client/') && positiveId(body.id);
            if (customerId) action.customerId = customerId;
            if (path === '/client/placeOrder' || path === '/personal/api/order') action.items = orderItems(body);
            entry.actions.unshift(action);
            entry.actions.length = Math.min(entry.actions.length, MAX_ACTIONS);
            changed();
        });
        next();
    }

    // One row per session, joining its open event streams with what it has requested.
    function snapshot(connections) {
        prune();
        const open = new Map();
        for (const connection of connections) {
            if (!open.has(connection.sessionId)) open.set(connection.sessionId, []);
            open.get(connection.sessionId).push(connection);
        }
        for (const [id, entry] of entries) {
            if (!open.has(id) && now() - entry.lastSeen <= RECENT_MS) open.set(id, []);
        }
        return [...open].map(([id, streams]) => {
            const entry = entries.get(id) || { actions: [] };
            const first = streams[0];
            const personal = first ? Boolean(first.personal) : Boolean(entry.personalId);
            return {
                key: sessionKey(id), sessionId: id, personal, connected: streams.length > 0,
                shop: streams.some(stream => stream.shop),
                user: personal ? first?.customer || null : entry.user || first?.user || null,
                userClass: personal ? null : entry.userClass ?? first?.userClass ?? null,
                personalId: personal ? first?.customerId || entry.personalId : null,
                visitId: entry.visitId || null,
                connections: streams.map(({ page, connectedAt }) => ({ page, connectedAt })),
                ip: entry.ip || '', forwardedFor: entry.forwardedFor || '', device: entry.device || '',
                userAgent: entry.userAgent || '', language: entry.language || '',
                firstSeen: entry.firstSeen || null, lastSeen: entry.lastSeen || null,
                requests: entry.requests || 0, actions: entry.actions
            };
        });
    }

    return { middleware, snapshot, changed, onChange(listener) {
        events.on('change', listener);
        return () => events.off('change', listener);
    } };
}

module.exports = createLiveActivity();
module.exports.createLiveActivity = createLiveActivity;
