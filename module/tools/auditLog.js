const fs = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const { EventEmitter } = require('node:events');
const systemTime = require('./systemTime');

const pageSize = 50;
const chunkSize = 256 * 1024;
const readOnlyPosts = new Set([
    '/client/searchName', '/client/getUserPage', '/client/requestOrderPage',
    '/client/deleteLastOrderConfirm', '/client/getDisplayInfo',
    '/manage/searchNameManage', '/manage/getAllData', '/manage/requestReportArchive',
    '/manage/getUserOrders', '/manage/getUserDetails',
    '/accountant/getAllData', '/accountant/requestReportArchive',
    '/personal/api/invite-preview'
]);
const getActions = new Set([
    '/logout',
    '/manage/removeOldBackups', '/manage/resetClientsDataAfterRead', '/manage/retable',
    '/accountant/removeOldBackups', '/accountant/resetClientsDataAfterRead',
    '/accountant/createFileReportOrders', '/accountant/createFileReportClients',
    '/events/refreshClients'
]);
const presenceActions = new Set(['/mboard/presence', '/personal/api/board/presence']);

function actionPath(url) {
    const parts = url.split('?')[0].split('/').filter(Boolean);
    if (!parts.length) return '/';
    if (parts[0] === 'accountant' && parts[1] === 'reports') {
        const action = parts[2];
        return '/accountant/reports/' + (['preview', 'history', 'save', 'backup', 'close', 'legacy'].includes(action) ? action :
            ['export', 'download', 'backup'].includes(parts[3]) ? parts[3] : ':value');
    }
    if (parts[0] === 'manage' && parts[1] === 'supply') {
        return '/manage/supply/' + (['item', 'adjust', 'supplier', 'delivery', 'recipe', 'counting'].includes(parts[2]) ? parts[2] : ':value');
    }
    let count = 2;
    if (parts[0] === 'personal' && parts[1] === 'api') {
        count = parts[2] === 'board' ? 4 : 3;
    } else if (parts[0] === 'manage' && ['personal', 'status', 'message-board', 'media', 'audio', 'spotify', 'hardware', 'interactions', 'qr-login'].includes(parts[1])) {
        count = 3;
    } else if (['login', 'logout', 'lang', 'forum-image-share'].includes(parts[0])) {
        count = 1;
    }
    return '/' + parts.slice(0, count).map(part => /^[a-zA-Z][a-zA-Z-]{0,50}$/.test(part) ? part : ':value').join('/');
}

function positiveId(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return undefined;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

function actor(session) {
    if (!session) return undefined;
    if (typeof session.userid === 'string' && session.userid.length && !/[\u0000-\u001f\u007f]/.test(session.userid)) {
        return { staff: session.userid.slice(0, 100) };
    }
    const id = positiveId(session.personalClientId);
    return id ? { customerId: id } : undefined;
}

function validateEntry(entry) {
    const allowed = new Set(['method', 'action', 'status', 'actor', 'attemptedUser', 'subjectId', 'orderId', 'items', 'outcome', 'visitId']);
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        Object.keys(entry).some(key => !allowed.has(key))) throw new TypeError('Invalid audit entry');
    const { action, method = 'SYSTEM', status = null, actor: who = null, attemptedUser, subjectId, orderId, items, outcome,
        visitId } = entry;
    if (typeof action !== 'string' || !/^\/[a-zA-Z0-9_:/.-]{1,200}$/.test(action) ||
        !['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'SYSTEM'].includes(method) ||
        (status !== null && (!Number.isInteger(status) || status < 100 || status > 599))) {
        throw new TypeError('Invalid audit action, method or status');
    }
    if (who !== null && (typeof who !== 'object' || Array.isArray(who) ||
        !((Object.keys(who).length === 1 && typeof who.staff === 'string' && who.staff.length > 0 && who.staff.length <= 100 && !/[\u0000-\u001f\u007f]/.test(who.staff)) ||
          (Object.keys(who).length === 1 && Number.isSafeInteger(who.customerId) && who.customerId > 0)))) {
        throw new TypeError('Invalid audit actor');
    }
    if ((attemptedUser !== undefined && (typeof attemptedUser !== 'string' || !/^[a-z0-9]{1,100}$/i.test(attemptedUser))) ||
        (subjectId !== undefined && (!Number.isSafeInteger(subjectId) || subjectId <= 0)) ||
        (orderId !== undefined && (!Number.isSafeInteger(orderId) || orderId <= 0)) ||
        (visitId !== undefined && (!Number.isSafeInteger(visitId) || visitId <= 0)) ||
        (outcome !== undefined && !['authenticated', 'denied', 'connection_closed', 'succeeded', 'failed'].includes(outcome))) {
        throw new TypeError('Invalid audit details');
    }
    if (items !== undefined && (!Array.isArray(items) || items.length > 30 || items.some(item =>
        !item || Object.keys(item).length !== 2 || !Number.isSafeInteger(item.id) || item.id <= 0 ||
        !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 99))) {
        throw new TypeError('Invalid audit items');
    }
    return { time: systemTime.iso(), ...entry, method, status, actor: who };
}

function createAuditLog(file = path.join(__dirname, '../../log/audit.jsonl')) {
    let pending = Promise.resolve();
    const events = new EventEmitter().setMaxListeners(0);

    async function recordAction(entry) {
        const line = JSON.stringify(validateEntry(entry)) + '\n';
        const append = async () => {
            await fs.mkdir(path.dirname(file), { recursive: true });
            await fs.appendFile(file, line, { mode: 0o600 });
            events.emit('change', entry);
        };
        pending = pending.then(append, append);
        return pending;
    }

    function middleware(req, res, next) {
        const action = actionPath(req.originalUrl);
        const method = req.method;
        const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
        const isAction = (isWrite && !readOnlyPosts.has(action) && !presenceActions.has(action)) ||
            (method === 'GET' && (getActions.has(action) || action === '/lang'));
        if (!isAction) return next();
        const initialActor = actor(req.session);
        const initialVisit = positiveId(req.session?.qrVisitId);
        let recorded = false;
        function record(completed) {
            if (recorded) return;
            recorded = true;
            const body = req.body || {};
            const params = req.params || {};
            const subjectId = positiveId(body.userId) || positiveId(body.id) ||
                positiveId(body.clientId) || positiveId(body.customerId) || positiveId(params.id) ||
                positiveId(typeof params.data === 'string' ? params.data.split(',')[0] : undefined);
            const entry = {
                method,
                action,
                status: completed ? res.statusCode : null,
                actor: actor(req.session) || initialActor || null
            };
            if (action === '/login' && typeof body.username === 'string' && /^[a-z0-9]{1,100}$/i.test(body.username)) {
                entry.attemptedUser = body.username;
            }
            if (subjectId) entry.subjectId = subjectId;
            const orderId = positiveId(req.auditOrderId) || positiveId(body.orderId);
            if (orderId) entry.orderId = orderId;
            const visitId = positiveId(req.session?.qrVisitId) || initialVisit;
            if (visitId) entry.visitId = visitId;
            if (action === '/client/placeOrder' || action === '/personal/api/order') {
                const items = Array.isArray(body.items) ? body.items.map(item => [item && item.id, item && item.quantity]) :
                    body.order && typeof body.order === 'object' && !Array.isArray(body.order) ? Object.entries(body.order) : [];
                entry.items = items.slice(0, 30).map(([id, quantity]) => ({
                    id: positiveId(id), quantity: positiveId(quantity)
                })).filter(item => item.id && item.quantity && item.quantity <= 99);
            }
            if (!completed) entry.outcome = 'connection_closed';
            else if (req.auditOutcome) entry.outcome = req.auditOutcome;
            recordAction(entry).catch(error => console.error('Unable to write audit log:', error));
        }
        res.once('finish', () => record(true));
        res.once('close', () => record(false));
        next();
    }

    async function list(before) {
        await pending;
        let handle;
        try {
            handle = await fs.open(file, 'r');
        } catch (error) {
            if (error.code === 'ENOENT') return { entries: [], nextBefore: null };
            throw error;
        }
        try {
            const { size } = await handle.stat();
            const end = before === undefined ? size : Math.min(before, size);
            const start = Math.max(0, end - chunkSize);
            const buffer = Buffer.alloc(end - start);
            const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
            const data = buffer.subarray(0, bytesRead);
            let first = 0;
            if (start > 0) {
                const newline = data.indexOf(10);
                first = newline < 0 ? data.length : newline + 1;
            }
            let cursor = data.length;
            if (cursor && data[cursor - 1] === 10) cursor--;
            const entries = [];
            while (cursor > first) {
                const previous = data.lastIndexOf(10, cursor - 1);
                const lineStart = Math.max(first, previous + 1);
                entries.push(JSON.parse(data.subarray(lineStart, cursor).toString('utf8')));
                cursor = lineStart > first ? lineStart - 1 : first;
                if (entries.length === pageSize) return { entries, nextBefore: start + lineStart || null };
            }
            return { entries, nextBefore: start > 0 ? (start + first < end ? start + first : start) : null };
        } finally {
            await handle.close();
        }
    }

    // The actions of one QR login visit, oldest first (the newest `limit`).
    async function forVisit(visitId, limit = 200) {
        return forVisits([visitId], limit);
    }

    async function forVisits(visitIds, limit = 200, { from, to } = {}) {
        const ids = new Set(visitIds.map(positiveId).filter(Boolean));
        if (!ids.size) return [];
        await pending;
        let handle;
        try {
            handle = await fs.open(file, 'r');
        } catch (error) {
            if (error.code === 'ENOENT') return [];
            throw error;
        }
        const entries = [];
        try {
            for await (const line of readline.createInterface({ input: handle.createReadStream(), crlfDelay: Infinity })) {
                const marker = /"visitId":(\d+)[,}]/.exec(line);
                if (!marker || !ids.has(Number(marker[1]))) continue;
                const entry = JSON.parse(line);
                if (!ids.has(entry.visitId)) continue;
                const time = new Date(entry.time);
                if ((from && time < from) || (to && time >= to)) continue;
                entries.push(entry);
                if (entries.length > limit) entries.shift();
            }
        } finally {
            await handle.close();
        }
        return entries;
    }

    return { middleware, list, recordAction, forVisit, forVisits, onChange(listener) {
        events.on('change', listener);
        return () => events.off('change', listener);
    } };
}

module.exports = createAuditLog();
module.exports.createAuditLog = createAuditLog;
module.exports.actionPath = actionPath;
