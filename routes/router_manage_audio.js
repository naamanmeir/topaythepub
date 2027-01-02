const express = require('express');
const library = require('../module/tools/audioLibrary');
const { convertAudio } = require('../module/tools/audioConvert');
const { decodeWav } = require('../module/tools/audioClips');
const clientEvents = require('./router_client_events');
const uiConfigStore = require('../module/tools/uiConfigStore');
const themeScenes = require('../module/tools/themeScenes');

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
        (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin') ||
        !(req.is('application/json') || (['/upload', '/replace'].includes(req.path) && req.is('application/octet-stream')))) {
        return res.status(403).json({ error: 'invalid_origin' });
    }
    return next();
});

function fail(res, error) {
    if (error.code === 'AUDIO_ORDER_CHANGED') return res.status(409).json({ error: 'audio_order_changed' });
    if (error.code === 'AUDIO_CHANGED') return res.status(409).json({ error: 'audio_changed' });
    if (error.code === 'AUDIO_BUSY') return res.status(503).json({ error: 'audio_busy' });
    if (error.code === 'ENOENT' && error.syscall === 'spawn ffmpeg') {
        console.error('Audio decoder is not installed:', error);
        return res.status(503).json({ error: 'audio_decoder_unavailable' });
    }
    if (error instanceof TypeError || error instanceof RangeError) {
        return res.status(400).json({ error: error.message });
    }
    console.error('Audio library failed:', error);
    return res.status(500).json({ error: 'audio_failed' });
}

function notifyLibraryChanged() {
    return clientEvents.sendEventTo('audioLibraryChanged',
        client => !client.personal && Number.isFinite(client.userClass) && client.userClass <= 50);
}

router.get('/', async (req, res) => {
    try { return res.json(await library.list()); } catch (error) { return fail(res, error); }
});

router.get('/file/:id', async (req, res) => {
    try {
        const audio = await library.read(req.params.id);
        if (!audio) return res.sendStatus(404);
        res.set('X-Audio-Revision', library.revision(audio));
        return res.type('audio/wav').send(audio);
    } catch (error) { return fail(res, error); }
});

router.post('/upload', express.raw({ type: 'application/octet-stream', limit: '10mb' }), async (req, res) => {
    try {
        let name = req.body?.name;
        let wav = req.body?.wav;
        if (Buffer.isBuffer(req.body)) {
            try { name = decodeURIComponent(req.get('x-audio-name') || ''); }
            catch (error) { throw new TypeError('Invalid audio name'); }
            if (!name.trim() || name.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(name)) {
                throw new TypeError('Invalid audio name');
            }
            const maxDuration = (await library.list()).maxDuration;
            if (req.body.toString('ascii', 0, 4) === 'RIFF' && req.body.toString('ascii', 8, 12) === 'WAVE') {
                try { wav = decodeWav(req.body, { maxDuration, maxSize: 10 * 1024 * 1024 }); }
                catch (error) {
                    if (!(error instanceof TypeError)) throw error;
                    wav = await convertAudio(req.body, maxDuration);
                }
            } else wav = await convertAudio(req.body, maxDuration);
        }
        const file = await library.add(wav, name);
        await notifyLibraryChanged();
        res.set('X-Audio-Revision', library.revision(Buffer.isBuffer(wav) ? wav : Buffer.from(wav, 'base64')));
        return res.status(201).json({ file });
    }
    catch (error) { return fail(res, error); }
});

router.post('/replace', express.raw({ type: 'application/octet-stream', limit: '10mb' }), async (req, res) => {
    try {
        if (!Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'invalid_audio' });
        const file = await library.replace(req.get('x-audio-id'), req.body, req.get('x-audio-revision'));
        if (!file) return res.status(404).json({ error: 'audio_not_found' });
        await notifyLibraryChanged();
        clientEvents.sendEvents('soundConfig');
        res.set('X-Audio-Revision', library.revision(req.body));
        return res.json({ file });
    } catch (error) { return fail(res, error); }
});

router.post('/duration', async (req, res) => {
    try {
        const maxDuration = await library.setMaxDuration(req.body?.maxDuration);
        await notifyLibraryChanged();
        return res.json({ maxDuration });
    } catch (error) { return fail(res, error); }
});

router.post('/organize', async (req, res) => {
    try {
        const result = await library.organize();
        if (result.organized) await notifyLibraryChanged();
        return res.json(result);
    } catch (error) { return fail(res, error); }
});

router.post('/settings', async (req, res) => {
    try {
        const events = await library.saveEvents(req.body?.events);
        const config = uiConfigStore.getConfig();
        if (config.themeScenes?.[config.theme]?.sounds) uiConfigStore.setConfig(themeScenes.sync(config, events));
        clientEvents.sendEvents('soundConfig');
        return res.json({ events });
    } catch (error) { return fail(res, error); }
});

router.post('/rename', async (req, res) => {
    try {
        const file = await library.rename(req.body?.id, req.body?.name);
        if (!file) return res.status(404).json({ error: 'audio_not_found' });
        await notifyLibraryChanged();
        return res.json({ file });
    } catch (error) { return fail(res, error); }
});

router.post('/order', async (req, res) => {
    try {
        await library.reorder(req.body?.ids, req.body?.expected);
        await notifyLibraryChanged();
        return res.json({ ok: true });
    } catch (error) { return fail(res, error); }
});

router.post('/delete', async (req, res) => {
    try {
        const result = await library.archive(req.body?.id);
        if (!result) return res.status(404).json({ error: 'audio_not_found' });
        if (result.eventsChanged) clientEvents.sendEvents('soundConfig');
        await notifyLibraryChanged();
        return res.json(result);
    } catch (error) { return fail(res, error); }
});

module.exports = router;
