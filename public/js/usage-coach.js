// The usage guide by the name field: one very simple instruction at a time, chosen by what the
// visitor is doing, with a short answer to what they just did.
(function (root) {
    'use strict';

    const defaults = { enabled: true, look: 'soft', motion: 'pop', pointer: true, highlight: true,
        reactions: true, rotate: 8, stuck: 12, size: 1,
        nameGuide: true, nameLook: 'same', nameMotion: 'same', nameSize: 1, nearText: '', tapAbove: true,
        nameLines: '', chooseLines: '', pickLines: '', orderLines: '' };
    const choices = {
        look: [['auto', 'כמו חבילת הסמלים'], ['soft', 'בהיר ועדין'], ['leaf', '🌿 שלט עלים'], ['wood', '🪵 שלט עץ'],
            ['bubble', '💬 בועה'], ['plain', 'טקסט נקי']],
        motion: [['pop', 'קופץ'], ['slide', 'גולש מהצד'], ['write', 'נכתב'], ['none', 'בלי תנועה']]
    };
    // The name steps may look different from the rest.
    for (const key of ['look', 'motion']) {
        choices['name' + key[0].toUpperCase() + key.slice(1)] = [['same', 'כמו שאר ההדרכה'], ...choices[key]];
    }
    const ranges = { rotate: [4, 30, 1], stuck: [5, 60, 1], size: [0.8, 1.6, 0.05], nameSize: [0.8, 1.8, 0.05] };
    const steps = ['name', 'choose', 'pick', 'order'];

    // `skip` names what the visitor already did, `needs` what has to be true for the line to make sense.
    const words = {
        he: {
            name: [['✍️ כתבו כאן את השם שלכם'], ['👇 נוגעים בתיבה וכותבים שם'], ['🔤 מספיקות כמה אותיות']],
            choose: [['👇 לוחצים על השם שלכם ברשימה'], ['🔤 לא מופיע? כותבים עוד אות'],
                ['⌫ טעיתם? מוחקים אות', { skip: 'backspace' }]],
            pick: [['➕ לוחצים על מה שרוצים'], ['👆 כל לחיצה מוסיפה אחד'],
                ['↕️ גוללים כדי לראות עוד', { skip: 'scroll', needs: 'scrollable' }],
                ['🪢 אפשר גם לתפוס בחבל מהכפתור', { needs: 'lasso', target: 'lasso' }]],
            order: [['🧺 סיימתם? לוחצים על ההזמנה'], ['➕ רוצים עוד? ממשיכים לבחור', { target: 'pick' }],
                ['➖ יותר מדי? המינוס מוריד', { skip: 'minus', needs: 'minus', target: 'minus' }]],
            welcome: '👋 שלום {name}!', added: '👍 נוסף! בסל: {items}', removed: '👌 ירד. בסל: {items}'
        },
        en: {
            name: [['✍️ Write your name here'], ['👇 Touch the box and type'], ['🔤 A few letters are enough']],
            choose: [['👇 Tap your name in the list'], ['🔤 Not there? Type another letter'],
                ['⌫ Typo? Delete a letter', { skip: 'backspace' }]],
            pick: [['➕ Tap what you want'], ['👆 Every tap adds one'],
                ['↕️ Scroll to see more', { skip: 'scroll', needs: 'scrollable' }],
                ['🪢 Or catch them with the rope button', { needs: 'lasso', target: 'lasso' }]],
            order: [['🧺 Done? Press order'], ['➕ Want more? Keep picking', { target: 'pick' }],
                ['➖ Too many? Minus takes one off', { skip: 'minus', needs: 'minus', target: 'minus' }]],
            welcome: '👋 Hi {name}!', added: '👍 Added! In basket: {items}', removed: '👌 Removed. In basket: {items}'
        }
    };

    const resolve = saved => ({ ...defaults, ...saved });

    const stepFor = ({ logged, items, typed }) => logged ? (items ? 'order' : 'pick') : typed ? 'choose' : 'name';

    // What just happened, from how the visitor's state changed.
    function reactionFor(before, now) {
        if (!before || !now.logged) return '';
        if (!before.logged) return 'welcome';
        if (now.items > before.items) return 'added';
        return now.items < before.items ? 'removed' : '';
    }

    // The lines that fit a step now. Lines written on the design page replace the built-in ones.
    function linesFor(step, state, learned, look, lang) {
        const own = String(look[step + 'Lines'] || '').split('\n').map(line => line.trim()).filter(Boolean);
        if (own.length) return own.map(text => ({ text, target: step }));
        return words[lang === 'en' ? 'en' : 'he'][step]
            .filter(([, rule = {}]) => !learned[rule.skip] && (!rule.needs || state[rule.needs]))
            .map(([text, rule]) => ({ text, target: rule?.target || step }));
    }

    // A new step opens with its main line; later ones are picked at random, never the same twice in a row.
    function chooseLine(lines, last, random = Math.random) {
        if (!last) return lines[0];
        const others = lines.filter(line => line.text !== last);
        return others[Math.floor(random() * others.length)] || lines[0];
    }

    const targets = { name: '.searchField', choose: '#autoComplete', pick: '#productsDiv > .item',
        minus: '#productsDiv > .item:has(.itemCount:not(:empty))', order: '#buttonOrder',
        lasso: '.coachRope' };

    // Shows the guide inside `host`; `tick` is given the visitor's state again and again.
    function attach(host, { settings, now = Date.now }) {
        const doc = host.ownerDocument;
        const line = doc.createElement('p');
        line.className = 'usageCoach';
        line.setAttribute('role', 'status');
        line.hidden = true;
        const icon = doc.createElement('span');
        icon.className = 'coachIcon';
        icon.setAttribute('aria-hidden', 'true');
        const text = doc.createElement('span');
        text.className = 'coachText';
        line.append(icon, text);
        host.append(line);

        const learned = {};
        let previous = null;
        let step = '';
        let shown = '';
        let changed = 0;
        let acted = now();
        let reaction = null;
        let marked = null;

        function mark(element) {
            if (marked === element) return;
            marked?.classList.remove('coachTarget');
            marked = element;
            element?.classList.add('coachTarget');
        }

        function replay(element) {
            element.classList.remove('coachPlay');
            void element.offsetWidth;
            element.classList.add('coachPlay');
        }

        function show(message) {
            const [, mine = '', rest = message] = message.match(/^(\P{L}+?)\s+(.*)$/u) || [];
            icon.textContent = mine;
            text.textContent = rest;
            shown = message;
            replay(line);
        }

        function point(look, target) {
            const element = look.highlight && targets[target] ? doc.querySelector(targets[target]) : null;
            mark(element);
            if (element) replay(element);
        }

        function dress(look, naming) {
            const own = (key, value) => naming && value !== 'same' ? value : look[key];
            const chosen = own('look', look.nameLook);
            Object.assign(line.dataset, {
                look: chosen === 'auto' ? root.uiElements?.current?.coach || 'soft' : chosen,
                motion: own('motion', look.nameMotion), pointer: look.pointer ? 'on' : 'off',
                // The name field is above the sign on the kiosk, the products below it.
                toward: naming ? 'up' : 'down' });
            line.style.setProperty('--coach-size', naming ? look.size * look.nameSize : look.size);
        }

        function hide() {
            line.hidden = true;
            mark(null);
            step = shown = '';
        }

        function tick(state) {
            const look = resolve(settings());
            const time = now();
            if (previous?.logged && !state.logged) Object.keys(learned).forEach(key => delete learned[key]);
            const kind = reactionFor(previous, state);
            if (!state.blocked) previous = state;
            if (kind && look.reactions) react(kind, state);

            if (!look.enabled || state.blocked) {
                hide();
                return;
            }
            const next = stepFor(state);
            const naming = next === 'name' || next === 'choose';
            const lang = doc.documentElement.lang === 'en' ? 'en' : 'he';

            if (reaction) {
                reaction.until ||= time + (reaction.kind === 'sent' ? 5000 : 2000);
                if (time < reaction.until) {
                    const message = (reaction.message || words[lang][reaction.kind])
                        .replace('{name}', reaction.name).replace('{items}', reaction.items);
                    line.hidden = false;
                    dress(look, false);
                    if (shown !== message) {
                        show(message);
                        mark(null);
                    }
                    return;
                }
                reaction = null;
                step = '';
            }

            if (naming && !look.nameGuide) {
                hide();
                return;
            }
            line.hidden = false;
            dress(look, naming);
            const lines = linesFor(next, state, learned, look, lang);
            if (!lines.length) return;
            // A line that stopped fitting, such as a tip just followed, gives way at once.
            if (next !== step || time - changed >= look.rotate * 1000 || !lines.some(item => item.text === shown)) {
                const chosen = chooseLine(lines, next === step ? shown : '');
                step = next;
                changed = time;
                show(chosen.text);
                point(look, chosen.target);
            } else if (time - acted >= look.stuck * 1000) {
                // Nothing happens for a while: call again.
                acted = time;
                replay(line);
                if (marked) replay(marked);
            }
        }

        function react(kind, state = {}) {
            reaction = { kind, name: state.name || '', items: state.items || 0, message: state.message, until: 0 };
        }

        return { tick, react, line,
            learn: key => { learned[key] = true; },
            touch: () => { acted = now(); },
            remove: () => { mark(null); line.remove(); } };
    }

    const api = { defaults, choices, ranges, steps, resolve, stepFor, reactionFor, linesFor, chooseLine, attach };
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        return;
    }
    root.usageCoach = api;

    // The kiosk.
    const doc = root.document;
    if (!doc.getElementById('searchBox')) return;
    // Instruction texts already written for the signs the guide replaces are not lost.
    const settings = () => {
        const look = resolve(root.latestUiConfig?.usageCoach);
        const old = root.latestUiConfig?.nameInvite || {};
        return { ...look, nameLines: look.nameLines || old.inviteText || '',
            chooseLines: look.chooseLines || old.chooseText || '', pickLines: look.pickLines || old.guidePickText || '',
            orderLines: look.orderLines || old.guideOrderText || '' };
    };
    let coach = null;
    // A box of fixed height around the sign, so its text, size and hiding move nothing else.
    const slot = doc.createElement('div');
    slot.className = 'coachSlot';
    // The handle of the rope game, at the side of the sign.
    const rope = doc.createElement('button');
    rope.type = 'button';
    rope.className = 'coachRope';
    rope.textContent = '🪢';
    rope.hidden = true;
    rope.setAttribute('aria-label', doc.documentElement.lang === 'en' ? 'Rope game: drag from here' : 'משחק החבל: גוררים מכאן');
    slot.append(rope);
    // Pressing the sign starts typing. Focus inside the tap itself is what opens a phone's keyboard.
    slot.addEventListener('pointerdown', event => {
        if (!event.target.closest('.coachRope')) event.preventDefault();
    });
    slot.addEventListener('click', event => {
        if (event.target.closest('.coachRope')) return;
        const field = doc.getElementById('searchBox');
        if (field.readOnly) return;
        // An already focused field whose keyboard was dismissed only reopens it when focused anew.
        if (doc.activeElement === field) field.blur();
        field.focus();
    });
    let pending = '';
    let soon = 0;

    function state() {
        const content = doc.getElementById('divContent');
        const products = doc.getElementById('productsDiv');
        const user = typeof currentUserLogged !== 'undefined' ? currentUserLogged : null;
        const items = typeof orderData !== 'undefined' && orderData
            ? Object.values(orderData).reduce((total, count) => total + count, 0) : 0;
        return {
            logged: Boolean(user), name: user?.nick || '', items,
            typed: Boolean(doc.getElementById('searchBox').value),
            scrollable: Boolean(products) && products.scrollHeight > products.clientHeight + 20,
            minus: Boolean(doc.querySelector('#productsDiv .itemDec')),
            lasso: Boolean(user) && !(typeof orderBusy !== 'undefined' && orderBusy) &&
                Boolean(root.gameRegistry?.settings(root.latestUiConfig?.gaming, 'lasso')?.enabled),
            // Messages that answer a problem, and open windows, have the floor.
            blocked: !doc.documentElement.classList.contains('page-ready') || !content ||
                (typeof orderBusy !== 'undefined' && orderBusy) ||
                content.matches('.hidden, .needName, .needItems') ||
                Boolean(doc.querySelector('.messageWindow, #nameHint, #userIndic .indicHint.error'))
        };
    }

    function tick() {
        if (doc.hidden || root.lassoGame?.active) return;
        const field = doc.getElementById('searchBoxDiv');
        if (!field) return;
        if (!coach) coach = attach(slot, { settings });
        const now = state();
        if (field.nextElementSibling !== slot) field.after(slot);
        if (pending) {
            // The reply to an order is worded in the language files.
            const message = typeof messageClient !== 'undefined' ? messageClient?.orderSent : '';
            if (message) coach.react(pending, { ...now, message });
            pending = '';
        }
        const look = resolve(settings());
        // The other instructions step aside for the guide.
        doc.body.dataset.coach = look.enabled ? 'on' : 'off';
        rope.hidden = !now.lasso;
        // Room for the larger of the two sizes, so passing from naming to ordering moves nothing.
        slot.style.setProperty('--coach-room', look.size * Math.max(1, look.nameSize));
        coach.tick(now);
    }

    // Right after the page's own handlers, so the answer to a tap comes at once.
    function follow() {
        coach?.touch();
        root.clearTimeout(soon);
        soon = root.setTimeout(tick, 60);
    }

    doc.addEventListener('click', event => {
        if (event.target.closest?.('.itemDec')) coach?.learn('minus');
        if (event.target.closest?.('#searchBackspace')) coach?.learn('backspace');
        follow();
    }, true);
    doc.addEventListener('input', follow, true);
    doc.addEventListener('scroll', event => {
        if (event.target.id === 'productsDiv' && event.target.scrollTop > 40) coach?.learn('scroll');
    }, { capture: true, passive: true });

    api.react = kind => { pending = kind; };
    api.sync = tick;
    root.setInterval(tick, 400);
    tick();
}(typeof window === 'undefined' ? {} : window));
