const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { decodeWav } = require('./audioClips');
const defaultAudio = require('./defaultAudio');

const defaults = Object.freeze({
    interaction: 'tone:interaction',
    order: 'tone:order',
    postSent: 'tone:message',
    postReceived: 'tone:message',
    messageReceived: 'tone:message'
});
const tones = new Set(['tone:interaction', 'tone:order', 'tone:message', 'off']);
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createAudioLibrary(directory = path.join(__dirname, '../../data/audio')) {
    const indexPath = path.join(directory, 'library.json');
    const presets = new Map(defaultAudio.map(preset => [preset.id, preset]));
    const rendered = new Map();
    let pending = Promise.resolve();

    async function readIndex() {
        let index;
        try {
            index = JSON.parse(await fs.readFile(indexPath, 'utf8'));
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            index = { files: [], events: { ...defaults } };
        }
        if (!index || !Array.isArray(index.files) || !index.events ||
            index.files.some(file => !file || !idPattern.test(file.id) || typeof file.name !== 'string' || file.name.length > 80 ||
                (file.archived !== undefined && typeof file.archived !== 'boolean') ||
                (file.preset !== undefined && file.preset !== true) ||
                (presets.has(file.id) !== (file.preset === true))) ||
            new Set(index.files.map(file => file.id)).size !== index.files.length ||
            Object.keys(index.events).length !== Object.keys(defaults).length ||
            Object.keys(defaults).some(key => !validChoice(index.events[key], index.files)) ||
            (index.order !== undefined && !validOrder(index.order, index.files))) {
            throw new Error('Invalid audio library index');
        }
        const existing = new Set(index.files.map(file => file.id));
        for (const preset of defaultAudio) {
            if (!existing.has(preset.id)) {
                index.files.push({ id: preset.id, name: preset.name, preset: true });
                if (index.order) index.order.push(preset.id);
            }
        }
        return index;
    }

    function validOrder(order, files) {
        const active = files.filter(file => !file.archived);
        return Array.isArray(order) && order.length === active.length &&
            new Set(order).size === order.length && order.every(id => active.some(file => file.id === id));
    }

    function activeOrder(index) {
        return index.order || index.files.filter(file => !file.archived).map(file => file.id);
    }

    function validChoice(choice, files) {
        return typeof choice === 'string' && (tones.has(choice) ||
            (choice.startsWith('file:') && files.some(file => !file.archived && file.id === choice.slice(5))));
    }

    function validName(name) {
        return typeof name === 'string' && name.trim() && name.trim().length <= 80 &&
            !/[\u0000-\u001f\u007f]/.test(name);
    }

    async function ensureDirectory() {
        await fs.mkdir(directory, { recursive: true });
        try {
            await fs.writeFile(path.join(directory, '.gitignore'), '*\n', { flag: 'wx', mode: 0o600 });
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
        }
    }

    async function writeIndex(index) {
        await ensureDirectory();
        const temporary = path.join(directory, `.${randomUUID()}.tmp`);
        try {
            await fs.writeFile(temporary, JSON.stringify(index, null, 2), { flag: 'wx', mode: 0o600 });
            await fs.rename(temporary, indexPath);
        } catch (error) {
            try {
                await fs.unlink(temporary);
            } catch (cleanupError) {
                if (cleanupError.code !== 'ENOENT') throw new AggregateError([error, cleanupError], 'Audio index cleanup failed');
            }
            throw error;
        }
    }

    function change(work) {
        const operation = pending.then(work);
        pending = operation.catch(() => {});
        return operation;
    }

    async function list() {
        await pending;
        const index = await readIndex();
        const files = new Map(index.files.map((file, uploadedOrder) => [file.id, { ...file, uploadedOrder }]));
        return { files: activeOrder(index).map(id => files.get(id)), events: index.events };
    }

    async function add(encoded, name) {
        const data = decodeWav(encoded);
        if (!validName(name)) throw new TypeError('Invalid audio name');
        return change(async () => {
            const index = await readIndex();
            if (index.files.filter(file => !file.archived && !file.preset).length >= 200) throw new RangeError('Audio library is full');
            await ensureDirectory();
            let id;
            do { id = randomUUID(); } while (index.files.some(file => file.id === id));
            const file = { id, name: name.trim() };
            const destination = path.join(directory, `${file.id}.wav`);
            await fs.writeFile(destination, data, { flag: 'wx', mode: 0o600 });
            try {
                index.files.push(file);
                if (index.order) index.order.push(file.id);
                await writeIndex(index);
            } catch (error) {
                try {
                    await fs.unlink(destination);
                } catch (cleanupError) {
                    throw new AggregateError([error, cleanupError], 'Audio upload cleanup failed');
                }
                throw error;
            }
            return file;
        });
    }

    function saveEvents(events) {
        return change(async () => {
            const index = await readIndex();
            if (!events || typeof events !== 'object' || Array.isArray(events) ||
                Object.keys(events).length !== Object.keys(defaults).length ||
                Object.keys(defaults).some(key => !validChoice(events[key], index.files))) {
                throw new TypeError('Invalid audio settings');
            }
            index.events = { ...events };
            await writeIndex(index);
            return index.events;
        });
    }

    function rename(id, name) {
        if (typeof id !== 'string' || !idPattern.test(id) || !validName(name)) throw new TypeError('Invalid audio file or name');
        return change(async () => {
            const index = await readIndex();
            const file = index.files.find(entry => entry.id === id && !entry.archived);
            if (!file) return null;
            file.name = name.trim();
            await writeIndex(index);
            return { id: file.id, name: file.name };
        });
    }

    function reorder(ids, expected) {
        return change(async () => {
            const index = await readIndex();
            const current = activeOrder(index);
            if (!validOrder(ids, index.files) || !Array.isArray(expected) ||
                expected.length !== current.length || expected.some((id, i) => id !== current[i])) {
                const error = new Error('Audio library order changed');
                error.code = 'AUDIO_ORDER_CHANGED';
                throw error;
            }
            index.order = [...ids];
            await writeIndex(index);
        });
    }

    function archive(id) {
        if (typeof id !== 'string' || !idPattern.test(id)) throw new TypeError('Invalid audio file');
        return change(async () => {
            const index = await readIndex();
            const file = index.files.find(entry => entry.id === id && !entry.archived);
            if (!file) return null;
            file.archived = true;
            if (index.order) index.order = index.order.filter(entry => entry !== id);
            let eventsChanged = false;
            for (const key of Object.keys(defaults)) {
                if (index.events[key] === `file:${id}`) {
                    index.events[key] = defaults[key];
                    eventsChanged = true;
                }
            }
            await writeIndex(index);
            return { eventsChanged };
        });
    }

    async function readFile(id, configuredOnly = false, includeArchived = false) {
        if (typeof id !== 'string' || !idPattern.test(id)) return null;
        await pending;
        const index = await readIndex();
        const file = index.files.find(entry => entry.id === id && (includeArchived || !entry.archived));
        if (!file ||
            (configuredOnly && !Object.values(index.events).includes(`file:${id}`))) return null;
        if (file.preset) {
            if (!rendered.has(id)) rendered.set(id, presets.get(id).render());
            return Buffer.from(rendered.get(id));
        }
        return fs.readFile(path.join(directory, `${id}.wav`));
    }

    return { list, add, saveEvents, rename, reorder, archive,
        read: (id, configuredOnly) => readFile(id, configuredOnly),
        readSaved: id => readFile(id, false, true) };
}

module.exports = createAudioLibrary();
module.exports.createAudioLibrary = createAudioLibrary;
module.exports.defaults = defaults;
