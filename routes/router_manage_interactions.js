const express = require('express');
const sessionClass = require('../module/session/sessionClass');
const interactions = require('../module/hardware/interactions');
const hub = require('../module/hardware/deviceHub');
const rgbStrips = require('../module/hardware/rgbStrips');

function createRouter(engine = interactions, hardware = hub, audioLibrary = require('../module/tools/audioLibrary')) {
    const audioFiles = async () => (await audioLibrary.list()).files
        .filter(file => !file.archived).map(({ id, name }) => ({ id, name }));
    const router = express.Router();
    router.use((req, res, next) => {
        res.set('Cache-Control', 'no-store');
        if (!sessionClass.hasValidSession(req.session) || Number(req.session.userclass) > 50) {
            return res.status(403).json({ error: 'Manager access required' });
        }
        if (req.method !== 'GET') {
            let origin;
            try { origin = new URL(req.get('origin')); } catch (error) {
                return res.status(403).json({ error: 'Invalid origin' });
            }
            if (origin.host !== req.get('host') || origin.protocol !== `${req.protocol}:` ||
                !req.is('application/json') ||
                (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')) {
                return res.status(403).json({ error: 'Invalid origin' });
            }
        }
        return next();
    });
    router.get('/rules', async (req, res, next) => {
        try {
            return res.json({ ...engine.list(), devices: hardware.list().devices, strips: rgbStrips.list(),
                audio: await audioFiles() });
        } catch (error) { return next(error); }
    });
    router.get('/test-customers', async (req, res, next) => {
        try { return res.json(await engine.testCustomers()); } catch (error) { return next(error); }
    });
    router.post('/test', async (req, res) => {
        try {
            await engine.testRule(req.body?.id, req.body?.customerId);
            req.auditOutcome = 'succeeded';
            return res.sendStatus(202);
        } catch (error) {
            req.auditOutcome = 'failed';
            const codes = { 'missing-rule': 404, 'missing-strip': 404, 'queue-full': 409, 'device-stopping': 409,
                'customer-required': 400, 'playlist-required': 409 };
            if (codes[error.message]) return res.status(codes[error.message]).json({ error: error.message });
            console.error('Unable to test interaction');
            return res.status(500).json({ error: 'Unable to test interaction' });
        }
    });
    router.post('/stop', async (req, res) => {
        try {
            await engine.stop(req.body?.id);
            req.auditOutcome = 'succeeded';
            return res.sendStatus(204);
        } catch (error) {
            req.auditOutcome = 'failed';
            const codes = { 'missing-device': 404, 'device-offline': 409, 'device-unsupported': 409,
                'device-stopping': 409, 'device-busy': 409, 'device-timeout': 504, 'safety-stop-failed': 502 };
            if (codes[error.message]) return res.status(codes[error.message]).json({ error: error.message });
            console.error('Unable to stop interaction controller');
            return res.status(500).json({ error: 'Unable to stop interaction controller' });
        }
    });
    for (const action of ['save', 'delete']) {
        router.post(`/${action}`, async (req, res) => {
            try {
                if (action === 'save') {
                    const wanted = (Array.isArray(req.body?.rule?.groups) ? req.body.rule.groups.flat() : [])
                        .filter(item => item?.kind === 'audio').map(item => item.audioId);
                    if (wanted.length) {
                        const available = new Set((await audioFiles()).map(file => file.id));
                        if (!wanted.every(id => available.has(id))) throw new Error('missing-audio');
                    }
                    engine.upsert(req.body?.rule, req.body?.id);
                } else engine.remove(req.body?.id);
                req.auditOutcome = 'succeeded';
                return res.sendStatus(204);
            } catch (error) {
                req.auditOutcome = 'failed';
                const codes = { 'invalid-rule': 400, 'missing-device': 404, 'missing-strip': 404, 'missing-audio': 404, 'missing-rule': 404, disabled: 503 };
                if (codes[error.message]) return res.status(codes[error.message]).json({ error: error.message });
                console.error('Unable to update interaction configuration');
                return res.status(500).json({ error: 'Unable to update interaction configuration' });
            }
        });
    }
    return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
