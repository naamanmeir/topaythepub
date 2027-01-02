const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { decodeWav } = require('../module/tools/audioClips');
const { createAudioLibrary, defaults } = require('../module/tools/audioLibrary');

test('nodemon ignores audio storage without ignoring server routes', () => {
    const match = require('nodemon/lib/monitor/match');
    const rules = match.rulesToMonitor(['*.*'], require('../package.json').nodemonConfig.ignore, { dirs: [] });
    const watched = file => match([file], [...rules], 'js,mjs,cjs,json').result.length > 0;
    assert.equal(watched('data/audio/library.json'), false);
    assert.equal(watched('data/audio/nested/library.json'), false);
    assert.equal(watched('routes/router_manage_audio.js'), true);
});

function wav() {
    const data = Buffer.alloc(8044);
    data.write('RIFF', 0);
    data.writeUInt32LE(data.length - 8, 4);
    data.write('WAVEfmt ', 8);
    data.writeUInt32LE(16, 16);
    data.writeUInt16LE(1, 20);
    data.writeUInt16LE(1, 22);
    data.writeUInt32LE(8000, 24);
    data.writeUInt32LE(8000, 28);
    data.writeUInt16LE(1, 32);
    data.writeUInt16LE(8, 34);
    data.write('data', 36);
    data.writeUInt32LE(8000, 40);
    return data;
}

test('library serializes concurrent uploads, persists settings and only exposes configured sounds', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-library-'));
    try {
        const library = createAudioLibrary(directory);
        const presetCount = (await library.list()).files.length;
        const data = wav();
        const [first, second] = await Promise.all([
            library.add(data.toString('base64'), ' First '),
            library.add(data.toString('base64'), 'Second')
        ]);
        assert.notEqual(first.id, second.id);
        assert.equal(first.name, 'First');
        await library.saveEvents({ ...defaults, order: `file:${first.id}`, postSent: 'off' });
        const reopened = createAudioLibrary(directory);
        assert.equal((await reopened.list()).files.length, presetCount + 2);
        assert.deepEqual(await reopened.read(first.id, true), data);
        assert.equal(await reopened.read(second.id, true), null);
        assert.deepEqual(await reopened.read(second.id), data);
        assert.equal(await reopened.read('../library.json'), null);
        assert.equal(await fs.readFile(path.join(directory, '.gitignore'), 'utf8'), '*\n');
        await assert.rejects(reopened.add('invalid', 'bad'), TypeError);
        await assert.rejects(reopened.saveEvents({ ...defaults, order: `file:${second.id}bad` }), TypeError);
        assert.equal((await reopened.list()).events.order, `file:${first.id}`);
        await fs.writeFile(path.join(directory, 'library.json'), '{');
        await assert.rejects(reopened.list(), SyntaxError);
    } finally {
        for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
        await fs.rmdir(directory);
    }
});

test('duration limits and replacement preserve IDs, reject stale edits and leave presets unchanged', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-replace-'));
    try {
        const library = createAudioLibrary(directory);
        const { revision } = require('../module/tools/audioLibrary');
        const data = wav();
        const longer = Buffer.alloc(44 + 61 * 8000);
        data.copy(longer, 0, 0, 44);
        longer.writeUInt32LE(longer.length - 8, 4);
        longer.writeUInt32LE(longer.length - 44, 40);
        assert.equal((await library.list()).maxDuration, 60);
        await assert.rejects(library.add(longer, 'Long'), /60 seconds/);
        await library.setMaxDuration(300);
        const file = await library.add(longer, 'Long');
        const maximum = Buffer.alloc(44 + 300 * 8000);
        data.copy(maximum, 0, 0, 44);
        maximum.writeUInt32LE(maximum.length - 8, 4);
        maximum.writeUInt32LE(maximum.length - 44, 40);
        const atLimit = await library.add(maximum, 'Maximum');
        assert.deepEqual(await library.read(atLimit.id), maximum);
        const tooLong = Buffer.alloc(44 + 301 * 8000);
        data.copy(tooLong, 0, 0, 44);
        tooLong.writeUInt32LE(tooLong.length - 8, 4);
        tooLong.writeUInt32LE(tooLong.length - 44, 40);
        await assert.rejects(library.add(tooLong, 'Too long'), /300 seconds/);
        const changed = Buffer.from(longer);
        changed[44] = 123;
        await assert.rejects(library.replace(file.id, changed, '0'.repeat(64)), { code: 'AUDIO_CHANGED' });
        assert.deepEqual(await library.read(file.id), longer);
        await library.saveEvents({ ...defaults, order: `file:${file.id}` });
        assert.deepEqual(await library.replace(file.id, changed, revision(longer)), { id: file.id, name: 'Long' });
        assert.deepEqual(await library.readSaved(file.id), changed);
        assert.equal((await library.list()).events.order, `file:${file.id}`);
        const preset = (await library.list()).files.find(entry => entry.preset);
        await assert.rejects(library.replace(preset.id, data, revision(await library.read(preset.id))), /preset/);
        await library.setMaxDuration(1);
        assert.deepEqual(await library.read(file.id), changed);
        await assert.rejects(library.replace(file.id, changed, revision(changed)), /1 seconds/);
        assert.equal((await createAudioLibrary(directory).list()).maxDuration, 1);
        assert.throws(() => library.setMaxDuration(301), TypeError);
    } finally {
        for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
        await fs.rmdir(directory);
    }
});

test('renaming, manual ordering and archiving preserve existing saved audio', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-edit-'));
    try {
        const library = createAudioLibrary(directory);
        const presets = (await library.list()).files.map(file => file.id);
        const encoded = wav().toString('base64');
        const [first, second, third] = await Promise.all([
            library.add(encoded, 'First'), library.add(encoded, 'Second'), library.add(encoded, 'Third')
        ]);
        await library.rename(second.id, ' Renamed ');
        assert.equal((await library.list()).files.find(file => file.id === second.id).name, 'Renamed');
        assert.throws(() => library.rename(first.id, ''), TypeError);
        const original = [...presets, first.id, second.id, third.id];
        const order = [third.id, ...presets, first.id, second.id];
        await library.reorder(order, original);
        await assert.rejects(library.reorder(original, original), { code: 'AUDIO_ORDER_CHANGED' });
        const reopened = createAudioLibrary(directory);
        const sorted = (await reopened.list()).files;
        assert.deepEqual(sorted.map(file => file.id), order);
        assert.deepEqual(sorted.map(file => file.uploadedOrder),
            [presets.length + 2, ...presets.map((_, i) => i), presets.length, presets.length + 1]);
        await library.saveEvents({ ...defaults, order: `file:${third.id}`, postSent: `file:${third.id}` });
        assert.deepEqual(await library.archive(third.id), { eventsChanged: true });
        assert.equal(await library.read(third.id), null);
        assert.equal(await library.read(third.id, true), null);
        assert.deepEqual(await library.readSaved(third.id), wav());
        assert.equal(await library.rename(third.id, 'Again'), null);
        assert.equal(await library.archive(third.id), null);
        const remaining = await library.list();
        assert.deepEqual(remaining.files.map(file => file.id), [...presets, first.id, second.id]);
        assert.equal(remaining.events.order, defaults.order);
        assert.equal(remaining.events.postSent, defaults.postSent);
        await assert.rejects(library.saveEvents({ ...defaults, order: `file:${third.id}` }), TypeError);
        const next = await library.add(encoded, 'Later');
        assert.deepEqual((await library.list()).files.map(file => file.id), [...presets, first.id, second.id, next.id]);
    } finally {
        for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
        await fs.rmdir(directory);
    }
});

test('built-in sounds are valid, audible, distinct and longer than short cues', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-presets-'));
    try {
        const library = createAudioLibrary(directory);
        const files = (await library.list()).files;
        assert.ok(files.length >= 8);
        assert.ok(files.some(file => file.name.includes('קופה')));
        assert.ok(files.filter(file => file.name.includes('קול סינתטי')).length >= 2);
        const sounds = [];
        for (const file of files) {
            const audio = await library.read(file.id);
            assert.deepEqual(decodeWav(audio.toString('base64')), audio);
            const seconds = audio.readUInt32LE(40) / audio.readUInt32LE(28);
            assert.ok(seconds >= 1.5 && seconds <= 10);
            let sum = 0;
            let peak = 0;
            for (let offset = 44; offset < audio.length; offset += 2) {
                const sample = audio.readInt16LE(offset) / 32768;
                sum += sample * sample;
                peak = Math.max(peak, Math.abs(sample));
            }
            assert.ok(Math.sqrt(sum / ((audio.length - 44) / 2)) > 0.015, file.name);
            assert.ok(peak < 1, file.name);
            assert.ok(sounds.every(other => !audio.equals(other)), file.name);
            sounds.push(audio);
        }
        assert.deepEqual(await fs.readdir(directory), []);
    } finally {
        await fs.rmdir(directory);
    }
});

test('built-in sounds preserve existing libraries and remain archived after reopening', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-existing-'));
    try {
        const id = '12345678-1234-4234-8234-123456789abc';
        const original = { files: [{ id, name: 'Existing' }], events: { ...defaults, order: `file:${id}` }, order: [id] };
        const indexPath = path.join(directory, 'library.json');
        const indexContent = JSON.stringify(original);
        await fs.writeFile(indexPath, indexContent);
        await fs.writeFile(path.join(directory, `${id}.wav`), wav());
        const library = createAudioLibrary(directory);
        const initial = await library.list();
        assert.equal(initial.files[0].id, id);
        assert.equal(initial.events.order, `file:${id}`);
        assert.equal(await fs.readFile(indexPath, 'utf8'), indexContent);
        assert.deepEqual(await library.read(id), wav());
        const preset = initial.files[1];
        const savedSound = await library.read(preset.id);
        const independentCopy = await library.read(preset.id);
        independentCopy.fill(0);
        assert.deepEqual(await library.read(preset.id), savedSound);
        await library.rename(preset.id, 'Renamed preset');
        const other = initial.files[2];
        await library.archive(other.id);
        const reordered = [preset.id, ...initial.files.filter(file => file.id !== preset.id && file.id !== other.id).map(file => file.id)];
        await library.reorder(reordered, (await library.list()).files.map(file => file.id));
        const reopened = createAudioLibrary(directory);
        const listed = await reopened.list();
        assert.deepEqual(listed.files.map(file => file.id), reordered);
        assert.equal(listed.files[0].name, 'Renamed preset');
        assert.equal(listed.events.order, `file:${id}`);
        assert.equal(await reopened.read(other.id), null);
        assert.ok(await reopened.readSaved(other.id));
        assert.deepEqual(await reopened.readSaved(preset.id), savedSound);
        await reopened.saveEvents({ ...listed.events, order: `file:${preset.id}` });
        assert.deepEqual(await reopened.read(preset.id, true), savedSound);
        assert.deepEqual(await reopened.archive(preset.id), { eventsChanged: true });
        assert.equal((await createAudioLibrary(directory).list()).events.order, defaults.order);
        assert.deepEqual(await createAudioLibrary(directory).readSaved(preset.id), savedSound);
    } finally {
        for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
        await fs.rmdir(directory);
    }
});

test('presets do not reduce the existing upload limit', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-capacity-'));
    try {
        const files = Array.from({ length: 199 }, (_, i) => ({
            id: `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`,
            name: 'Existing'
        }));
        await fs.writeFile(path.join(directory, 'library.json'), JSON.stringify({ files, events: defaults }));
        const library = createAudioLibrary(directory);
        assert.ok((await library.list()).files.length > 200);
        await library.add(wav().toString('base64'), 'Final upload');
        await assert.rejects(library.add(wav().toString('base64'), 'Over limit'), RangeError);
    } finally {
        for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
        await fs.rmdir(directory);
    }
});

test('named uploads and renames avoid collisions and preserve stable IDs and saved audio', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-names-'));
    try {
        const library = createAudioLibrary(directory);
        const encoded = wav().toString('base64');
        await fs.writeFile(path.join(directory, 'קופה.wav'), 'existing');
        const [first, second] = await Promise.all([
            library.add(encoded, 'קופה'), library.add(encoded, 'קופה.wav')
        ]);
        assert.equal(await fs.readFile(path.join(directory, 'קופה.wav'), 'utf8'), 'existing');
        assert.deepEqual(await fs.readFile(path.join(directory, 'קופה (2).wav')), wav());
        assert.deepEqual(await fs.readFile(path.join(directory, 'קופה (3).wav')), wav());
        await library.saveEvents({ ...defaults, order: `file:${first.id}` });
        await library.rename(first.id, '../new/name');
        assert.deepEqual(await fs.readFile(path.join(directory, '_new_name.wav')), wav());
        const [readWhileRenaming] = await Promise.all([
            library.read(first.id), library.rename(first.id, 'Moved'), library.read(first.id)
        ]);
        assert.deepEqual(readWhileRenaming, wav());
        await library.rename(first.id, '../new/name');
        assert.equal((await library.list()).events.order, `file:${first.id}`);
        assert.deepEqual(await library.read(first.id, true), wav());
        await library.archive(first.id);
        assert.deepEqual(await createAudioLibrary(directory).readSaved(first.id), wav());
        assert.deepEqual(await library.read(second.id), wav());
        const afterArchive = await library.add(encoded, '../new/name');
        assert.deepEqual(await fs.readFile(path.join(directory, '_new_name (2).wav')), wav());
        assert.deepEqual(await library.read(afterArchive.id), wav());
    } finally {
        for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
        await fs.rmdir(directory);
    }
});

test('stored paths in the index cannot escape the sound folder', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-paths-'));
    try {
        const id = '12345678-1234-4234-8234-123456789abc';
        for (const storageName of ['../outside.wav', '/outside.wav', 'a\\b.wav']) {
            await fs.writeFile(path.join(directory, 'library.json'), JSON.stringify({
                files: [{ id, name: 'Test', storageName }], events: defaults
            }));
            await assert.rejects(createAudioLibrary(directory).read(id), /Invalid audio library index/);
        }
    } finally {
        await fs.unlink(path.join(directory, 'library.json'));
        await fs.rmdir(directory);
    }
});

test('organizing legacy files includes archived sounds, preserves IDs and is retryable', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-audio-organize-'));
    try {
        const active = '12345678-1234-4234-8234-123456789abc';
        const archived = '22345678-1234-4234-8234-123456789abc';
        const index = { files: [{ id: active, name: 'Bell' }, { id: archived, name: 'Bell', archived: true }],
            events: { ...defaults, order: `file:${active}` }, order: [active] };
        await fs.writeFile(path.join(directory, 'library.json'), JSON.stringify(index));
        await fs.writeFile(path.join(directory, `${active}.wav`), wav());
        await fs.chmod(path.join(directory, `${active}.wav`), 0o644);
        const library = createAudioLibrary(directory);
        assert.equal((await library.list()).legacyFiles, 2);
        await assert.rejects(library.organize(), { code: 'ENOENT' });
        assert.equal((await library.list()).legacyFiles, 1);
        assert.deepEqual(await library.read(active, true), wav());
        await fs.writeFile(path.join(directory, `${archived}.wav`), wav());
        assert.deepEqual(await library.organize(), { organized: 1 });
        assert.deepEqual(await library.organize(), { organized: 0 });
        assert.deepEqual(await fs.readFile(path.join(directory, 'Bell.wav')), wav());
        assert.equal((await fs.stat(path.join(directory, 'Bell.wav'))).mode & 0o777, 0o600);
        assert.deepEqual(await fs.readFile(path.join(directory, 'Bell (2).wav')), wav());
        const reopened = createAudioLibrary(directory);
        assert.equal((await reopened.list()).legacyFiles, 0);
        assert.deepEqual(await reopened.read(active, true), wav());
        assert.deepEqual(await reopened.readSaved(archived), wav());
        assert.equal(await reopened.read(archived), null);
    } finally {
        for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
        await fs.rmdir(directory);
    }
});
