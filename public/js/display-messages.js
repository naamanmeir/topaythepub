(function () {
    const display = document.getElementById('display');
    const track = document.getElementById('displayMessage');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let messages = [];
    let signature = '';
    let config = {};
    let animations = [];
    let timer;
    let position = 0;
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
        typewriter: ['none', 'none']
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

    // Shows one message at a time: appear, hold (panning if too wide), disappear.
    function present(item, effect, holdMs, done) {
        track.replaceChildren(item);
        const name = effect === 'mix' ? Object.keys(effects)[Math.floor(Math.random() * Object.keys(effects).length)] :
            effects[effect] ? effect : 'fade';
        const shown = reducedMotion.matches ? 'fade' : name;
        const fade = config.scrollFadeMs;
        const overflow = reducedMotion.matches ? 0 :
            Math.max(0, (item.getBoundingClientRect?.().width || 0) - display.clientWidth + 24);
        const hold = Math.max(holdMs, overflow * 15);
        const total = hold + fade * 2;
        const [from, to] = effects[shown];
        const start = overflow ? (window.getComputedStyle?.(item).direction === 'ltr' ? 1 : -1) * overflow / 2 : 0;
        const at = (x, transform) => `translateX(${x}px)` + (transform === 'none' ? '' : ' ' + transform);
        const typing = shown === 'typewriter';
        const clip = value => typing ? { clipPath: value } : {};
        const closed = window.getComputedStyle?.(item).direction === 'ltr' ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)';
        const animation = item.animate([
            { opacity: typing ? 1 : 0, transform: at(start, from), offset: 0, ...clip(closed),
                easing: shown === 'bounce' ? 'cubic-bezier(.3, 1.7, .5, 1)' : typing ? 'steps(30, end)' : 'ease-out' },
            { opacity: 1, transform: at(start, 'none'), offset: fade / total, ...clip('inset(0 0 0 0)'), easing: 'linear' },
            { opacity: 1, transform: at(-start, 'none'), offset: 1 - fade / total, ...clip('inset(0 0 0 0)'), easing: 'ease-in' },
            { opacity: 0, transform: at(-start, to), offset: 1, ...clip('inset(0 0 0 0)') }
        ], { duration: total, fill: 'both' });
        animations = [animation];
        animation.onfinish = () => { timer = setTimeout(done, config.scrollGapMs); };
    }

    function play() {
        stop();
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
        if (announcement) {
            present(createItem(announcement), config.scrollEventEffect, config.scrollEventSeconds * 1000, () => {
                announcements.shift();
                play();
            });
            return;
        }
        const ordered = prioritized();
        if (single) {
            position %= ordered.length;
            present(createItem(ordered[position].post), config.scrollEffect, config.scrollHoldSec * 1000, () => {
                position++;
                play();
            });
            return;
        }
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
        animation.onfinish = play;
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
                messages = next;
                signature = nextSignature;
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
        if (!config.scrollEventsEnabled || typeof text !== 'string' || !text.trim() || announcements.length >= 5) return;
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
        const anchor = document.getElementById(next.scrollLocation === 'bottom' ? 'divFooter' : 'divTopMenu');
        if (fullPage && anchor) fullPage.insertBefore(display, anchor);
        play();
    };

    window.addEventListener('load', () => {
        window.applyScrollConfig(window.shopUiConfig || { scrollEnabled: true });
        refresh();
        setInterval(refresh, 10000);
    });
    window.addEventListener('resize', play);
    reducedMotion.addEventListener('change', play);
})();
