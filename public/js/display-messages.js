(function () {
    const display = document.getElementById('display');
    const track = document.getElementById('displayMessage');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let messages = [];
    let signature = '';
    let config = {};
    let animation;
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

    function stop() {
        if (animation) {
            animation.cancel();
            animation = null;
        }
    }

    function play() {
        stop();
        const sessionHidden = display.dataset.sessionGuard && document.getElementById(display.dataset.sessionGuard).hidden;
        display.hidden = sessionHidden || !config.scrollEnabled || !messages.length;
        if (display.hidden) {
            track.replaceChildren();
            return;
        }
        const ordered = config.scrollOrderMode === 'random' ? shuffleByPriority(messages) : messages;
        track.replaceChildren(...ordered.map(message => {
            const item = document.createElement('span');
            item.className = 'displayPs';
            item.dir = 'auto';
            item.textContent = message.post.replace(/\s+/g, ' ').trim();
            return item;
        }));
        if (reducedMotion.matches) return;
        const width = track.getBoundingClientRect().width;
        const viewportWidth = display.clientWidth;
        if (!width || !viewportWidth) return;
        const delay = Math.min(50, Math.max(5, Number(config.scrollDelayMs) || 10));
        animation = track.animate(
            [{ transform: `translate(${-width}px, -50%)` }, { transform: `translate(${viewportWidth}px, -50%)` }],
            { duration: (width + viewportWidth) * delay, easing: 'linear' }
        );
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
                play();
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
    window.applyScrollConfig = function (next) {
        config = {
            scrollEnabled: next.scrollEnabled !== false,
            scrollDelayMs: next.scrollDelayMs || ({ slow: 20, fast: 5 }[next.scrollSpeed] || 10),
            scrollOrderMode: next.scrollOrderMode || 'random'
        };
        document.body.classList.toggle('scroll-display-off', !config.scrollEnabled);
        const colors = { mint: '#6fffd7', amber: '#ffcc66', rose: '#ff9dbb' };
        document.documentElement.style.setProperty('--scroll-text-color',
            next.scrollTextColorCustom || colors[next.scrollTextColor] || '');
        document.documentElement.style.setProperty('--scroll-text-size', (Number(next.scrollTextSizePx) || 18) + 'px');
        document.documentElement.style.setProperty('--scroll-text-weight', String(next.scrollTextWeight || '400'));
        document.documentElement.style.setProperty('--scroll-text-spacing', (Number(next.scrollTextSpacing) || 0) + 'px');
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
