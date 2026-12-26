const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('external devices and interactions separate settings from Spotify actions', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    assert.match(template, /data-target="hardware"[^>]*>התקנים חיצוניים<\/button>/);
    assert.match(template, /data-target="interactions"[^>]*>אינטראקציות<\/button>/);
    assert.doesNotMatch(template, /data-target="spotify"/);
    const hardware = template.split('id="hardware">')[1].split('id="interactions">')[0];
    const interactions = template.split('id="interactions">')[1].split('id="instructions">')[0];
    assert.match(hardware, /<summary>בקרים \(ESP32\)<\/summary>/);
    assert.match(hardware, /<summary>Spotify<\/summary>/);
    assert.match(hardware, /id="spotifyConnect"/);
    assert.doesNotMatch(hardware, /data-spotify-action=/);
    assert.match(interactions, /data-spotify-action="play"/);
    assert.match(interactions, /id="spotifyAutomationEnabled"/);
    assert.match(interactions, /אינטראקציות לבקרים \(ESP32\)/);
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
    assert.deepEqual(calls, ['hardware', 'spotify', 'spotify']);
    assert.equal(pages.hardware.style.display, 'none');
    assert.equal(pages.interactions.style.display, 'block');
});

test('Spotify manager displays devices and sends playback controls', async () => {
    function element() {
        return { disabled: false, textContent: '', value: '', handlers: {},
            addEventListener(name, handler) { this.handlers[name] = handler; } };
    }
    const elements = Object.fromEntries(['spotifyStatus', 'spotifyInteractionStatus', 'spotifyDevice', 'spotifyPlayback', 'spotifyDisconnect',
        'spotifyConnect', 'spotifyRefresh', 'spotifyVolume', 'spotifySeek', 'spotifyRepeat', 'spotifySaveSettings',
        'spotifySaveCustomer', 'spotifyShowQueue', 'spotifyAutomationEnabled', 'spotifyNormalPlaylist',
        'spotifyMaxVolume', 'spotifyRequests', 'spotifyClientId', 'spotifyRedirectUri', 'spotifySaveConfig',
        'spotifyClientSecret', 'spotifyClientSecretStatus', 'spotifyRemoveClientSecret'].map(id => [id, element()]));
    elements.spotifyRemoveClientSecret.checked = false;
    const device = elements.spotifyDevice;
    device.options = [];
    device.replaceChildren = function (...options) { this.options = options; };
    device.add = function (option) { this.options.push(option); };
    elements.spotifyRequests.replaceChildren = function () {};
    elements.spotifyRequests.append = function () {};
    const play = { ...element(), dataset: { spotifyAction: 'play' } };
    const calls = [];
    let fail = false;
    const context = {
        window: {},
        document: { getElementById: id => elements[id], querySelectorAll: () => [play] },
        Option: function (text, value) { this.text = text; this.value = value; },
        fetch: async (url, options) => {
            calls.push({ url, options });
            if (fail && url.endsWith('/control')) return { ok: false, status: 502, headers: { get: () => 'application/json' } };
            const data = url.endsWith('/config') ? { clientId: 'client', redirectUri: 'http://127.0.0.1/manage/spotify/callback' } :
                url.endsWith('/status') ? { configured: true, connected: true, expired: false } :
                url.endsWith('/settings') ? { enabled: false, maxVolume: 100 } :
                url.endsWith('/requests') ? [] :
                url.endsWith('/devices') ? { devices: [{ id: 'one', name: 'Speaker', is_active: true }] } :
                url.endsWith('/playback') ? { is_playing: true } : { ok: true };
            return { ok: true, headers: { get: () => 'application/json' }, json: async () => data };
        },
        console: { error() {} },
        location: { origin: 'http://127.0.0.1', assign() {} }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-spotify.js'), 'utf8'), context);
    await context.window.loadSpotify();
    assert.equal(elements.spotifyInteractionStatus.textContent, elements.spotifyStatus.textContent);
    assert.equal(device.options[1].text, 'Speaker (פעיל)');
    assert.equal(elements.spotifyClientId.value, 'client');
    assert.equal(elements.spotifyRedirectUri.value, 'http://127.0.0.1/manage/spotify/callback');
    assert.equal(play.disabled, false);
    elements.spotifyClientSecret.value = 'privatevalue';
    await elements.spotifySaveConfig.handlers.click();
    const configCall = calls.find(call => call.url.endsWith('/config') && call.options.method === 'POST');
    assert.deepEqual(JSON.parse(configCall.options.body), { clientId: 'client', clientSecret: 'privatevalue',
        removeClientSecret: false, redirectUri: 'http://127.0.0.1/manage/spotify/callback' });
    assert.equal(elements.spotifyClientSecret.value, '');
    device.value = 'one';
    await play.handlers.click();
    const control = calls.find(call => call.url.endsWith('/control'));
    assert.deepEqual(JSON.parse(control.options.body), { action: 'play', deviceId: 'one' });
    fail = true;
    await play.handlers.click();
    assert.match(elements.spotifyStatus.textContent, /נכשלה/);
    assert.match(elements.spotifyInteractionStatus.textContent, /נכשלה/);
});
