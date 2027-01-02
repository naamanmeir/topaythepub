const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, createHash } = require('node:crypto');
const { once } = require('node:events');
const express = require('express');
const { createAuditLog } = require('../module/tools/auditLog');

test('installer images were built from the current public firmware sources', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../hardware/firmware/manifest.json')));
    for (const [file, hash] of Object.entries(manifest.sources)) {
        const source = fs.readFileSync(path.join(__dirname, '../hardware/esp32', file));
        assert.equal(createHash('sha256').update(source).digest('hex'), hash, `${file} requires a firmware rebuild`);
    }
});

test('installer assets and flash events require a manager and are audited', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardware-installer-audit-'));
    const audit = createAuditLog(path.join(dir, 'audit.jsonl'));
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.session = { userid: 'manager', userclass: Number(req.get('x-class')) };
        next();
    });
    app.use(audit.middleware);
    app.use('/manage/hardware', require('../routes/router_manage_hardware'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const headers = { 'x-class': '50' };
    try {
        const denied = await fetch(`${base}/manage/hardware/installer/manifest`, { headers: { 'x-class': '75' } });
        assert.equal(denied.status, 403);
        assert.equal((await fetch(`${base}/manage/hardware/installer/library.js`, { headers: { 'x-class': '75' } })).status, 403);
        assert.equal((await fetch(`${base}/manage/hardware/installer/image/esp32dev/firmware.bin`, { headers: { 'x-class': '75' } })).status, 403);
        const response = await fetch(`${base}/manage/hardware/installer/manifest`, { headers });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const manifest = await response.json();
        assert.deepEqual(manifest.esp32dev.parts.map(part => part.offset), [4096, 32768, 57344, 65536]);
        assert.deepEqual(manifest.esp32s3.parts.map(part => part.offset), [0, 32768, 57344, 65536]);
        const library = await fetch(`${base}/manage/hardware/installer/library.js`, { headers });
        assert.equal(library.status, 200);
        const image = await fetch(`${base}/manage/hardware/installer/image/esp32dev/firmware.bin`, { headers });
        assert.equal(image.status, 200);
        assert.equal((await image.arrayBuffer()).byteLength, manifest.esp32dev.parts[3].size);
        assert.equal((await fetch(`${base}/manage/hardware/installer/image/esp32dev/config.h`, { headers })).status, 404);
        const deniedPost = await fetch(`${base}/manage/hardware/installer-start`, {
            method: 'POST', headers: { ...headers, origin: 'https://other.example', 'content-type': 'application/json' },
            body: JSON.stringify({ token: 'private' })
        });
        assert.equal(deniedPost.status, 403);
        for (const outcome of ['start', 'success', 'failure']) {
            const post = await fetch(`${base}/manage/hardware/installer-${outcome}`, {
                method: 'POST', headers: { ...headers, origin: base, 'content-type': 'application/json' }, body: '{}'
            });
            assert.equal(post.status, 204);
        }
        const { entries } = await audit.list();
        assert.deepEqual(entries.map(entry => entry.action), [
            '/manage/hardware/installer-failure', '/manage/hardware/installer-success',
            '/manage/hardware/installer-start', '/manage/hardware/installer-start'
        ]);
        assert.doesNotMatch(JSON.stringify(entries), /private|token/);
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('browser installer verifies images and chip before writing only specified regions', async () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../hardware/firmware/manifest.json'))).boards;
    const elements = {
        hardwareFlash: { addEventListener(event, callback) { this.click = callback; } },
        hardwareFlashBoard: { value: 'esp32dev' },
        hardwareFlashStatus: { textContent: '' },
        hardwareFlashProgress: { value: 0, hidden: true },
        hardwareFlashResult: {
            textContent: '', focused: false, scrolled: false,
            focus() { this.focused = true; },
            scrollIntoView() { this.scrolled = true; }
        },
        hardwareInstallerSection: { open: true },
        hardwareUnitsSection: { open: false },
        hardwareSearch: { value: 'another-unit' },
        hardwareFlashSsid: { value: "Cafe' &" },
        hardwareFlashPassword: { value: 'password-test' },
        hardwareFlashHost: { value: '' },
        hardwareFlashPort: { value: '' },
        hardwareFlashId: { value: 'unit1' },
        hardwareFlashToken: { value: 'a'.repeat(64) }
    };
    let chip = 'ESP32';
    let writeOptions;
    let disconnected = false;
    let corrupt = false;
    let resetFails = false;
    let cleanupFails = false;
    let refreshes = 0;
    const reports = [];
    class Transport {
        async disconnect() {
            disconnected = true;
            if (cleanupFails) throw new Error('Port release failed');
        }
    }
    class ESPLoader {
        constructor() { this.chip = { CHIP_NAME: chip }; }
        async main() {}
        async detectFlashSize() { return chip === 'ESP32' ? '4MB' : '8MB'; }
        flashSizeBytes(size) { return Number.parseInt(size, 10) * 1024 * 1024; }
        async writeFlash(options) { writeOptions = options; }
        async after() {
            if (resetFails) throw new Error('Reset failed');
        }
    }
    const context = {
        ESPLoader, Transport, crypto: webcrypto, Uint8Array, Object, TextEncoder,
        document: { getElementById: id => elements[id] },
        window: { isSecureContext: true, uiConfirm: () => true,
            location: { protocol: 'https:', hostname: 'pub.example', port: '8443' },
            async loadHardwareDevices(silent, afterCurrent) {
                assert.equal(silent, false);
                assert.equal(afterCurrent, true);
                assert.ok(disconnected);
                assert.equal(reports.at(-1), '/manage/hardware/installer-success');
                assert.equal(elements.hardwareFlash.disabled, false);
                refreshes++;
            } },
        navigator: { serial: { requestPort: async () => ({}) } },
        console: { error() {} },
        fetch: async (url, options) => {
            if (options?.method === 'POST') {
                assert.equal(options.body, '{}');
                reports.push(url);
                if (cleanupFails && url.endsWith('installer-success')) return { ok: false };
                return { ok: true };
            }
            if (url.endsWith('/manifest')) return { ok: true, json: async () => manifest };
            const [board, name] = url.split('/').slice(-2);
            const data = fs.readFileSync(path.join(__dirname, '../hardware/firmware', board, name));
            if (corrupt && name === 'firmware.bin') data[0] ^= 1;
            return { ok: true, arrayBuffer: async () => data };
        }
    };
    const source = fs.readFileSync(path.join(__dirname, '../public/js/manage-hardware-flash.js'), 'utf8');
    vm.runInNewContext(source.replace(/^import .*\n/, ''), context);
    await elements.hardwareFlash.click();
    assert.equal(writeOptions.eraseAll, false);
    assert.equal(writeOptions.flashMode, 'keep');
    assert.equal(writeOptions.flashFreq, 'keep');
    assert.equal(writeOptions.flashSize, 'keep');
    assert.deepEqual(Array.from(writeOptions.fileArray, part => part.address), [4096, 32768, 57344, 65536, 0x14f000]);
    const defaults = Buffer.from(writeOptions.fileArray[4].data);
    assert.equal(defaults.subarray(0, 8).toString('utf8'), 'TPSET01\0');
    assert.equal(defaults.subarray(8, 41).toString('utf8').split('\0')[0], "Cafe' &");
    assert.equal(defaults.subarray(41, 106).toString('utf8').split('\0')[0], 'password-test');
    assert.equal(defaults.subarray(106, 369).toString('utf8').split('\0')[0], 'pub.example');
    assert.equal(defaults.subarray(369, 375).toString('utf8').split('\0')[0], '8443');
    assert.equal(defaults.subarray(375, 408).toString('utf8').split('\0')[0], 'unit1');
    assert.equal(defaults.subarray(408, 473).toString('utf8').split('\0')[0], 'a'.repeat(64));
    assert.equal(elements.hardwareFlashPassword.value, '');
    assert.equal(elements.hardwareFlashToken.value, '');
    assert.ok(disconnected);
    assert.deepEqual(reports, ['/manage/hardware/installer-start', '/manage/hardware/installer-success']);
    assert.equal(elements.hardwareFlashProgress.value, 100);
    assert.equal(elements.hardwareInstallerSection.open, false);
    assert.equal(elements.hardwareUnitsSection.open, true);
    assert.equal(elements.hardwareSearch.value, '');
    assert.equal(elements.hardwareFlashResult.focused, true);
    assert.equal(elements.hardwareFlashResult.scrolled, true);
    assert.match(elements.hardwareFlashResult.textContent, /הותקנה/);
    assert.equal(refreshes, 1);
    elements.hardwareInstallerSection.open = true;
    elements.hardwareUnitsSection.open = false;
    writeOptions = null;
    chip = 'ESP32-S3';
    await elements.hardwareFlash.click();
    assert.equal(writeOptions, null);
    assert.equal(reports.at(-1), '/manage/hardware/installer-failure');
    assert.equal(elements.hardwareInstallerSection.open, true);
    assert.equal(elements.hardwareUnitsSection.open, false);
    assert.equal(elements.hardwareFlashResult.textContent, '');
    assert.equal(refreshes, 1);
    elements.hardwareFlashSsid.value = 'א'.repeat(20);
    writeOptions = null;
    await elements.hardwareFlash.click();
    assert.equal(writeOptions, null);
    assert.match(elements.hardwareFlashStatus.textContent, /ארוך מדי/);
    elements.hardwareFlashSsid.value = '';
    elements.hardwareFlashHost.value = '';
    elements.hardwareFlashPort.value = '';
    elements.hardwareFlashId.value = '';
    corrupt = false;
    chip = 'ESP32-S3';
    elements.hardwareFlashBoard.value = 'esp32s3';
    await elements.hardwareFlash.click();
    assert.equal(writeOptions.fileArray[4].address, 0x33f000);
    assert.ok(Array.from(writeOptions.fileArray[4].data).every(byte => byte === 0xff));
    chip = 'ESP32';
    elements.hardwareFlashBoard.value = 'esp32dev';
    corrupt = true;
    writeOptions = null;
    await elements.hardwareFlash.click();
    assert.equal(writeOptions, null);
    assert.equal(reports.at(-1), '/manage/hardware/installer-failure');
    const previousRefreshes = refreshes;
    corrupt = false;
    resetFails = true;
    elements.hardwareInstallerSection.open = true;
    elements.hardwareUnitsSection.open = false;
    await elements.hardwareFlash.click();
    assert.match(elements.hardwareFlashStatus.textContent, /ההפעלה מחדש נכשלה/);
    assert.equal(elements.hardwareFlashResult.textContent, '');
    assert.equal(elements.hardwareInstallerSection.open, true);
    assert.equal(elements.hardwareUnitsSection.open, false);
    assert.equal(refreshes, previousRefreshes);
    resetFails = false;
    cleanupFails = true;
    await elements.hardwareFlash.click();
    assert.match(elements.hardwareFlashResult.textContent, /הותקנה/);
    assert.match(elements.hardwareFlashResult.textContent, /לא ניתן לשחרר/);
    assert.match(elements.hardwareFlashResult.textContent, /לא ניתן לרשום/);
    assert.equal(elements.hardwareInstallerSection.open, false);
    assert.equal(elements.hardwareUnitsSection.open, true);
    assert.equal(refreshes, previousRefreshes + 1);
});
