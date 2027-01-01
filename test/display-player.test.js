const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function createPlayer() {
    let response = [];
    let fail = false;
    let animationCount = 0;
    let lastAnimation;
    const errors = [];
    const media = { matches: false, addEventListener(type, handler) { this.handler = handler; } };
    const track = {
        children: [],
        replaceChildren(...children) { this.children = children; },
        getBoundingClientRect() { return { width: 120 }; },
        animate(frames, options) {
            animationCount++;
            lastAnimation = { frames, options, cancel() {} };
            return lastAnimation;
        }
    };
    const display = { hidden: true, clientWidth: 320, dataset: {} };
    const guard = { hidden: true };
    const requests = [];
    const document = {
        body: { classList: { toggle() {} } },
        documentElement: { style: { setProperty() {} } },
        getElementById(id) {
            return {
                display,
                displayMessage: track,
                divFullPage: { insertBefore() {} },
                divTopMenu: {},
                divFooter: {},
                personalShop: guard
            }[id];
        },
        createElement() {
            return { animate: (frames, options) => track.animate(frames, options) };
        }
    };
    const window = {
        matchMedia: () => media,
        addEventListener() {}
    };
    const context = {
        window, document,
        fetch: async (url, options) => {
            requests.push({ url, options });
            if (fail) throw new Error('offline');
            return { ok: true, json: async () => response };
        },
        console: { error: (...args) => errors.push(args) },
        setInterval() {},
        setTimeout: callback => setTimeout(callback, 0),
        clearTimeout
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/display-messages.js'), 'utf8'), context);
    return {
        window, display, track, media, errors, guard, requests,
        setMessages(value) { response = value; },
        setFailure(value) { fail = value; },
        getAnimationCount() { return animationCount; },
        getAnimation() { return lastAnimation; }
    };
}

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
