// The look of the product cards and how they answer a tap; shared by the store, the design page and the server.
(function (root) {
    'use strict';

    const defaults = { look: 'leaf', color: 'green', borderWidth: 3, radius: 26, gap: 14, columns: 'theme',
        textSize: 1.05, price: 'pill', picture: 'theme', add: 'corner', addText: '', badge: 'big',
        selected: true, steps: true, remove: true, tap: 'all', attention: 'wave',
        cardPadding: -1, cardMinHeight: 0, contentGap: -1, align: 'theme',
        imageWidth: 0, imageHeight: 0, imagePadding: -1, imageRadius: -1,
        imageFit: 'theme', imagePosition: 'center', imagePlacement: 'theme',
        imagePinchZoom: true, imagePinchMax: 3, imagePinchThreshold: 12, imagePinchResetMs: 180,
        nameSize: 0, priceSize: 0, pricePosition: 'theme', textColors: false,
        nameColor: '#223344', priceColor: '#276a3a', priceBackgroundColor: '#e4eee5',
        addSize: 0, addFontSize: 0, addPosition: 'theme', addColors: false,
        addColor: '#2f8f46', addTextColor: '#ffffff',
        badgeSize: 0, badgeFontSize: 0, badgePosition: 'theme', badgeColors: false,
        badgeColor: '#2f8f46', badgeTextColor: '#ffffff',
        scrollbar: 'auto', scrollSize: 16, scrollShow: 'always',
        scrollRailWidth: 0, scrollTrackWidth: 0, scrollThumbMin: 56, scrollTrackInset: 4,
        scrollSide: 'auto', scrollThumbShape: 'style', scrollRadius: 16, scrollBorderWidth: 2,
        scrollColors: false, scrollThumbColor: '#4f9d5d', scrollTrackColor: '#c9dfc9',
        scrollBorderColor: '#ffffff', scrollDecorColor: '#b7e07a',
        scrollOpacity: 1, scrollIdleOpacity: 0.35, scrollThumbOpacity: 1, scrollTrackOpacity: 1,
        scrollDecor: 'style', scrollEmoji: '🌿', scrollDecorSize: 16,
        scrollShadow: 'style', scrollShadowSize: 8 };
    const choices = {
        look: [['leaf', '🍃 עלה'], ['raised', '🔘 כפתור בולט'], ['soft', 'מסגרת רכה'], ['sticker', '🏷️ מדבקה'],
            ['wood', '🪵 עץ'], ['neon', '✨ ניאון'], ['sketch', '✏️ ציור יד'], ['theme', 'כמו ערכת העיצוב']],
        color: [['green', 'ירוק'], ['orange', 'כתום'], ['pink', 'ורוד'], ['blue', 'כחול'], ['gold', 'זהב'],
            ['rainbow', '🌈 צבע לכל מוצר'], ['theme', 'של הערכה']],
        columns: [['theme', 'כמו ערכת העיצוב'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']],
        price: [['pill', 'בועה'], ['tag', 'תווית מלאה'], ['plain', 'טקסט בלבד']],
        picture: [['theme', 'כמו ערכת העיצוב'], ['round', 'עגולה'], ['square', 'ריבועית'], ['wide', 'רחבה']],
        add: [['corner', '➕ עיגול בפינה'], ['bar', 'פס "הוסף" בתחתית'], ['none', 'בלי']],
        badge: [['big', 'גדול ובולט'], ['theme', 'רגיל']],
        tap: [['all', 'הכל יחד'], ['pop', 'קפיצה'], ['plus', '‎+1 עולה'], ['fly', 'תמונה עפה להזמנה'], ['none', 'בלי']],
        attention: [['wave', 'גל קפיצות'], ['glow', 'הילה פועמת'], ['add', 'כפתור ה־➕ קופץ'], ['none', 'בלי']],
        scrollbar: [['auto', 'כמו חבילת הסמלים'], ['soft', 'עדין ודק'], ['vine', '🌿 גבעול ועלה'], ['rope', '🪢 חבל'],
            ['pill', '🔘 כפתור'], ['glow', '✨ זוהר'], ['theme', 'הרגיל של הדפדפן']],
        scrollShow: [['always', 'תמיד'], ['scroll', 'מודגש רק בגלילה']],
        scrollSide: [['auto', 'לפי כיוון השפה'], ['left', 'שמאל'], ['right', 'ימין']],
        scrollThumbShape: [['style', 'לפי הסגנון'], ['round', 'עגול'], ['square', 'מרובע'], ['custom', 'עיגול מותאם']],
        scrollDecor: [['style', 'לפי הסגנון'], ['none', 'בלי קישוט'], ['grip', 'פסי אחיזה'],
            ['dots', 'נקודות'], ['leaf', 'עלה'], ['emoji', 'אימוג׳י או סמל']],
        scrollShadow: [['style', 'לפי הסגנון'], ['none', 'בלי'], ['soft', 'צל רך'], ['glow', 'הילה']],
        align: [['theme', 'לפי הסגנון'], ['start', 'תחילת השורה'], ['center', 'מרכז'], ['end', 'סוף השורה']],
        imageFit: [['theme', 'לפי הערכה'], ['contain', 'תמונה שלמה'], ['cover', 'מילוי וחיתוך']],
        imagePosition: [['center', 'מרכז'], ['top', 'למעלה'], ['bottom', 'למטה'], ['left', 'שמאל'], ['right', 'ימין']],
        imagePlacement: [['theme', 'לפי הערכה'], ['top', 'מעל הטקסט'], ['bottom', 'מתחת לטקסט']],
        pricePosition: [['theme', 'לפי הסגנון'], ['after', 'מיד אחרי השם'], ['bottom', 'בתחתית'], ['above', 'לפני השם']],
        addPosition: [['theme', 'לפי הסגנון'], ['top-left', 'למעלה משמאל'], ['top-right', 'למעלה מימין'],
            ['bottom-left', 'למטה משמאל'], ['bottom-right', 'למטה מימין']],
        badgePosition: [['theme', 'לפי הסגנון'], ['top-left', 'למעלה משמאל'], ['top-right', 'למעלה מימין'],
            ['bottom-left', 'למטה משמאל'], ['bottom-right', 'למטה מימין']]
    };
    const ranges = { borderWidth: [0, 8, 1], radius: [0, 40, 2], gap: [4, 32, 2], textSize: [0.8, 1.8, 0.05],
        cardPadding: [-1, 32, 1], cardMinHeight: [0, 500, 10], contentGap: [-1, 32, 1],
        imageWidth: [0, 100, 5], imageHeight: [0, 400, 10], imagePadding: [-1, 32, 1], imageRadius: [-1, 60, 1],
        imagePinchMax: [1.5, 5, 0.5], imagePinchThreshold: [6, 30, 1], imagePinchResetMs: [0, 400, 20],
        nameSize: [0, 40, 1], priceSize: [0, 40, 1], addSize: [0, 64, 2], addFontSize: [0, 40, 1],
        badgeSize: [0, 72, 2], badgeFontSize: [0, 40, 1],
        scrollSize: [10, 48, 2], scrollRailWidth: [0, 80, 2], scrollTrackWidth: [0, 48, 1],
        scrollThumbMin: [24, 160, 4], scrollTrackInset: [0, 20, 1], scrollRadius: [0, 40, 1],
        scrollBorderWidth: [0, 6, 1], scrollOpacity: [0, 1, 0.05], scrollIdleOpacity: [0, 1, 0.05],
        scrollThumbOpacity: [0, 1, 0.05], scrollTrackOpacity: [0, 1, 0.05],
        scrollDecorSize: [10, 36, 1], scrollShadowSize: [0, 20, 1] };

    const preset = (label, changes) => ({ label, settings: { ...defaults, ...changes } });
    const presets = {
        garden: preset('🌿 גינה', {}),
        button: preset('🔘 כפתורים', { look: 'raised', color: 'orange', radius: 20, price: 'tag', add: 'bar' }),
        pub: preset('🍺 פאב', { look: 'wood', color: 'gold', borderWidth: 5, radius: 16, price: 'tag', add: 'bar',
            attention: 'add' }),
        sticker: preset('🏷️ מדבקות', { look: 'sticker', color: 'pink', borderWidth: 5, radius: 22, gap: 18,
            picture: 'round', attention: 'add' }),
        party: preset('🎉 מסיבה', { look: 'raised', color: 'rainbow', borderWidth: 4, radius: 30, textSize: 1.15 }),
        night: preset('✨ לילה', { look: 'neon', color: 'blue', borderWidth: 2, radius: 20, attention: 'glow' }),
        big: preset('👆 ענק', { look: 'raised', color: 'green', borderWidth: 5, columns: '1', textSize: 1.45,
            add: 'bar' }),
        compact: preset('▦ צפוף', { look: 'soft', color: 'theme', borderWidth: 2, radius: 14, gap: 8, columns: '3',
            textSize: 0.9, picture: 'square', tap: 'pop', attention: 'none' }),
        original: preset('המקורי', { look: 'theme', color: 'theme', add: 'none', badge: 'theme', selected: false,
            steps: false, remove: false, textSize: 1, tap: 'none', attention: 'none', scrollbar: 'theme' })
    };

    function valid(settings) {
        return Boolean(settings) && typeof settings === 'object' && !Array.isArray(settings) &&
            Object.entries(settings).every(([key, value]) => {
                if (!Object.hasOwn(defaults, key)) return false;
                if (choices[key]) return choices[key].some(([option]) => option === value);
                if (ranges[key]) return typeof value === 'number' && value >= ranges[key][0] && value <= ranges[key][1];
                if (key === 'addText') return typeof value === 'string' && value.length <= 20;
                if (key === 'scrollEmoji') return typeof value === 'string' && value.length <= 16 &&
                    !/[\u0000-\u001f\u007f]/.test(value);
                if (key.endsWith('Color')) return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
                return typeof value === 'boolean';
            });
    }

    // The manager's own saved looks, by name.
    function validPresets(saved) {
        return Boolean(saved) && typeof saved === 'object' && !Array.isArray(saved) &&
            Object.keys(saved).length <= 20 &&
            Object.entries(saved).every(([name, settings]) =>
                name.trim() && name.length <= 30 && name !== '__proto__' && valid(settings));
    }

    const resolve = saved => ({ ...defaults, ...(valid(saved) ? saved : {}) });

    function apply(target, saved) {
        const look = resolve(saved);
        const data = target.dataset;
        data.cards = 'on';
        for (const key of ['look', 'color', 'columns', 'price', 'picture', 'add', 'badge', 'tap', 'attention',
            'align', 'imageFit', 'imagePosition', 'imagePlacement', 'pricePosition']) {
            data['cards' + key[0].toUpperCase() + key.slice(1)] = look[key];
        }
        data.cardsSelected = look.selected ? 'on' : 'off';
        data.cardsSteps = look.steps ? 'on' : 'off';
        data.cardsRemove = look.remove ? 'on' : 'off';
        data.cardsImagePinch = look.imagePinchZoom ? 'on' : 'off';
        for (const key of ['cardPadding', 'cardMinHeight', 'contentGap', 'imageWidth', 'imageHeight',
            'imagePadding', 'imageRadius', 'nameSize', 'priceSize', 'addSize', 'addFontSize', 'badgeSize', 'badgeFontSize']) {
            const active = look[key] !== defaults[key];
            data['cards' + key[0].toUpperCase() + key.slice(1)] = active ? 'on' : 'off';
            target.style.setProperty('--card-' + key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()),
                active ? look[key] + (key === 'imageWidth' ? '%' : 'px') : 'initial');
        }
        for (const group of ['text', 'add', 'badge']) data['cards' + group[0].toUpperCase() + group.slice(1) + 'Colors'] =
            look[group + 'Colors'] ? 'on' : 'off';
        for (const key of ['align', 'imageFit', 'imagePosition']) target.style.setProperty(
            '--card-' + key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()), look[key]);
        for (const key of ['nameColor', 'priceColor', 'priceBackgroundColor', 'addColor', 'addTextColor', 'badgeColor', 'badgeTextColor']) {
            target.style.setProperty('--card-' + key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()), look[key]);
        }
        for (const part of ['add', 'badge']) {
            const position = look[part + 'Position'];
            data['cards' + part[0].toUpperCase() + part.slice(1) + 'Position'] = position;
            for (const edge of ['top', 'bottom', 'left', 'right']) {
                target.style.setProperty('--card-' + part + '-' + edge, position.includes(edge) ? '6px' : 'auto');
            }
        }
        data.cardsScroll = look.scrollbar === 'auto'
            ? root.uiElements?.current?.scrollbar || 'soft' : look.scrollbar;
        data.cardsScrollShow = look.scrollShow;
        data.cardsScrollSide = look.scrollSide;
        data.cardsScrollShape = look.scrollThumbShape;
        data.cardsScrollDecor = look.scrollDecor;
        data.cardsScrollShadow = look.scrollShadow;
        data.cardsScrollMin = String(look.scrollThumbMin);
        const thumbWidth = Math.max(look.scrollSize, look.scrollBorderWidth * 2);
        target.style.setProperty('--card-scroll', thumbWidth + 'px');
        const railWidth = Math.max(thumbWidth, look.scrollRailWidth || thumbWidth + 8);
        const variables = {
            'rail-width': railWidth + 'px',
            'track-width': look.scrollTrackWidth ? Math.min(railWidth, look.scrollTrackWidth) + 'px' : 'initial',
            'track-inset': look.scrollTrackInset + 'px', radius: look.scrollRadius + 'px',
            'border-width': look.scrollBorderWidth + 'px', opacity: look.scrollOpacity,
            'idle-opacity': look.scrollIdleOpacity, 'thumb-opacity': look.scrollThumbOpacity,
            'track-opacity': look.scrollTrackOpacity, symbol: JSON.stringify(look.scrollEmoji),
            'decor-size': look.scrollDecorSize + 'px', 'shadow-size': look.scrollShadowSize + 'px',
            thumb: look.scrollColors ? look.scrollThumbColor : 'initial',
            track: look.scrollColors ? look.scrollTrackColor : 'initial',
            border: look.scrollColors ? look.scrollBorderColor : 'initial',
            decor: look.scrollColors ? look.scrollDecorColor : 'initial',
            'thumb-dark': look.scrollColors ? `color-mix(in srgb, ${look.scrollThumbColor} 65%, #000)` : 'initial',
            'track-dark': look.scrollColors ? `color-mix(in srgb, ${look.scrollTrackColor} 65%, #000)` : 'initial'
        };
        for (const [key, value] of Object.entries(variables)) target.style.setProperty('--card-scroll-' + key, value);
        // Side-by-side cards have no room for the theme's picture-beside-text layout.
        if (Number(look.columns) > 1 && data.shopItems === 'full') data.shopItems = 'grid';
        target.style.setProperty('--card-border', look.borderWidth + 'px');
        target.style.setProperty('--card-radius', look.radius + 'px');
        target.style.setProperty('--card-gap', look.gap + 'px');
        target.style.setProperty('--card-text', look.textSize);
        const english = target.ownerDocument?.documentElement.lang === 'en';
        target.style.setProperty('--card-add-text', JSON.stringify(look.addText.trim() || (english ? 'Add' : 'הוסף')));
        // Absent on the server and until the scrollbar script has loaded.
        target.ownerDocument?.defaultView?.productScroll?.refresh();
        target.ownerDocument?.defaultView?.productImageZoom?.refresh();
    }

    // What a tap inside a card asks for: take one back, leave the order as it is, or (neither) add one.
    function tapped(target, steps, removable) {
        const amount = target.closest('.item').querySelector('.itemCount')?.textContent;
        if (!steps) return { remove: Boolean(removable && target.closest('.itemCount') && amount), keep: false };
        const minus = Boolean(target.closest('.itemDec'));
        return { remove: Boolean(minus && amount), keep: Boolean(minus && !amount) };
    }

    const api = { defaults, choices, ranges, presets, valid, validPresets, resolve, apply, tapped };
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        return;
    }
    root.productCards = api;

    const doc = root.document;
    const lively = () => doc.body.dataset.shopMotion !== 'off' && root.powerSaver?.level !== 'saver' &&
        !root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const center = element => {
        const box = element.getBoundingClientRect();
        return [box.left + box.width / 2, box.top + box.height / 2];
    };

    function float(content, [x, y], frames, duration) {
        const element = typeof content === 'string' ? doc.createElement('span') : content;
        if (typeof content === 'string') element.textContent = content;
        element.classList.add('cardFloat');
        element.setAttribute('aria-hidden', 'true');
        element.style.left = x + 'px';
        element.style.top = y + 'px';
        doc.body.append(element);
        element.animate(frames, { duration, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)', fill: 'forwards' })
            .onfinish = () => element.remove();
    }

    // The answer to a tap: `tap` is the chosen effect, `removed` when one was taken back.
    function react(card, tap, removed, target) {
        if (tap === 'none' || !card.animate || !lively()) return;
        const has = effect => tap === effect || tap === 'all';
        const from = center(card);
        if (has('pop')) card.animate([{ scale: 1 }, { scale: 0.9 }, { scale: 1.07 }, { scale: 1 }], { duration: 320 });
        if (has('plus')) float(removed ? '−1' : '+1', from, [{ translate: '-50% -50%', scale: 0.6 },
            { translate: '-50% -160%', scale: 1.5, opacity: 1, offset: 0.6 }, { translate: '-50% -220%', opacity: 0 }], 750);
        const picture = card.querySelector('img');
        if (!removed && has('fly') && picture && target?.offsetParent) {
            const copy = doc.createElement('img');
            copy.src = picture.src;
            const [toX, toY] = center(target);
            float(copy, from, [{ translate: '-50% -50%', scale: 1 },
                { translate: `calc(-50% + ${toX - from[0]}px) calc(-50% + ${toY - from[1]}px)`, scale: 0.2,
                    rotate: '25deg', opacity: 0.5 }], 550);
        }
    }
    api.react = react;

    // Capturing, so that taking one back happens before the card adds another.
    doc.addEventListener('click', event => {
        const card = event.target.closest?.('#productsDiv > .item');
        if (!card || card.getAttribute('aria-disabled') === 'true' || (typeof orderBusy !== 'undefined' && orderBusy)) return;
        const { cardsSteps, cardsRemove, cardsTap } = doc.body.dataset;
        const { remove, keep } = tapped(event.target, cardsSteps === 'on', cardsRemove === 'on');
        if (keep || remove) event.stopPropagation();
        if (keep) return;
        if (remove) root.removeItem(card.id.replace('item', ''));
        react(card, cardsTap, remove, doc.getElementById('buttonOrder') || doc.getElementById('reviewButton'));
    }, true);
    // The plus is the card itself; the minus needs its own keys.
    doc.addEventListener('keydown', event => {
        if (!['Enter', ' '].includes(event.key) ||
            !event.target.matches?.('#productsDiv > .item > .itemDec, #productsDiv > .item > .itemCount[role="button"]')) return;
        event.preventDefault();
        event.target.click();
    });
}(typeof window === 'undefined' ? {} : window));
