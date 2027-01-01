const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const express = require('express');
const sideMenu = require('../module/html/main/sideMenu');

test('side menu offers to switch to the other language', () => {
    assert.match(sideMenu.buildHtml({}, 100), /location\.assign\('\.\/lang\/en'\)">🌐 English</);
    assert.match(sideMenu.buildHtml({}, 100, 'en'), /location\.assign\('\.\/lang\/he'\)">🌐 עברית</);
});

function installEnvironment({ userAgent = '', platform = '', maxTouchPoints = 0, standalone = false } = {}) {
    const listeners = {};
    const alerts = [];
    const errors = [];
    const context = {
        window: {
            addEventListener: (name, handler) => { listeners[name] = handler; },
            matchMedia: () => ({ matches: standalone })
        },
        showOrderNotice: message => alerts.push(message),
        navigator: { userAgent, platform, maxTouchPoints },
        messageUi: {
            installAppIos: 'ios',
            installAppBrowser: 'browser',
            installAppInstalled: 'installed',
            installAppError: 'error'
        },
        console: { error: (...args) => errors.push(args) }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/install-app.js'), 'utf8'), context);
    return { context, listeners, alerts, errors };
}

test('install uses the browser prompt once and falls back to browser instructions', async () => {
    const { context, listeners, alerts } = installEnvironment();
    let prevented = false;
    let prompts = 0;
    listeners.beforeinstallprompt({
        preventDefault: () => { prevented = true; },
        prompt: async () => { prompts++; }
    });
    await context.installApp();
    await context.installApp();
    assert.equal(prevented, true);
    assert.equal(prompts, 1);
    assert.deepEqual(alerts, ['browser']);
});

test('provides iPhone and iPad instructions and recognizes standalone mode', async () => {
    for (const options of [{ userAgent: 'iPhone' }, { platform: 'MacIntel', maxTouchPoints: 5 }]) {
        const { context, alerts } = installEnvironment(options);
        await context.installApp();
        assert.deepEqual(alerts, ['ios']);
    }
    const { context, alerts } = installEnvironment({ standalone: true });
    await context.installApp();
    assert.deepEqual(alerts, ['installed']);
});

test('reports prompt errors and clears an installed prompt', async () => {
    const { context, listeners, alerts, errors } = installEnvironment();
    listeners.beforeinstallprompt({
        preventDefault() {},
        prompt: async () => { throw new Error('failed'); }
    });
    await context.installApp();
    assert.deepEqual(alerts, ['error']);
    assert.equal(errors.length, 1);
    listeners.beforeinstallprompt({ preventDefault() {}, prompt: () => assert.fail('stale prompt') });
    listeners.appinstalled();
    await context.installApp();
    assert.deepEqual(alerts, ['error', 'browser']);
});

test('both languages expose the install action in the main menu', () => {
    for (const language of ['en', 'he']) {
        const messages = require(`../ui/${language}.json`).ui[0];
        const menu = sideMenu.buildHtml(messages);
        assert.ok(menu.includes(`onclick="installApp()">${messages.sideMenuInstallApp}</button>`));
        for (const key of ['installAppIos', 'installAppBrowser', 'installAppInstalled', 'installAppError']) {
            assert.ok(messages[key]);
        }
    }
    const page = fs.readFileSync(require.resolve('../views/index.ejs'), 'utf8');
    assert.ok(page.includes('href="/install/manifest.webmanifest"'));
    assert.ok(page.indexOf('/js/install-app.js') < page.indexOf('js/script_main.js'));
});

test('the side menu hides management, reload and style refresh by user class', () => {
    const messages = require('../ui/he.json').ui[0];
    const actions = userClass => {
        const menu = sideMenu.buildHtml(messages, userClass);
        return ['gotoManagePage()', 'refreshPage()', 'refreshCss()'].map(action => menu.includes(action));
    };
    assert.deepEqual(actions(100), [false, false, false]);
    assert.deepEqual(actions('100'), [false, false, false]);
    assert.deepEqual(actions(75), [false, true, true]);
    assert.deepEqual(actions(50), [true, true, true]);
    assert.deepEqual(actions(0), [true, true, true]);
});

test('manifest and correctly sized icons are publicly served', async () => {
    const app = express();
    app.use('/install', express.static(path.join(__dirname, '../public/install')));
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    try {
        const base = `http://127.0.0.1:${server.address().port}`;
        const manifest = await (await fetch(`${base}/install/manifest.webmanifest`)).json();
        assert.equal(manifest.start_url, '/');
        assert.equal(manifest.display, 'standalone');
        for (const icon of manifest.icons) {
            const response = await fetch(base + icon.src);
            assert.equal(response.status, 200);
            assert.match(response.headers.get('content-type'), /^image\/png/);
            const image = Buffer.from(await response.arrayBuffer());
            const [width, height] = icon.sizes.split('x').map(Number);
            assert.equal(image.readUInt32BE(16), width);
            assert.equal(image.readUInt32BE(20), height);
        }
    } finally {
        server.close();
    }
});
