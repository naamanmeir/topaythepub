const express = require('express');
const fs = require('node:fs/promises');
const os = require('node:os');
const formidable = require('formidable');
const library = require('../module/tools/mediaLibrary');
const storage = require('../module/tools/storageReport');
const { errorLogger } = require('../module/logger');

const router = express.Router();
let activeUploads = 0;

// Compare hosts only: behind a proxy the protocol seen by Express may differ from the browser's.
function sameOrigin(req) {
    try {
        return new URL(req.get('origin')).host === req.get('host');
    } catch (error) {
        return false;
    }
}

function guard(req, res, next) {
    if (!sameOrigin(req)) return res.status(403).json({ ok: false, error: 'invalid_origin' });
    next();
}

function jsonGuard(req, res, next) {
    if (!req.is('application/json')) return res.status(403).json({ ok: false, error: 'invalid_origin' });
    guard(req, res, next);
}

function fail(res, error) {
    if (error instanceof library.MediaError) return res.status(error.status).json({ ok: false, error: error.code, usage: error.details });
    errorLogger.error(`Media library failed: ${error.stack || error.message}`);
    res.status(500).json({ ok: false, error: 'media_failed' });
}

router.get('/', async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store').json({ ok: true, ...(await library.list()) });
    } catch (error) {
        fail(res, error);
    }
});

router.get('/storage', async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store').json({ ok: true, ...(await storage.report()) });
    } catch (error) {
        fail(res, error);
    }
});

router.get('/info', async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store').json({ ok: true, image: await library.info(req.query.path) });
    } catch (error) {
        fail(res, error);
    }
});

router.post('/upload', guard, (req, res) => {
    if (activeUploads >= 2) return res.status(503).json({ ok: false, error: 'busy' });
    activeUploads++;
    const form = formidable({
        uploadDir: os.tmpdir(), maxFileSize: library.maxBytes, maxFiles: 1, maxFields: 0,
        allowEmptyFiles: false, enabledPlugins: ['multipart']
    });
    form.parse(req, async (error, fields, files) => {
        const file = files && files.file;
        try {
            if (error) {
                const status = error.httpCode === 413 ? 413 : 400;
                return res.status(status).json({ ok: false, error: status === 413 ? 'too_large' : 'invalid' });
            }
            if (!file || Array.isArray(file) || Object.keys(files).length !== 1) {
                return res.status(400).json({ ok: false, error: 'invalid' });
            }
            const image = await library.add(await fs.readFile(file.filepath), { label: file.originalFilename });
            res.status(201).json({ ok: true, image });
        } catch (uploadError) {
            fail(res, uploadError);
        } finally {
            activeUploads--;
            for (const entry of Object.values(files || {}).flat()) {
                await fs.unlink(entry.filepath).catch(() => {});
            }
        }
    });
});

router.post('/remove', jsonGuard, async (req, res) => {
    try {
        await library.remove(req.body && req.body.path, req.body && req.body.force);
        res.json({ ok: true });
    } catch (error) {
        fail(res, error);
    }
});

router.post('/rename', jsonGuard, async (req, res) => {
    try {
        res.json({ ok: true, image: await library.rename(req.body && req.body.path, req.body && req.body.name) });
    } catch (error) {
        fail(res, error);
    }
});

router.post('/move', jsonGuard, async (req, res) => {
    try {
        res.json({ ok: true, image: await library.move(req.body && req.body.path, req.body && req.body.folder) });
    } catch (error) {
        fail(res, error);
    }
});

router.post('/duplicate', jsonGuard, async (req, res) => {
    try {
        res.status(201).json({ ok: true, image: await library.duplicate(req.body && req.body.path, req.body && req.body.folder) });
    } catch (error) {
        fail(res, error);
    }
});

router.post('/edit', jsonGuard, async (req, res) => {
    try {
        const { path, edits, mode } = req.body || {};
        res.json({ ok: true, image: await library.edit(path, edits, mode) });
    } catch (error) {
        fail(res, error);
    }
});

module.exports = router;
