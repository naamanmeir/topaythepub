(function () {
    const display = document.getElementById('display');
    const track = document.getElementById('displayMessage');
    const muteButton = document.getElementById('displayMessagesToggle');
    const storageKey = 'shopMessagesMuted';
    let muted = false;
    let preferenceError = '';
    if (muteButton) {
        try {
            const saved = window.localStorage.getItem(storageKey);
            if (saved !== null && saved !== '0' && saved !== '1') throw new Error('Invalid message visibility preference');
            muted = saved === '1';
        } catch (error) {
            console.warn('Unable to read message visibility preference:', error);
            preferenceError = muteButton.dataset.loadError || 'Unable to read the saved message preference.';
        }
        display.dataset.messageToggle = 'on';
    }
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let messages = [];
    let signature = '';
    let config = {};
    let animations = [];
    let timer;
    let position = 0;
    // One pass over the messages, so a random order is not redrawn at every turn.
    let round = null;
    // Pinned since the last load: these are shown first.
    let fresh = [];
    // The zoom effect takes turns: grows away, then shrinks away.
    let zoomedOut = false;
    const announcements = [];
    let requestInFlight = false;
    let refreshPending = false;

    function shuffleByPriority(items) {
        const groups = new Map();
        items.forEach(item => {
            const priority = Number(item.display_priority) || 0;
            if (!groups.has(priority)) groups.set(priority, []);
            groups.get(priority).push(item);
        });
        return Array.from(groups.keys()).sort((a, b) => b - a).flatMap(priority => {
            const group = groups.get(priority);
            for (let i = group.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [group[i], group[j]] = [group[j], group[i]];
            }
            return group;
        });
    }

    const effects = {
        fade: ['none', 'none'],
        slide: ['translateY(110%)', 'translateY(-110%)'],
        zoom: ['scale(.4)', 'scale(1.35)'],
        flip: ['rotateX(90deg)', 'rotateX(-90deg)'],
        bounce: ['scale(.2)', 'translateY(110%)'],
        typewriter: ['none', 'none'],
        drop: ['translateY(-140%)', 'translateY(140%)'],
        swing: ['rotate(-22deg) translateY(-80%)', 'rotate(22deg) translateY(80%)'],
        spin: ['rotate(-360deg) scale(0)', 'rotate(360deg) scale(0)'],
        grow: ['translateY(60%) scale(1, 0)', 'scale(1.2, 0)'],
        breeze: ['translateX(-45%) skewX(25deg)', 'translateX(45%) skewX(-25deg)'],
        heartbeat: ['scale(.2)', 'scale(1.7)'],
        dance: ['translateX(-50%) rotate(-18deg)', 'translateX(50%) rotate(18deg)'],
        hop: ['translateY(130%) scale(.7)', 'translateY(-130%) scale(.7)'],
        disco: ['rotateY(270deg) scale(.3)', 'rotateY(-270deg) scale(.3)']
    };
    // Movement while a message is up. It uses properties that the entrance and exit leave alone.
    const idle = {
        breeze: [1600, [{ rotate: '-1.5deg' }, { rotate: '1.5deg' }, { rotate: '-1.5deg' }]],
        heartbeat: [1100, [1, 1.14, 1, 1.09, 1, 1].map(scale => ({ scale }))],
        dance: [900, [['0 0', '0deg'], ['-6px -3px', '-4deg'], ['0 0', '0deg'], ['6px -3px', '4deg'], ['0 0', '0deg']]
            .map(([translate, rotate]) => ({ translate, rotate }))],
        hop: [800, [{ translate: '0 0', scale: '1 1' }, { translate: '0 -18%', scale: '.96 1.06' }, { translate: '0 0', scale: '1.06 .92' },
            { translate: '0 0', scale: '1 1' }]],
        disco: [2400, [0, 90, 180, 270, 360].map(turn => ({ filter: `hue-rotate(${turn}deg) saturate(2)` }))]
    };

    function clamp(value, min, max, fallback) {
        const number = value === '' || value === null || value === undefined ? NaN : Number(value);
        return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
    }

    function stop() {
        animations.forEach(animation => animation.cancel());
        animations = [];
        if (timer) clearTimeout(timer);
        timer = null;
    }

    function updateMuteButton() {
        if (!muteButton) return;
        display.dataset.messagesMuted = muted ? 'on' : 'off';
        muteButton.textContent = muted ? '⏸' : display.dataset.icon || '📣';
        muteButton.setAttribute('aria-pressed', String(muted));
        const label = muted ? muteButton.dataset.showLabel || 'Show messages' : muteButton.dataset.muteLabel || 'Hide messages';
        muteButton.title = preferenceError ? label + ' — ' + preferenceError : label;
        muteButton.setAttribute('aria-label', muteButton.title);
    }

    window.refreshDisplayLabels = updateMuteButton;
    muteButton?.addEventListener('click', () => {
        display.dataset.muteMotion = !document.hidden && !reducedMotion.matches &&
            document.body.dataset?.shopMotion !== 'off' && !window.powerSaver?.resting &&
            window.powerSaver?.level !== 'saver' ? 'on' : 'off';
        muted = !muted;
        preferenceError = '';
        try {
            window.localStorage.setItem(storageKey, muted ? '1' : '0');
        } catch (error) {
            console.warn('Unable to save message visibility preference:', error);
            preferenceError = muteButton.dataset.saveError || 'Unable to save this preference. It applies only to this page.';
        }
        play();
    });
    display.addEventListener('transitionend', event => {
        if (event.target !== display || event.propertyName !== 'width' || display.dataset.muteMotion !== 'on') return;
        display.dataset.muteMotion = 'off';
        // Recalculate message travel using the expanded viewport.
        if (!muted) play();
    });
    updateMuteButton();

    function createItem(text) {
        const item = document.createElement('span');
        item.className = 'displayPs';
        item.dir = 'auto';
        item.textContent = text.replace(/\s+/g, ' ').trim();
        return item;
    }

    function prioritized() {
        const priority = message => Number(message.display_priority) || 0;
        const ordered = config.scrollOrderMode === 'random' ? shuffleByPriority(messages) : messages;
        if (!ordered.length || config.scrollPriorityMode === 'all') return ordered;
        const highest = Math.max(...ordered.map(priority));
        const important = ordered.filter(message => priority(message) === highest);
        if (config.scrollPriorityMode === 'top' || important.length === ordered.length) return important;
        // Weighted: an important message comes back after every two others.
        const others = ordered.filter(message => priority(message) !== highest);
        const result = [];
        const rounds = Math.max(important.length, Math.ceil(others.length / 2));
        for (let i = 0; i < rounds; i++) {
            result.push(important[i % important.length], ...others.slice(i * 2, i * 2 + 2));
        }
        return result;
    }

    // Shows one message at a time: appear, slide to its end if too wide, hold, disappear.
    function present(item, effect, holdMs, done) {
        track.replaceChildren(item);
        const name = effect === 'mix' ? Object.keys(effects)[Math.floor(Math.random() * Object.keys(effects).length)] :
            effects[effect] ? effect : 'fade';
        const shown = reducedMotion.matches ? 'fade' : name;
        const fade = config.scrollFadeMs;
        const available = track.clientWidth || display.clientWidth;
        const overflow = reducedMotion.matches ? 0 :
            Math.max(0, (item.getBoundingClientRect?.().width || 0) - available + 24);
        const wait = overflow ? config.scrollLongStartSec * 1000 : 0;
        const pan = overflow / config.scrollLongPxPerSec * 1000;
        // The display time starts only after the last word has arrived.
        const total = fade * 2 + wait + pan + holdMs;
        const [from, to] = shown === 'zoom' && (zoomedOut = !zoomedOut) === false ?
            ['scale(1.8)', 'scale(.3)'] : effects[shown];
        const start = overflow ? (window.getComputedStyle?.(item).direction === 'ltr' ? 1 : -1) * overflow / 2 : 0;
        const at = (x, transform) => `translateX(${x}px)` + (transform === 'none' ? '' : ' ' + transform);
        const typing = shown === 'typewriter';
        const clip = value => typing ? { clipPath: value } : {};
        const closed = window.getComputedStyle?.(item).direction === 'ltr' ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)';
        const animation = item.animate([
            { opacity: typing ? 1 : 0, transform: at(start, from), offset: 0, ...clip(closed),
                easing: shown === 'bounce' ? 'cubic-bezier(.3, 1.7, .5, 1)' : typing ? 'steps(30, end)' : 'ease-out' },
            { opacity: 1, transform: at(start, 'none'), offset: fade / total, ...clip('inset(0 0 0 0)'), easing: 'linear' },
            ...(overflow ? [
                { opacity: 1, transform: at(start, 'none'), offset: (fade + wait) / total, ...clip('inset(0 0 0 0)'), easing: 'linear' },
                { opacity: 1, transform: at(-start, 'none'), offset: (fade + wait + pan) / total, ...clip('inset(0 0 0 0)'), easing: 'linear' }
            ] : []),
            { opacity: 1, transform: at(-start, 'none'), offset: 1 - fade / total, ...clip('inset(0 0 0 0)'), easing: 'ease-in' },
            { opacity: 0, transform: at(-start, to), offset: 1, ...clip('inset(0 0 0 0)') }
        ], { duration: total, fill: 'both' });
        animations = [animation];
        if (idle[shown]) {
            const [duration, frames] = idle[shown];
            animations.push(item.animate(frames, { duration, iterations: Infinity }));
        }
        animation.onfinish = () => { timer = setTimeout(done, config.scrollGapMs); };
    }

    function play() {
        stop();
        updateMuteButton();
        if (muted) {
            announcements.length = 0;
            fresh = [];
        }
        const sessionHidden = display.dataset.sessionGuard && document.getElementById(display.dataset.sessionGuard).hidden;
        const announcement = announcements[0];
        const single = Boolean(announcement) || config.scrollEffect !== 'scroll';
        document.body.classList.toggle('scroll-display-off', !config.scrollEnabled && !announcement);
        display.classList?.toggle('displayStage', single);
        display.classList?.toggle('displayAnnouncement', Boolean(announcement));
        display.hidden = sessionHidden || (!announcement && (!config.scrollEnabled || !messages.length));
        if (display.hidden) {
            track.replaceChildren();
            return;
        }
        if (muted) {
            track.replaceChildren();
            return;
        }
        if (announcement) {
            present(createItem(announcement), config.scrollEventEffect, config.scrollEventSeconds * 1000, () => {
                announcements.shift();
                play();
            });
            return;
        }
        if (single) {
            if (fresh.length) {
                present(createItem(fresh[0].post), config.scrollEffect, config.scrollHoldSec * 1000, () => {
                    fresh.shift();
                    play();
                });
                return;
            }
            round = round || prioritized();
            position %= round.length;
            present(createItem(round[position].post), config.scrollEffect, config.scrollHoldSec * 1000, () => {
                if (++position >= round.length) {
                    position = 0;
                    round = null;
                }
                play();
            });
            return;
        }
        const isFresh = message => fresh.some(item => item.postid === message.postid);
        const rest = prioritized().filter(message => !isFresh(message));
        // The first to enter is at the right end when moving right, and at the left end when moving left.
        const ordered = config.scrollDirection === 'left' ? [...rest, ...fresh] : [...fresh, ...rest];
        track.replaceChildren(...ordered.map(message => createItem(message.post)));
        if (reducedMotion.matches) return;
        const width = track.getBoundingClientRect().width;
        const viewportWidth = display.clientWidth;
        if (!width || !viewportWidth) return;
        const edges = [`translate(${-width}px, -50%)`, `translate(${viewportWidth}px, -50%)`];
        if (config.scrollDirection === 'left') edges.reverse();
        const animation = track.animate(edges.map(transform => ({ transform })),
            { duration: (width + viewportWidth) * config.scrollDelayMs, easing: 'linear' });
        animations = [animation];
        animation.onfinish = () => {
            fresh = [];
            play();
        };
    }

    async function refresh() {
        if (display.dataset.sessionGuard && document.getElementById(display.dataset.sessionGuard).hidden) return;
        if (requestInFlight) {
            refreshPending = true;
            return;
        }
        requestInFlight = true;
        try {
            const method = display.dataset.method || 'POST';
            const response = await fetch(display.dataset.endpoint || '/client/getDisplayInfo/', {
                method,
                ...(method === 'POST' ? {
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: 1 })
                } : {}),
                cache: 'no-store'
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const data = await response.json();
            if (!Array.isArray(data)) throw new Error('Invalid display messages');
            const next = data.filter(item => typeof item.post === 'string' && item.post.trim());
            const nextSignature = JSON.stringify(next);
            if (nextSignature !== signature) {
                if (signature) {
                    const known = new Set(messages.map(message => message.postid));
                    const current = new Set(next.map(message => message.postid));
                    fresh = [...fresh.filter(message => current.has(message.postid)),
                        ...next.filter(message => !known.has(message.postid))];
                }
                messages = next;
                signature = nextSignature;
                round = null;
                if (!announcements.length) play();
            } else if (display.hidden) {
                play();
            }
        } catch (error) {
            console.error('Unable to load display messages:', error);
        } finally {
            requestInFlight = false;
            if (refreshPending) {
                refreshPending = false;
                refresh();
            }
        }
    }

    window.requestDisplayInfoRefresh = refresh;
    window.showDisplayAnnouncement = function (text) {
        if (muted || !config.scrollEventsEnabled || typeof text !== 'string' || !text.trim() || announcements.length >= 5) return;
        announcements.push(text);
        if (announcements.length === 1) play();
    };
    window.applyScrollConfig = function (next) {
        config = {
            scrollEnabled: next.scrollEnabled !== false,
            scrollDelayMs: clamp(next.scrollDelayMs, 5, 50, { slow: 20, fast: 5 }[next.scrollSpeed] || 10),
            scrollOrderMode: next.scrollOrderMode || 'random',
            scrollEffect: next.scrollEffect || 'scroll',
            scrollDirection: next.scrollDirection || 'right',
            scrollFadeMs: clamp(next.scrollFadeMs, 200, 5000, 1000),
            scrollHoldSec: clamp(next.scrollHoldSec, 1, 60, 6),
            scrollGapMs: clamp(next.scrollGapMs, 0, 10000, 300),
            scrollLongPxPerSec: clamp(next.scrollLongPxPerSec, 20, 200, 60),
            scrollLongStartSec: clamp(next.scrollLongStartSec, 0, 10, 1),
            scrollPriorityMode: next.scrollPriorityMode || 'all',
            scrollEventsEnabled: next.scrollEventsEnabled !== false,
            scrollEventEffect: next.scrollEventEffect || 'bounce',
            scrollEventSeconds: clamp(next.scrollEventSeconds, 2, 60, 8)
        };
        const colors = { mint: '#6fffd7', amber: '#ffcc66', rose: '#ff9dbb' };
        document.documentElement.style.setProperty('--scroll-text-color',
            next.scrollTextColorCustom || colors[next.scrollTextColor] || '');
        document.documentElement.style.setProperty('--scroll-text-size', (Number(next.scrollTextSizePx) || 18) + 'px');
        document.documentElement.style.setProperty('--scroll-text-weight', String(next.scrollTextWeight || '400'));
        document.documentElement.style.setProperty('--scroll-text-spacing', (Number(next.scrollTextSpacing) || 0) + 'px');
        window.shopThemes?.applyBorder(display, next.scrollBorder);
        const fullPage = document.getElementById('divFullPage');
        const messageRow = document.getElementById('messageGreetingRow');
        const anchor = document.getElementById(next.scrollLocation === 'bottom' ? 'divFooter' : 'divTopMenu');
        if (fullPage && anchor) {
            const host = next.scrollLocation !== 'bottom' && messageRow ? messageRow : fullPage;
            host.insertBefore(display, anchor);
        }
        round = null;
        play();
    };

    window.addEventListener('load', () => {
        window.applyScrollConfig(window.shopUiConfig || { scrollEnabled: true });
        refresh();
        let rested = 0;
        // Nothing is fetched for a hidden page, and a resting one asks a third as often.
        setInterval(() => {
            if (document.hidden || (window.powerSaver?.resting && ++rested % 3)) return;
            refresh();
        }, 10000);
        document.addEventListener?.('visibilitychange', () => {
            if (document.hidden) display.dataset.muteMotion = 'off';
            else refresh();
        });
    });
    window.addEventListener('resize', play);
    reducedMotion.addEventListener('change', play);
})();
