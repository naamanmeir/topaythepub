(function (root) {
    'use strict';

    const active = new Set();
    let frame = null;
    let last = 0;
    let pageActive = true;

    function hasVisibleActive() {
        for (const handle of active) if (handle.visible()) return true;
        return false;
    }

    function schedule() {
        if (frame !== null || !pageActive || document.hidden || root.powerSaver?.resting) return;
        if (hasVisibleActive()) frame = root.requestAnimationFrame(tick);
    }

    function tick(now) {
        frame = null;
        if (!pageActive || document.hidden || root.powerSaver?.resting) return;
        const fps = Math.min(24, Math.max(1, root.powerSaver?.limits()?.fps || 24));
        if (now - last >= 1000 / fps) {
            last = now;
            for (const handle of active) if (handle.visible()) handle.refresh();
        }
        schedule();
    }

    root.createAudioPlayhead = function (marker, position, visible) {
        const handle = {
            visible,
            refresh() {
                if (document.hidden) return;
                const fraction = position();
                const hidden = !Number.isFinite(fraction) || fraction < 0 || fraction > 1;
                if (marker.hidden !== hidden) marker.hidden = hidden;
                if (!hidden) {
                    const left = `${fraction * 100}%`;
                    if (marker.style.left !== left) marker.style.left = left;
                }
            },
            start() {
                active.add(handle);
                handle.refresh();
                schedule();
            },
            stop() {
                active.delete(handle);
                handle.refresh();
                if (frame !== null && !hasVisibleActive()) {
                    root.cancelAnimationFrame(frame);
                    frame = null;
                }
            },
            dispose() { handle.stop(); }
        };
        return handle;
    };

    document.addEventListener('visibilitychange', () => {
        if (document.hidden && frame !== null) {
            root.cancelAnimationFrame(frame);
            frame = null;
        } else schedule();
    });
    for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll']) {
        root.addEventListener(type, schedule, { passive: true, capture: true });
    }
    root.addEventListener('pagehide', () => {
        pageActive = false;
        if (frame !== null) root.cancelAnimationFrame(frame);
        frame = null;
    });
    root.addEventListener('pageshow', () => { pageActive = true; schedule(); });
}(window));
