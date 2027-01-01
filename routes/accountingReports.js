'use strict';

const express = require('express');
const sessionClass = require('../module/session/sessionClass');
const { reportCsv, reportFilename, createOutbox } = require('../module/tools/accountingExports');
const { reportPdf } = require('../module/tools/accountingPdf');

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
    router.get('/recent', handle(async (req, res) => res.json(await store.recent())));
    router.get('/history', handle(async (req, res) => res.json(await store.list())));
    router.post('/save', handle(async (req, res) => res.status(201).json(await store.save(req.body, req.body.token))));
    router.post('/legacy', handle(async (req, res) => res.status(201).json(await store.legacy(req.body.archive))));
    router.post('/backup', handle(async (req, res) => res.status(201).json(await store.backup())));
    router.post('/close', handle(async (req, res) => {
        if (req.body.confirm !== true) return res.status(400).json({ error: 'נדרש אישור סגירה מפורש' });
        res.status(201).json(await store.close(req.body.token));
    }));
    router.get('/:id/download', handle(async (req, res) => {
        const report = await store.get(req.params.id, false, req.query.snapshot === '1');
        const type = req.query.type || 'clients';
        const csv = reportCsv(report, type);
        res.attachment(reportFilename(report, type)).type('text/csv; charset=utf-8').send(csv);
    }));
    router.get('/:id/pdf', handle(async (req, res) => {
        const report = await store.get(req.params.id, false, req.query.snapshot === '1');
        const type = req.query.type || 'order-list';
        const pdf = reportPdf(report, type, req.query.sort);
        res.attachment(reportFilename(report, type).replace(/csv$/, 'pdf'))
            .type('application/pdf').set('Cache-Control', 'no-store');
        pdf.pipe(res);
    }));
    router.get('/:id/backup', handle(async (req, res) => {
        const payload = await store.get(req.params.id, true);
        if (!payload.snapshot) return res.status(404).json({ error: 'דוח זה אינו גיבוי' });
        res.attachment(reportFilename(payload.report, 'backup').replace(/csv$/, 'json')).json(payload);
    }));
    router.post('/:id/export', handle(async (req, res) => {
        const report = await store.get(req.params.id, false, req.body.snapshot === true);
        res.json(await outbox.exportReport(report, req.body.type || 'clients'));
    }));
    router.get('/:id', handle(async (req, res) => res.json(await store.get(req.params.id, false, req.query.snapshot === '1'))));
    return router;
}

module.exports = { createReportRouter, reportAccess };
