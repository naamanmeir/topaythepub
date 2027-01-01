'use strict';

const express = require('express');
const db = require('../module/database/db');
const router = express.Router();

router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'GET') return next();
    let origin;
    try { origin = new URL(req.get('origin')); }
    catch (error) { return res.status(403).json({ error: 'מקור הבקשה אינו תקין' }); }
    if (origin.host !== req.get('host') || origin.protocol !== `${req.protocol}:` ||
        (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin') || !req.is('application/json')) {
        return res.status(403).json({ error: 'מקור הבקשה אינו תקין' });
    }
    next();
});

function handle(fn) {
    return async (req, res) => {
        try { await fn(req, res); }
        catch (error) {
            if ([400, 404, 409].includes(error.status)) return res.status(error.status).json({ error: error.message });
            console.error('Supply operation failed');
            return res.status(500).json({ error: 'פעולת האספקה נכשלה' });
        }
    };
}
router.get('/', handle(async (req, res) => res.json(await db.supply.list())));
for (const [path, method] of [
    ['/item', 'saveItem'], ['/adjust', 'adjust'], ['/supplier', 'saveSupplier'],
    ['/delivery', 'receive'], ['/recipe', 'saveRecipe'], ['/counting', 'setCounting']
]) {
    router.post(path, handle(async (req, res) => {
        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
            return res.status(400).json({ error: 'בקשה לא תקינה' });
        }
        await db.supply[method](req.body);
        res.json({ ok: true });
    }));
}

module.exports = router;
