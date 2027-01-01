const express = require('express');
const { randomBytes } = require('node:crypto');
const delivery = require('../module/tools/imageDelivery');
const uiConfigStore = require('../module/tools/uiConfigStore');
const audioCompression = require('../module/tools/audioCompression');
const audioLibrary = require('../module/tools/audioLibrary');
const { errorLogger } = require('../module/logger');

// Public: what a browser needs to judge its own connection.
const publicRouter = express.Router();
const probe = randomBytes(120 * 1024);

publicRouter.get('/client', (req, res) => {
    const { adaptive, speedTest, slowMbps, fastMbps } = delivery.getSettings();
    res.set('Cache-Control', 'no-store').json({ adaptive, speedTest, slowMbps, fastMbps });
});

publicRouter.get('/probe', (req, res) => {
    res.set('Cache-Control', 'no-store').type('application/octet-stream').send(probe);
});

// Mounted behind the management login.
const manageRouter = express.Router();

function jsonGuard(req, res, next) {
    let sameOrigin = false;
    try {
        sameOrigin = new URL(req.get('origin')).host === req.get('host');
    } catch (error) {
        sameOrigin = false;
    }
    if (!sameOrigin || !req.is('application/json')) return res.status(403).json({ error: 'invalid_origin' });
    next();
}

const fail = (res, error) => {
    errorLogger.error(`Image delivery settings failed: ${error.stack || error.message}`);
    res.status(500).json({ error: 'delivery_failed' });
};

manageRouter.get('/', async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store').json({
            settings: delivery.getSettings(), defaults: delivery.defaults,
            stats: { ...await delivery.stats(), audio: audioCompression.stats() }
        });
    } catch (error) {
        fail(res, error);
    }
});

manageRouter.post('/', jsonGuard, (req, res) => {
    if (!delivery.valid(req.body)) return res.status(400).json({ error: 'invalid_settings' });
    try {
        const saved = uiConfigStore.setConfig({ ...uiConfigStore.getConfig(), imageDelivery: delivery.resolve(req.body) });
        res.json({ settings: saved.imageDelivery });
    } catch (error) {
        fail(res, error);
    }
});

manageRouter.post('/clear-cache', jsonGuard, async (req, res) => {
    try {
        await delivery.clearCache();
        audioCompression.clear();
        res.json({ ok: true });
    } catch (error) {
        fail(res, error);
    }
});

// The copy a visitor on the given connection would get, for comparing quality against size.
manageRouter.get('/sample', async (req, res) => {
    try {
        const found = typeof req.query.path === 'string' && await delivery.locate(req.query.path);
        const tier = req.query.tier;
        if (!found || ![...delivery.tiers, 'original'].includes(tier)) return res.sendStatus(404);
        const settings = delivery.getSettings();
        const result = tier === 'original' ? { file: found.file, bytes: found.stat.size } :
            await delivery.variant(found.file, found.stat,
                delivery.outputFormat(settings, 'image/avif,image/webp', found.source),
                delivery.plan(settings, found.folder, tier), settings.animated);
        res.set({ 'Cache-Control': 'no-store', 'X-Image-Bytes': String(result.bytes) });
        if (result.format) res.type(delivery.mimeType(result.format));
        res.sendFile(result.file, { cacheControl: false, lastModified: false });
    } catch (error) {
        fail(res, error);
    }
});

manageRouter.get('/audio-sample', async (req, res) => {
    try {
        const wav = await audioLibrary.read(req.query.id);
        const tier = req.query.tier;
        if (!wav || ![...delivery.tiers, 'original'].includes(tier)) return res.sendStatus(404);
        const result = tier === 'original' ? { data: wav, type: 'audio/wav' } :
            await audioCompression.compress(wav, delivery.getSettings(), tier);
        res.set({ 'Cache-Control': 'no-store', 'X-Audio-Bytes': String(result.data.length) });
        res.type(result.type).send(result.data);
    } catch (error) {
        fail(res, error);
    }
});

module.exports = { publicRouter, manageRouter };
