const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStorageReport } = require('../module/tools/storageReport');

test('sorts files into categories and reports missing, unused and orphaned files', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'storage-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const write = async (rel, bytes) => {
        await fs.mkdir(path.join(root, path.dirname(rel)), { recursive: true });
        await fs.writeFile(path.join(root, rel), Buffer.alloc(bytes));
    };
    await write('public/img/photobot/a.png', 300);
    await write('public/img/items/beer.png', 100);
    await write('data/audio/kept.wav', 50);
    await write('data/audio/removed.wav', 40);
    await write('data/audio/stray.wav', 30);
    await write('log/shared-images/s.jpg', 20);
    await write('log/errors.log', 10);
    await write('config/theme.json.tmp', 5);
    await write('app.js', 7);
    await fs.symlink(path.join(root, 'public'), path.join(root, 'link'));

    const report = createStorageReport({ root, sources: {
        media: async () => ({ images: [
            { path: 'photobot/a.png', bytes: 300, usage: { posts: 0, code: 0 } },
            { path: 'items/beer.png', bytes: 100, usage: { products: 1 } }
        ] }),
        audio: async () => [
            { name: 'kept', filename: 'kept.wav', archived: false },
            { name: 'removed', filename: 'removed.wav', archived: true },
            { name: 'lost', filename: 'lost.wav', archived: false }
        ],
        database: async () => [{ name: 'orders', rows: 3, bytes: 1000 }],
        imageReferences: async () => ({ products: ['items/beer.png', 'items/gone.png'], posts: [] })
    } });
    const result = await report();
    const bytes = Object.fromEntries(result.categories.map(category => [category.id, category.bytes]));

    assert.deepEqual([bytes.painter, bytes.items, bytes.audio, bytes.shared, bytes.logs, bytes.settings, bytes.app],
        [300, 100, 120, 20, 10, 5, 7]);
    assert.equal(result.totalBytes, 1562);
    assert.equal(result.categories[0].id, 'database');
    assert.deepEqual(result.checks.unusedImages.examples, ['photobot/a.png']);
    assert.deepEqual(result.checks.missingProductImages.examples, ['items/gone.png']);
    assert.deepEqual(result.checks.missingAudio.examples, ['lost']);
    assert.deepEqual(result.checks.orphanAudio.examples, ['data/audio/stray.wav']);
    assert.equal(result.checks.removedAudio.bytes, 40);
    assert.equal(result.checks.temporaryFiles.count, 1);
    assert.deepEqual(result.failed, []);
});

test('still reports sizes when a source fails and leaves its checks out', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'storage-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await fs.writeFile(path.join(root, 'app.js'), 'x');
    t.mock.method(console, 'error', () => {});
    const down = async () => { throw new Error('down'); };

    const result = await createStorageReport({ root, sources: {
        media: down, audio: down, database: down, imageReferences: down
    } })();

    assert.equal(result.totalBytes, 1);
    assert.deepEqual(result.failed.sort(), ['audio', 'database', 'media', 'references']);
    assert.equal(result.checks.unusedImages, undefined);
    assert.equal(result.checks.missingAudio, undefined);
});
