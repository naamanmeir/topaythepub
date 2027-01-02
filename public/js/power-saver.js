// One place that decides how much the animations may cost. Load it before the other scripts.
(function (root) {
    const modes = [['auto', 'אוטומטי (מומלץ)'], ['eco', 'חסכוני'], ['saver', 'חיסכון מרבי'], ['full', 'מלא']];
    const defaults = { mode: 'auto', idle: 30 };
    // What the animation canvas may use in each level.
    const limits = {
        full: { fps: 60, scale: 2, items: 80 },
        eco: { fps: 30, scale: 1.5, items: 40 },
        saver: { fps: 24, scale: 1, items: 20 }
    };

    function valid(settings) {
        return Boolean(settings) && typeof settings === 'object' && !Array.isArray(settings) &&
            Object.entries(settings).every(([key, value]) =>
                (key === 'mode' && modes.some(([mode]) => mode === value)) ||
                (key === 'idle' && typeof value === 'number' && value >= 0 && value <= 600));
    }

    function levelFor(mode, device = {}) {
        if (Object.hasOwn(limits, mode)) return mode;
        const { battery, saveData, reducedMotion } = device;
        const low = battery && !battery.charging && battery.level <= 0.2;
        return low || saveData || reducedMotion ? 'saver' : 'eco';
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { modes, defaults, limits, valid, levelFor };
        return;
    }

    const document = root.document;
    const html = document.documentElement;
    const reducedMotion = root.matchMedia?.('(prefers-reduced-motion: reduce)');
    const paused = new Set();
    let settings = { ...defaults };
    let battery;
    let level;
    let resting = false;
    let activeAt = Date.now();
    let idleTimer;

    const style = document.createElement('style');
    // These repaint on every frame for as long as the page is open, or blur whatever is behind them.
    style.textContent = `
html:is([data-power="eco"], [data-power="saver"]) :is(.animColor1, .animColor2) { animation: none !important; }
html:is([data-power="eco"], [data-power="saver"]) body[data-bg-mode="animated"]::before { animation: none !important; }
html:is([data-power="eco"], [data-power="saver"]) [data-forum-decor] :is(.messageBoardWindow, .forumPreview) .posts { animation: none !important; }
html:is([data-power="eco"], [data-power="saver"]) *, html:is([data-power="eco"], [data-power="saver"]) *::before,
html:is([data-power="eco"], [data-power="saver"]) *::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
html[data-power="saver"] *:not(.pageLoader *), html[data-power="saver"] *:not(.pageLoader *)::before,
html[data-power="saver"] *:not(.pageLoader *, [data-loading])::after { animation-iteration-count: 1 !important; }`;
    (document.head || html).append(style);

    function pause(animation) {
        if (animation.playState !== 'running' || animation.effect?.getTiming().iterations !== Infinity) return;
        animation.pause();
        paused.add(animation);
    }

    function rest(next) {
        if (next === resting) return;
        resting = next;
        html.classList.toggle('power-rest', resting);
        if (resting) document.getAnimations?.().forEach(pause);
        else {
            // A removed animation is no longer "paused" and must not be restarted.
            paused.forEach(animation => { if (animation.playState === 'paused') animation.play(); });
            paused.clear();
        }
    }

    // One timer for the idle wait; activity only moves the time it counts from.
    function watch() {
        clearTimeout(idleTimer);
        idleTimer = 0;
        if (document.hidden) return rest(true);
        if (level === 'full' || !settings.idle) return rest(false);
        const left = settings.idle * 1000 - (Date.now() - activeAt);
        rest(left <= 0);
        if (left > 0) idleTimer = setTimeout(watch, left);
    }

    function active() {
        activeAt = Date.now();
        if (resting || !idleTimer) watch();
    }

    function apply() {
        level = levelFor(settings.mode, { battery, saveData: root.navigator?.connection?.saveData,
            reducedMotion: reducedMotion?.matches });
        html.dataset.power = level;
        watch();
    }

    root.powerSaver = {
        modes,
        defaults,
        get level() { return level; },
        get resting() { return resting; },
        limits: () => limits[level],
        configure(saved) {
            settings = { ...defaults, ...(valid(saved) ? saved : {}) };
            apply();
        }
    };

    for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll']) {
        root.addEventListener(type, active, { passive: true, capture: true });
    }
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) activeAt = Date.now();
        watch();
    });
    // Animations that begin during a rest are frozen too.
    document.addEventListener('animationstart', event => {
        if (resting) event.target.getAnimations?.({ subtree: true }).forEach(pause);
    }, true);
    reducedMotion?.addEventListener?.('change', apply);
    // Only some browsers report the battery.
    root.navigator?.getBattery?.().then(found => {
        battery = found;
        found.addEventListener('levelchange', apply);
        found.addEventListener('chargingchange', apply);
        apply();
    }).catch(error => console.warn('Battery state is unavailable:', error));
    apply();
}(typeof window === 'undefined' ? globalThis : window));
