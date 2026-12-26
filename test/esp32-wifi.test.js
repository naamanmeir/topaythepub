const test = require('node:test');
const assert = require('node:assert/strict');
const { createPublicKey } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync, execFileSync } = require('node:child_process');

test('embedded public CA bundle is a sorted, usable Espressif bundle', () => {
    const header = fs.readFileSync(path.join(__dirname, '../hardware/esp32/publicCaBundle.h'), 'utf8');
    const bundle = Buffer.from((header.match(/0x[0-9a-f]{2}/g) || []).map(value => parseInt(value, 16)));
    assert.ok(bundle.length >= 2);
    const count = bundle.readUInt16BE(0);
    assert.ok(count > 0);
    let offset = 2;
    let previous;
    for (let i = 0; i < count; i++) {
        assert.ok(offset + 4 <= bundle.length);
        const nameLength = bundle.readUInt16BE(offset);
        const keyLength = bundle.readUInt16BE(offset + 2);
        offset += 4;
        assert.ok(nameLength > 0 && keyLength > 0 && offset + nameLength + keyLength <= bundle.length);
        const name = bundle.subarray(offset, offset + nameLength);
        if (previous) assert.ok(Buffer.compare(previous, name) < 0);
        previous = name;
        offset += nameLength;
        createPublicKey({ key: bundle.subarray(offset, offset + keyLength), format: 'der', type: 'spki' });
        offset += keyLength;
    }
    assert.equal(offset, bundle.length);
});

test('ESP32 Wi-Fi setup, saved configuration and five-second button', async t => {
    if (spawnSync('c++', ['--version'], { stdio: 'ignore' }).error) {
        return t.skip('C++ compiler is unavailable');
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esp32-wifi-test-'));
    try {
        const executable = path.join(dir, 'wifi-test');
        execFileSync('c++', [
            '-std=c++11', '-Wall', '-Wextra', '-Werror',
            '-I', path.join(__dirname, '../hardware/esp32'),
            path.join(__dirname, 'fixtures/esp32-wifi.cpp'), '-o', executable
        ], { stdio: 'pipe' });
        execFileSync(executable, { stdio: 'pipe' });
        for (const header of ['WiFi.h', 'WebSocketsClient.h', 'WebServer.h', 'DNSServer.h',
            'Preferences.h', 'esp_system.h', 'esp_ota_ops.h', 'base64.h']) fs.writeFileSync(path.join(dir, header), '');
        fs.copyFileSync(path.join(__dirname, 'fixtures/Adafruit_NeoPixel.h'), path.join(dir, 'Adafruit_NeoPixel.h'));
        for (const file of ['esp32.ino', 'wifiCredentials.h', 'publicCaBundle.h', 'config.example.h']) {
            fs.copyFileSync(path.join(__dirname, '../hardware/esp32', file), path.join(dir, file));
        }
        for (const [ca, flags] of [['', ['-DTEST_PUBLIC_CA']],
            ['', ['-DTEST_PUBLIC_CA', '-DCONFIG_IDF_TARGET_ESP32S3']], ['private-ca', ['-DCUSTOM_HARDWARE_CONFIG']]]) {
            fs.writeFileSync(path.join(dir, 'config.h'), `
const char SETUP_AP_PASSWORD[] = "topaythepub";
const int SETUP_BUTTON_PIN = 0;
const char NTP_SERVER[] = "example.test";
const char SERVER_CA[] = "${ca}";
`);
            execFileSync('c++', [
                '-std=c++11', '-Wall', '-Wextra', '-Werror', ...flags, '-I', dir,
                path.join(__dirname, 'fixtures/esp32-portal.cpp'), '-o', executable
            ], { stdio: 'pipe' });
            execFileSync(executable, { stdio: 'pipe' });
            if (ca === '') await verifyNetworkPage(executable);
        }
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

async function verifyNetworkPage(executable) {
    const page = execFileSync(executable, ['--page'], { encoding: 'utf8' });
    const script = page.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(script);
    assert.doesNotMatch(page, /Privacy|Set up only in a trusted place/);
    assert.match(page, /id='password' name='password' type='password'/);
    assert.match(page, /id='deviceToken' name='deviceToken' type='password'/);
    assert.match(page, /id='wifiPasswordToggleLabel' hidden><input id='showWifiPassword' type='checkbox' aria-controls='password'/);
    assert.match(page, /id='devicePasswordToggleLabel' hidden><input id='showDevicePassword' type='checkbox' aria-controls='deviceToken'/);
    const elements = {
        network: {
            value: '', disabled: true, options: [],
            addEventListener(event, callback) { this.change = callback; },
            replaceChildren(option) { this.options = [option]; },
            add(option) { this.options.push(option); }
        },
        ssid: { value: 'prefilled' },
        password: { type: 'password', value: 'wifi password' },
        deviceToken: { type: 'password', value: 'device password' },
        wifiPasswordToggleLabel: { hidden: true },
        devicePasswordToggleLabel: { hidden: true },
        showWifiPassword: {
            checked: false,
            addEventListener(event, callback) { this.change = callback; }
        },
        showDevicePassword: {
            checked: false,
            addEventListener(event, callback) { this.change = callback; }
        },
        scanStatus: { textContent: '' },
        rescan: { disabled: false, addEventListener(event, callback) { this.click = callback; } }
    };
    let scans = 0;
    let csrf;
    let timer;
    let networkResult = { status: 'ready', networks: [
        { ssid: '<img src=x onerror=alert(1)>', rssi: -50, open: false },
        { ssid: 'guest', rssi: -80, open: true }
    ] };
    let failFetch = false;
    const context = {
        document: {
            getElementById: id => elements[id],
            querySelector: () => ({ value: 'setup-csrf-token' })
        },
        Option: function (label, value) { this.label = label; this.value = value; },
        URLSearchParams, clearTimeout() { timer = undefined; }, setTimeout(callback) { timer = callback; },
        fetch: async (url, options) => {
            if (url === '/scan') {
                scans++;
                csrf = options.body.get('token');
                return { ok: true };
            }
            if (failFetch) throw new Error('connection lost');
            return { ok: true, json: async () => networkResult };
        }
    };
    vm.runInNewContext(script[1], context);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements.wifiPasswordToggleLabel.hidden, false);
    assert.equal(elements.devicePasswordToggleLabel.hidden, false);
    elements.showWifiPassword.checked = true;
    elements.showWifiPassword.change();
    assert.equal(elements.password.type, 'text');
    assert.equal(elements.deviceToken.type, 'password');
    assert.equal(elements.password.value, 'wifi password');
    elements.showDevicePassword.checked = true;
    elements.showDevicePassword.change();
    assert.equal(elements.deviceToken.type, 'text');
    elements.showWifiPassword.checked = false;
    elements.showWifiPassword.change();
    elements.showDevicePassword.checked = false;
    elements.showDevicePassword.change();
    assert.equal(elements.password.type, 'password');
    assert.equal(elements.deviceToken.type, 'password');
    assert.equal(elements.deviceToken.value, 'device password');
    assert.equal(elements.network.disabled, false);
    assert.equal(elements.network.options[1].value, '<img src=x onerror=alert(1)>');
    assert.match(elements.network.options[1].label, /<img src=x onerror=alert\(1\)>/);
    assert.match(elements.network.options[2].label, /Open/);
    elements.network.value = 'guest';
    elements.network.change();
    assert.equal(elements.ssid.value, 'guest');
    await elements.rescan.click();
    assert.equal(scans, 1);
    assert.equal(csrf, 'setup-csrf-token');
    networkResult = { status: 'ready', networks: [] };
    await elements.rescan.click();
    assert.equal(elements.network.disabled, true);
    assert.match(elements.scanStatus.textContent, /No networks found/);
    failFetch = true;
    await elements.rescan.click();
    for (let i = 0; i < 3; i++) {
        assert.ok(timer);
        const retry = timer;
        timer = undefined;
        await retry();
    }
    assert.equal(timer, undefined);
    assert.match(elements.scanStatus.textContent, /Scan unavailable/);
    failFetch = false;
    networkResult = { status: 'ready', networks: [{ ssid: 'recovered', rssi: -50, open: false }] };
    await elements.rescan.click();
    assert.equal(elements.network.options[1].value, 'recovered');
}
