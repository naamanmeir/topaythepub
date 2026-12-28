const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const sessionClass = require('../module/session/sessionClass');
const hub = require('../module/hardware/deviceHub');
const rgbStrips = require('../module/hardware/rgbStrips');
const rgbPresence = require('../module/hardware/rgbPresence');
const firmwareDir = path.join(__dirname, '../hardware/firmware');
const sourceDir = path.join(__dirname, '../hardware/esp32');
const sources = ['esp32.ino', 'wifiCredentials.h', 'publicCaBundle.h', 'config.example.h', 'platformio.ini'];
const layouts = {
    esp32dev: { family: 'ESP32', offsets: [0x1000, 0x8000, 0xe000, 0x10000], appLimit: 0x140000 },
    esp32s3: { family: 'ESP32-S3', offsets: [0, 0x8000, 0xe000, 0x10000], appLimit: 0x330000 }
};
const names = ['bootloader.bin', 'partitions.bin', 'boot_app0.bin', 'firmware.bin'];
const hash = data => createHash('sha256').update(data).digest('hex');

function readFirmwareManifest() {
    const manifest = JSON.parse(fs.readFileSync(path.join(firmwareDir, 'manifest.json'), 'utf8'));
    for (const source of sources) {
        if (hash(fs.readFileSync(path.join(sourceDir, source))) !== manifest.sources?.[source]) {
            throw new Error('Firmware sources changed since the images were built');
        }
    }
    for (const [board, layout] of Object.entries(layouts)) {
        const entry = manifest.boards?.[board];
        if (entry?.family !== layout.family || !Array.isArray(entry.parts) || entry.parts.length !== names.length) {
            throw new Error('Invalid firmware manifest');
        }
        entry.parts.forEach((part, index) => {
            if (part.name !== names[index] || part.offset !== layout.offsets[index]) throw new Error('Invalid firmware layout');
            const bytes = fs.readFileSync(path.join(firmwareDir, board, part.name));
            const end = [0x8000, 0x9000, 0x10000, 0x10000 + layout.appLimit - 0x1000][index];
            if (!bytes.length || part.size !== bytes.length || hash(bytes) !== part.sha256 ||
                part.offset + Math.ceil(bytes.length / 4096) * 4096 > end) {
                throw new Error('Invalid firmware image');
            }
        });
    }
    return manifest;
}

function installerGuard(req, res, next) {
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
}

function createRouter(hardwareHub = hub, strips = rgbStrips, lighting = rgbPresence) {
    const router = express.Router();
    router.use('/installer', installerGuard);
    router.get('/installer/library.js', (req, res) => {
        const library = path.join(path.dirname(path.dirname(require.resolve('esptool-js'))), 'bundle.js');
        res.type('application/javascript').sendFile(library);
    });
    router.get('/installer/manifest', (req, res) => {
        try {
            res.json(readFirmwareManifest().boards);
        } catch (error) {
            console.error('Hardware installer firmware unavailable:', error.message);
            res.status(503).json({ error: 'Firmware unavailable; rebuild hardware images' });
        }
    });
    router.get('/installer/image/:board/:name', (req, res) => {
        if (!Object.hasOwn(layouts, req.params.board) || !names.includes(req.params.name)) return res.sendStatus(404);
        res.type('application/octet-stream').sendFile(path.join(firmwareDir, req.params.board, req.params.name));
    });
    for (const outcome of ['start', 'success', 'failure']) {
        router.post(`/installer-${outcome}`, installerGuard, (req, res) => res.sendStatus(204));
    }

    router.get('/devices', (req, res) => {
        res.set('Cache-Control', 'no-store').json(hardwareHub.list());
    });
    router.get('/rgb-strips', installerGuard, (req, res) => res.json({ strips: strips.list(),
        devices: hardwareHub.list().devices, lighting: lighting.status() }));
    for (const action of ['save', 'delete']) {
        router.post(`/rgb-strips-${action}`, installerGuard, async (req, res) => {
            try {
                const { result, error } = await lighting.configure({ action, id: req.body?.id, strip: req.body?.strip });
                req.auditOutcome = 'succeeded';
                return res.json({ ok: true, ...(result ? { strip: result } : {}), lightingError: error });
            } catch (error) {
                req.auditOutcome = 'failed';
                const codes = { 'invalid-strip': 400, 'missing-device': 404, 'missing-strip': 404,
                    'strip-conflict': 409, 'device-offline': 409, 'device-unsupported': 409, disabled: 503 };
                if (codes[error.message]) return res.status(codes[error.message]).json({ error: error.message });
                console.error('Unable to update RGB configuration');
                return res.status(500).json({ error: 'Unable to update RGB configuration' });
            }
        });
    }

    router.get('/activity/:reference/:before?', installerGuard, async (req, res) => {
        try {
            const reference = Number(req.params.reference);
            const before = req.params.before === undefined ? undefined : Number(req.params.before);
            res.json(await hardwareHub.activity(reference, before));
        } catch (error) {
            if (error.code === 'invalid') return res.status(400).json({ error: 'invalid' });
            if (error.code === 'missing') return res.status(404).json({ error: 'missing' });
            console.error('Unable to read hardware activity');
            return res.status(500).json({ error: 'Unable to read hardware activity' });
        }
    });

    router.post('/account-reveal', installerGuard, (req, res) => {
        try {
            const password = hardwareHub.revealPassword(req.body?.username);
            req.auditOutcome = 'succeeded';
            res.json({ password });
        } catch (error) {
            req.auditOutcome = 'failed';
            if (error.code === 'missing') return res.status(404).json({ error: 'missing' });
            if (error.code === 'unavailable') return res.status(409).json({ error: 'unavailable' });
            console.error('Unable to reveal hardware password');
            return res.status(500).json({ error: 'Unable to reveal hardware password' });
        }
    });

    for (const [action, method] of [
        ['account-create', 'createAccount'],
        ['account-password', 'changePassword'],
        ['account-update', 'updateAccount'],
        ['account-delete', 'deleteAccount']
    ]) {
        router.post(`/${action}`, installerGuard, async (req, res) => {
            try {
                if (method === 'updateAccount') {
                    await hardwareHub.updateAccount(req.body?.username, req.body?.newUsername, req.body?.password);
                } else {
                    await hardwareHub[method](req.body?.username, req.body?.password);
                }
                req.auditOutcome = 'succeeded';
                res.sendStatus(204);
            } catch (error) {
                const statuses = { invalid: 400, exists: 409, missing: 404, limit: 409, disabled: 503,
                    'key-unavailable': 503 };
                const status = statuses[error.code];
                req.auditOutcome = 'failed';
                if (status) return res.status(status).json({ error: error.code });
                console.error('Unable to update hardware account');
                return res.status(500).json({ error: 'Unable to update hardware account' });
            }
        });
    }

    return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
