// The living name field: a themed frame and font around it, and until someone types,
// animations and sparks that draw visitors to it.
(function (root) {
    'use strict';

    const defaults = { effect: 'glow', sparks: true, motion: 'full', strength: 1,
        focusReact: 'auto', sparkInterval: 3.5,
        color: '#ff9f1c', delay: 1, frame: 'nature', font: 'fredoka', fontScale: 1,
        decor: 'peek', emojis: '', count: 5, size: 1, speed: 1, react: 'both', wake: true,
        tips: 'living', tipSize: 1, tipAppear: 'fade', tipTime: 0.5, tipLeave: true, celebrate: true,
        inviteText: '', chooseText: '', notFoundText: '', needNameText: '', needItemsText: '',
        guide: 'garden', guideDelay: 1, guideItems: true, guidePickText: '', guideOrderText: '',
        pick: 'fruit', pickCount: 6, pickText: '', pickLevels: true,
        pickHearts: 3 };
    const choices = {
        motion: [['full', 'מלאה'], ['subtle', 'עדינה'], ['none', 'בלי אנימציות בשדה']],
        focusReact: [['auto', 'לפי תגובת ההקלדה'], ['sparks', 'אימוג׳ים'], ['pop', 'קפיצה'], ['both', 'קפיצה ואימוג׳ים'], ['none', 'בלי']],
        tips: [['living', 'בסגנון שדה השם'], ['classic', 'העיצוב הקודם']],
        guide: [['garden', '🌿 טבע: עלים ופרפר'], ['glow', 'הילה פועמת'], ['bounce', 'קפיצה'], ['none', 'בלי']],
        pick: [['fruit', '🍎 קטיף פירות'], ['flowers', '🌸 פרחים'], ['pub', '🍺 פאב'], ['party', '🎈 מסיבה'], ['none', 'בלי משחק']],
        tipAppear: [['fade', 'עולה בהדרגה'], ['unroll', 'נכתבת'], ['none', 'מיד']],
        frame: [['nature', '🌿 טבע'], ['flowers', '🌸 פריחה'], ['pub', '🍺 פאב מעץ'], ['party', '🎉 מסיבה'],
            ['love', '💕 אהבה'], ['night', '🌙 לילה קסום'], ['ocean', '🌊 ים'], ['theme', 'כמו ערכת העיצוב']],
        font: [['fredoka', 'Fredoka עגול'], ['suez', 'Suez One'], ['secular', 'Secular One'],
            ['karantina', 'Karantina'], ['amatic', 'Amatic כתב יד'], ['theme', 'של הערכה']],
        effect: [['glow', 'הילה פועמת'], ['rainbow', 'קשת מתחלפת'], ['breathe', 'נושם'], ['heartbeat', 'דופק'],
            ['jump', 'קופץ'], ['wiggle', 'מתנדנד'], ['swing', 'ערסל'], ['float', 'מרחף'], ['none', 'בלי תנועה']],
        decor: [['peek', 'מציצים מלמעלה'], ['orbit', 'מקיפים את התיבה'], ['wave', 'גל מקסיקני'],
            ['rise', 'עולים מהתיבה'], ['none', 'בלי']],
        react: [['both', 'קפיצה ואימוג׳י לכל אות'], ['pop', 'קפיצה לכל אות'], ['sparks', 'אימוג׳י לכל אות'],
            ['none', 'בלי']]
    };
    const ranges = { delay: [0, 30, 1], strength: [0.25, 2, 0.05], sparkInterval: [1, 15, 0.5],
        fontScale: [0.8, 1.5, 0.05], count: [1, 12, 1], size: [0.6, 2.5, 0.1],
        speed: [0.3, 3, 0.1], tipSize: [0.8, 1.6, 0.05], tipTime: [0.1, 2, 0.1],
        guideDelay: [0, 15, 1], pickCount: [3, 12, 1], pickHearts: [0, 5, 1] };
    const frameEmojis = { nature: '🌿🌸🦋🍃🐞', flowers: '🌷🌼🌸🌻🌹', pub: '🍺🥨🍻🍟🎯', party: '🎉🎈🥳✨🎊',
        love: '💕💌❤️💘🌹', night: '🌙⭐✨🦉💫', ocean: '🐠🐚🌊🐬🦀', theme: '✨👋⭐🎈💫' };
    const sparkStyles = ['stars', 'hearts', 'confetti', 'butterflies', 'flowers', 'magic'];

    const graphemes = value => typeof Intl.Segmenter === 'function'
        ? [...new Intl.Segmenter().segment(value)].map(part => part.segment).filter(part => part.trim())
        : Array.from(value.replace(/\s/g, ''));

    // Removes a message, fading it out first when `look` asks for that.
    function leave(element, look) {
        if (!element || element.leaving) return;
        const data = element.ownerDocument?.body.dataset;
        if (!look.tipLeave || !element.animate || data?.shopMotion === 'off' || root.powerSaver?.level === 'saver' ||
            root.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            element.remove();
            return;
        }
        element.styleBeforeLeaving = element.style.cssText;
        // Out of the layout, so the next message takes its place straight away.
        if (root.getComputedStyle?.(element).position !== 'absolute') {
            const { offsetLeft, offsetTop, offsetWidth } = element;
            Object.assign(element.style, { position: 'absolute', left: offsetLeft + 'px', top: offsetTop + 'px',
                width: offsetWidth + 'px', boxSizing: 'border-box', margin: '0' });
        }
        element.style.pointerEvents = 'none';
        element.leaving = element.animate([{ opacity: 0 }], { duration: look.tipTime * 1000, fill: 'forwards' });
        element.leaving.onfinish = () => element.remove();
    }

    // Brings back a message that was fading out.
    function stay(element) {
        if (!element.leaving) return;
        element.leaving.cancel();
        element.leaving = null;
        element.style.cssText = element.styleBeforeLeaving;
    }

    const motionStrength = look => look.strength * (look.motion === 'subtle' ? 0.35 : 1);

    function dressField(host, wrap, look) {
        wrap.classList.add('nameField');
        wrap.classList[look.fontScale === 1 ? 'remove' : 'add']('nameSized');
        wrap.dataset.frame = host.dataset.frame = look.frame;
        wrap.dataset.font = host.dataset.font = look.font;
        host.style.setProperty('--invite-font-scale', look.fontScale);
        host.style.setProperty('--invite-size', look.size);
        host.style.setProperty('--invite-speed', look.speed);
        host.style.setProperty('--invite-strength', motionStrength(look));
    }

    // Dresses `input` as `settings` say, and shows the invitation for as long as `idle` allows it.
    // `onDress` hears each new look.
    function attach(host, input, { settings, idle, onDress }) {
        let decor;
        let timer;
        let since = 0;
        let shown = '';
        let dressed = '';
        let look = defaults;
        let flying = 0;
        let hop;
        const flights = new Set();
        const doc = input.ownerDocument;
        const wrap = input.parentNode || host;

        // The field stays empty; a blank placeholder still tells CSS whether it holds text.
        input.placeholder = ' ';

        const lively = () => {
            const data = doc.body.dataset;
            return look.motion !== 'none' && !doc.hidden && !root.powerSaver?.resting &&
                root.powerSaver?.level !== 'saver' && data.shopMotion !== 'off' &&
                !root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        };
        const strength = () => motionStrength(look);
        const emojis = () => graphemes(look.emojis.trim() || (root.uiElements?.current?.sparks ?? frameEmojis[look.frame]));
        const pick = list => list[Math.floor(Math.random() * list.length)];

        // The frame, font and sizes stay on the field whether or not it is inviting.
        function dress(next) {
            look = next;
            dressField(host, wrap, next);
        }

        function jump(amount) {
            if (!lively()) return;
            amount *= strength();
            hop?.cancel();
            hop = wrap.animate?.([{ scale: 1 }, { scale: 1 + amount }, { scale: 1 - amount / 2 }, { scale: 1 }],
                { duration: 320 / look.speed, easing: 'ease-out' });
        }

        // Emoji that fly out of the field and disappear.
        function burst(count) {
            if (!lively()) return;
            const set = emojis();
            for (let i = 0; i < count && flying < 16 && set.length; i++) {
                const spot = doc.createElement('span');
                spot.className = 'nameInviteSpark';
                spot.setAttribute('aria-hidden', 'true');
                spot.textContent = pick(set);
                spot.style.left = 5 + Math.random() * 85 + '%';
                wrap.append(spot);
                const flight = spot.animate?.([{ translate: '0 0', scale: 0.4, opacity: 1 },
                    { translate: `${(Math.random() * 60 - 30) * strength()}px ${(-50 - Math.random() * 50) * strength()}px`, scale: 1.2,
                        rotate: `${(Math.random() * 120 - 60) * strength()}deg`, opacity: 0 }], { duration: 800 / look.speed, easing: 'ease-out' });
                if (!flight) {
                    spot.remove();
                    continue;
                }
                flying++;
                const entry = { flight, spot };
                flights.add(entry);
                flight.onfinish = () => {
                    flights.delete(entry);
                    flying--;
                    spot.remove();
                };
            }
        }

        function decorate() {
            const set = emojis();
            if (look.decor === 'none' || !set.length) return;
            decor = doc.createElement('span');
            decor.className = 'nameInviteDecor';
            decor.dataset.decor = look.decor;
            decor.setAttribute('aria-hidden', 'true');
            const duration = { orbit: 9, peek: 2.6, wave: 1.8, rise: 3.2 }[look.decor] / look.speed;
            for (let i = 0; i < look.count; i++) {
                const item = doc.createElement('span');
                item.textContent = set[i % set.length];
                item.style.setProperty('--at', (i + 0.5) / look.count * 100 + '%');
                item.style.animationDuration = duration + 's';
                // Spread evenly around the loop, starting mid-way rather than all together.
                item.style.animationDelay = -duration * i / look.count + 's';
                decor.append(item);
            }
            wrap.append(decor);
        }

        function stop() {
            clearTimeout(timer);
            if (!shown) return;
            shown = '';
            host.classList.remove('nameInvite');
            decor?.remove();
        }

        function stopMotion() {
            hop?.cancel();
            hop = null;
            flights.forEach(({ flight, spot }) => { flight.cancel(); spot.remove(); });
            flights.clear();
            flying = 0;
        }

        function start() {
            host.classList.add('nameInvite');
            host.dataset.effect = look.effect;
            host.style.setProperty('--invite-color', look.color);
            decorate();
            if (!look.sparks) return;
            const step = () => {
                if (!lively()) { stop(); stopMotion(); return; }
                spark();
                timer = setTimeout(step, look.sparkInterval * 1000);
            };
            timer = setTimeout(step, 550);
        }

        function spark() {
            if (!root.headerBloom || doc.body.dataset.touchEffect === 'off' || !lively()) return;
            const box = input.getBoundingClientRect();
            if (!box.width) return;
            root.headerBloom.play(box.left + box.width * (0.1 + Math.random() * 0.8), box.top + box.height / 2,
                { spread: 'near', duration: 1.6 }, 0, sparkStyles[Math.floor(Math.random() * sparkStyles.length)])
                ?.forEach(item => { item.size *= 0.35; });
        }

        input.addEventListener('focus', () => {
            since = 0;
            stop();
            if (look.focusReact === 'pop' || look.focusReact === 'both') jump(0.035);
            if (look.focusReact === 'sparks' || look.focusReact === 'both' ||
                (look.focusReact === 'auto' && look.react !== 'none')) burst(5);
        });
        input.addEventListener('input', () => {
            if (look.react === 'pop' || look.react === 'both') jump(0.035);
            if (look.react === 'sparks' || look.react === 'both') burst(1);
        });
        // A touch anywhere else makes the waiting field hop, as if calling over.
        doc.addEventListener?.('pointerdown', event => {
            if (shown && look.wake && !wrap.contains(event.target)) jump(0.06);
        }, { passive: true });

        function update() {
            const next = { ...defaults, ...settings() };
            const key = JSON.stringify([next, doc.documentElement.lang, doc.body.dataset.uiPack]);
            if (dressed !== key) {
                dressed = key;
                stop();
                stopMotion();
                dress(next);
                onDress?.(next);
            }
            const off = next.effect === 'none' && next.decor === 'none' && !next.sparks;
            if (!lively()) {
                since = 0;
                stop();
                stopMotion();
                return;
            }
            if (off || !idle()) {
                since = 0;
                stop();
                return;
            }
            since ||= Date.now();
            if (shown || Date.now() - since < next.delay * 1000) return;
            shown = key;
            start();
        }
        // The field answers the other messages: a welcome burst, or a shake of the head.
        update.react = kind => {
            if (!look.celebrate) return;
            if (kind === 'welcome') burst(12);
            else jump(0.07);
        };
        doc.addEventListener?.('visibilitychange', update);
        return update;
    }

    // Where a signed-in customer is in the order: choosing products, or ready to send.
    const guideStep = ({ logged, items, blocked }) => !logged || blocked ? '' : items ? 'order' : 'pick';
    const guideLines = {
        he: { pick: '👇 בוחרים מה שבא לכם', order: 'יופי! עכשיו לוחצים על ההזמנה 👇' },
        en: { pick: '👇 Pick what you fancy', order: 'Great! Now press order 👇' }
    };

    function apply(body, settings) {
        const look = { ...defaults, ...settings };
        Object.assign(body.dataset, { nameTips: look.tips, nameFrame: look.frame, nameFont: look.font,
            nameAppear: look.tipAppear });
        body.style.setProperty('--invite-tip-size', look.tipSize);
        body.style.setProperty('--invite-tip-time', look.tipTime + 's');
        const input = body.querySelector?.('#searchBoxDiv > .searchBox[readonly]');
        if (input) dressField(input.parentNode, input.parentNode, look);
    }

    const api = { defaults, choices, ranges, attach, stay, guideStep, apply,
        leave: element => leave(element, { ...defaults, ...root.latestUiConfig?.nameInvite }) };
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        return;
    }
    root.nameInvite = api;
    apply(root.document.body, root.latestUiConfig?.nameInvite);

    // The kiosk's name field.
    const input = root.document.getElementById('searchBox');
    if (!input) return;
    const update = attach(root.document.getElementById('searchBoxDiv'), input, {
        settings: () => root.latestUiConfig?.nameInvite,
        onDress: look => apply(root.document.body, look),
        idle: () => !input.value && root.document.activeElement !== input && input.offsetParent !== null &&
            root.document.documentElement.classList.contains('page-ready') &&
            !root.document.querySelector('#userIndic .logged, #nameHint, #divContent.needName') &&
            !(typeof currentUserLogged !== 'undefined' && currentUserLogged)
    });
    api.react = update.react;

    let step = '';
    let stepSince = 0;
    function guide() {
        const doc = root.document;
        const content = doc.getElementById('divContent');
        const buttons = doc.getElementById('buttons');
        const products = doc.getElementById('productsDiv');
        const order = doc.getElementById('buttonOrder');
        // A rope pulled from the hint keeps it, and the layout, in place until released.
        if (!content || !buttons || !products || !order || root.lassoGame?.active) return;
        const look = { ...defaults, ...root.latestUiConfig?.nameInvite };
        const items = typeof orderData !== 'undefined' && orderData
            ? Object.values(orderData).reduce((total, count) => total + count, 0) : 0;
        const count = items ? String(items) : '';
        if (order.dataset.count !== count) order.dataset.count = count;
        const next = look.guide === 'none' ? '' : guideStep({
            logged: typeof currentUserLogged !== 'undefined' && Boolean(currentUserLogged), items,
            blocked: (typeof orderBusy !== 'undefined' && orderBusy) ||
                content.matches('.hidden, .needName, .needItems') || Boolean(doc.querySelector('.messageWindow'))
        });
        if (next !== step) {
            step = next;
            stepSince = Date.now();
        }
        const shown = Date.now() - stepSince >= look.guideDelay * 1000 ? step : '';
        content.dataset.guide = shown;
        content.dataset.guideStyle = look.guide;
        content.dataset.guideItems = look.guideItems ? 'on' : 'off';

        let hint = doc.getElementById('guideHint');
        if (hint && hint.dataset.step !== shown) {
            hint.remove();
            hint = null;
        }
        if (!shown) return;
        const custom = look[shown === 'pick' ? 'guidePickText' : 'guideOrderText'].trim();
        const text = custom || guideLines[doc.documentElement.lang === 'en' ? 'en' : 'he'][shown];
        if (!hint) {
            hint = doc.createElement('p');
            hint.id = 'guideHint';
            hint.dataset.step = shown;
            hint.setAttribute('role', 'status');
            content.insertBefore(hint, shown === 'pick' ? products : buttons);
        }
        if (hint.textContent !== text) hint.textContent = text;
    }
    setInterval(() => { if (!root.document.hidden) guide(); }, 300);
    setInterval(() => { if (!root.document.hidden) update(); }, 300);
}(typeof window === 'undefined' ? {} : window));
