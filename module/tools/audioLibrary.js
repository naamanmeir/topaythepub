const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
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
const maxAudioBytes = 10 * 1024 * 1024;
const revision = data => createHash('sha256').update(data).digest('hex');

function validStorageName(name) {
    return typeof name === 'string' && Buffer.byteLength(name) <= 200 &&
        name.endsWith('.wav') && !/[/\\\u0000-\u001f\u007f]/.test(name) &&
        name !== '.wav' && name !== '..wav';
}

function soundBasename(name) {
    let base = name.normalize('NFC').replace(/\.wav$/i, '')
        .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').replace(/^\.+|[. ]+$/g, '').trim();
    if (!base) base = 'sound';
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) base = `_${base}`;
    while (Buffer.byteLength(base) > 160) base = Array.from(base).slice(0, -1).join('');
    return base;
}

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
                (file.storageName !== undefined && (!validStorageName(file.storageName) || file.preset)) ||
                (presets.has(file.id) !== (file.preset === true))) ||
            new Set(index.files.map(file => file.id)).size !== index.files.length ||
            new Set(index.files.filter(file => !file.preset).map(file => file.storageName || `${file.id}.wav`)).size !==
                index.files.filter(file => !file.preset).length ||
            Object.keys(index.events).length !== Object.keys(defaults).length ||
            Object.keys(defaults).some(key => !validChoice(index.events[key], index.files)) ||
            (index.order !== undefined && !validOrder(index.order, index.files)) ||
            (index.maxDuration !== undefined && (!Number.isInteger(index.maxDuration) || index.maxDuration < 1 || index.maxDuration > 300))) {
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
        const files = new Map(index.files.map(({ storageName, ...file }, uploadedOrder) => [file.id, { ...file, uploadedOrder }]));
        return { files: activeOrder(index).map(id => files.get(id)), events: index.events, maxDuration: index.maxDuration ?? 60,
            legacyFiles: index.files.filter(file => !file.preset && !file.storageName).length };
    }

    async function reserveNamedFile(name, write) {
        const base = soundBasename(name);
        for (let number = 1; number <= 100000; number++) {
            const filename = `${base}${number === 1 ? '' : ` (${number})`}.wav`;
            try {
                await write(path.join(directory, filename));
                return filename;
            } catch (error) {
                if (error.code !== 'EEXIST') throw error;
            }
        }
        throw new Error('Unable to allocate audio filename');
    }

    async function cleanupFile(filename, error) {
        try {
            await fs.unlink(path.join(directory, filename));
        } catch (cleanupError) {
            throw new AggregateError([error, cleanupError], 'Audio file cleanup failed');
        }
    }

    async function writeNewFile(destination, data) {
        const handle = await fs.open(destination, 'wx', 0o600);
        try {
            await handle.writeFile(data);
            await handle.close();
        } catch (error) {
            try {
                await handle.close();
            } catch (closeError) {
                error = new AggregateError([error, closeError], 'Audio file close failed');
            }
            await cleanupFile(path.basename(destination), error);
            throw error;
        }
    }

    async function copyNewFile(source, destination) {
        await fs.copyFile(source, destination, constants.COPYFILE_EXCL);
        try {
            await fs.chmod(destination, 0o600);
        } catch (error) {
            await cleanupFile(path.basename(destination), error);
            throw error;
        }
    }

    async function add(encoded, name) {
        if (!validName(name)) throw new TypeError('Invalid audio name');
        return change(async () => {
            const index = await readIndex();
            const data = decodeWav(encoded, { maxDuration: index.maxDuration ?? 60, maxSize: maxAudioBytes });
            if (index.files.filter(file => !file.archived && !file.preset).length >= 200) throw new RangeError('Audio library is full');
            await ensureDirectory();
            let id;
            do { id = randomUUID(); } while (index.files.some(file => file.id === id));
            const storageName = await reserveNamedFile(name.trim(), destination =>
                writeNewFile(destination, data));
            const file = { id, name: name.trim(), storageName };
            try {
                index.files.push(file);
                if (index.order) index.order.push(file.id);
                await writeIndex(index);
            } catch (error) {
                await cleanupFile(storageName, error);
                throw error;
            }
            return { id: file.id, name: file.name };
        });
    }

    function setMaxDuration(maxDuration) {
        if (!Number.isInteger(maxDuration) || maxDuration < 1 || maxDuration > 300) throw new TypeError('Invalid audio duration');
        return change(async () => {
            const index = await readIndex();
            index.maxDuration = maxDuration;
            await writeIndex(index);
            return maxDuration;
        });
    }

    function replace(id, encoded, expectedRevision) {
        if (typeof id !== 'string' || !idPattern.test(id) || !/^[a-f0-9]{64}$/.test(expectedRevision || '')) {
            throw new TypeError('Invalid audio file or revision');
        }
        return change(async () => {
            const index = await readIndex();
            const file = index.files.find(entry => entry.id === id && !entry.archived);
            if (!file) return null;
            if (file.preset) throw new TypeError('Cannot replace a preset');
            const data = decodeWav(encoded, { maxDuration: index.maxDuration ?? 60, maxSize: maxAudioBytes });
            const filename = path.join(directory, file.storageName || `${id}.wav`);
            if (revision(await fs.readFile(filename)) !== expectedRevision) {
                const error = new Error('Audio clip changed');
                error.code = 'AUDIO_CHANGED';
                throw error;
            }
            const temporary = path.join(directory, `.${randomUUID()}.tmp`);
            await writeNewFile(temporary, data);
            try {
                await fs.rename(temporary, filename);
            } catch (error) {
                await cleanupFile(path.basename(temporary), error);
                throw error;
            }
            return { id: file.id, name: file.name };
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
            if (!file.preset) {
                await moveToNamedFile(index, file, name.trim());
                return { id: file.id, name: file.name };
            }
            file.name = name.trim();
            await writeIndex(index);
            return { id: file.id, name: file.name };
        });
    }

    async function moveToNamedFile(index, file, name) {
        const oldName = file.storageName || `${file.id}.wav`;
        if (file.storageName && (file.name === name || file.storageName === `${soundBasename(name)}.wav`)) {
            file.name = name;
            await writeIndex(index);
            return;
        }
        const storageName = await reserveNamedFile(name, destination =>
            copyNewFile(path.join(directory, oldName), destination));
        file.name = name;
        file.storageName = storageName;
        try {
            await writeIndex(index);
        } catch (error) {
            await cleanupFile(storageName, error);
            throw error;
        }
        await fs.unlink(path.join(directory, oldName));
    }

    function organize() {
        return change(async () => {
            const index = await readIndex();
            let organized = 0;
            for (const file of index.files) {
                if (file.preset || file.storageName) continue;
                await moveToNamedFile(index, file, file.name);
                organized++;
            }
            return { organized };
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
        return change(async () => {
            const index = await readIndex();
            const file = index.files.find(entry => entry.id === id && (includeArchived || !entry.archived));
            if (!file ||
                (configuredOnly && !Object.values(index.events).includes(`file:${id}`))) return null;
            if (file.preset) {
                if (!rendered.has(id)) rendered.set(id, presets.get(id).render());
                return Buffer.from(rendered.get(id));
            }
            return fs.readFile(path.join(directory, file.storageName || `${id}.wav`));
        });
    }

    // Every recorded or uploaded clip with its file name on disk, including removed ones.
    async function storedFiles() {
        await pending;
        const index = await readIndex();
        return index.files.filter(file => !file.preset).map(file => ({
            name: file.name, filename: file.storageName || `${file.id}.wav`, archived: file.archived === true
        }));
    }

    return { list, storedFiles, add, replace, setMaxDuration, saveEvents, rename, reorder, archive, organize,
        read: (id, configuredOnly) => readFile(id, configuredOnly),
        readSaved: id => readFile(id, false, true) };
}

module.exports = createAudioLibrary();
module.exports.createAudioLibrary = createAudioLibrary;
module.exports.defaults = defaults;
module.exports.revision = revision;
