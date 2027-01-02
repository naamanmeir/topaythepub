// The product list's own scrollbar: native ones can be neither styled nor dragged on most phones.
(function (root) {
    'use strict';

    // Where the thumb sits for a scroll position, and the scroll position for a dragged thumb.
    function measure({ view, total, top }, track, least) {
        if (total <= view + 1 || track <= 0) return null;
        const size = Math.min(track, Math.max(least, track * view / total));
        const room = track - size;
        return { size, offset: room * Math.min(1, Math.max(0, top / (total - view))),
            scrollFor: offset => (total - view) * Math.min(1, Math.max(0, room ? offset / room : 0)) };
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { measure };
        return;
    }

    const doc = root.document;
    const rails = new Map();

    function attach(list) {
        const rail = doc.createElement('div');
        const thumb = doc.createElement('div');
        rail.className = 'scrollRail';
        rail.setAttribute('aria-hidden', 'true');
        thumb.className = 'scrollThumb';
        rail.append(thumb);
        list.after(rail);
        const hints = list.id === 'productsDiv'
            ? [['productsScrollHint', 1], ['productsScrollUpHint', -1]].map(([id, direction]) =>
                ({ node: doc.getElementById(id), direction })).filter(hint => hint.node)
            : [];
        for (const { node, direction } of hints) {
            if (!node.textContent.trim()) node.textContent = doc.documentElement.lang === 'en'
                ? direction > 0 ? 'Scroll for more items ↓' : 'Scroll back to items ↑'
                : direction > 0 ? 'גללו לעוד מוצרים ↓' : 'גללו חזרה למוצרים ↑';
            node.addEventListener('click', () => {
                list.scrollBy({ top: direction * Math.max(1, Math.floor(list.clientHeight * 0.75)), behavior: 'auto' });
                root.resetAutoLogout?.();
            });
        }
        let frame = 0;
        let idle;
        let grab = null;

        const read = () => measure({ view: list.clientHeight, total: list.scrollHeight, top: list.scrollTop },
            rail.clientHeight, Number(list.closest('[data-cards-scroll]')?.dataset.cardsScrollMin) || 56);

        function place() {
            frame = 0;
            if (doc.hidden) {
                hints.forEach(({ node }) => { node.hidden = true; });
                return;
            }
            const overflowing = list.scrollHeight > list.clientHeight + 2;
            const above = overflowing && list.scrollTop > 2;
            const below = overflowing && list.scrollHeight - list.clientHeight - list.scrollTop > 2;
            let shown = 0;
            let needed = 24;
            for (const { node, direction } of hints) {
                node.hidden = list.clientHeight < 48 || !(direction > 0 ? below : above);
                if (!node.hidden) {
                    const height = node.offsetHeight;
                    if (list.clientHeight < height + 16) {
                        node.hidden = true;
                        continue;
                    }
                    shown++;
                    needed += height;
                    node.style.left = list.offsetLeft + list.offsetWidth / 2 + 'px';
                    node.style.top = list.offsetTop + (direction > 0
                        ? Math.max(0, list.offsetHeight - height - 8) : 8) + 'px';
                }
            }
            if (shown > 1 && list.clientHeight < needed) hints.forEach(({ node }) => { node.hidden = true; });
            const { cardsScroll, cardsScrollSide } = list.closest('[data-cards-scroll]')?.dataset || {};
            rail.hidden = !cardsScroll || cardsScroll === 'theme' || !list.clientHeight;
            if (rail.hidden) return;
            rail.style.top = list.offsetTop + 'px';
            rail.style.height = list.offsetHeight + 'px';
            const side = cardsScrollSide === 'left' || cardsScrollSide === 'right' ? cardsScrollSide
                : root.getComputedStyle(list).direction === 'rtl' ? 'left' : 'right';
            list.dataset.scrollSide = cardsScrollSide === 'left' || cardsScrollSide === 'right' ? side : 'auto';
            const right = side === 'left' ? 0 : list.offsetWidth - rail.offsetWidth;
            rail.style.left = list.offsetLeft + right + 'px';
            const at = read();
            rail.classList.toggle('empty', !at);
            if (!at) return;
            thumb.style.height = at.size + 'px';
            thumb.style.translate = `0 ${at.offset}px`;
        }
        const later = () => { if (!doc.hidden) frame ||= root.requestAnimationFrame(place); };

        function wake() {
            rail.classList.add('active');
            clearTimeout(idle);
            idle = setTimeout(() => rail.classList.remove('active'), 1200);
        }

        const drag = event => {
            const at = read();
            if (at) list.scrollTop = at.scrollFor(event.clientY - rail.getBoundingClientRect().top - grab);
        };
        rail.addEventListener('pointerdown', event => {
            const at = read();
            if (!at || event.button) return;
            event.preventDefault();
            const inside = event.clientY - rail.getBoundingClientRect().top - at.offset;
            // A press beside the thumb brings it under the finger.
            grab = inside >= 0 && inside <= at.size ? inside : at.size / 2;
            rail.setPointerCapture?.(event.pointerId);
            rail.classList.add('held');
            drag(event);
            root.resetAutoLogout?.();
        });
        rail.addEventListener('pointermove', event => {
            if (grab === null) return;
            drag(event);
            root.resetAutoLogout?.();
        });
        const release = () => { grab = null; rail.classList.remove('held'); };
        rail.addEventListener('pointerup', release);
        rail.addEventListener('pointercancel', release);
        rail.addEventListener('lostpointercapture', release);

        list.addEventListener('scroll', () => { if (doc.hidden) return; wake(); later(); }, { passive: true });
        // Pictures that arrive late make the list longer.
        list.addEventListener('load', later, true);
        new root.ResizeObserver(later).observe(list);
        new root.MutationObserver(later).observe(list,
            { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
        rails.set(list, later);
        later();
    }

    function refresh() {
        doc.querySelectorAll('#productsDiv, .cardsPreview').forEach(list => {
            if (rails.has(list)) rails.get(list)();
            else attach(list);
        });
    }

    root.productScroll = { refresh };
    doc.addEventListener('visibilitychange', () => {
        if (doc.hidden) {
            for (const id of ['productsScrollHint', 'productsScrollUpHint']) {
                const hint = doc.getElementById(id);
                if (hint) hint.hidden = true;
            }
        } else refresh();
    });
    refresh();
}(typeof window === 'undefined' ? {} : window));
