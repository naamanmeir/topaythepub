const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function createPlayer({ withToggle = false, saved = null, storageBlocked = false } = {}) {
    let response = [];
    let fail = false;
    let animationCount = 0;
    let cancelCount = 0;
    let lastAnimation;
    let itemWidth = 0;
    const errors = [];
    const media = { matches: false, addEventListener(type, handler) { this.handler = handler; } };
    const track = {
        children: [],
        replaceChildren(...children) { this.children = children; },
        getBoundingClientRect() { return { width: 120 }; },
        animate(frames, options) {
            animationCount++;
            lastAnimation = { frames, options, cancel() { cancelCount++; } };
            return lastAnimation;
        }
    };
    const display = { hidden: true, clientWidth: 320, dataset: {}, listeners: {},
        addEventListener(name, run) { this.listeners[name] = run; } };
    const toggle = { dataset: { muteLabel: 'Hide messages', showLabel: 'Show messages',
        loadError: 'Cannot read preference', saveError: 'Cannot save preference' }, attributes: {}, listeners: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(name, run) { this.listeners[name] = run; } };
    const guard = { hidden: true };
    const requests = [];
    const placements = [];
    const fullPage = { insertBefore(node, anchor) { placements.push({ host: 'page', anchor: anchor.id }); } };
    const messageRow = { insertBefore(node, anchor) { placements.push({ host: 'row', anchor: anchor.id }); } };
    const document = {
        body: { dataset: {}, classList: { toggle() {} } },
        documentElement: { style: { setProperty() {} } },
        getElementById(id) {
            return {
                display,
                displayMessage: track,
                displayMessagesToggle: withToggle ? toggle : null,
                divFullPage: fullPage,
                messageGreetingRow: withToggle ? messageRow : null,
                divTopMenu: { id: 'divTopMenu' },
                divFooter: { id: 'divFooter' },
                personalShop: guard
            }[id];
        },
        createElement() {
            return {
                getBoundingClientRect: () => ({ width: itemWidth }),
                animate: (frames, options) => track.animate(frames, options)
            };
        }
    };
    const window = {
        matchMedia: () => media,
        addEventListener() {},
        localStorage: {
            getItem() { if (storageBlocked) throw new Error('Storage blocked'); return saved; },
            setItem(key, value) { if (storageBlocked) throw new Error('Storage blocked'); saved = value; }
        }
    };
    const context = {
        window, document,
        fetch: async (url, options) => {
            requests.push({ url, options });
            if (fail) throw new Error('offline');
            return { ok: true, json: async () => response };
        },
        console: { error: (...args) => errors.push(args), warn: (...args) => errors.push(args) },
        setInterval() {},
        setTimeout: callback => setTimeout(callback, 0),
        clearTimeout
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/display-messages.js'), 'utf8'), context);
    return {
        window, document, display, track, media, errors, guard, requests, toggle, placements,
        getSaved() { return saved; },
        setMessages(value) { response = value; },
        setFailure(value) { fail = value; },
        setWidth(value) { itemWidth = value; },
        getAnimationCount() { return animationCount; },
        getCancelCount() { return cancelCount; },
        getAnimation() { return lastAnimation; }
    };
}

test('the side icon pauses messages and events, remembers the preference and resumes current content', async () => {
    const player = createPlayer({ withToggle: true });
    player.window.applyScrollConfig({ scrollEnabled: true, scrollEffect: 'fade' });
    player.setMessages([{ postid: 1, post: 'Original' }]);
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.getAnimationCount(), 1);
    player.toggle.listeners.click();
    assert.equal(player.getSaved(), '1');
    assert.equal(player.display.dataset.messagesMuted, 'on');
    assert.equal(player.display.hidden, false);
    assert.equal(player.toggle.attributes['aria-pressed'], 'true');
    assert.equal(player.track.children.length, 0);
    assert.equal(player.getCancelCount(), 1);
    player.window.showDisplayAnnouncement('Do not replay');
    player.setMessages([{ postid: 2, post: 'Current' }]);
    await player.window.requestDisplayInfoRefresh();
    player.window.applyScrollConfig({ scrollEnabled: true, scrollEffect: 'fade' });
    assert.equal(player.getAnimationCount(), 1);
    assert.equal(player.track.children.length, 0);
    player.window.shopThemes = { applyBorder: display => { display.dataset.icon = '🌿'; } };
    player.window.applyScrollConfig({ scrollEnabled: true, scrollEffect: 'fade' });
    player.toggle.listeners.click();
    assert.equal(player.getSaved(), '0');
    assert.equal(player.display.dataset.messagesMuted, 'off');
    assert.equal(player.toggle.textContent, '🌿');
    assert.equal(player.toggle.attributes['aria-label'], 'Hide messages');
    assert.equal(player.track.children[0].textContent, 'Current');
});

test('saved message mute survives reload without overriding disabled or empty bars or personal displays', async () => {
    const player = createPlayer({ withToggle: true, saved: '1' });
    player.window.applyScrollConfig({ scrollEnabled: true });
    player.setMessages([{ post: 'Message' }]);
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.display.hidden, false);
    assert.equal(player.display.dataset.messagesMuted, 'on');
    assert.equal(player.getAnimationCount(), 0);
    player.window.applyScrollConfig({ scrollEnabled: false });
    assert.equal(player.display.hidden, true);
    player.window.applyScrollConfig({ scrollEnabled: true });
    player.setMessages([]);
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.display.hidden, true);
    const other = createPlayer({ saved: '1' });
    other.window.applyScrollConfig({ scrollEnabled: true });
    other.setMessages([{ post: 'Unaffected display' }]);
    await other.window.requestDisplayInfoRefresh();
    assert.equal(other.getAnimationCount(), 1);
});

test('message placement switches between the greeting row and footer without losing mute or current content', async () => {
    const player = createPlayer({ withToggle: true });
    player.setMessages([{ post: 'Current' }]);
    player.window.applyScrollConfig({ scrollEnabled: true, scrollLocation: 'top' });
    await player.window.requestDisplayInfoRefresh();
    player.toggle.listeners.click();
    player.window.applyScrollConfig({ scrollEnabled: true, scrollLocation: 'bottom' });
    assert.equal(player.display.dataset.messagesMuted, 'on');
    player.window.applyScrollConfig({ scrollEnabled: true, scrollLocation: 'top' });
    player.toggle.listeners.click();
    assert.deepEqual(player.placements, [
        { host: 'row', anchor: 'divTopMenu' },
        { host: 'page', anchor: 'divFooter' },
        { host: 'row', anchor: 'divTopMenu' }
    ]);
    assert.equal(player.display.dataset.messagesMuted, 'off');
    assert.equal(player.track.children[0].textContent, 'Current');
    const other = createPlayer();
    other.window.applyScrollConfig({ scrollEnabled: true });
    assert.deepEqual(other.placements, [{ host: 'page', anchor: 'divTopMenu' }]);
});

test('expanding the bar remeasures message playback once its width transition ends', async () => {
    const player = createPlayer({ withToggle: true });
    player.window.applyScrollConfig({ scrollEnabled: true, scrollOrderMode: 'order', scrollEffect: 'fade',
        scrollFadeMs: 500, scrollHoldSec: 2, scrollLongStartSec: 1, scrollLongPxPerSec: 100 });
    player.setWidth(596);
    player.setMessages([{ post: 'A long current message' }]);
    await player.window.requestDisplayInfoRefresh();
    player.toggle.listeners.click();
    assert.equal(player.display.dataset.muteMotion, 'on');
    player.display.listeners.transitionend({ target: player.display, propertyName: 'width' });
    assert.equal(player.display.dataset.muteMotion, 'off');
    assert.equal(player.track.children.length, 0);
    player.track.clientWidth = 32;
    player.toggle.listeners.click();
    assert.equal(player.getAnimation().options.duration, 500 + 1000 + 5880 + 2000 + 500);
    player.track.clientWidth = 320;
    player.display.listeners.transitionend({ target: player.toggle, propertyName: 'width' });
    assert.equal(player.display.dataset.muteMotion, 'on');
    player.display.listeners.transitionend({ target: player.display, propertyName: 'width' });
    assert.equal(player.display.dataset.muteMotion, 'off');
    assert.equal(player.getAnimation().options.duration, 500 + 1000 + 3000 + 2000 + 500);
    assert.equal(player.track.children[0].textContent, 'A long current message');
});

test('mute and restore remain usable without transitions when motion or power settings prevent them', async () => {
    for (const mode of ['reduced', 'off', 'saver', 'resting', 'hidden']) {
        const player = createPlayer({ withToggle: true });
        if (mode === 'reduced') player.media.matches = true;
        if (mode === 'off') player.document.body.dataset.shopMotion = 'off';
        if (mode === 'saver') player.window.powerSaver = { level: 'saver' };
        if (mode === 'resting') player.window.powerSaver = { resting: true };
        if (mode === 'hidden') player.document.hidden = true;
        player.window.applyScrollConfig({ scrollEnabled: true, scrollEffect: 'fade' });
        player.setMessages([{ post: 'Current' }]);
        await player.window.requestDisplayInfoRefresh();
        player.toggle.listeners.click();
        assert.equal(player.display.dataset.muteMotion, 'off', mode);
        assert.equal(player.display.dataset.messagesMuted, 'on', mode);
        player.toggle.listeners.click();
        assert.equal(player.display.dataset.messagesMuted, 'off', mode);
        assert.equal(player.track.children[0].textContent, 'Current', mode);
    }
});

test('blocked preference storage reports failures while keeping the current-page toggle usable', async () => {
    const player = createPlayer({ withToggle: true, storageBlocked: true });
    assert.equal(player.errors.length, 1);
    assert.match(player.toggle.title, /Cannot read preference/);
    player.window.applyScrollConfig({ scrollEnabled: true });
    player.setMessages([{ post: 'Message' }]);
    await player.window.requestDisplayInfoRefresh();
    player.toggle.listeners.click();
    assert.equal(player.errors.length, 2);
    assert.equal(player.display.dataset.messagesMuted, 'on');
    assert.match(player.toggle.attributes['aria-label'], /Cannot save preference/);
    assert.equal(player.getSaved(), null);
});

test('plays ordered text at the configured speed without restarting for unchanged data', async () => {
    const player = createPlayer();
    player.window.applyScrollConfig({ scrollEnabled: true, scrollOrderMode: 'order', scrollDelayMs: 50 });
    player.setMessages([{ post: 'First <b>safe</b>' }, { post: 'Second\nline' }]);
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.display.hidden, false);
    assert.deepEqual(Array.from(player.track.children, item => item.textContent), ['First <b>safe</b>', 'Second line']);
    assert.equal(player.getAnimation().options.duration, (120 + 320) * 50);
    assert.equal(player.getAnimationCount(), 1);
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.getAnimationCount(), 1);
});

test('personal display waits for a session and hides again after logout', async () => {
    const player = createPlayer();
    player.display.dataset = { sessionGuard: 'personalShop', endpoint: '/personal/api/display', method: 'GET' };
    player.window.applyScrollConfig({ scrollEnabled: true });
    player.setMessages([{ post: 'Private session notice' }]);
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.requests.length, 0);
    player.guard.hidden = false;
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.requests[0].url, '/personal/api/display');
    assert.equal(player.requests[0].options.method, 'GET');
    assert.equal(player.display.hidden, false);
    player.guard.hidden = true;
    player.window.applyScrollConfig({ scrollEnabled: true });
    assert.equal(player.display.hidden, true);
    player.guard.hidden = false;
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.display.hidden, false);
});

test('fade mode shows one message at a time and interaction events interrupt it', async () => {
    const player = createPlayer();
    player.window.applyScrollConfig({ scrollEnabled: true, scrollOrderMode: 'order', scrollEffect: 'fade',
        scrollFadeMs: 500, scrollHoldSec: 2, scrollPriorityMode: 'top', scrollEventSeconds: 3 });
    player.setMessages([{ post: 'Minor', display_priority: 0 }, { post: 'Major', display_priority: 5 }]);
    await player.window.requestDisplayInfoRefresh();
    assert.deepEqual(Array.from(player.track.children, item => item.textContent), ['Major']);
    assert.equal(player.getAnimation().options.duration, 3000);
    player.window.showDisplayAnnouncement('Event');
    assert.equal(player.track.children[0].textContent, 'Event');
    assert.equal(player.getAnimation().options.duration, 4000);
    player.getAnimation().onfinish();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(player.track.children[0].textContent, 'Major');
});

test('a newly pinned message is shown right away', async () => {
    const player = createPlayer();
    player.window.applyScrollConfig({ scrollEnabled: true, scrollOrderMode: 'order', scrollEffect: 'fade',
        scrollPriorityMode: 'top' });
    const old = { postid: 1, post: 'Important', display_priority: 5 };
    player.setMessages([old]);
    await player.window.requestDisplayInfoRefresh();
    player.setMessages([old, { postid: 2, post: 'Just pinned', display_priority: 0 }]);
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.track.children[0].textContent, 'Just pinned');
    player.getAnimation().onfinish();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(player.track.children[0].textContent, 'Important');
});

test('a long message slides to its end before the display time starts', async () => {
    const player = createPlayer();
    // The stub messages are not measured, so give the next one a width of 596 in a 320 bar: 300 to slide.
    player.track.clientWidth = 320;
    player.window.applyScrollConfig({ scrollEnabled: true, scrollOrderMode: 'order', scrollEffect: 'fade',
        scrollFadeMs: 500, scrollHoldSec: 2, scrollLongStartSec: 1, scrollLongPxPerSec: 100 });
    player.setWidth(596);
    player.setMessages([{ post: 'A very long message' }]);
    await player.window.requestDisplayInfoRefresh();
    const { frames, options } = player.getAnimation();
    assert.equal(options.duration, 500 + 1000 + 3000 + 2000 + 500);
    assert.deepEqual(Array.from(frames, frame => Math.round(frame.offset * options.duration)),
        [0, 500, 1500, 4500, 6500, 7000]);
    assert.equal(frames[2].transform, 'translateX(-150px)');
    assert.equal(frames[3].transform, 'translateX(150px)');
});

test('the zoom effect takes turns between growing and shrinking away', async () => {
    const player = createPlayer();
    player.window.applyScrollConfig({ scrollEnabled: true, scrollOrderMode: 'order', scrollEffect: 'zoom' });
    player.setMessages([{ post: 'Message' }]);
    await player.window.requestDisplayInfoRefresh();
    const ends = () => [player.getAnimation().frames[0], player.getAnimation().frames.at(-1)]
        .map(frame => frame.transform.replace('translateX(0px) ', ''));
    const turns = [ends()];
    for (let turn = 0; turn < 2; turn++) {
        player.window.applyScrollConfig({ scrollEnabled: true, scrollEffect: 'zoom' });
        turns.push(ends());
    }
    assert.deepEqual(turns, [['scale(.4)', 'scale(1.35)'], ['scale(1.8)', 'scale(.3)'], ['scale(.4)', 'scale(1.35)']]);
});

test('handles empty, disabled, reduced-motion and failed refresh states', async () => {
    const player = createPlayer();
    player.window.applyScrollConfig({ scrollEnabled: true, scrollOrderMode: 'order' });
    player.setMessages([{ post: 'Message' }]);
    await player.window.requestDisplayInfoRefresh();
    player.setFailure(true);
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.errors.length, 1);
    assert.equal(player.track.children[0].textContent, 'Message');
    player.media.matches = true;
    player.media.handler();
    assert.equal(player.getAnimationCount(), 1);
    player.window.applyScrollConfig({ scrollEnabled: false });
    assert.equal(player.display.hidden, true);
    player.window.applyScrollConfig({ scrollEnabled: true });
    assert.equal(player.display.hidden, false);
    player.setFailure(false);
    player.setMessages([]);
    await player.window.requestDisplayInfoRefresh();
    assert.equal(player.display.hidden, true);
});
