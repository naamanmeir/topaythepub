// The first scored game: drag a rope out of the "pick what you fancy" label and lasso products into the order.
(function (root) {
    'use strict';
    const doc = root.document;
    const words = {
        he: { points: 'נקודות', combo: 'רצף', best: 'שיא', total: 'סה״כ', record: '🏆 שיא חדש!',
            all: '🎉 תפסתם הכל!', failed: 'הניקוד לא נשמר' },
        en: { points: 'points', combo: 'combo', best: 'best', total: 'total', record: '🏆 New record!',
            all: '🎉 You caught them all!', failed: 'Score not saved' }
    };
    const text = () => words[doc.documentElement.lang === 'en' ? 'en' : 'he'];
    const settings = () => root.gameRegistry.settings(root.latestUiConfig?.gaming, 'lasso');
    const customerId = () => typeof currentUserLogged !== 'undefined' && currentUserLogged?.id;
    const edge = 70;
    let game;
    let result;
    let resultTimer;

    function element(parent, className, content = '') {
        const made = doc.createElement('div');
        made.className = className;
        made.textContent = content;
        parent.append(made);
        return made;
    }

    function clearResult() {
        clearTimeout(resultTimer);
        result?.remove();
        result = null;
    }

    function show(message, failed) {
        clearResult();
        result = element(doc.body, failed ? 'lassoResult failed' : 'lassoResult', message);
        result.setAttribute('role', 'status');
        resultTimer = setTimeout(clearResult, 4000);
    }

    function draw() {
        const [homeX, homeY] = game.home;
        const [x, y] = game.at;
        game.rope.style.width = `${Math.hypot(x - homeX, y - homeY)}px`;
        game.rope.style.rotate = `${Math.atan2(y - homeY, x - homeX)}rad`;
        game.loop.style.translate = `${x}px ${y}px`;
    }

    function catchUnder() {
        const [x, y] = game.at;
        // The rope itself lets the pointer through, so this finds what is under the loop.
        const item = doc.elementFromPoint(x, y)?.closest('#productsDiv > .item');
        if (!item) return;
        const id = Number(item.id.slice(4));
        if (game.caught.has(id)) return;
        const ordered = () => typeof orderData !== 'undefined' ? orderData[id] || 0 : 0;
        // The rope leaves alone whatever is already in the order.
        if (ordered()) return;
        root.addItem(id);
        // A product already at its order limit is not a catch.
        if (!ordered()) return;
        const at = Math.round(performance.now() - game.started);
        game.caught.add(id);
        game.picks.push({ id, at });
        item.classList.add('lassoed');
        game.items.push(item);
        root.navigator.vibrate?.(15);
        update();
    }

    // The running score uses the very rules the server applies.
    function update() {
        const productIds = Array.from(doc.querySelectorAll('#productsDiv > .item'), item => Number(item.id.slice(4)));
        const live = root.gameRegistry.games.lasso.score({ picks: game.picks }, game.look, { productIds });
        if (!live) return;
        game.score = live;
        game.count.textContent = live.combo > 1 ? `${live.score} 🔥` : String(live.score);
    }

    // Near the top or bottom of the screen the page follows, to reach the products out of sight.
    function scroll() {
        if (!game) return;
        game.frame = 0;
        const y = game.at[1];
        const step = y > root.innerHeight - edge ? 8 : y < edge ? -8 : 0;
        if (!step) return;
        const before = game.scroller.scrollTop;
        game.scroller.scrollTop += step;
        if (game.scroller.scrollTop === before) return;
        catchUnder();
        game.frame = root.requestAnimationFrame(scroll);
    }

    function scrollerOf(node) {
        for (; node && node !== doc.body; node = node.parentElement) {
            if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(root.getComputedStyle(node).overflowY)) return node;
        }
        return doc.scrollingElement;
    }

    function start(event) {
        // The loop rides above the finger, where it can be seen.
        game.at = [event.clientX, event.clientY - 40];
        if (!game.layer) {
            if (Math.hypot(event.clientX - game.from[0], event.clientY - game.from[1]) < 10) return false;
            game.started = performance.now();
            game.layer = element(doc.body, `lassoLayer ${game.look.look}`);
            game.layer.setAttribute('aria-hidden', 'true');
            game.rope = element(game.layer, 'lassoRope');
            game.rope.style.translate = `${game.home[0]}px ${game.home[1]}px`;
            game.loop = element(game.layer, 'lassoLoop');
            game.loop.style.setProperty('--loop', game.look.loopSize + 'px');
            game.count = element(game.loop, 'lassoCount', '0');
            game.scroller = scrollerOf(doc.getElementById('productsDiv'));
        }
        return true;
    }

    async function save(customer, picks, local) {
        const words = text();
        try {
            const response = await fetch('./client/game-score', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerId: customer, game: 'lasso', round: { picks } })
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const saved = await response.json();
            if (customerId() !== customer || !settings().showScore || game) return;
            show([saved.all ? words.all : saved.isBest ? words.record : '',
                `⭐ ${saved.score} ${words.points}${saved.combo > 1 ? ` · ${words.combo} ${saved.combo}` : ''}`,
                `${words.best} ${saved.best} · ${words.total} ${saved.total}`].filter(Boolean).join('\n'));
        } catch (error) {
            console.error('Unable to save the game score:', error);
            if (customerId() === customer && !game) show(`⭐ ${local} ${words.points} · ${words.failed}`, true);
        }
    }

    function finish() {
        const { customer, layer, frame, picks, items, score, pointer, hint } = game;
        game = null;
        api.active = false;
        root.cancelAnimationFrame(frame);
        layer?.remove();
        if (hint.hasPointerCapture?.(pointer)) hint.releasePointerCapture(pointer);
        items.forEach(item => item.classList.remove('lassoed'));
        root.resetAutoLogout?.();
        // A round cut short by logging out scores nothing.
        if (picks.length && customerId() === customer) save(customer, picks, score?.score ?? 0);
    }

    function press(event) {
        // The small button beside the usage guide, or the "pick" label when the guide is off.
        const hint = event.target.closest?.('.coachRope, #divContent > #guideHint[data-step="pick"]');
        if (!hint || game || event.button || !customerId()) return;
        const look = settings();
        if (!look.enabled) return;
        event.preventDefault();
        clearResult();
        const box = hint.getBoundingClientRect();
        game = { hint, look, customer: customerId(), pointer: event.pointerId, from: [event.clientX, event.clientY],
            home: [box.left + box.width / 2, box.top + box.height / 2], caught: new Set(), picks: [], items: [] };
        // The label stays put while the rope is out.
        api.active = true;
        hint.setPointerCapture?.(event.pointerId);
        root.resetAutoLogout?.();
    }

    const api = { active: false };
    root.lassoGame = api;
    doc.addEventListener('pointerdown', press);
    root.addEventListener('pointermove', event => {
        if (!game || event.pointerId !== game.pointer) return;
        if (customerId() !== game.customer) return finish();
        if (!start(event)) return;
        draw();
        catchUnder();
        game.frame ||= root.requestAnimationFrame(scroll);
        root.resetAutoLogout?.();
    }, { passive: true });
    const release = event => { if (game && event.pointerId === game.pointer) finish(); };
    root.addEventListener('pointerup', release);
    root.addEventListener('pointercancel', release);
    root.addEventListener('blur', () => { if (game) finish(); });
    doc.addEventListener('contextmenu', event => { if (game) event.preventDefault(); });

    // The label shows it can be pulled only while the game is on.
    const mark = () => { doc.body.dataset.lasso = settings().enabled ? 'on' : 'off'; };
    root.addEventListener('pointerover', mark, { passive: true });
    setInterval(() => { if (!doc.hidden) mark(); }, 2000);
    mark();
}(window));
