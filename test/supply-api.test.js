'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createAuditLog } = require('../module/tools/auditLog');
const dbPath = require.resolve('../module/database/db');
let saved;
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { supply: {
    list: async () => ({ items: [], suppliers: [], deliveries: [], recipes: [], products: [], counting: false }),
    saveSupplier: async value => { saved = value; }
} } };
const router = require('../routes/router_manage_supply');
const sessionClass = require('../module/session/sessionClass');

test('supply endpoints require manager access, same-origin writes and private audit entries', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'supply-audit-'));
    const auditFile = path.join(directory, 'audit.jsonl');
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        if (req.get('x-class')) req.session = { userid: 'manager', userclass: Number(req.get('x-class')) };
        next();
    });
    const auditLog = createAuditLog(auditFile);
    app.use(auditLog.middleware);
    app.use('/manage/supply', sessionClass(50), router);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        assert.equal((await fetch(base + '/manage/supply', { redirect: 'manual' })).status, 302);
        assert.equal((await fetch(base + '/manage/supply', { headers: { 'x-class': '75' }, redirect: 'manual' })).status, 302);
        assert.equal((await fetch(base + '/manage/supply', { headers: { 'x-class': '50' } })).status, 200);
        const body = JSON.stringify({ name: 'PrivateSupplier', phone: '01234', email: 'private@example.test' });
        const post = (origin, role = '50') => fetch(base + '/manage/supply/supplier', { method: 'POST',
            redirect: 'manual', headers: { 'x-class': role, 'content-type': 'application/json', origin }, body });
        assert.equal((await post('https://other.example')).status, 403);
        assert.equal((await post(base, '75')).status, 302);
        assert.equal((await post(base)).status, 200);
        assert.equal(saved.name, 'PrivateSupplier');
        await auditLog.list();
        const audit = await fs.readFile(auditFile, 'utf8');
        assert.match(audit, /\/manage\/supply\/supplier/);
        assert.doesNotMatch(audit, /PrivateSupplier|01234|private@example/);
    } finally {
        await new Promise(resolve => server.close(resolve));
        await fs.rm(directory, { recursive: true, force: true });
    }
});
