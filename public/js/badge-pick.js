// A little game on the signed-in badge: drag from it and a basket comes out on a vine to pick what pops up.
(function (root) {
    'use strict';
    const doc = root.document;
    const adapter = root.badgePickAdapter;
    const sets = { fruit: ['🍎', '🍐', '🍊', '🍋', '🍇', '🍓', '🍒', '🍑'], flowers: ['🌸', '🌼', '🌷', '🌻', '🌺', '🌹'],
        pub: ['🍺', '🥨', '🍟', '🍕', '🥜', '🍔'], party: ['🎈', '🎉', '⭐', '🎵', '🍭', '💛'] };
    const words = {
        he: { hint: '🧺 גוררים וקוטפים', done: '🎉 קטפתם הכל!', got: 'בסל', level: 'שלב', next: 'בפעם הבאה: שלב',
            only: 'רק', bugs: 'היזהרו מ-🐛', seconds: 'שניות', time: '⏱ נגמר הזמן', gold: '✨ זהוב שווה יותר',
            snapped: '🐛 התולעים קרעו את הגבעול!', best: 'שיא', record: '🏆 שיא חדש!', bonus: 'בונוס',
            failed: 'הניקוד לא נשמר', saving: 'שומר ניקוד…' },
        en: { hint: '🧺 Drag to pick', done: '🎉 You picked them all!', got: 'in the basket', level: 'Level',
            next: 'Next time: level', only: 'only', bugs: 'mind the 🐛', seconds: 'seconds', time: '⏱ Time is up',
            gold: '✨ gold is worth more', snapped: '🐛 The worms snapped the vine!', best: 'Best',
            record: '🏆 New record!', bonus: 'bonus', failed: 'Score not saved', saving: 'Saving score…' }
    };
    const levelKey = 'badgePickLevels';
    const bestKey = 'badgePickBest';
    const profiles = new Map();
    const revisions = new Map();
    const picking = root.gameRegistry.games.picking;
    const points = picking.points;
    const comboMs = picking.comboMs;
    let game;
    let layer;
    let clearTimer;

    const settings = () => adapter?.settings ? adapter.settings() :
        ({ ...root.nameInvite?.defaults, ...root.latestUiConfig?.nameInvite });
    const text = () => words[doc.documentElement.lang === 'en' ? 'en' : 'he'];
    const available = () => !doc.hidden && (!adapter?.active || adapter.active());
    const lively = () => !doc.hidden && !root.powerSaver?.resting && doc.body.dataset.shopMotion !== 'off' && root.powerSaver?.level !== 'saver' &&
        !root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const put = (element, x, y) => { element.style.translate = `${x}px ${y}px`; };

    function add(className, content, x, y) {
        const element = doc.createElement('div');
        element.className = className;
        element.textContent = content;
        put(element, x, y);
        layer.append(element);
        return element;
    }

    function clear() {
        clearTimeout(clearTimer);
        layer?.remove();
        layer = null;
    }

    function say(message, [x, y]) {
        layer.querySelector('.pickBubble')?.remove();
        const half = Math.min(110, root.innerWidth / 2);
        add('pickBubble', message, Math.min(root.innerWidth - half, Math.max(half, x)), y + 34);
    }

    function fadeOut(element) {
        if (!lively() || !element.animate) return element.remove();
        element.animate([{ opacity: 0 }], { duration: 300, fill: 'forwards' }).onfinish = () => element.remove();
    }

    // What a level asks for. `base` is the configured number of fruits on the first level.
    function plan(level, base) {
        return picking.plan(level, base);
    }

    function readSaved(key) {
        try {
            return JSON.parse(root.localStorage.getItem(key)) || {};
        } catch (error) {
            console.warn('Unable to read the picking game progress', error);
            return {};
        }
    }
    const levelOf = player => Math.max(1, Math.floor(Number(profiles.get(player)?.level)) || 1);
    function save(key, player, value) {
        try {
            root.localStorage.setItem(key, JSON.stringify({ ...readSaved(key), [player]: value }));
        } catch (error) {
            console.warn('Unable to save the picking game progress', error);
        }
    }

    const playerId = () => adapter?.customerId ? adapter.customerId() :
        (typeof currentUserLogged !== 'undefined' && currentUserLogged?.id);
    const notice = message => adapter?.notice ? adapter.notice(message) : root.showOrderNotice?.(message, 'warning');
    const pending = new Map();
    const ready = new Set();
    async function loadScores(customer) {
        const player = String(customer);
        ready.delete(player);
        const revision = (revisions.get(player) || 0) + 1;
        revisions.set(player, revision);
        try {
            await pending.get(player);
            let scores;
            if (adapter?.loadScores) scores = await adapter.loadScores();
            else {
                const response = await root.fetch('./client/game-scores', { cache: 'no-store' });
                if (!response.ok) throw new Error('HTTP ' + response.status);
                scores = await response.json();
            }
            if (playerId() !== customer || revisions.get(player) !== revision) return;
            const saved = scores.find(score => score.game === 'picking');
            profiles.set(player, { best: saved?.best || 0, level: saved?.level || 1 });
            save(bestKey, player, saved?.best || 0);
            save(levelKey, player, saved?.level || 1);
            ready.add(player);
        } catch (error) {
            console.error('Unable to load the picking game scores:', error);
            if (playerId() === customer) notice(text().failed);
        }
    }

    function saveRound(player, round) {
        revisions.set(player, (revisions.get(player) || 0) + 1);
        const previous = pending.get(player) || Promise.resolve();
        const request = previous.then(async () => {
            if (String(playerId()) !== player) throw new Error('Picking game customer changed');
            let saved;
            if (adapter?.saveRound) saved = await adapter.saveRound(Number(player), round);
            else {
                const response = await root.fetch('./client/game-score', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ customerId: Number(player), game: 'picking', round })
                });
                if (!response.ok) throw new Error('HTTP ' + response.status);
                saved = await response.json();
            }
            if (String(playerId()) !== player) return;
            if (!saved || !Number.isFinite(saved.best) || !Number.isSafeInteger(saved.level) || saved.level < 1) {
                throw new Error('Invalid picking score response');
            }
            profiles.set(player, { best: saved.best, level: saved.level });
            ready.add(player);
            save(bestKey, player, saved.best);
            save(levelKey, player, saved.level);
            adapter?.onSaved?.();
        }).catch(error => {
            console.error('Unable to save the picking game score:', error);
            if (String(playerId()) === player) {
                notice(text().failed);
                loadScores(playerId());
            }
        });
        pending.set(player, request);
        request.then(() => { if (pending.get(player) === request) pending.delete(player); });
    }

    // A number that floats up from where the points were won or lost.
    function floatText(content, [x, y], bad) {
        if (!lively()) return;
        const element = add(bad ? 'pickPoints bad' : 'pickPoints', content, x, y - 30);
        if (!element.animate) return element.remove();
        element.animate([{ translate: `${x}px ${y - 30}px`, scale: 1.3 },
            { translate: `${x}px ${y - 90}px`, scale: 1, opacity: 0 }],
        { duration: 800, easing: 'ease-out', fill: 'forwards' }).onfinish = () => element.remove();
    }

    const bounds = () => ({ left: 30, top: 80, right: root.innerWidth - 30, bottom: Math.max(81, root.innerHeight - 90) });

    function places(pattern, count) {
        const { left, top, right, bottom } = bounds();
        const center = [(left + right) / 2, (top + bottom) / 2];
        const reach = [Math.min(260, (right - left) / 2 - 10), Math.min(260, (bottom - top) / 2 - 10)];
        const around = (angle, part = 1) => [center[0] + Math.cos(angle) * reach[0] * part,
            center[1] + Math.sin(angle) * reach[1] * part];
        const spots = [];
        const columns = Math.max(2, Math.min(5, Math.floor((right - left) / 70)));
        for (let i = 0; i < count; i++) {
            let spot;
            if (pattern === 'ring') {
                // A second, inner ring when one would be crowded.
                const outer = Math.min(count, 11);
                spot = i < outer ? around(i / outer * Math.PI * 2) : around((i - outer) / (count - outer) * Math.PI * 2, 0.5);
            } else if (pattern === 'spiral') {
                spot = around(i * 1.1, 0.25 + 0.75 * i / count);
            } else if (pattern === 'rows') {
                const rows = Math.ceil(count / columns);
                spot = [left + (i % columns + 0.5) * (right - left) / columns,
                    top + (Math.floor(i / columns) + 0.5) * (bottom - top) / rows];
            } else {
                for (let tries = 0; tries < 40; tries++) {
                    spot = [left + Math.random() * (right - left), top + Math.random() * (bottom - top)];
                    if (Math.hypot(spot[0] - game.home[0], spot[1] - game.home[1]) > 90 &&
                        spots.every(other => Math.hypot(spot[0] - other[0], spot[1] - other[1]) > 60)) break;
                }
            }
            spots.push(spot);
        }
        return { spots, center };
    }

    function grow(icons) {
        const { count, pattern, bugs, only, motion } = game.plan;
        const any = () => icons[Math.floor(Math.random() * icons.length)];
        const wanted = only ? any() : '';
        const traps = [];
        for (let i = 0; i < bugs; i++) traps.push({ icon: '🐛', trap: true });
        const others = icons.filter(icon => icon !== wanted);
        for (let i = 0; only && i < Math.ceil(count / 2); i++) traps.push({ icon: others[i % others.length], trap: true });
        const items = [...Array.from({ length: count }, () => ({ icon: wanted || any(), trap: false })), ...traps];
        for (let i = items.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [items[i], items[j]] = [items[j], items[i]];
        }
        const { spots, center } = places(pattern, items.length);
        game.wanted = wanted;
        game.center = center;
        const good = items.filter(item => !item.trap);
        if (game.plan.level > 1) good[Math.floor(Math.random() * good.length)].gold = true;
        items.forEach(({ icon, trap, gold }, i) => {
            const spot = spots[i];
            const element = add(gold ? 'pickFruit gold' : 'pickFruit', icon, ...spot);
            element.style.animationDelay = `${i * 0.05}s, ${0.4 + i * 0.13}s`;
            const heading = Math.random() * Math.PI * 2;
            game.fruits.push({ element, icon, trap, gold, worm: icon === '🐛', spot, base: [...spot], i,
                velocity: motion === 'drift' ? [Math.cos(heading) * 55, Math.sin(heading) * 55] : null });
        });
    }

    // Moves the fruits in their level's pattern; `time` and `step` are in seconds.
    function drift(time, step) {
        const { motion, speed } = game.plan;
        if (motion === 'still' || !lively()) return;
        const t = time * speed;
        const { left, top, right, bottom } = bounds();
        const [cx, cy] = game.center;
        for (const fruit of game.fruits) {
            if (fruit.worm && crawls()) continue;
            const [x, y] = fruit.base;
            if (motion === 'bob') fruit.spot = [x, y + Math.sin(t * 3 + fruit.i) * 12];
            else if (motion === 'wave') {
                fruit.spot = [x + Math.sin(t * 1.6 + fruit.i * 0.6) * 30, y + Math.sin(t * 2.4 + fruit.i) * 22];
            } else if (motion === 'orbit') {
                const cos = Math.cos(t * 0.5);
                const sin = Math.sin(t * 0.5);
                // Rotated as a circle, then stretched back to the screen's shape.
                const ratio = Math.max(1, bottom - top) / Math.max(1, right - left);
                const dx = x - cx;
                const dy = (y - cy) / ratio;
                fruit.spot = [cx + dx * cos - dy * sin, cy + (dx * sin + dy * cos) * ratio];
            } else {
                const limits = [[left, right], [top, bottom]];
                fruit.spot = fruit.spot.map((value, axis) => {
                    const next = value + fruit.velocity[axis] * speed * step;
                    const [min, max] = limits[axis];
                    if (next < min || next > max) fruit.velocity[axis] *= -1;
                    return Math.min(max, Math.max(min, next));
                });
            }
            put(fruit.element, ...fruit.spot);
        }
    }

    // From level 4 the worms come after the basket.
    const crawls = () => game.plan.level >= 4 && game.plan.bugs > 0;

    function crawl(time, step) {
        if (!crawls() || time < 1.5 || !game.at || !lively()) return;
        const pace = Math.min(45, 18 + (game.plan.level - 4) * 3) * step;
        for (const worm of game.fruits) {
            if (!worm.worm) continue;
            const [x, y] = worm.spot;
            const distance = Math.hypot(game.at[0] - x, game.at[1] - y) || 1;
            worm.spot = [x + (game.at[0] - x) / distance * pace, y + (game.at[1] - y) / distance * pace];
            put(worm.element, ...worm.spot);
        }
    }

    function label() {
        const left = game.plan.seconds ? ` · ${Math.ceil(game.left)}″` : '';
        game.count.textContent = `${`${game.wanted} ${game.picked}/${game.total}${left}`.trim()}\n` +
            `⭐${game.score}${game.maxHearts ? ` ${'❤️'.repeat(game.hearts)}` : ''}`;
        game.basket.style.scale = String(1 + game.picked * 0.04);
    }

    function catchNear() {
        const at = game.at;
        if (!at) return;
        game.fruits = game.fruits.filter(fruit => {
            if (game.snapped || Math.hypot(at[0] - fruit.spot[0], at[1] - fruit.spot[1]) > (fruit.trap ? 34 : 42)) return true;
            if (!fruit.trap) pick(fruit);
            else spoil(fruit);
            return false;
        });
        // Fruits a trap knocked out join once the pass over the list is done.
        game.fruits.push(...game.returned.splice(0));
        label();
        if (game.snapped || !game.fruits.some(fruit => !fruit.trap)) finish();
    }

    // A trap costs points and knocks one fruit back out of the basket; a worm also bites the vine.
    function spoil({ element, worm }) {
        game.events.push({ type: worm ? 'worm' : 'wrong', at: Math.round(root.performance.now() - game.started) });
        root.navigator.vibrate?.(worm ? [80, 40, 80] : [40, 40, 40]);
        element.remove();
        if (lively()) game.basket.animate?.([{ rotate: '0deg' }, { rotate: '-25deg' }, { rotate: '25deg' }, { rotate: '0deg' }],
            { duration: 350 });
        const loss = Math.min(game.score, worm ? points.worm : points.wrong);
        game.score -= loss;
        game.streak = 0;
        floatText(`${worm ? '🐛' : '✖'} -${loss}`, game.at, true);
        if (worm && game.maxHearts) {
            game.hearts--;
            game.snapped = game.hearts === 0;
            const hurt = 1 - game.hearts / game.maxHearts;
            game.vine.style.filter = `sepia(${hurt}) brightness(${1 - hurt * 0.35})`;
        }
        const icon = game.caughtIcons.pop();
        if (!icon) return;
        game.picked--;
        const { left, top, right, bottom } = bounds();
        let spot;
        for (let tries = 0; tries < 20; tries++) {
            spot = [left + Math.random() * (right - left), top + Math.random() * (bottom - top)];
            if (Math.hypot(spot[0] - game.at[0], spot[1] - game.at[1]) > 130) break;
        }
        const back = add('pickFruit', icon, ...spot);
        const velocity = game.plan.motion === 'drift' ? [55, -55] : null;
        game.returned.push({ element: back, icon, trap: false, spot, base: [...spot], i: game.total, velocity });
    }

    function frame(now) {
        if (!game?.dragged) return;
        if (!available() || String(playerId()) !== game.player || root.powerSaver?.resting) return cancel();
        const interval = 1000 / (root.powerSaver?.limits?.().fps || 60);
        if (now - game.last < interval) {
            game.frame = root.requestAnimationFrame(frame);
            return;
        }
        const step = Math.min(0.05, Math.max(0, (now - game.last) / 1000));
        game.last = now;
        drift((now - game.started) / 1000, step);
        crawl((now - game.started) / 1000, step);
        if (game.plan.seconds) {
            game.left = Math.max(0, game.left - step);
            if (!game.left) return finish();
        }
        catchNear();
        if (game) game.frame = root.requestAnimationFrame(frame);
    }

    function start() {
        const look = settings();
        game.dragged = true;
        layer.querySelector('.pickBubble')?.remove();
        game.vine = add('pickVine', '', ...game.home);
        grow(sets[look.pick] || sets.fruit);
        game.total = game.plan.count;
        const hearts = look.pickHearts ?? 3;
        game.maxHearts = game.hearts = game.plan.bugs ? hearts : 0;
        game.basket = add('pickBasket', '🧺', ...game.home);
        game.count = doc.createElement('b');
        game.basket.append(game.count);
        game.left = game.plan.seconds;
        label();
        if (game.plan.level > 1) {
            say(rules(game), game.home);
            const bubble = layer.querySelector('.pickBubble');
            setTimeout(() => bubble?.remove(), 2500);
        }
        game.started = game.last = root.performance.now();
        if (game.plan.seconds || (lively() && (game.plan.motion !== 'still' || crawls()))) {
            game.frame = root.requestAnimationFrame(frame);
        }
    }

    function rules({ plan: { level, bugs, seconds }, wanted }) {
        const words = text();
        return [`${words.level} ${level}`, wanted && `${words.only} ${wanted}`, bugs && words.bugs, words.gold,
            seconds && `⏱ ${seconds} ${words.seconds}`].filter(Boolean).join(' · ');
    }

    function move(x, y) {
        // The basket rides above the finger, where it can be seen.
        const at = [x, y - 36];
        const [homeX, homeY] = game.home;
        const length = Math.hypot(at[0] - homeX, at[1] - homeY);
        game.at = at;
        put(game.basket, ...at);
        game.vine.style.width = `${length}px`;
        game.vine.style.rotate = `${Math.atan2(at[1] - homeY, at[0] - homeX)}rad`;
        // Thinner the further it stretches.
        game.vine.style.scale = `1 ${Math.max(0.4, 1 - length / 900)}`;
        catchNear();
    }

    function pick({ element, gold }) {
        const now = root.performance.now();
        game.events.push({ type: 'pick', gold: Boolean(gold), at: Math.round(now - game.started) });
        game.streak = game.streak && now - game.lastPick <= comboMs ? game.streak + 1 : 1;
        game.lastPick = now;
        const won = (gold ? points.gold : points.fruit) + Math.min(points.comboTop, (game.streak - 1) * points.combo);
        game.score += won;
        // Gold also mends the vine.
        if (gold && game.hearts < game.maxHearts) game.hearts++;
        floatText(game.streak > 2 ? `+${won} 🔥` : `+${won}`, game.at);
        game.picked++;
        game.caughtIcons.push(element.textContent);
        root.navigator.vibrate?.(15);
        if (!lively() || !element.animate) return element.remove();
        element.style.animation = 'none';
        element.animate([{ translate: element.style.translate }, { translate: game.basket.style.translate, scale: 0.2 }],
            { duration: 220, easing: 'ease-in', fill: 'forwards' }).onfinish = () => element.remove();
    }

    function burst([x, y], icons) {
        if (!lively()) return;
        for (let i = 0; i < 14; i++) {
            const angle = i / 14 * Math.PI * 2;
            const reach = 70 + Math.random() * 90;
            const piece = add('pickFruit', icons[i % icons.length], x, y);
            piece.style.animation = 'none';
            piece.animate?.([{ translate: `${x}px ${y}px`, scale: 0.4 },
                { translate: `${x + Math.cos(angle) * reach}px ${y + Math.sin(angle) * reach}px`, scale: 1, opacity: 0 }],
            { duration: 900, easing: 'cubic-bezier(0.1, 0.7, 0.4, 1)', fill: 'forwards' });
        }
    }

    // The basket springs home along the vine, and the badge says what came back.
    function finish() {
        const { badge, home, basket, vine, fruits, picked, total, dragged, pointer, player, snapped, hearts, events } = game;
        const { level } = game.plan;
        const secondsLeft = Math.ceil(game.left || 0);
        let { score } = game;
        const timeUp = Boolean(game.plan.seconds) && game.left === 0;
        const look = settings();
        root.cancelAnimationFrame?.(game.frame);
        game = null;
        badge.classList.remove('picking');
        if (badge.hasPointerCapture?.(pointer)) badge.releasePointerCapture(pointer);
        root.resetAutoLogout?.();
        if (!badge.isConnected || !available() || String(playerId()) !== player) return clear();
        if (lively()) badge.animate?.([{ scale: 1 }, { scale: 1.18, rotate: '-4deg' }, { scale: 1 }],
            { duration: 450, delay: dragged ? 300 : 0, easing: 'ease-out' });
        if (dragged) {
            fruits.forEach(fruit => fadeOut(fruit.element));
            fadeOut(vine);
            if (lively() && basket.animate) {
                // A snapped vine drops the basket instead of pulling it home.
                const [x, y] = basket.style.translate.split(' ').map(parseFloat);
                const end = snapped ? { translate: `${x}px ${root.innerHeight + 60}px`, rotate: '140deg' }
                    : { translate: `${home[0]}px ${home[1]}px`, scale: 0.3 };
                basket.animate([{ translate: basket.style.translate }, end],
                    { duration: snapped ? 700 : 400, easing: 'cubic-bezier(0.5, -0.4, 0.7, 1)', fill: 'forwards' })
                    .onfinish = () => basket.remove();
            } else basket.remove();
            const done = !snapped && picked === total;
            if (done) burst(home, sets[look.pick] || sets.fruit);
            const words = text();
            const bonus = done ? hearts * points.heart + secondsLeft * points.second : 0;
            score += bonus;
            const best = profiles.get(player)?.best || 0;
            saveRound(player, { level, events, cleared: done, secondsLeft });
            const progress = `🧺 ${picked}/${total} ${words.got}${level > 1 ? ` · ${words.level} ${level}` : ''}`;
            say([
                done ? look.pickText?.trim() || words.done
                    : snapped ? `${words.snapped}\n${progress}` : `${timeUp ? words.time + ' · ' : ''}${progress}`,
                `⭐ ${score}${bonus ? ` (${words.bonus} +${bonus})` : ''}`,
                score > best ? words.record : best && `${words.best} ${best}`,
                done && look.pickLevels && `${words.next} ${level + 1}`
            ].filter(Boolean).join('\n'), home);
        }
        clearTimer = setTimeout(clear, 2800);
    }

    doc.addEventListener('pointerdown', event => {
        const badge = event.target.closest?.(adapter?.launcher || '#userIndic p.indicHint.logged');
        if (!badge || game || event.button || !playerId() || !available() || settings().pick === 'none' ||
            !root.gameRegistry.settings(root.latestUiConfig?.gaming, 'picking').enabled) return;
        if (!ready.has(String(playerId())) || pending.has(String(playerId()))) {
            notice(text().saving);
            if (!ready.has(String(playerId())) && !pending.has(String(playerId()))) loadScores(playerId());
            return;
        }
        event.preventDefault();
        clear();
        const box = badge.getBoundingClientRect();
        const look = settings();
        const player = String(playerId());
        const level = look.pickLevels ? levelOf(player) : 1;
        game = { badge, player, plan: plan(level, look.pickCount), events: [], pointer: event.pointerId, from: [event.clientX, event.clientY],
            home: [box.left + box.width / 2, box.top + box.height / 2], fruits: [], returned: [], caughtIcons: [], picked: 0, score: 0, streak: 0 };
        badge.setPointerCapture?.(event.pointerId);
        badge.classList.add('picking');
        layer = doc.createElement('div');
        layer.className = 'pickLayer';
        layer.setAttribute('aria-hidden', 'true');
        doc.body.append(layer);
        say(level > 1 ? `${text().level} ${level} · ${text().hint}` : text().hint, [game.home[0], box.bottom - 26]);
        root.resetAutoLogout?.();
    });
    root.addEventListener('pointermove', event => {
        if (!game || event.pointerId !== game.pointer) return;
        // Signed out in the middle of a game.
        if (!game.badge.isConnected || !available() || String(playerId()) !== game.player) return cancel();
        if (!game.dragged) {
            if (Math.hypot(event.clientX - game.from[0], event.clientY - game.from[1]) < 12) return;
            start();
        }
        move(event.clientX, event.clientY);
    }, { passive: true });
    const release = event => { if (game && event.pointerId === game.pointer) finish(); };
    root.addEventListener('pointerup', release);
    root.addEventListener('pointercancel', release);
    root.addEventListener('blur', () => { if (game) finish(); });
    function cancel() {
        if (game) {
            root.cancelAnimationFrame?.(game.frame);
            game.badge.classList.remove('picking');
            if (game.badge.hasPointerCapture?.(game.pointer)) game.badge.releasePointerCapture(game.pointer);
            game = null;
        }
        clear();
    }
    doc.addEventListener('visibilitychange', () => { if (doc.hidden) cancel(); });
    doc.addEventListener('keydown', event => { if (event.key === 'Escape' && game) cancel(); });
    doc.addEventListener('contextmenu', event => { if (game) event.preventDefault(); });
    root.badgePick = { plan, loadScores, cancel };
}(window));
