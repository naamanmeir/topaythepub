const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createAuditLog } = require('../module/tools/auditLog');

test('QR action feed reads multiple visits once, limits results and filters action time', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-qr-actions-'));
    const file = path.join(directory, 'audit.jsonl');
    const audit = createAuditLog(file);
    try {
        for (const [visitId, time] of [[1, '2026-01-01T10:00:00Z'], [2, '2026-01-02T10:00:00Z'],
            [3, '2026-01-02T11:00:00Z'], [1, '2026-01-03T10:00:00Z']]) {
            await fs.appendFile(file, JSON.stringify({ visitId, time, action: '/client/userLogin' }) + '\n');
        }
        assert.deepEqual((await audit.forVisits([1, 2], 2)).map(entry => entry.visitId), [2, 1]);
        assert.deepEqual((await audit.forVisits([1, 2], 200, {
            from: new Date('2026-01-02T00:00:00Z'), to: new Date('2026-01-03T00:00:00Z')
        })).map(entry => entry.visitId), [2]);
        assert.deepEqual(await audit.forVisits([]), []);
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
});

test('bulk forum deletion is audited without request contents', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const file = path.join(dir, 'audit.jsonl');
    const audit = createAuditLog(file);
    try {
        const response = new EventEmitter();
        response.statusCode = 200;
        audit.middleware({
            method: 'POST', originalUrl: '/manage/message-board/delete-many',
            body: { postids: [123, 456], text: 'private message' },
            session: { userid: 'manager' }
        }, response, () => {});
        response.emit('finish');
        const { entries } = await audit.list();
        assert.equal(entries.length, 1);
        assert.equal(entries[0].action, '/manage/message-board/delete-many');
        assert.equal(entries[0].status, 200);
        assert.equal(entries[0].subjectId, undefined);
        assert.equal(entries[0].items, undefined);
        assert.doesNotMatch(JSON.stringify(entries), /private message|postids/);
    } finally {
        await fs.rm(file, { force: true });
        await fs.rmdir(dir);
    }
});

test('pinned message edits are audited without message text', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const file = path.join(dir, 'audit.jsonl');
    const audit = createAuditLog(file);
    try {
        const response = new EventEmitter();
        response.statusCode = 200;
        audit.middleware({
            method: 'POST', originalUrl: '/manage/message-board/pinned-text',
            body: { postid: 42, previousText: 'private old', text: 'private new' },
            session: { userid: 'manager' }
        }, response, () => {});
        response.emit('finish');
        const { entries } = await audit.list();
        assert.equal(entries.length, 1);
        assert.equal(entries[0].action, '/manage/message-board/pinned-text');
        assert.doesNotMatch(JSON.stringify(entries), /private|previousText|postid/);
    } finally {
        await fs.rm(file, { force: true });
        await fs.rmdir(dir);
    }
});

test('personal message dismissal is audited without message text or identifiers from the URL', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const audit = createAuditLog(path.join(dir, 'audit.jsonl'));
    try {
        const response = new EventEmitter();
        response.statusCode = 200;
        audit.middleware({
            method: 'POST', originalUrl: '/personal/api/messages/17/dismiss?private=value',
            body: {}, session: { personalClientId: 1 }
        }, response, () => {});
        response.emit('finish');
        const { entries } = await audit.list();
        assert.equal(entries.length, 1);
        assert.equal(entries[0].action, '/personal/api/messages');
        assert.deepEqual(entries[0].actor, { customerId: 1 });
        assert.doesNotMatch(JSON.stringify(entries), /private|dismiss/);
        assert.equal(entries[0].subjectId, undefined);
    } finally {
        await fs.rm(path.join(dir, 'audit.jsonl'), { force: true });
        await fs.rmdir(dir);
    }
});

test('personal game scores use HTTP action auditing without round contents', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-game-audit-'));
    const file = path.join(dir, 'audit.jsonl');
    const audit = createAuditLog(file);
    try {
        const response = new EventEmitter();
        response.statusCode = 200;
        audit.middleware({ method: 'POST', originalUrl: '/personal/api/game-score?private=value',
            session: { personalClientId: 7 }, auditOutcome: 'succeeded',
            body: { customerId: 7, game: 'picking', round: { events: ['private-round-data'] } } },
        response, () => {});
        response.emit('finish');
        const { entries } = await audit.list();
        assert.equal(entries.length, 1);
        assert.equal(entries[0].action, '/personal/api/game-score');
        assert.deepEqual(entries[0].actor, { customerId: 7 });
        assert.equal(entries[0].outcome, 'succeeded');
        assert.doesNotMatch(JSON.stringify(entries), /private|round|events|picking/);
    } finally {
        await fs.rm(file, { force: true });
        await fs.rmdir(dir);
    }
});

test('automation changes are audited without message content', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const audit = createAuditLog(path.join(dir, 'audit.jsonl'));
    try {
        const response = new EventEmitter();
        response.statusCode = 200;
        audit.middleware({
            method: 'POST', originalUrl: '/manage/personal/automations/save',
            body: { message: 'private message text' }, session: { userid: 'manager', userclass: 50 }
        }, response, () => {});
        response.emit('finish');
        const { entries } = await audit.list();
        assert.equal(entries.length, 1);
        assert.equal(entries[0].action, '/manage/personal/automations');
        assert.doesNotMatch(JSON.stringify(entries), /private message text/);
    } finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
});

test('relevance rule edits use the existing configuration audit without recording rules or tags', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-relevance-audit-'));
    const audit = createAuditLog(path.join(dir, 'audit.jsonl'));
    try {
        const response = new EventEmitter();
        response.statusCode = 200;
        audit.middleware({
            method: 'POST', originalUrl: '/manage/bot-config',
            body: { settings: { relevance: { rules: [{ match: 'private keyword', tags: ['private-tag'], level: 90 }] } } },
            session: { userid: 'manager' }
        }, response, () => {});
        response.emit('finish');
        const { entries } = await audit.list();
        assert.equal(entries.length, 1);
        assert.equal(entries[0].action, '/manage/bot-config');
        assert.equal(entries[0].status, 200);
        assert.doesNotMatch(JSON.stringify(entries), /private|rules|tags|level/);
    } finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
});

test('actions of a QR login are tied to its visit and can be read back', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const audit = createAuditLog(path.join(dir, 'audit.jsonl'));
    try {
        assert.deepEqual(await audit.forVisit(1), []);
        const send = (session, extra = {}) => {
            const response = new EventEmitter();
            response.statusCode = 200;
            audit.middleware({ method: 'POST', originalUrl: '/client/placeOrder', body: { userId: 4 }, session, ...extra },
                response, () => {});
            response.emit('finish');
        };
        send({ userid: 'qr-1', qrVisitId: 1 }, { auditOrderId: 55 });
        send({ userid: 'qr-1', qrVisitId: 12 });
        send({ userid: 'manager' });
        const entries = await audit.forVisit(1);
        assert.equal(entries.length, 1);
        assert.equal(entries[0].orderId, 55);
        assert.equal((await audit.forVisit(12)).length, 1);
    } finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
});

test('records action responses and identities without sensitive request data', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const file = path.join(dir, 'audit.jsonl');
    const audit = createAuditLog(file);
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.session = req.path.startsWith('/personal') ? { personalClientId: 7 } : { userid: 'manager' };
        next();
    });
    app.use(audit.middleware);
    app.post('/manage/editProduct/:data', (req, res) => res.sendStatus(200));
    app.post('/client/placeOrder', (req, res) => res.sendStatus(200));
    app.post('/personal/api/logout', (req, res) => { req.session = null; res.sendStatus(200); });
    app.post('/mboard/presence/typing', (req, res) => res.sendStatus(204));
    app.post('/manage/presence-settings', (req, res) => res.sendStatus(204));
    app.post('/login', (req, res) => { req.auditOutcome = 'denied'; res.redirect('/login'); });
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (url, body) => fetch(base + url, {
        method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
    });
    try {
        await post('/manage/editProduct/42,private-value?token=secret', {});
        await post('/client/placeOrder', { userId: 9, order: { 3: 2, 4: 1 }, password: 'secret' });
        await post('/personal/api/logout', {});
        await post('/mboard/presence/typing', {});
        await post('/manage/presence-settings', {});
        await post('/login', { password: 'secret' });
        const { entries } = await audit.list();
        assert.equal(entries.length, 5);
        assert.equal(entries[0].outcome, 'denied');
        assert.equal(entries[1].action, '/manage/presence-settings');
        assert.deepEqual(entries[2].actor, { customerId: 7 });
        assert.equal(entries[3].subjectId, 9);
        assert.deepEqual(entries[3].items, [{ id: 3, quantity: 2 }, { id: 4, quantity: 1 }]);
        assert.equal(entries[4].action, '/manage/editProduct');
        assert.equal(entries[4].subjectId, 42);
        assert.equal(entries[4].status, 200);
        const raw = await fs.readFile(file, 'utf8');
        assert.doesNotMatch(raw, /secret|private-value|password|token/);
    } finally {
        await new Promise(resolve => server.close(resolve));
        await fs.rm(file, { force: true });
        await fs.rmdir(dir);
    }
});

test('pages backwards without losing entries', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const file = path.join(dir, 'audit.jsonl');
    const audit = createAuditLog(file);
    try {
        for (let i = 1; i <= 75; i++) await audit.recordAction({ action: '/test/example', subjectId: i });
        const first = await audit.list();
        const second = await audit.list(first.nextBefore);
        assert.deepEqual(first.entries.map(entry => entry.subjectId), Array.from({ length: 50 }, (_, i) => 75 - i));
        assert.deepEqual(second.entries.map(entry => entry.subjectId), Array.from({ length: 25 }, (_, i) => 25 - i));
        assert.equal(second.nextBefore, null);
    } finally {
        await fs.rm(file, { force: true });
        await fs.rmdir(dir);
    }
});

test('shared action API records background events and rejects unsafe fields', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const file = path.join(dir, 'audit.jsonl');
    const audit = createAuditLog(file);
    try {
        await audit.recordAction({ action: '/jobs/cleanup', outcome: 'succeeded', actor: { staff: 'manager' }, subjectId: 7 });
        const { entries } = await audit.list();
        assert.equal(entries[0].method, 'SYSTEM');
        assert.equal(entries[0].status, null);
        assert.equal(entries[0].action, '/jobs/cleanup');
        assert.equal(entries[0].subjectId, 7);
        await assert.rejects(audit.recordAction({ action: '/jobs/cleanup', token: 'secret' }), /Invalid audit entry/);
        await assert.rejects(audit.recordAction({ action: '/jobs/cleanup?token=secret' }), /Invalid audit action/);
        await assert.rejects(audit.recordAction({ action: '/jobs/cleanup', actor: { staff: 'bad\nactor' } }), /Invalid audit actor/);
        assert.doesNotMatch(await fs.readFile(file, 'utf8'), /secret/);
    } finally {
        await fs.rm(file, { force: true });
        await fs.rmdir(dir);
    }
});

test('shared action API reports write failures and accepts later writes', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const parent = path.join(dir, 'blocked');
    const file = path.join(parent, 'audit.jsonl');
    const audit = createAuditLog(file);
    const notifications = [];
    const unsubscribe = audit.onChange(entry => notifications.push(entry.action));
    try {
        await fs.writeFile(parent, 'not a directory');
        await assert.rejects(audit.recordAction({ action: '/jobs/cleanup' }));
        assert.equal(notifications.length, 0);
        await assert.rejects(audit.list());
        await fs.unlink(parent);
        await audit.recordAction({ action: '/jobs/cleanup', outcome: 'succeeded' });
        assert.equal((await audit.list()).entries.length, 1);
        assert.deepEqual(notifications, ['/jobs/cleanup']);
        unsubscribe();
        await audit.recordAction({ action: '/jobs/cleanup' });
        assert.equal(notifications.length, 1);
    } finally {
        unsubscribe();
        await fs.rm(file, { force: true });
        const stat = await fs.stat(parent);
        if (stat.isDirectory()) await fs.rmdir(parent);
        else await fs.unlink(parent);
        await fs.rmdir(dir);
    }
});

test('records an interrupted action once without claiming a response status', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audit-'));
    const file = path.join(dir, 'audit.jsonl');
    const audit = createAuditLog(file);
    try {
        const response = new EventEmitter();
        response.statusCode = 200;
        audit.middleware({ method: 'POST', originalUrl: '/client/placeOrder', body: {}, session: { userid: 'bad\nactor' } }, response, () => {});
        response.emit('close');
        response.emit('finish');
        const { entries } = await audit.list();
        assert.equal(entries.length, 1);
        assert.equal(entries[0].status, null);
        assert.equal(entries[0].actor, null);
        assert.equal(entries[0].outcome, 'connection_closed');
    } finally {
        await fs.rm(file, { force: true });
        await fs.rmdir(dir);
    }
});

test('management viewer renders and pages log entries as text and reports errors', async () => {
    const source = await fs.readFile(require.resolve('../public/js/script-manage.js'), 'utf8');
    const script = source.slice(source.indexOf('let auditBefore'), source.indexOf('function initBackToTop'));
    const elements = Object.fromEntries(['auditEntries', 'auditStatus', 'auditRefresh', 'auditMore', 'auditSection']
        .map(id => [id, {
            children: [], addEventListener() {},
            appendChild(child) { this.children.push(child); },
            replaceChildren() { this.children = []; }
        }]));
    let fail = false;
    const calls = [];
    const context = {
        document: { getElementById: id => elements[id], createElement: () => ({ textContent: '' }) },
        fetch: async url => {
            calls.push(url);
            if (fail) throw new Error('offline');
            return { ok: true, json: async () => ({
                entries: [{ time: 'now', actor: { staff: '<manager>' }, action: '/client/placeOrder', method: 'POST', status: 200 }],
                nextBefore: calls.length === 1 ? 123 : null
            }) };
        }
    };
    vm.runInNewContext(script, context);
    await context.loadAuditLog();
    assert.match(elements.auditEntries.children[0].textContent, /<manager>.*placeOrder/);
    assert.equal(elements.auditMore.hidden, false);
    await context.loadAuditLog(true);
    assert.equal(calls[1], '/manage/status/audit?before=123');
    assert.equal(elements.auditEntries.children.length, 2);
    assert.equal(elements.auditMore.hidden, true);
    fail = true;
    await context.loadAuditLog();
    assert.match(elements.auditStatus.textContent, /לא ניתן/);
});
