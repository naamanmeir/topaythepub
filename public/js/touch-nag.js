// The message for whoever holds several fingers on the header. Its settings are listed once here:
// the design page builds its form from them, and the server validates saved values against them.
(function (root) {
    'use strict';

    const range = (key, label, initial, min, max, step) => ({ key, label, type: 'range', initial, min, max, step });
    const choice = (key, label, initial, options) => ({ key, label, type: 'select', initial, options });
    const color = (key, label, initial) => ({ key, label, type: 'color', initial });
    const text = (key, label, initial, length, rows) => ({ key, label, type: 'text', initial, length, rows });
    const onOff = [['on', 'פועל'], ['off', 'כבוי']];
    // Grouped settings get their own heading, and the surprise button leaves them alone.
    const group = (name, list) => list.map(field => ({ ...field, group: name }));
    const fields = [
        choice('nag', 'הודעה', 'on', onOff),
        text('nagText', 'טקסט (שורה לכל נוסח, נבחר באקראי)', 'רוצה מגן לטלפון? 📱', 300, 3),
        range('nagFingers', 'מספר אצבעות', 2, 2, 5, 1),
        range('nagSeconds', 'זמן לחיצה (שניות)', 4, 1, 30, 0.5),
        range('nagShow', 'זמן הצגה (שניות)', 4, 1, 15, 0.5),
        range('nagCatch', 'זמן לתפוס אחרי עזיבה (שניות)', 1.5, 0.5, 10, 0.5),
        range('nagPause', 'הפסקה בין הודעות (שניות)', 20, 0, 300, 5),
        choice('nagMix', 'הפתעה בכל הופעה', 'off', [['off', 'לפי הבחירות למטה'], ['look', 'סגנון אקראי'], ['all', 'הכול אקראי, כולל המשחק']]),
        choice('nagPlace', 'מיקום', 'center', [['top', 'למעלה'], ['center', 'באמצע'], ['bottom', 'למטה'], ['random', 'אקראי']]),
        choice('nagShape', 'צורה', 'burst', [['burst', 'פיצוץ קומיקס'], ['bubble', 'בועה'], ['box', 'שלט'], ['circle', 'עיגול'], ['heart', 'לב'], ['star', 'כוכב'], ['flower', 'פרח'], ['cloud', 'ענן'], ['leaf', 'עלה'], ['none', 'טקסט בלבד'], ['random', 'אקראי']]),
        choice('nagFont', 'גופן', 'suez', [['theme', 'של הערכה'], ['suez', 'Suez One'], ['karantina', 'Karantina'], ['fredoka', 'Fredoka'], ['amatic', 'Amatic'], ['secular', 'Secular One'], ['random', 'אקראי']]),
        range('nagSize', 'גודל', 2, 0.8, 4, 0.1),
        range('nagTilt', 'הטיה (מעלות)', -6, -45, 45, 1),
        choice('nagEnter', 'כניסה', 'spin', [['spin', 'מסתחררת'], ['slam', 'נוחתת בעוצמה'], ['zoom', 'זום'], ['drop', 'נופלת'], ['bounce', 'קופצת'], ['swing', 'מתנדנדת'], ['flip', 'מתהפכת'], ['heartbeat', 'בפעימות לב'], ['tada', 'טה־דה!'], ['roll', 'מתגלגלת'], ['whirl', 'סופת טורנדו'], ['grow', 'צומחת מהאדמה'], ['disco', 'הופעת דיסקו'], ['random', 'אקראי']]),
        range('nagSpin', 'סיבובים בכניסה', 3, 0, 10, 1),
        choice('nagLoop', 'תנועה', 'jelly', [['jelly', 'ג׳לי'], ['wobble', 'מתנודדת'], ['shake', 'רועדת'], ['pulse', 'פועמת'], ['spin', 'מסתובבת'], ['float', 'מרחפת'], ['heartbeat', 'דופק אהבה'], ['dance', 'רוקדת'], ['disco', 'דיסקו'], ['hop', 'מקפצת משמחה'], ['breeze', 'ברוח כמו עץ'], ['tada', 'טה־דה!'], ['random', 'אקראי'], ['none', 'בלי']]),
        range('nagSpeed', 'מהירות תנועה', 1.5, 0.25, 4, 0.25),
        range('nagPower', 'עוצמת תנועה', 1.5, 0, 3, 0.1),
        choice('nagWords', 'מילים רוקדות', 'on', [...onOff, ['random', 'אקראי']]),
        choice('nagExit', 'יציאה', 'fly', [['fly', 'עפה'], ['shrink', 'מתכווצת'], ['explode', 'מתפוצצת'], ['spin', 'מסתחררת'], ['fade', 'נמוגה'], ['balloon', 'ממריאה כמו בלון'], ['fall', 'נושרת כמו עלה'], ['roll', 'מתגלגלת החוצה'], ['heartbeat', 'פעימה אחרונה'], ['random', 'אקראי']]),
        choice('nagColors', 'צבעים', 'rainbow', [['rainbow', 'קשת מתחלפת'], ['disco', 'דיסקו'], ['nature', 'טבע'], ['love', 'אהבה'], ['happy', 'שמח'], ['ocean', 'ים'], ['night', 'לילה'], ['candy', 'סוכריה'], ['random', 'אקראי'], ['theme', 'של הערכה'], ['custom', 'בחירה אישית']]),
        color('nagBg', 'צבע רקע', '#ff2e93'),
        color('nagInk', 'צבע טקסט', '#ffffff'),
        color('nagEdge', 'צבע מסגרת', '#ffe600'),
        range('nagBorder', 'עובי מסגרת', 6, 0, 16, 1),
        choice('nagLine', 'סוג מסגרת', 'solid', [['solid', 'רציפה'], ['dashed', 'מקווקוות'], ['dotted', 'נקודות'], ['double', 'כפולה'], ['random', 'אקראי']]),
        range('nagGlow', 'זוהר', 30, 0, 60, 2),
        choice('nagEmojiSet', 'ערכת אימוג׳ים', 'custom', [['custom', 'מהשורה למטה'], ['nature', 'טבע'], ['trees', 'עצים'], ['love', 'אהבה'], ['together', 'ביחד'], ['happy', 'שמח'], ['disco', 'דיסקו'], ['sea', 'ים'], ['party', 'מסיבה'], ['pets', 'חיות'], ['random', 'אקראי']]),
        text('nagEmojis', 'אימוג׳ים', '📱🛡️💥🤪🍺', 60, 1),
        range('nagEmojiCount', 'כמות אימוג׳ים', 30, 0, 80, 1),
        choice('nagEmojiMove', 'תנועת אימוג׳ים', 'explode', [['explode', 'מתפוצצים'], ['rain', 'גשם'], ['rise', 'עולים'], ['swirl', 'מערבולת'], ['fountain', 'מזרקה'], ['dance', 'רוקדים במקום'], ['ring', 'מעגל ביחד'], ['fall', 'נושרים מתנדנדים'], ['random', 'אקראי']]),
        // Any other value is the name of one of the header animations.
        choice('nagBursts', 'אנימציות מסביב', 'mix', [['mix', 'מעורב'], ['random', 'אחת באקראי'], ['none', 'בלי']]),
        range('nagBurstCount', 'כמות אנימציות', 5, 0, 10, 1),
        choice('nagScreen', 'אפקט מסך', 'all', [['all', 'הכול'], ['shake', 'רעידה'], ['flash', 'הבזק'], ['dim', 'החשכה'], ['lights', 'אורות דיסקו'], ['sunny', 'אור שמש'], ['love', 'הילה ורודה'], ['forest', 'הילה ירוקה'], ['random', 'אקראי'], ['none', 'בלי']]),
        // Keep the saved "order" value compatible with existing themes.
        choice('nagSound', 'צליל', 'order', [['order', 'צליל שבירה'], ['message', 'צליל הודעה'], ['interaction', 'צליל לחיצה'], ['random', 'אקראי'], ['off', 'בלי']]),
        choice('nagVibrate', 'רטט', 'on', onOff),
        range('nagShrink', 'הודעה נרגעת ומתכווצת אחרי (שניות, 0 = אף פעם; גם בתפיסה)', 3, 0, 15, 0.5),
        range('nagShrinkSize', 'גודל אחרי ההתכווצות', 0.55, 0.3, 1, 0.05),
        range('nagShrinkFade', 'אטימות אחרי ההתכווצות', 0.7, 0.3, 1, 0.05),
        ...group('משחק במגע', [
            choice('nagDepth', 'צביטה אנכית: קדימה ואחורה בעומק', 'on', onOff),
            choice('nagPlay', 'אפשר לגעת בהודעה', 'on', onOff),
            choice('nagDrag', 'גרירה', 'on', onOff),
            choice('nagPinch', 'הגדלה בצביטה', 'on', onOff),
            choice('nagRotate', 'סיבוב בשתי אצבעות', 'on', onOff),
            choice('nagFling', 'זריקה וקפיצה מהקירות', 'on', onOff),
            choice('nagRelease', 'אחרי עזיבה', 'stay', [['stay', 'נשארת'], ['back', 'חוזרת למקום'], ['random', 'אקראי']]),
            choice('nagTouchFx', 'אפקט בכל נגיעה', 'both', [['both', 'אימוג׳ים ואנימציה'], ['emojis', 'אימוג׳ים'], ['bloom', 'אנימציה'], ['random', 'אקראי'], ['none', 'בלי']])
        ]),
        ...group('שלבים: מחזיקים את האצבע המקורית ומסובבים ביד השנייה', [
            choice('nagGame', 'שלבים', 'on', onOff),
            choice('nagHold', 'מה צריך להמשיך להחזיק', 'any', [['any', 'אצבע מקורית אחת לפחות'], ['all', 'את כל האצבעות המקוריות']]),
            range('nagLevelSeconds', 'זמן החזקה עד לשלב הבא (שניות)', 3, 1, 20, 0.5),
            range('nagLevels', 'מספר שלבי סיבוב', 3, 1, 5, 1),
            range('nagTurns', 'סיבובים בשלב הראשון', 2, 0.5, 10, 0.5),
            range('nagTurnsStep', 'תוספת סיבובים בכל שלב', 1, 0, 5, 0.5),
            choice('nagDirection', 'כיוון', 'switch', [['switch', 'מתחלף בכל שלב'], ['any', 'לאן שרוצים'], ['random', 'אקראי']]),
            range('nagUnwind', 'החפץ חוזר אחורה כשעוזבים (סיבובים בשנייה)', 0.3, 0, 2, 0.1),
            text('nagObjects', 'חפצים לסיבוב (אימוג׳י לכל שלב)', '🛡️📱🍺🪩🍕', 60, 1),
            choice('nagObjectOrder', 'סדר החפצים', 'order', [['order', 'לפי הסדר'], ['random', 'אקראי']]),
            range('nagObjectSize', 'גודל החפץ', 8, 4, 14, 0.5),
            text('nagLevelText', 'הוראה ({level} שלב, {turns} סיבובים, {object} חפץ, {way} כיוון)',
                'שלב {level}: סובבו את {object} {turns} סיבובים {way}', 150, 1),
            text('nagWinText', 'הודעת ניצחון (שורה לכל נוסח)', 'אלופים! מגן לטלפון מגיע לכם 🏆', 150, 2),
            text('nagLoseText', 'הודעת הפסד (שורה לכל נוסח)', 'אופס, עזבתם! 🙈', 150, 2)
        ])
    ];
    const defaults = Object.fromEntries(fields.map(field => [field.key, field.initial]));

    const random = (min, max) => min + Math.random() * (max - min);
    const pick = list => list[Math.floor(Math.random() * list.length)];
    const lines = source => String(source).split('\n').map(line => line.trim()).filter(Boolean);

    // Background, text and border of each named palette.
    const palettes = {
        nature: ['#2f7d46', '#fffbe6', '#b7e07a'],
        love: ['#d81b60', '#fff0f5', '#ffb3cd'],
        happy: ['#ffd23f', '#4a2a00', '#ff7a45'],
        ocean: ['#0277bd', '#e8fbff', '#6fe3e1'],
        night: ['#1b1f4b', '#fff4c2', '#8f7bff'],
        candy: ['#ff8fd0', '#3b1650', '#8ff0ff']
    };
    const emojiSets = {
        nature: '🌿🌸🦋🌻🐝🌈', trees: '🌳🌲🌴🍃🍂🌰', love: '❤️💕💘😍💋🌹', together: '🤝🫂🍻👯💞🙌',
        happy: '😄🥳🌞🎈😂✨', disco: '🪩🕺💃🎶✨🎉', sea: '🐠🐬🌊🐚⭐🦀', party: '🎉🎊🥳🎂🍾🎈', pets: '🐶🐱🐰🦊🐼🐾'
    };
    // Points (in percent) of the clipped message shapes.
    const polygon = (count, at) => Array.from({ length: count }, (_, index) =>
        at(index * Math.PI * 2 / count, index).map(value => value.toFixed(1) + '%').join(' ')).join(',');
    const radial = (count, reach) => polygon(count, (angle, index) =>
        [50 + Math.cos(angle - Math.PI / 2) * reach(angle, index), 50 + Math.sin(angle - Math.PI / 2) * reach(angle, index)]);
    const clips = {
        burst: radial(28, (angle, index) => index % 2 ? 50 : 40),
        star: radial(16, (angle, index) => index % 2 ? 40 : 51),
        flower: radial(72, angle => 43 + 7 * Math.abs(Math.sin(angle * 4))),
        cloud: radial(90, angle => 43 + 7 * Math.abs(Math.sin(angle * 5.5))),
        leaf: polygon(60, angle => [50 - Math.cos(angle) * 50,
            50 + Math.sign(Math.sin(angle)) * Math.abs(Math.sin(angle)) ** 1.3 * 48]),
        heart: polygon(60, angle => [50 + Math.sin(angle) ** 3 * 50,
            44 - (13 * Math.cos(angle) - 5 * Math.cos(2 * angle) - 2 * Math.cos(3 * angle) - Math.cos(4 * angle)) * 3.1])
    };

    // What the surprise setting re-rolls; ranges have narrower bounds than their sliders, to stay on screen.
    const lookMix = ['nagPlace', 'nagShape', 'nagFont', ['nagSize', 1.2, 2.6], ['nagTilt', -25, 25], 'nagEnter',
        ['nagSpin', 0, 8], 'nagLoop', ['nagSpeed', 0.5, 3], ['nagPower', 0.5, 2.5], 'nagWords', 'nagExit', 'nagColors',
        ['nagBorder', 2, 14], 'nagLine', ['nagGlow', 0, 50], ['nagEmojiCount', 10, 60], 'nagEmojiSet', 'nagEmojiMove', 'nagBursts',
        ['nagBurstCount', 2, 8], 'nagScreen'];
    const gameMix = [...lookMix, 'nagRelease', 'nagTouchFx', ['nagLevelSeconds', 2, 4], ['nagLevels', 1, 4],
        ['nagTurns', 1, 3], ['nagTurnsStep', 0, 1.5], 'nagDirection', 'nagObjectOrder', ['nagObjectSize', 6, 11]];

    // Turns every "random" choice into a real one, for a single appearance.
    function roll(saved) {
        const settings = { ...defaults, ...saved };
        const values = key => {
            if (key === 'nagBursts') return root.headerBloom?.names || ['mix'];
            // The custom palette is a choice of its own, and "random" colours are made by palette().
            if (key === 'nagColors') return ['rainbow', 'disco', ...Object.keys(palettes), 'random', 'theme'];
            return fields.find(field => field.key === key).options.map(([value]) => value).filter(value =>
                value !== 'random' && (value !== 'none' || key === 'nagShape') && (key !== 'nagSound' || value !== 'off'));
        };
        const mix = { look: lookMix, all: gameMix }[settings.nagMix] || [];
        mix.forEach(entry => {
            const [key, min, max] = [entry].flat();
            // Whatever was switched off stays off.
            if (settings[key] === 'none' && key !== 'nagShape') return;
            if (min === undefined) {
                settings[key] = pick(values(key));
                return;
            }
            const { step } = fields.find(field => field.key === key);
            settings[key] = Number((min + Math.round(random(0, max - min) / step) * step).toFixed(2));
        });
        fields.forEach(({ key, type }) => {
            if (type === 'select' && key !== 'nagColors' && settings[key] === 'random') settings[key] = pick(values(key));
        });
        if (emojiSets[settings.nagEmojiSet]) settings.nagEmojis = emojiSets[settings.nagEmojiSet];
        return settings;
    }

    // Keyframes of the entrance; the exit plays its own set forwards.
    const entrances = {
        spin: turns => [{ scale: 0, rotate: -360 * turns + 'deg' }, { scale: 1.2, offset: 0.8 }, { scale: 1 }],
        slam: () => [{ scale: 7, opacity: 0 }, { scale: 0.75, opacity: 1, offset: 0.65 }, { scale: 1.15, offset: 0.82 }, { scale: 1 }],
        zoom: () => [{ scale: 0 }, { scale: 1 }],
        drop: () => [{ translate: '0 -100vh' }, { translate: '0 0', offset: 0.6 }, { translate: '0 -60px', offset: 0.8 }, { translate: '0 0' }],
        bounce: () => [{ scale: 0.2 }, { scale: 1.35, offset: 0.4 }, { scale: 0.8, offset: 0.65 }, { scale: 1.1, offset: 0.85 }, { scale: 1 }],
        swing: () => [{ rotate: '-120deg' }, { rotate: '60deg' }, { rotate: '-30deg' }, { rotate: '12deg' }, { rotate: '0deg' }],
        flip: turns => [{ transform: `rotateY(${360 * Math.max(1, turns)}deg) scale(0)` }, { transform: 'rotateY(0deg) scale(1)' }],
        heartbeat: () => [0, 1.25, 0.8, 1.2, 0.95, 1].map(scale => ({ scale })),
        tada: () => [{ scale: 0, rotate: '0deg' }, { scale: 1.25, rotate: '-14deg' }, { rotate: '12deg' }, { rotate: '-9deg' },
            { rotate: '6deg' }, { scale: 1, rotate: '0deg' }],
        roll: turns => [{ translate: '110vw 0', rotate: 360 * Math.max(1, turns) + 'deg' }, { translate: '0 0', rotate: '0deg' }],
        whirl: turns => [0, 1, 2, 3, 4].map(step => ({ translate: `${Math.sin(step * 2.4) * (4 - step) * 12}vw ${(4 - step) * -11}vh`,
            rotate: 360 * turns * (1 - step / 4) + 'deg', scale: step / 4 })),
        grow: () => [{ scale: '0.2 0', translate: '0 40vh' }, { scale: '0.6 1.35', translate: '0 0', offset: 0.6 },
            { scale: '1.15 0.9', offset: 0.8 }, { scale: '1 1' }],
        disco: () => ['0deg', '90deg', '180deg', '270deg', '360deg'].map((turn, index) =>
            ({ filter: `hue-rotate(${turn}) brightness(${index % 2 ? 1.35 : 1})`, scale: index / 4, rotate: index % 2 ? '18deg' : '0deg' }))
    };
    const exits = {
        fly: () => [{}, { scale: 0.7, offset: 0.25 }, { translate: `${pick([-1, 1]) * 120}vw -60vh`, rotate: '720deg' }],
        shrink: () => [{}, { scale: 1.2, offset: 0.3 }, { scale: 0 }],
        explode: () => [{ scale: 1, opacity: 1 }, { scale: 4, opacity: 0 }],
        spin: () => [{ rotate: '0deg', scale: 1 }, { rotate: '1440deg', scale: 0 }],
        fade: () => [{ opacity: 1 }, { opacity: 0 }],
        balloon: () => [{ translate: '0 0' }, { translate: '30px -30vh', rotate: '10deg' },
            { translate: '-30px -110vh', rotate: '-10deg', scale: 0.6 }],
        fall: () => [{ translate: '0 0', rotate: '0deg' }, { translate: '60px 20vh', rotate: '40deg' },
            { translate: '-50px 55vh', rotate: '-35deg' }, { translate: '20px 110vh', rotate: '30deg' }],
        roll: () => [{ translate: '0 0', rotate: '0deg' }, { translate: '-120vw 0', rotate: '-1080deg' }],
        heartbeat: () => [{ scale: 1 }, { scale: 1.35 }, { scale: 0.9 }, { scale: 1.6, opacity: 0.8 }, { scale: 0, opacity: 0 }]
    };
    const loops = {
        jelly: power => [{ scale: '1 1' }, { scale: `${1 + 0.12 * power} ${1 - 0.09 * power}` },
            { scale: `${1 - 0.08 * power} ${1 + 0.1 * power}` }, { scale: '1 1' }],
        wobble: power => [{ rotate: '0deg' }, { rotate: 12 * power + 'deg' }, { rotate: -12 * power + 'deg' }, { rotate: '0deg' }],
        shake: power => [0, 1, -1, 1, -1, 0].map((side, index) => ({ translate: `${side * 9 * power}px ${(index % 2 ? 4 : -4) * power}px` })),
        pulse: power => [{ scale: 1 }, { scale: 1 + 0.18 * power }, { scale: 1 }],
        spin: () => [{ rotate: '0deg' }, { rotate: '360deg' }],
        float: power => [{ translate: '0 0' }, { translate: `0 ${-22 * power}px` }, { translate: '0 0' }],
        heartbeat: power => [1, 1 + 0.16 * power, 1, 1 + 0.1 * power, 1, 1].map(scale => ({ scale })),
        dance: power => [[0, 0, 0], [-14, -10, -9], [0, 0, 0], [14, -10, 9], [0, 0, 0]].map(([x, y, turn]) =>
            ({ translate: `${x * power}px ${y * power}px`, rotate: turn * power + 'deg' })),
        // Brightness swells gently; nothing blinks.
        disco: power => [0, 1, 2, 3, 4].map(step => ({ rotate: (step % 2 ? 7 : 0) * (step === 3 ? -1 : 1) * power + 'deg',
            scale: step % 2 ? 1 + 0.08 * power : 1, filter: `brightness(${step % 2 ? 1.2 : 1}) saturate(${step % 2 ? 1.5 : 1})` })),
        hop: power => [{ translate: '0 0', scale: '1 1' }, { translate: '0 0', scale: `${1 + 0.1 * power} ${1 - 0.08 * power}` },
            { translate: `0 ${-35 * power}px`, scale: '0.95 1.08' }, { translate: '0 0', scale: '1 1' }],
        breeze: power => [{ transform: 'skewX(0deg)' }, { transform: `skewX(${5 * power}deg)` }, { transform: 'skewX(0deg)' },
            { transform: `skewX(${-4 * power}deg)` }, { transform: 'skewX(0deg)' }],
        tada: power => [0, -1, 1, -1, 1, 0].map((side, index) =>
            ({ rotate: side * 6 * power + 'deg', scale: index && index < 5 ? 1 + 0.08 * power : 1 }))
    };
    const fonts = { suez: "'Suez One'", karantina: "'Karantina'", fredoka: "'Fredoka'", amatic: "'Amatic SC'", secular: "'Secular One'" };
    let overlay;
    let shade;
    let timers = [];

    function hide() {
        timers.forEach(clearTimeout);
        timers = [];
        overlay?.remove();
        shade?.remove();
        overlay = shade = null;
    }

    const animate = (node, frames, options) => node.animate?.(frames, options);

    function make(parent, css, content) {
        const node = document.createElement('div');
        node.style.cssText = css;
        if (content) node.textContent = content;
        parent.append(node);
        return node;
    }

    function palette(settings) {
        if (settings.nagColors === 'theme') return ['var(--bg03,#fffdf1)', 'var(--text01,#493414)', 'var(--text04,#a43e20)'];
        if (settings.nagColors === 'custom') return [settings.nagBg, settings.nagInk, settings.nagEdge];
        if (settings.nagColors === 'random') {
            const hue = Math.floor(random(0, 360));
            return [`hsl(${hue} 90% 55%)`, '#fff', `hsl(${(hue + 150) % 360} 100% 60%)`];
        }
        return palettes[settings.nagColors] || ['#ff2e93', '#ffffff', '#ffe600'];
    }

    function card(holder, settings, line, moving) {
        const [background, ink, edge] = palette(settings);
        const shape = settings.nagShape;
        const round = shape === 'circle';
        const node = make(holder, `position:relative;box-sizing:border-box;color:${ink};text-align:center;direction:rtl;` +
            `font:${settings.nagSize}rem/1.25 ${fonts[settings.nagFont] || 'var(--shop-header-font,\'Suez One\')'},serif;` +
            `max-width:92vw;${settings.nagFont === 'amatic' ? 'font-weight:700;' : ''}`);
        const glow = settings.nagGlow ? `0 0 ${settings.nagGlow}px ${edge},` : '';
        if (clips[shape]) {
            node.style.padding = { burst: '2em 2.2em', leaf: '2.2em 2.6em', heart: '2.2em 2em 3.6em' }[shape] || '2.8em';
            if (['star', 'flower', 'heart'].includes(shape)) {
                node.style.cssText += ';aspect-ratio:1;display:flex;align-items:center;justify-content:center';
            }
            node.style.filter = `drop-shadow(0 0 ${settings.nagGlow / 2}px ${edge}) drop-shadow(0 8px 8px rgba(0,0,0,.35))`;
            make(node, `position:absolute;inset:0;background:${edge};clip-path:polygon(${clips[shape]})`);
            make(node, `position:absolute;inset:${settings.nagBorder}px;background:${background};clip-path:polygon(${clips[shape]})`);
        } else if (shape === 'none') {
            node.style.textShadow = `0 0 ${settings.nagGlow}px ${edge},3px 3px 0 ${edge},-3px -3px 0 ${background},0 6px 10px rgba(0,0,0,.5)`;
        } else {
            node.style.cssText += `;background:${background};border:${settings.nagBorder}px ${settings.nagLine} ${edge};` +
                `box-shadow:${glow}0 12px 32px rgba(0,0,0,.35);border-radius:${round ? '50%' : shape === 'box' ? '10px' : '999px'};` +
                `padding:${round ? '1.4em' : '0.8em 1.3em'};` +
                (round ? 'aspect-ratio:1;display:flex;align-items:center;justify-content:center;' : '');
        }
        const words = make(node, `position:relative;max-width:${['star', 'flower', 'heart'].includes(shape) ? 7 : 11}em`);
        const say = message => {
            words.textContent = '';
            message.split(/\s+/).forEach((word, index) => {
                const span = document.createElement('span');
                span.textContent = word;
                span.style.display = 'inline-block';
                words.append(span, ' ');
                if (moving && settings.nagWords === 'on') {
                    animate(span, [{ translate: '0 0', rotate: '0deg' }, { translate: '0 -0.35em', rotate: (index % 2 ? 9 : -9) + 'deg' },
                        { translate: '0 0', rotate: '0deg' }], { duration: 700 / settings.nagSpeed, delay: index * 110, iterations: Infinity });
                }
            });
        };
        say(line);
        return { node, say };
    }

    const graphemes = source => [...(window.Intl?.Segmenter ? new window.Intl.Segmenter().segment(String(source)) : String(source))]
        .map(part => part.segment ?? part).filter(part => part.trim());

    function emojis(settings, x, y, count = settings.nagEmojiCount, move = settings.nagEmojiMove) {
        const symbols = graphemes(settings.nagEmojis);
        if (!symbols.length || !overlay) return;
        const width = window.innerWidth;
        const height = window.innerHeight;
        for (let i = 0; i < count; i++) {
            const down = move === 'rain' || move === 'fall';
            const falling = down || move === 'rise';
            const dancing = move === 'dance';
            const left = falling || dancing ? random(0, width - 40) : x;
            const top = down ? -60 : move === 'rise' ? height + 20 : dancing ? random(0, height - 40) : y;
            const node = make(overlay, `position:absolute;left:${left}px;top:${top}px;font-size:${random(1.2, 3)}rem;line-height:1`,
                pick(symbols));
            // Below the message as it starts, at several depths for lowered objects to pass between.
            node.style.zIndex = 5 - 10 * Math.floor(random(0, 3));
            const angle = random(0, Math.PI * 2);
            const far = random(width * 0.3, Math.max(width, height) * 0.7);
            const to = (turn, reach) => `${Math.cos(angle + turn) * reach}px ${Math.sin(angle + turn) * reach}px`;
            const drift = random(-60, 60);
            const circle = Math.min(width, height) * 0.4;
            const up = random(height * 0.2, height * 0.5);
            const paths = {
                rain: () => [{ translate: '0 0' }, { translate: `${drift}px ${height + 120}px` }],
                fall: () => [0, 1, 2, 3, 4].map(step => ({ translate: `${drift + (step % 2 ? 45 : -45)}px ${(height + 120) * step / 4}px` })),
                rise: () => [{ translate: '0 0' }, { translate: `${drift}px ${-height - 120}px` }],
                dance: () => [[0, 0], [-18, -22], [0, 0], [18, -22], [0, 0]].map(([dx, dy]) =>
                    ({ translate: `${dx}px ${dy}px`, scale: dy ? 1.25 : 1 })),
                swirl: () => [0, 1, 2, 3, 4].map(step => ({ translate: to(step * 1.6, far * step / 4) })),
                // Out to a shared circle, then around it together.
                ring: () => [{ translate: '0 0' }, ...[0, 1, 2, 3, 4].map(step => ({
                    translate: `${Math.cos(i * Math.PI * 2 / count + step * 0.8) * circle}px ${Math.sin(i * Math.PI * 2 / count + step * 0.8) * circle}px` }))],
                fountain: () => [{ translate: '0 0' }, { translate: `${drift * 2}px ${-up}px`, offset: 0.4, easing: 'ease-in' },
                    { translate: `${drift * 4}px ${height - y + 80}px` }],
                explode: () => [{ translate: '0 0' }, { translate: to(0, far) }]
            };
            const path = (paths[move] || paths.explode)();
            const endless = falling || dancing;
            if (!dancing) {
                path[0].rotate = '0deg';
                path[path.length - 1].rotate = random(-720, 720) + 'deg';
            }
            path[path.length - 1].opacity = endless ? 1 : 0;
            const flight = animate(node, path, { duration: dancing ? random(600, 1100) : random(1200, 2800),
                delay: random(0, move === 'fountain' ? 900 : falling ? 1500 : 300),
                easing: falling || dancing || move === 'fountain' || move === 'ring' ? 'linear' : 'ease-out',
                iterations: endless ? Infinity : 2, fill: 'both' });
            if (flight && !endless) flight.onfinish = () => node.remove();
        }
    }

    const later = (run, milliseconds) => {
        const id = setTimeout(() => {
            timers = timers.filter(timer => timer !== id);
            run();
        }, milliseconds);
        timers.push(id);
        return id;
    };

    // How far a set of fingers moved, grew and turned. One finger turns around `pivot`, if there is one.
    function motion(before, after, pivot) {
        const middle = points => [0, 1].map(axis => points.reduce((sum, point) => sum + point[axis], 0) / points.length);
        const from = middle(before);
        const to = middle(after);
        const single = before.length === 1;
        const spread = (points, centre) => points.reduce((sum, [x, y]) => sum + Math.hypot(x - centre[0], y - centre[1]), 0);
        let turn = 0;
        if (!single || pivot) {
            const [a, b] = single ? [pivot, pivot] : [from, to];
            before.forEach(([x, y], index) => {
                // Too close to the centre the angle jumps about, so it is not counted.
                if (Math.hypot(x - a[0], y - a[1]) < 12) return;
                let angle = Math.atan2(after[index][1] - b[1], after[index][0] - b[0]) - Math.atan2(y - a[1], x - a[0]);
                angle -= Math.round(angle / (Math.PI * 2)) * Math.PI * 2;
                turn += angle * 180 / Math.PI / before.length;
            });
        }
        const grew = single || !spread(before, from) ? 1 : spread(after, to) / spread(before, from);
        return { dx: to[0] - from[0], dy: to[1] - from[1], scale: grew, turn };
    }

    // Lets any number of fingers hold an element at once. With `depth`, two fingers one above the other
    // (within 25° of vertical) step the element back and forth instead of resizing it.
    function touchable(node, { pivot, start, change, end, depth }) {
        const points = new Map();
        let last = [0, 0];
        // Set when the second finger lands, so that turning the fingers later does not switch gestures.
        let dive = null;
        const gap = () => {
            const [a, b] = [...points.values()];
            return [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
        };
        const aim = () => {
            const [across, down] = points.size === 2 && depth ? gap() : [1, 0];
            dive = down > across * 2.1 ? { from: Math.hypot(across, down), steps: 0 } : null;
        };
        node.style.pointerEvents = 'auto';
        node.style.touchAction = 'none';
        node.style.userSelect = 'none';
        node.style.cursor = 'grab';
        node.addEventListener('pointerdown', event => {
            event.preventDefault();
            node.setPointerCapture?.(event.pointerId);
            points.set(event.pointerId, [event.clientX, event.clientY]);
            last = [0, 0];
            aim();
            start?.(event.clientX, event.clientY);
        });
        node.addEventListener('pointermove', event => {
            if (!points.has(event.pointerId)) return;
            const before = [...points.values()];
            points.set(event.pointerId, [event.clientX, event.clientY]);
            const moved = motion(before, [...points.values()], pivot?.());
            last = [moved.dx, moved.dy];
            if (dive) {
                moved.scale = 1;
                const steps = Math.round(Math.log(Math.max(1, Math.hypot(...gap())) / dive.from) / Math.log(1.25));
                if (steps !== dive.steps) depth(steps - dive.steps);
                dive.steps = steps;
            }
            change(moved);
        });
        const release = event => {
            if (!points.delete(event.pointerId)) return;
            aim();
            if (!points.size) end?.(...last);
        };
        node.addEventListener('pointerup', release);
        node.addEventListener('pointercancel', release);
        return points;
    }

    function screen(settings) {
        const has = name => settings.nagScreen === name || settings.nagScreen === 'all';
        if (has('dim')) {
            // Just under the header animations, so that they stay bright.
            shade = make(document.body, 'position:fixed;inset:0;pointer-events:none;z-index:2147482999;background:rgba(0,0,0,.45)');
            animate(shade, [{ opacity: 0 }, { opacity: 1 }], 250);
        }
        if (has('flash')) {
            // One soft flash only, which is safe for sensitive eyes.
            animate(make(overlay, 'position:absolute;inset:0;background:#fff;opacity:0'), [{ opacity: 0.7 }, { opacity: 0 }], 450);
        }
        const halo = { sunny: '255,190,40', love: '255,60,140', forest: '50,160,80' }[settings.nagScreen];
        if (halo) {
            animate(make(overlay, `position:absolute;inset:0;background:radial-gradient(circle,rgba(${halo},0) 25%,rgba(${halo},.55))`),
                [{ opacity: 0 }, { opacity: 1 }, { opacity: 0.6 }, { opacity: 1 }], { duration: 2600, fill: 'both' });
        }
        if (has('lights')) {
            // Soft spots that glide across the screen.
            ['255,46,147', '0,229,255', '255,230,0', '124,77,255'].forEach((light, index) => {
                const spot = make(overlay, `position:absolute;width:70vmax;height:70vmax;left:${index % 2 * 60 - 20}%;` +
                    `top:${(index > 1) * 60 - 15}%;border-radius:50%;background:radial-gradient(rgba(${light},.5),rgba(${light},0) 65%)`);
                animate(spot, [{ translate: '0 0' }, { translate: `${index % 2 ? -45 : 45}vw ${index > 1 ? -20 : 20}vh` },
                    { translate: '0 0' }], { duration: 2600 + index * 400, iterations: Infinity, easing: 'ease-in-out' });
            });
        }
        if (has('shake')) {
            const page = document.getElementById?.('divFullPage') || document.querySelector?.('main');
            if (page) animate(page, loops.shake(1.6), { duration: 280, iterations: 3 });
        }
    }

    // `moving` is false for reduced motion; `bloom(style, x, y)` plays a header animation.
    // `held()` says whether the fingers that brought the message are still down; the levels need it.
    function show(saved, { moving = true, bloom, held, closable } = {}) {
        const settings = roll(saved);
        const versions = lines(settings.nagText);
        if (!versions.length) return;
        hide();
        overlay = document.createElement('div');
        overlay.className = 'touchNag';
        overlay.setAttribute('role', 'status');
        overlay.style.cssText = 'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2147483001';
        document.body.append(overlay);
        if (moving) screen(settings);

        const place = settings.nagPlace;
        const top = { top: 24, bottom: 76 }[place] || 50;
        const frame = make(overlay, `position:absolute;z-index:1;left:0;right:0;top:${top}%;display:flex;justify-content:center;translate:0 -50%`);
        // `hand` is moved by the player; `holder` by the entrance and exit.
        const hand = make(frame, 'max-width:92vw');
        const holder = make(hand, 'width:max-content;max-width:92vw');
        const tilted = make(holder, `rotate:${settings.nagTilt}deg`);
        const { node, say } = card(tilted, settings, pick(versions), moving);
        const [background, ink, edge] = palette(settings);

        const burstsOn = moving && bloom && settings.nagBursts !== 'none';
        const celebrate = (count, x, y) => {
            if (!moving) return;
            emojis(settings, x, y);
            for (let i = 0; burstsOn && i < count; i++) {
                later(() => bloom(settings.nagBursts,
                    random(0.1, 0.9) * window.innerWidth, random(0.15, 0.85) * window.innerHeight), i * 260);
            }
        };
        const touched = (x, y) => {
            if (!moving) return;
            const effect = settings.nagTouchFx;
            if (effect === 'emojis' || effect === 'both') emojis(settings, x, y, 8, 'explode');
            if (burstsOn && (effect === 'bloom' || effect === 'both')) {
                bloom(settings.nagBursts === 'none' ? 'mix' : settings.nagBursts, x, y);
            }
        };

        const state = { x: 0, y: 0, scale: 1, turn: 0, vx: 0, vy: 0, level: 0 };
        // Nearer looks bigger; farther looks smaller and fainter.
        const near = level => 1 + level * 0.12;
        const far = level => level < 0 ? 1 + level * 0.18 : '';
        const sink = (level, by) => {
            const next = Math.max(-3, Math.min(3, level + by));
            if (next !== level && settings.nagVibrate === 'on') window.navigator?.vibrate?.(15);
            return next;
        };
        const place2d = () => {
            hand.style.translate = `${state.x}px ${state.y}px`;
            hand.style.scale = state.scale * near(state.level);
            hand.style.rotate = state.turn + 'deg';
            frame.style.zIndex = 10 + state.level * 10;
            frame.style.opacity = far(state.level);
        };
        frame.style.zIndex = 10;

        let calmTimer;
        tilted.style.transition = moving ? 'scale .6s, opacity .6s, filter .6s' : '';
        // A calm message is small and faint, so that it blends into the scene.
        const calm = quiet => {
            tilted.style.scale = quiet ? settings.nagShrinkSize : '';
            tilted.style.opacity = quiet ? settings.nagShrinkFade : '';
            tilted.style.filter = quiet ? 'saturate(.65)' : '';
            node.getAnimations?.({ subtree: true }).forEach(animation => { animation.playbackRate = quiet ? 0.35 : 1; });
        };
        const calmLater = () => {
            clearTimeout(calmTimer);
            if (settings.nagShrink) calmTimer = later(() => calm(true), settings.nagShrink * 1000);
        };
        // Every new text shows in full before it calms down.
        const announce = message => {
            say(message);
            calm(false);
            calmLater();
        };
        // A thrown message slides on and bounces off the screen's edges.
        const glide = () => {
            const box = node.getBoundingClientRect?.();
            if (box) {
                if ((box.left < 0 && state.vx < 0) || (box.right > window.innerWidth && state.vx > 0)) state.vx *= -1;
                if ((box.top < 0 && state.vy < 0) || (box.bottom > window.innerHeight && state.vy > 0)) state.vy *= -1;
            }
            state.x += state.vx;
            state.y += state.vy;
            state.turn += state.vx / 4;
            state.vx *= 0.95;
            state.vy *= 0.95;
            place2d();
            if (Math.hypot(state.vx, state.vy) > 0.5) later(glide, 16);
        };

        let playing = 0;
        let exiting = false;
        let exitTimer;
        let hideTimer;
        let outro = [];
        let grips = new Map();
        const leave = () => {
            exiting = true;
            if (moving) {
                outro = [animate(holder, (exits[settings.nagExit] || exits.fade)(),
                    { duration: 600, easing: 'ease-in', fill: 'forwards' }),
                    animate(overlay, [{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: 'ease-in', fill: 'forwards' }),
                    shade && animate(shade, [{ opacity: 1 }, { opacity: 0 }], { duration: 600, fill: 'forwards' })];
            }
            hideTimer = later(hide, moving ? 600 : 0);
        };
        // The message stays as long as it is being played with, then leaves after its display time.
        const stay = (milliseconds = settings.nagShow * 1000) => {
            clearTimeout(exitTimer);
            exitTimer = later(() => {
                if (grips.size || playing) stay(1000);
                else leave();
            }, milliseconds);
        };
        // Once let go it fades away quickly, and can still be caught until it is gone.
        const slip = () => {
            if (!grips.size && moving) {
                holder.style.transition = `opacity ${settings.nagCatch}s ease-in`;
                holder.style.opacity = '0.35';
            }
            stay(settings.nagCatch * 1000);
        };
        const caught = () => {
            holder.style.transition = holder.style.opacity = '';
            if (!exiting) return;
            exiting = false;
            clearTimeout(hideTimer);
            outro.forEach(animation => animation?.cancel?.());
        };

        if (settings.nagPlay === 'on') {
            node.style.transition = moving ? 'scale .15s' : '';
            [...node.children || []].forEach(child => { child.style.pointerEvents = 'none'; });
            // A wider invisible grip, so that two fingers still fit on a shrunken message.
            make(node, 'position:absolute;inset:-40px');
            grips = touchable(node, {
                depth: settings.nagDepth === 'on' && (by => {
                    state.level = sink(state.level, by);
                    place2d();
                }),
                start: (x, y) => {
                    caught();
                    if (settings.nagShrink) {
                        clearTimeout(calmTimer);
                        calm(true);
                    }
                    state.vx = state.vy = 0;
                    hand.style.transition = '';
                    touched(x, y);
                },
                change: ({ dx, dy, scale, turn }) => {
                    if (settings.nagDrag === 'on') {
                        state.x += dx;
                        state.y += dy;
                    }
                    if (settings.nagPinch === 'on') state.scale = Math.max(0.3, Math.min(4, state.scale * scale));
                    if (settings.nagRotate === 'on') state.turn += turn;
                    place2d();
                },
                end: (vx, vy) => {
                    if (settings.nagRelease === 'back') {
                        hand.style.transition = moving ? 'translate .5s, scale .5s, rotate .5s' : '';
                        Object.assign(state, { x: 0, y: 0, scale: 1, turn: 0 });
                        place2d();
                    } else if (settings.nagFling === 'on' && settings.nagDrag === 'on' && moving) {
                        Object.assign(state, { vx, vy });
                        glide();
                    }
                    if (!playing) slip();
                }
            });
        }

        if (settings.nagGame === 'on' && held) {
            playing = 1;
            levels();
        } else if (held) {
            const watch = () => {
                if (!held()) slip();
                else later(watch, 100);
            };
            later(watch, 100);
        }

        // While the original finger stays down, a meter fills and then the spinning levels begin.
        function levels() {
            const step = 0.05;
            const meter = make(holder, `margin:12px auto 0;width:min(240px,60vw);height:16px;border-radius:99px;` +
                `border:3px solid ${edge};background:rgba(255,255,255,.7);overflow:hidden;direction:rtl`);
            const fill = make(meter, `height:100%;width:0;background:${background}`);
            const objects = graphemes(settings.nagObjects);
            let level = 0;
            let waited = 0;
            let target;

            const over = (won, message) => {
                playing = 0;
                meter.remove();
                target?.ring.remove();
                target = null;
                announce(message);
                if (won) {
                    celebrate(settings.nagBurstCount + 3, window.innerWidth / 2, window.innerHeight / 2);
                    if (settings.nagSound !== 'off') window.pubSound?.play('break');
                }
                if (settings.nagVibrate === 'on') window.navigator?.vibrate?.(won ? [80, 40, 80, 40, 80, 40, 400] : 400);
                if (won) stay();
                else slip();
            };

            const next = () => {
                level++;
                target?.ring.remove();
                if (level > settings.nagLevels) {
                    over(true, pick(lines(settings.nagWinText)) || '');
                    return;
                }
                const object = (settings.nagObjectOrder === 'random' ? pick(objects)
                    : objects[(level - 1) % objects.length]) || '🛡️';
                const turns = settings.nagTurns + settings.nagTurnsStep * (level - 1);
                const way = settings.nagDirection === 'switch' ? (level % 2 ? 1 : -1) : 0;
                const size = `min(${settings.nagObjectSize}rem,60vw)`;
                let depthLevel = 0;
                const ring = make(overlay, `position:absolute;z-index:20;left:50%;top:68%;translate:-50% -50%;width:${size};` +
                    `height:${size};border-radius:50%;display:flex;align-items:center;justify-content:center;` +
                    `box-shadow:0 0 ${settings.nagGlow}px ${edge},0 10px 30px rgba(0,0,0,.4)`);
                const face = make(ring, `pointer-events:none;width:80%;height:80%;border-radius:50%;background:${background};` +
                    'display:flex;align-items:center;justify-content:center');
                const spinner = make(face, `pointer-events:none;font-size:calc(${size} * .48);line-height:1;color:${ink}`, object);
                target = { ring, spinner, turns, way, done: 0, angle: 0, grips: null };
                const paint = () => {
                    const part = Math.min(100, target.done / (turns * 360) * 100);
                    ring.style.background = `conic-gradient(${edge} ${part}%,rgba(255,255,255,.55) 0)`;
                    spinner.style.rotate = target.angle + 'deg';
                };
                target.paint = paint;
                target.grips = touchable(ring, {
                    pivot: () => {
                        const box = ring.getBoundingClientRect();
                        return [box.left + box.width / 2, box.top + box.height / 2];
                    },
                    start: touched,
                    depth: settings.nagDepth === 'on' && (by => {
                        depthLevel = sink(depthLevel, by);
                        ring.style.zIndex = 20 + depthLevel * 10;
                        ring.style.scale = near(depthLevel);
                        ring.style.opacity = far(depthLevel);
                    }),
                    change: ({ turn }) => {
                        if (!target || target.ring !== ring) return;
                        target.angle += turn;
                        // Turning the wrong way undoes progress.
                        target.done = way ? Math.max(0, target.done + turn * way) : target.done + Math.abs(turn);
                        paint();
                        if (target.done >= turns * 360) {
                            if (settings.nagVibrate === 'on') window.navigator?.vibrate?.(120);
                            celebrate(2, window.innerWidth / 2, window.innerHeight * 0.68);
                            next();
                        }
                    }
                });
                paint();
                if (moving) animate(ring, [{ scale: 0, rotate: '-360deg' }, { scale: 1.2 }, { scale: 1, rotate: '0deg' }], 600);
                // The message moves up to leave room for the object.
                Object.assign(state, { x: 0, y: window.innerHeight * (22 - top) / 100, scale: 0.75, turn: 0, vx: 0, vy: 0 });
                hand.style.transition = moving ? 'translate .4s, scale .4s, rotate .4s' : '';
                place2d();
                announce(String(settings.nagLevelText).replaceAll('{level}', level).replaceAll('{turns}', turns)
                    .replaceAll('{object}', object).replaceAll('{way}', way > 0 ? '↻' : way < 0 ? '↺' : ''));
            };

            const tick = () => {
                if (!playing) return;
                if (!held()) {
                    // Letting go before the first level is no loss; the message can still be caught as a toy.
                    if (level) over(false, pick(lines(settings.nagLoseText)) || '');
                    else {
                        playing = 0;
                        meter.remove();
                        slip();
                    }
                    return;
                }
                if (!level) {
                    waited += step;
                    fill.style.width = Math.min(100, waited / settings.nagLevelSeconds * 100) + '%';
                    if (waited >= settings.nagLevelSeconds - step / 2) {
                        meter.remove();
                        next();
                    }
                } else if (target && !target.grips.size && target.done > 0) {
                    const back = Math.min(target.done, settings.nagUnwind * 360 * step);
                    target.done -= back;
                    target.angle -= back * (target.way || 1);
                    target.paint();
                }
                if (playing) later(tick, step * 1000);
            };
            later(tick, step * 1000);
        }

        if (closable) {
            const close = make(overlay, 'position:absolute;z-index:100;top:12px;left:12px;pointer-events:auto;cursor:pointer;' +
                'width:40px;height:40px;border-radius:50%;background:#fff;color:#222;font:24px/40px sans-serif;text-align:center', '✕');
            close.addEventListener('click', hide);
        }

        if (moving) {
            const enter = settings.nagEnter;
            animate(holder, (entrances[enter] || entrances.spin)(settings.nagSpin),
                { duration: enter === 'spin' ? 900 : 700, easing: 'ease-out' });
            const loop = loops[settings.nagLoop];
            if (loop) {
                animate(node, loop(settings.nagPower), { duration: 900 / settings.nagSpeed, iterations: Infinity,
                    easing: settings.nagLoop === 'spin' ? 'linear' : 'ease-in-out' });
            }
            if ((settings.nagColors === 'rainbow' || settings.nagColors === 'disco') && window.powerSaver?.level !== 'saver') {
                const disco = settings.nagColors === 'disco';
                // Disco jumps twice a second at most; the rainbow glides.
                animate(frame, [0, 90, 180, 270, 360].map(turn => ({ filter: `hue-rotate(${turn}deg)` })),
                    { duration: disco ? 2000 : 2400, iterations: Infinity, easing: disco ? 'steps(1)' : 'linear' });
            }
            celebrate(settings.nagBurstCount, window.innerWidth / 2, window.innerHeight * top / 100);
        }
        if (settings.nagSound !== 'off') window.pubSound?.play(settings.nagSound === 'order' ? 'break' : settings.nagSound);
        if (settings.nagVibrate === 'on') window.navigator?.vibrate?.([120, 60, 120, 60, 300]);
        calmLater();
        stay();
    }

    const api = { fields, defaults, roll, show, hide, motion, active: () => Boolean(overlay) };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.touchNag = api;
}(typeof window === 'undefined' ? null : window));
