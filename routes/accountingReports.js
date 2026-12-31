'use strict';

const express = require('express');
const sessionClass = require('../module/session/sessionClass');
const { reportCsv, createOutbox } = require('../module/tools/accountingExports');

function reportAccess(req, res, next) {
    if (!sessionClass.hasValidSession(req.session)) return res.sendStatus(401);
    if (Number(req.session.userclass) > 75 || req.session.qrLoginId) return res.sendStatus(403);
    res.set('Cache-Control', 'no-store');
    next();
}

function createReportRouter(store, outbox = createOutbox()) {
    const router = express.Router();
    router.use(reportAccess);
    router.use(express.json({ limit: '8kb' }));
    router.use((req, res, next) => {
        if (req.method !== 'POST') return next();
        if (!req.is('application/json')) return res.status(415).json({ error: 'נדרשת בקשת JSON' });
        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'בקשה לא תקינה' });
        const origin = req.get('origin');
        if (origin) {
            try {
                if (new URL(origin).host !== req.get('host')) return res.sendStatus(403);
            } catch {
                return res.sendStatus(403);
            }
        }
        next();
    });
    const handle = fn => async (req, res) => {
        try { await fn(req, res); }
        catch (error) {
            console.error('Accounting operation failed; status:', error.status || 500, 'code:', error.code || 'ACCOUNTING_FAILURE');
            res.status(error.status || 500).json({ error: error.status ? error.message : 'פעולת הדיווח נכשלה. רעננו את ההיסטוריה לפני ניסיון סגירה נוסף.' });
        }
    };
    router.get('/preview', handle(async (req, res) => res.json(await store.preview(req.query))));
    router.get('/history', handle(async (req, res) => res.json(await store.list())));
    router.post('/save', handle(async (req, res) => res.status(201).json(await store.save(req.body))));
    router.post('/backup', handle(async (req, res) => res.status(201).json(await store.backup())));
    router.post('/close', handle(async (req, res) => {
        if (req.body.confirm !== true) return res.status(400).json({ error: 'נדרש אישור סגירה מפורש' });
        res.status(201).json(await store.close(req.body.token));
    }));
    router.get('/:id/download', handle(async (req, res) => {
        const report = await store.get(req.params.id);
        const type = req.query.type || 'clients';
        const csv = reportCsv(report, type);
        res.attachment(`pub_${type}_${report.id}.csv`).type('text/csv; charset=utf-8').send(csv);
    }));
    router.get('/:id/backup', handle(async (req, res) => {
        const payload = await store.get(req.params.id, true);
        if (!payload.snapshot) return res.status(404).json({ error: 'דוח זה אינו גיבוי' });
        res.attachment(`pub_backup_${payload.report.id}.json`).json(payload);
    }));
    router.post('/:id/export', handle(async (req, res) => {
        const report = await store.get(req.params.id);
        res.json(await outbox.exportReport(report, req.body.type || 'clients'));
    }));
    router.get('/:id', handle(async (req, res) => res.json(await store.get(req.params.id))));
    return router;
}

module.exports = { createReportRouter, reportAccess };
