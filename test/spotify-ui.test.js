const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('Spotify settings and manual playback tests are on external devices', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    assert.match(template, /data-target="hardware"[^>]*>התקנים חיצוניים<\/button>/);
    assert.match(template, /data-target="interactions"[^>]*>אינטראקציות<\/button>/);
    assert.doesNotMatch(template, /data-target="spotify"/);
    const hardware = template.split('id="hardware">')[1].split('id="interactions">')[0];
    const interactions = template.split('id="interactions">')[1].split('id="instructions">')[0];
    assert.match(hardware, /<summary>יחידות חומרה<\/summary>/);
    assert.match(hardware, /id="spotifyConnect"/);
    for (const id of ['spotifyTestPlay', 'spotifyTestPause', 'spotifyTestPrevious', 'spotifyTestNext']) {
        assert.match(hardware, new RegExp(`id="${id}" disabled`));
    }
    assert.doesNotMatch(hardware, /data-spotify-action=/);
    assert.doesNotMatch(interactions, /id="spotifyConnect"/);
    assert.doesNotMatch(interactions, /data-spotify-action=|id="spotifyAutomationEnabled"/);
    assert.match(interactions, /value="customer-track"/);
    assert.match(interactions, /אינטראקציות לבקרים|אינטראקציות לבקרים ולספוטיפיי/);
    assert.match(interactions, /id="interactionForm"/);

    const script = fs.readFileSync(require.resolve('../public/js/script-manage.js'), 'utf8');
    const nav = script.slice(script.indexOf('function navtab('), script.indexOf('let auditBefore'));
    const pages = { hardware: { style: {} }, interactions: { style: {} } };
    const calls = [];
    const button = { classList: { add() {}, remove() {} }, setAttribute() {} };
    const context = {
        window: { loadHardwareDevices: () => calls.push('hardware'), loadSpotify: () => calls.push('spotify') },
        document: {
            getElementsByClassName: () => Object.values(pages),
            getElementById: id => pages[id],
            querySelectorAll: () => [button]
        },
        setManageStatusActive() {}
    };
    vm.runInNewContext(nav, context);
    context.navtab('hardware', button);
    assert.deepEqual(calls, ['hardware', 'spotify']);
    assert.equal(pages.hardware.style.display, 'block');
    assert.equal(pages.interactions.style.display, 'none');
    context.navtab('interactions', button);
    assert.deepEqual(calls, ['hardware', 'spotify']);
    assert.equal(pages.hardware.style.display, 'none');
    assert.equal(pages.interactions.style.display, 'block');
});

test('Spotify manager tests playback on the selected device and reports failures', async () => {
    function element() {
        return { disabled: false, textContent: '', value: '', handlers: {},
            addEventListener(name, handler) { this.handlers[name] = handler; } };
    }
    const elements = Object.fromEntries(['spotifyStatus', 'spotifyDevice', 'spotifyPlayback', 'spotifyDisconnect',
        'spotifyConnect', 'spotifyRefresh', 'spotifySaveSettings',
        'spotifySaveCustomer', 'spotifyShowQueue', 'spotifyNormalPlaylist',
        'spotifyCustomerSearch', 'spotifyCustomerResults', 'spotifyCustomerPlaylist',
        'spotifyMaxVolume', 'spotifyRequests', 'spotifyClientId', 'spotifyRedirectUri', 'spotifySaveConfig',
        'spotifyClientSecret', 'spotifyClientSecretStatus', 'spotifyRemoveClientSecret', 'spotifyConnect',
        'spotifyDisconnect', 'spotifyRefresh', 'spotifyTestPlay', 'spotifyTestPause', 'spotifyTestPrevious',
        'spotifyTestNext', 'spotifyTestStatus'].map(id => [id, element()]));
    elements.spotifyRemoveClientSecret.checked = false;
    const device = elements.spotifyDevice;
    device.options = [];
    device.replaceChildren = function (...options) { this.options = options; };
    device.add = function (option) { this.options.push(option); };
    elements.spotifyRequests.replaceChildren = function () { this.children = []; };
    elements.spotifyRequests.append = function (child) { this.children.push(child); };
    const calls = [];
    let connected = true;
    let failTest = false;
    let testError = 'spotify_busy';
    let releaseTest;
    let holdTest = false;
    const timers = new Map();
    let timerId = 0;
    const context = {
        window: {},
        document: { getElementById: id => elements[id], createElement: element },
        Option: function (text, value) { this.text = text; this.value = value; },
        setTimeout: fn => { timers.set(++timerId, fn); return timerId; },
        clearTimeout: id => timers.delete(id),
        fetch: async (url, options) => {
            calls.push({ url, options });
            if (url.startsWith('/manage/personal/customers?')) {
                return { ok: true, json: async () => [{ id: 3, name: 'Customer' }] };
            }
            if (url.endsWith('/test-playback') && holdTest) {
                await new Promise(resolve => { releaseTest = resolve; });
            }
            if (url.endsWith('/test-playback') && failTest) {
                return { ok: false, status: 409, headers: { get: () => 'application/json' },
                    json: async () => ({ error: testError, ...(testError === 'spotify_api_error' ? { spotifyStatus: 404 } : {}) }) };
            }
            const data = url.endsWith('/config') ? { clientId: 'client', redirectUri: 'http://127.0.0.1/manage/spotify/callback' } :
                url.endsWith('/status') ? { configured: true, connected, expired: false } :
                url.endsWith('/settings') ? { maxVolume: 100 } :
                url.endsWith('/requests') ? [{ orderId: '42', status: 'waiting' }] :
                url.endsWith('/devices') ? { devices: [{ id: 'one', name: 'Speaker', is_active: true }] } :
                url.endsWith('/playback') ? { is_playing: true } : { ok: true };
            return { ok: true, headers: { get: () => 'application/json' }, json: async () => data };
        },
        console: { error() {} },
        location: { origin: 'http://127.0.0.1', assign() {} }
    };
    elements.spotifyCustomerResults.replaceChildren = function () { this.children = []; };
    elements.spotifyCustomerResults.append = function (child) { this.children.push(child); };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/customer-picker.js'), 'utf8'), context);
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-spotify.js'), 'utf8'), context);
    await context.window.loadSpotify();
    assert.equal(device.options[1].text, 'Speaker (פעיל)');
    assert.match(elements.spotifyRequests.children[0].textContent, /ממתין לסיום השיר/);
    assert.equal(elements.spotifyClientId.value, 'client');
    assert.equal(elements.spotifyRedirectUri.value, 'http://127.0.0.1/manage/spotify/callback');
    await elements.spotifySaveCustomer.handlers.click();
    assert.equal(calls.some(call => call.url.endsWith('/customer-playlist')), false);
    elements.spotifyCustomerSearch.value = 'Cu';
    elements.spotifyCustomerSearch.handlers.input();
    const pendingSearches = [...timers.values()];
    timers.clear();
    await Promise.all(pendingSearches.map(fn => fn()));
    elements.spotifyCustomerResults.children[0].onclick();
    elements.spotifyCustomerPlaylist.value = 'A'.repeat(22);
    await elements.spotifySaveCustomer.handlers.click();
    const customerSave = calls.find(call => call.url.endsWith('/customer-playlist'));
    assert.deepEqual(JSON.parse(customerSave.options.body), { clientId: 3, playlist: 'A'.repeat(22) });
    elements.spotifyCustomerSearch.value = 'Other';
    elements.spotifyCustomerSearch.handlers.input();
    await elements.spotifySaveCustomer.handlers.click();
    assert.equal(calls.filter(call => call.url.endsWith('/customer-playlist')).length, 1);
    elements.spotifyClientSecret.value = 'privatevalue';
    await elements.spotifySaveConfig.handlers.click();
    const configCall = calls.find(call => call.url.endsWith('/config') && call.options.method === 'POST');
    assert.deepEqual(JSON.parse(configCall.options.body), { clientId: 'client', clientSecret: 'privatevalue',
        removeClientSecret: false, redirectUri: 'http://127.0.0.1/manage/spotify/callback' });
    assert.equal(elements.spotifyClientSecret.value, '');
    device.value = 'one';
    elements.spotifyNormalPlaylist.value = 'A'.repeat(22);
    elements.spotifyMaxVolume.valueAsNumber = 70;
    await elements.spotifySaveSettings.handlers.click();
    const settings = calls.find(call => call.url.endsWith('/settings') && call.options.method === 'POST');
    assert.deepEqual(JSON.parse(settings.options.body), { deviceId: 'one', normalPlaylist: 'A'.repeat(22), maxVolume: 70 });
    await elements.spotifyTestPlay.handlers.click();
    const playbackTest = calls.find(call => call.url.endsWith('/test-playback'));
    assert.deepEqual(JSON.parse(playbackTest.options.body), { action: 'play', deviceId: 'one' });
    assert.match(elements.spotifyTestStatus.textContent, /התקבלה/);
    holdTest = true;
    const pending = elements.spotifyTestNext.handlers.click();
    assert.equal(elements.spotifyTestPause.disabled, true);
    await elements.spotifyTestPause.handlers.click();
    assert.equal(calls.filter(call => call.url.endsWith('/test-playback')).length, 2);
    holdTest = false;
    releaseTest();
    await pending;
    assert.equal(elements.spotifyTestPause.disabled, false);
    await elements.spotifyTestPrevious.handlers.click();
    assert.deepEqual(calls.filter(call => call.url.endsWith('/test-playback'))
        .map(call => JSON.parse(call.options.body).action), ['play', 'next', 'previous']);
    failTest = true;
    await elements.spotifyTestPause.handlers.click();
    assert.match(elements.spotifyTestStatus.textContent, /עסוק/);
    testError = 'spotify_api_error';
    await elements.spotifyTestPause.handlers.click();
    assert.match(elements.spotifyTestStatus.textContent, /404.*לא מצא את הנגן/);
    testError = 'playback_test_failed';
    await elements.spotifyTestPause.handlers.click();
    assert.match(elements.spotifyTestStatus.textContent, /נכשלה בשרת/);
    connected = false;
    await context.window.loadSpotify();
    assert.equal(elements.spotifyTestPlay.disabled, true);
    assert.equal(calls.some(call => call.url.endsWith('/control') || call.url.endsWith('/retry')), false);
});

test('customer playlist and nickname fields use compact account rows', () => {
    const ui = require('../ui/he.json').ui[0];
    const kiosk = require('../module/html/content/userPage').buildHtml(ui, { id: 1, name: 'Test', nick: 'T', account: 1 }, []);
    const personal = fs.readFileSync(require.resolve('../public/personal/index.html'), 'utf8');
    assert.match(kiosk, /class="userInfoNickRow">\s*<label[^>]*for="userInfoChangeNickText"/);
    assert.match(kiosk, /id="userSpotifyForm" class="userInfoNickRow">[\s\S]*?פלייליסט מועדף[\s\S]*?החל<\/button>/);
    assert.match(kiosk, /id="userSpotifyPreference"[\s\S]*?משתף[\s\S]*?משתלט/);
    assert.doesNotMatch(kiosk, /userSpotifyDetails|userPageSpotifyHelp/);
    assert.match(personal, /class="userInfoNickRow">\s*<label[^>]*for="nickname"/);
    assert.match(personal, /id="spotifyPlaylistForm" class="userInfoNickRow"/);
    assert.match(personal, /id="spotifyPreference"[\s\S]*?value="share"[\s\S]*?value="takeover"/);
    assert.doesNotMatch(personal, /spotifyPlaylistDetails|spotifyPlaylistHelp/);
});

test('the user window follows its settings and escapes order text', () => {
    const ui = require('../ui/he.json').ui[0];
    const { buildHtml } = require('../module/html/content/userPage');
    const orders = [{ orderid: 4471, sign: 1, sum: 7, info: '<img> - 1, ', formatted_date: '2026-01-02 10:30' }];
    const client = { id: 9, name: 'Test', account: 1 };
    const usual = buildHtml(ui, client, orders);
    assert.match(usual, /data-buttons="small"[\s\S]*?&lt;img&gt; - 1<small class="orderWhen">02\.01\.2026, 10:30/);
    assert.doesNotMatch(usual, /<img>|4471/);
    const full = buildHtml(ui, client, orders, { history: 'table', showOrderId: true, showId: false });
    assert.match(full, /class="orderNumber">4471/);
    assert.doesNotMatch(full, new RegExp(ui.userPageId));
});

test('personal playlist loads on opening and prevents saving until loading succeeds', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const code = script.slice(script.indexOf('async function loadSpotifyPlaylist()'), script.indexOf("$('nicknameForm').addEventListener"));
    const elements = {
        accountWindow: { hidden: false },
        spotifyPlaylistInput: { value: '', disabled: false },
        spotifyPreference: { value: '', disabled: false },
        spotifyPlaylistSave: { disabled: false },
        spotifyPlaylistStatus: { textContent: '' },
        spotifyPlaylistForm: { addEventListener(name, handler) { this[name] = handler; } }
    };
    let resolveLoad;
    let failure = false;
    const posts = [];
    const context = {
        $: id => elements[id],
        client: { id: 1 },
        playlistLoadVersion: 0,
        t: key => key,
        api: (url, options) => {
            if (options) { posts.push(JSON.parse(options.body)); return Promise.resolve({}); }
            if (failure) return Promise.reject(new Error('offline'));
            return new Promise(resolve => { resolveLoad = resolve; });
        }
    };
    vm.runInNewContext(code, context);
    const loading = context.loadSpotifyPlaylist();
    assert.equal(elements.spotifyPlaylistInput.disabled, true);
    assert.equal(elements.spotifyPlaylistSave.disabled, true);
    await elements.spotifyPlaylistForm.submit({ preventDefault() {} });
    assert.equal(posts.length, 0);
    resolveLoad({ playlistId: 'A'.repeat(22), preference: 'takeover' });
    await loading;
    assert.equal(elements.spotifyPlaylistInput.value, `https://open.spotify.com/playlist/${'A'.repeat(22)}`);
    assert.equal(elements.spotifyPlaylistSave.disabled, false);
    assert.equal(elements.spotifyPreference.value, 'takeover');
    elements.spotifyPlaylistInput.value = '';
    await elements.spotifyPlaylistForm.submit({ preventDefault() {} });
    assert.deepEqual(posts, [{ playlist: '', preference: 'takeover' }]);
    failure = true;
    await context.loadSpotifyPlaylist();
    assert.equal(elements.spotifyPlaylistStatus.textContent, 'spotifyLoadError');
    assert.equal(elements.spotifyPlaylistSave.disabled, true);
});

test('kiosk playlist loads automatically and saves the entered link', async () => {
    const script = fs.readFileSync(require.resolve('../public/js/script_content.js'), 'utf8');
    const start = script.indexOf('function userPageActive(');
    const code = script.slice(start, script.indexOf('function bindUserColor(', start)) +
        script.slice(script.indexOf('function bindUserSpotify('), script.indexOf('function deleteLastOrderConfirm(')) +
        '\nbindUserSpotify(1);';
    const button = { disabled: true };
    const input = { disabled: true, value: '' };
    const preference = { disabled: true, value: '' };
    const status = { textContent: '', dataset: { saved: 'saved', error: 'error', loadError: 'load error' } };
    const form = {
        querySelector: () => button,
        addEventListener(name, handler) { this[name] = handler; }
    };
    const elements = { userSpotifyForm: form, userSpotifyInput: input, userSpotifyPreference: preference, userSpotifyStatus: status,
        userRgbPicker: { dataset: {} } };
    let resolveLoad;
    const calls = [];
    const notices = [];
    const context = {
        window: { createRgbPicker() {} },
        showOrderNotice: (...args) => notices.push(args),
        document: { getElementById: id => elements[id], contains: element => element === form },
        currentUserLogged: { id: 1 },
        fetch: (url, options) => {
            calls.push([url, options]);
            if (options.method === 'POST') return Promise.resolve({ ok: true, headers: { get: () => 'application/json' },
                json: async () => ({}) });
            return new Promise(resolve => { resolveLoad = resolve; });
        }
    };
    vm.runInNewContext(code, context);
    assert.equal(input.disabled, true);
    resolveLoad({ ok: true, json: async () => ({ playlistId: 'B'.repeat(22), preference: 'takeover' }) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(input.value, `https://open.spotify.com/playlist/${'B'.repeat(22)}`);
    assert.equal(button.disabled, false);
    assert.equal(preference.value, 'takeover');
    input.value = '';
    await form.submit({ preventDefault() {} });
    assert.deepEqual(JSON.parse(calls[1][1].body), { playlist: '', preference: 'takeover' });
    assert.deepEqual(notices, [['saved', 'success']]);
});
