const express = require('express');
const library = require('../module/tools/audioLibrary');
const clientEvents = require('./router_client_events');

const router = express.Router();

router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'GET') return next();
    let origin;
    try {
        origin = new URL(req.get('origin'));
    } catch (error) {
        return res.status(403).json({ error: 'invalid_origin' });
    }
    if (origin.host !== req.get('host') || origin.protocol !== `${req.protocol}:` ||
        (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin') || !req.is('application/json')) {
        return res.status(403).json({ error: 'invalid_origin' });
    }
    return next();
});

function fail(res, error) {
    if (error.code === 'AUDIO_ORDER_CHANGED') return res.status(409).json({ error: 'audio_order_changed' });
    if (error instanceof TypeError || error instanceof RangeError) {
        return res.status(400).json({ error: error.message });
    }
    console.error('Audio library failed:', error);
    return res.status(500).json({ error: 'audio_failed' });
}

function notifyLibraryChanged() {
    clientEvents.sendEventTo('audioLibraryChanged',
        client => !client.personal && Number.isFinite(client.userClass) && client.userClass <= 50);
}

router.get('/', async (req, res) => {
    try { return res.json(await library.list()); } catch (error) { return fail(res, error); }
});

router.get('/file/:id', async (req, res) => {
    try {
        const audio = await library.read(req.params.id);
        if (!audio) return res.sendStatus(404);
        return res.type('audio/wav').send(audio);
    } catch (error) { return fail(res, error); }
});

router.post('/upload', async (req, res) => {
    try {
        const file = await library.add(req.body?.wav, req.body?.name);
        notifyLibraryChanged();
        return res.status(201).json({ file });
    }
    catch (error) { return fail(res, error); }
});

router.post('/settings', async (req, res) => {
    try {
        const events = await library.saveEvents(req.body?.events);
        clientEvents.sendEvents('soundConfig');
        return res.json({ events });
    } catch (error) { return fail(res, error); }
});

router.post('/rename', async (req, res) => {
    try {
        const file = await library.rename(req.body?.id, req.body?.name);
        if (!file) return res.status(404).json({ error: 'audio_not_found' });
        notifyLibraryChanged();
        return res.json({ file });
    } catch (error) { return fail(res, error); }
});

router.post('/order', async (req, res) => {
    try {
        await library.reorder(req.body?.ids, req.body?.expected);
        notifyLibraryChanged();
        return res.json({ ok: true });
    } catch (error) { return fail(res, error); }
});

router.post('/delete', async (req, res) => {
    try {
        const result = await library.archive(req.body?.id);
        if (!result) return res.status(404).json({ error: 'audio_not_found' });
        if (result.eventsChanged) clientEvents.sendEvents('soundConfig');
        notifyLibraryChanged();
        return res.json(result);
    } catch (error) { return fail(res, error); }
});

module.exports = router;
