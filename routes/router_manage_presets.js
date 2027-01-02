const express = require('express');
const db = require('../module/database/db');
const audioLibrary = require('../module/tools/audioLibrary');
const personalSettings = require('../module/tools/personalSettings');
const themeScenes = require('../module/tools/themeScenes');
const uiConfigStore = require('../module/tools/uiConfigStore');
const uiPresets = require('../module/tools/uiPresets');
const clientEvents = require('./router_client_events');

function createRouter(store = uiPresets) {
    const router = express.Router();
    const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(error => {
        console.error('Unable to handle design presets:', error);
        res.status(500).json({ error: 'Unable to handle presets' });
    });

    const answer = (res, extra) => res.set('Cache-Control', 'no-store').json({
        pages: uiPresets.pages.map(({ id, label, groups }) =>
            ({ id, label, groups: groups.map(item => ({ id: item.id, label: item.label, hint: item.hint })) })),
        presets: store.list().map(({ values, ...preset }) => ({ ...preset, groups: Object.keys(values) })),
        ...extra
    });

    async function live(ids) {
        return {
            config: uiConfigStore.getConfig(),
            sounds: uiPresets.usesSource(ids, 'sounds') ? (await audioLibrary.list()).events : undefined,
            personal: uiPresets.usesSource(ids, 'personal') ? (await db.dbPersonalSettings()).settings : undefined
        };
    }

    const find = (req, res) => {
        const preset = store.get(req.params.id);
        if (!preset) res.status(404).json({ error: 'Preset not found' });
        return preset;
    };

    router.get('/', wrap((req, res) => answer(res)));

    router.post('/', wrap(async (req, res) => {
        const { name, groups } = req.body || {};
        if (!uiPresets.validName(name) || !uiPresets.validGroups(groups)) {
            return res.status(400).json({ error: 'Invalid preset' });
        }
        const current = await live(groups);
        if (store.nameTaken(name)) return res.status(409).json({ error: 'Name already in use' });
        if (!store.create(name, uiPresets.capture(groups, current))) {
            return res.status(409).json({ error: 'Too many presets' });
        }
        answer(res);
    }));

    router.post('/:id/rename', wrap((req, res) => {
        const { name } = req.body || {};
        if (!uiPresets.validName(name)) return res.status(400).json({ error: 'Invalid name' });
        if (!find(req, res)) return;
        if (store.nameTaken(name, req.params.id)) return res.status(409).json({ error: 'Name already in use' });
        store.update(req.params.id, { name: name.trim() });
        answer(res);
    }));

    router.post('/:id/overwrite', wrap(async (req, res) => {
        const { groups } = req.body || {};
        if (!uiPresets.validGroups(groups)) return res.status(400).json({ error: 'Invalid groups' });
        const current = await live(groups);
        if (!find(req, res)) return;
        store.update(req.params.id, { values: uiPresets.capture(groups, current) });
        answer(res);
    }));

    router.post('/:id/delete', wrap((req, res) => {
        if (!find(req, res)) return;
        store.remove(req.params.id);
        answer(res);
    }));

    router.post('/:id/apply', wrap(async (req, res) => {
        const { groups } = req.body || {};
        if (!uiPresets.validGroups(groups)) return res.status(400).json({ error: 'Invalid groups' });
        const preset = find(req, res);
        if (!preset) return;
        const personal = uiPresets.usesSource(groups, 'personal')
            ? (await db.dbPersonalSettings()).settings : undefined;
        const result = uiPresets.apply(preset.values, groups, { config: uiConfigStore.getConfig(), personal });
        if (result.personal) {
            try { personalSettings.validate(result.personal); } catch (error) {
                return res.status(409).json({ error: 'Saved personal settings are no longer valid' });
            }
            await db.dbSavePersonalSettings(result.personal);
        }
        const skipped = [];
        if (result.sounds) {
            try {
                await audioLibrary.saveEvents(result.sounds);
                clientEvents.sendEvents('soundConfig');
            } catch (error) {
                // A saved clip may have been deleted since; everything else still applies.
                console.error('Unable to apply preset sounds:', error.message);
                skipped.push('sounds');
            }
        }
        const linkedSounds = result.config.themeScenes?.[result.config.theme]?.sounds;
        const sounds = linkedSounds ? (await audioLibrary.list()).events : undefined;
        uiConfigStore.setConfig(themeScenes.sync(result.config, sounds));
        clientEvents.sendEvents('uiConfig');
        answer(res, { skipped });
    }));

    return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
