(function (root) {
    'use strict';

    const controllers = new Set();

    function attach(host, settings) {
        const doc = host.ownerDocument;
        const view = doc.defaultView;
        let gesture = null;
        let blockedCard = null;
        let blockedUntil = 0;
        let frame = 0;
        let single = null;
        const now = () => view.performance.now();
        const distance = touches => Math.hypot(touches[1].clientX - touches[0].clientX,
            touches[1].clientY - touches[0].clientY);

        function restoreImage(g) {
            g.animation?.cancel();
            g.overlay?.remove();
            if (g.opacity) g.image.style.setProperty('opacity', g.opacity, g.opacityPriority);
            else g.image.style.removeProperty('opacity');
            g.overlay = null;
        }

        function finish() {
            single = null;
            if (!gesture) return;
            view.cancelAnimationFrame(frame);
            frame = 0;
            const g = gesture;
            gesture = null;
            if (g.overlay) restoreImage(g);
            for (const [key, value, priority] of g.saved) {
                if (value) g.card.style.setProperty(key, value, priority);
                else g.card.style.removeProperty(key);
            }
            g.card.removeAttribute('data-image-pinching');
            blockedUntil = now() + 500;
        }

        function local(touches, g) {
            const rect = g.image.getBoundingClientRect();
            return {
                x: ((touches[0].clientX + touches[1].clientX) / 2 - rect.left) * g.width / rect.width - g.insetX,
                y: ((touches[0].clientY + touches[1].clientY) / 2 - rect.top) * g.height / rect.height - g.insetY
            };
        }

        function paint(g, scale, point) {
            const w = g.renderWidth * scale;
            const h = g.renderHeight * scale;
            const bound = (value, size, rendered) => Math.max(Math.min(0, size - rendered),
                Math.min(Math.max(0, size - rendered), value));
            const x = bound(point.x + (g.baseX - g.origin.x) * scale, g.contentWidth, w);
            const y = bound(point.y + (g.baseY - g.origin.y) * scale, g.contentHeight, h);
            g.overlay.style.backgroundSize = `${w}px ${h}px, 100% 100%`;
            g.overlay.style.backgroundPosition = `${x}px ${y}px, 0 0`;
        }

        function begin(touches, image, look) {
            const css = view.getComputedStyle(image);
            const n = key => parseFloat(css[key]) || 0;
            const insetX = n('borderLeftWidth') + n('paddingLeft');
            const insetY = n('borderTopWidth') + n('paddingTop');
            const extraX = insetX + n('borderRightWidth') + n('paddingRight');
            const extraY = insetY + n('borderBottomWidth') + n('paddingBottom');
            const width = n('width') + (css.boxSizing === 'border-box' ? 0 : extraX);
            const height = n('height') + (css.boxSizing === 'border-box' ? 0 : extraY);
            const contentWidth = width - extraX;
            const contentHeight = height - extraY;
            if (contentWidth <= 0 || contentHeight <= 0) return;
            const fit = css.objectFit;
            let ratio = fit === 'cover' ? Math.max(contentWidth / image.naturalWidth, contentHeight / image.naturalHeight)
                : Math.min(contentWidth / image.naturalWidth, contentHeight / image.naturalHeight);
            if (fit === 'none') ratio = 1;
            if (fit === 'scale-down') ratio = Math.min(1, ratio);
            const renderWidth = fit === 'fill' ? contentWidth : image.naturalWidth * ratio;
            const renderHeight = fit === 'fill' ? contentHeight : image.naturalHeight * ratio;
            const positions = css.objectPosition.split(/\s+/);
            const position = (value, free) => value.endsWith('%') ? free * parseFloat(value) / 100 : parseFloat(value);
            const baseX = position(positions[0], contentWidth - renderWidth);
            const baseY = position(positions[1] || '50%', contentHeight - renderHeight);
            if (!Number.isFinite(baseX) || !Number.isFinite(baseY)) {
                view.console.warn('Unable to zoom a product image with an unsupported crop position.');
                return;
            }
            const card = image.closest('.item');
            const cardStyle = view.getComputedStyle(card);
            const saved = ['transform', 'translate', 'scale', 'rotate'].map(key =>
                [key, card.style.getPropertyValue(key), card.style.getPropertyPriority(key)]);
            for (const [key] of saved) card.style.setProperty(key, cardStyle[key] || 'none', 'important');
            card.setAttribute('data-image-pinching', 'on');
            gesture = {
                image, card, look, width, height, contentWidth, contentHeight, insetX, insetY,
                renderWidth, renderHeight, baseX, baseY, saved, css,
                ids: touches.map(touch => touch.identifier), start: distance(touches),
                opacity: image.style.getPropertyValue('opacity'),
                opacityPriority: image.style.getPropertyPriority('opacity')
            };
            gesture.origin = local(touches, gesture);
            blockedCard = card;
            blockedUntil = Infinity;
        }

        function start(event) {
            if (event.touches.length === 1) {
                const touch = event.touches[0];
                single = { x: touch.clientX, y: touch.clientY, scroll: host.scrollTop, moved: false };
                return;
            }
            if (event.touches.length !== 2 || doc.hidden || event.cancelable === false ||
                (single && (single.moved || single.scroll !== host.scrollTop))) return;
            const look = settings();
            if (!look.imagePinchZoom) return;
            const touches = Array.from(event.touches);
            const image = touches[0].target;
            if (image !== touches[1].target || !image.matches?.('.item img') ||
                !host.contains(image) || !image.complete || !image.naturalWidth || !distance(touches)) return;
            finish();
            begin(touches, image, look);
            if (gesture) event.preventDefault();
        }

        function draw(time) {
            frame = 0;
            const g = gesture;
            if (!g || g.ending || doc.hidden || !host.contains(g.image)) return finish();
            const fps = view.powerSaver?.limits?.().fps || 60;
            if (g.lastFrame !== undefined && time - g.lastFrame < 1000 / fps) {
                frame = view.requestAnimationFrame(draw);
                return;
            }
            g.lastFrame = time;
            paint(g, g.pending.scale, g.pending.point);
        }

        function move(event) {
            if (!gesture) {
                if (single && event.touches.length === 1) {
                    const touch = event.touches[0];
                    if (Math.hypot(touch.clientX - single.x, touch.clientY - single.y) > 8) single.moved = true;
                }
                return;
            }
            if (event.cancelable === false) return finish();
            event.preventDefault();
            const g = gesture;
            if (g.ending) return;
            if (doc.hidden || !host.contains(g.image) || !settings().imagePinchZoom) return finish();
            const touches = g.ids.map(id => Array.from(event.touches).find(touch => touch.identifier === id));
            if (touches.some(touch => !touch)) return;
            const gap = distance(touches);
            if (!g.overlay && gap - g.start < g.look.imagePinchThreshold) return;
            if (!g.overlay) {
                const overlay = doc.createElement('span');
                overlay.className = 'productImageZoom';
                overlay.setAttribute('aria-hidden', 'true');
                Object.assign(overlay.style, {
                    left: g.image.offsetLeft + 'px', top: g.image.offsetTop + 'px',
                    width: g.width + 'px', height: g.height + 'px',
                    padding: g.css.padding, borderRadius: g.css.borderRadius,
                    boxSizing: 'border-box', opacity: g.css.opacity, filter: g.css.filter, zIndex: g.css.zIndex,
                    backgroundImage: `url(${JSON.stringify(g.image.currentSrc || g.image.src)}), linear-gradient(${g.css.backgroundColor}, ${g.css.backgroundColor})`,
                    backgroundOrigin: 'content-box, border-box', backgroundClip: 'content-box, border-box'
                });
                g.image.after(overlay);
                g.overlay = overlay;
                paint(g, 1, g.origin);
                g.image.style.setProperty('opacity', '0', 'important');
            }
            g.pending = { scale: Math.max(1, Math.min(g.look.imagePinchMax, gap / g.start)), point: local(touches, g) };
            if (!frame) frame = view.requestAnimationFrame(draw);
        }

        function end(event) {
            if (!event.touches.length) single = null;
            const g = gesture;
            if (!g) return;
            if (event.cancelable !== false) event.preventDefault();
            if (event.type === 'touchcancel') return finish();
            g.released = event.touches.length === 0;
            if (g.ending) {
                if (g.released && g.done) finish();
                return;
            }
            if (event.touches.length >= 2 && g.ids.every(id =>
                Array.from(event.touches).some(touch => touch.identifier === id))) return;
            g.ending = true;
            view.cancelAnimationFrame(frame);
            frame = 0;
            const complete = () => {
                if (gesture !== g) return;
                if (g.overlay) restoreImage(g);
                g.done = true;
                if (g.released) finish();
            };
            const animate = !doc.hidden && doc.body.dataset.shopMotion !== 'off' && !view.powerSaver?.resting &&
                view.powerSaver?.level !== 'saver' && !view.matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (!g.overlay?.animate || !animate || !g.look.imagePinchResetMs) return complete();
            const from = { backgroundSize: g.overlay.style.backgroundSize, backgroundPosition: g.overlay.style.backgroundPosition };
            paint(g, 1, g.origin);
            g.animation = g.overlay.animate([from,
                { backgroundSize: g.overlay.style.backgroundSize, backgroundPosition: g.overlay.style.backgroundPosition }],
            { duration: view.powerSaver?.level === 'eco' ? Math.min(120, g.look.imagePinchResetMs) : g.look.imagePinchResetMs,
                easing: 'ease-out' });
            g.animation.onfinish = complete;
        }

        const options = { capture: true, passive: false };
        host.addEventListener('touchstart', start, options);
        host.addEventListener('touchmove', move, options);
        doc.addEventListener('touchend', end, options);
        doc.addEventListener('touchcancel', end, options);
        const observer = new view.MutationObserver(() => {
            if (gesture && !host.contains(gesture.image)) finish();
        });
        observer.observe(host, { childList: true, subtree: true });
        const controller = {
            reset: finish,
            blocksClick: event => event.detail !== 0 && now() < blockedUntil &&
                event.target.closest?.('.item') === blockedCard,
            destroy() {
                finish();
                observer.disconnect();
                host.removeEventListener('touchstart', start, options);
                host.removeEventListener('touchmove', move, options);
                doc.removeEventListener('touchend', end, options);
                doc.removeEventListener('touchcancel', end, options);
                controllers.delete(controller);
            }
        };
        controllers.add(controller);
        return controller;
    }

    const api = { attach, refresh: () => controllers.forEach(controller => controller.reset()),
        blocksClick: event => Array.from(controllers).some(controller => controller.blocksClick(event)) };
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        return;
    }
    root.productImageZoom = api;
    const doc = root.document;
    // Register before card click handlers, including their capturing tap animations.
    doc.addEventListener('click', event => {
        if (!api.blocksClick(event)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
    root.addEventListener('load', () => {
        const host = doc.getElementById('productsDiv');
        if (host) attach(host, () => root.productCards.resolve(root.latestUiConfig?.productCards));
    });
    root.addEventListener('resize', api.refresh);
    doc.addEventListener('visibilitychange', () => { if (doc.hidden) api.refresh(); });
}(typeof window === 'undefined' ? {} : window));
