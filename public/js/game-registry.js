// Every scored game: its design-page settings and how a round earns points. The server scores rounds
// with the same rules the page shows, so a new game is one entry here and a script that plays it.
(function (root) {
    'use strict';
    // Fields are [key, type, label, default, ...]: a range takes min, max and step; a select takes options.
    const games = {
        picking: {
            title: '🧺 קטיף',
            labelKey: 'gamePickingName',
            about: 'גוררים מהתג של המשתמש וקוטפים. מראה ושלבים מוגדרים בשדה השם.',
            fields: [['enabled', 'check', 'המשחק פעיל', true]],
            points: { fruit: 10, combo: 5, comboTop: 25, gold: 50, wrong: 10, worm: 20, heart: 20, second: 2 },
            comboMs: 1500,
            plan(level, base) {
                const patterns = ['scatter', 'ring', 'scatter', 'rows', 'ring', 'scatter'];
                const motions = ['still', 'bob', 'still', 'wave', 'orbit', 'drift'];
                const later = [['ring', 'orbit'], ['rows', 'wave'], ['scatter', 'drift'], ['spiral', 'orbit']];
                const [pattern, motion] = level <= 6 ? [patterns[level - 1], motions[level - 1]] : later[(level - 7) % later.length];
                const count = Math.min(14, base + Math.floor((level - 1) / 2));
                return { level, count, pattern, motion, speed: Math.min(2.2, 1 + Math.max(0, level - 6) * 0.08),
                    bugs: level < 3 ? 0 : Math.min(5, 1 + Math.floor((level - 3) / 2)),
                    only: level >= 5 && level % 3 === 2,
                    seconds: level < 6 ? 0 : Math.max(Math.round(count * 0.9), Math.round(count * 1.8 - (level - 6) * 0.5)) };
            },
            score(round, settings, { pickCount, pickHearts, level }) {
                if (!round || round.level !== level || !Number.isSafeInteger(level) || level < 1 || level > 10000 ||
                    !Array.isArray(round.events) || round.events.length > 100 || typeof round.cleared !== 'boolean' ||
                    !Number.isInteger(round.secondsLeft)) return null;
                const plan = this.plan(level, pickCount);
                if (round.secondsLeft < 0 || round.secondsLeft > plan.seconds) return null;
                const points = this.points;
                const maxHearts = plan.bugs ? pickHearts : 0;
                let hearts = maxHearts;
                let items = 0;
                let score = 0;
                let streak = 0;
                let combo = 0;
                let lastPick = -Infinity;
                let last = -1;
                let worms = 0;
                let golds = 0;
                for (const event of round.events) {
                    if (!event || !Number.isInteger(event.at) || event.at < last || event.at < 0 || event.at > 600000 ||
                        (maxHearts && hearts === 0)) return null;
                    last = event.at;
                    if (event.type === 'pick') {
                        if (typeof event.gold !== 'boolean' || ++items > plan.count ||
                            (event.gold && (level === 1 || ++golds > 1))) return null;
                        streak = event.at - lastPick <= this.comboMs ? streak + 1 : 1;
                        lastPick = event.at;
                        combo = Math.max(combo, streak);
                        score += (event.gold ? points.gold : points.fruit) + Math.min(points.comboTop, (streak - 1) * points.combo);
                        if (event.gold && hearts < maxHearts) hearts++;
                    } else if (event.type === 'worm' || event.type === 'wrong') {
                        if (event.type === 'worm' ? ++worms > plan.bugs : !plan.only) return null;
                        score = Math.max(0, score - points[event.type]);
                        streak = 0;
                        items = Math.max(0, items - 1);
                        if (event.type === 'worm' && maxHearts) hearts--;
                    } else return null;
                }
                const cleared = items === plan.count && (!maxHearts || hearts > 0);
                if (round.cleared !== cleared) return null;
                if (cleared) score += hearts * points.heart + round.secondsLeft * points.second;
                return { score, items, combo, level, cleared, all: cleared };
            }
        },
        lasso: {
            title: '🪢 חבל תפיסה',
            labelKey: 'gameLassoName',
            about: 'אחרי כניסה גוררים חבל מ״בוחרים מה שבא לכם״ ותופסים מוצרים להזמנה.',
            fields: [
                ['enabled', 'check', 'המשחק פעיל', true],
                ['look', 'select', 'מראה החבל', 'rope', [['rope', 'חבל'], ['vine', 'ענף ירוק'], ['light', 'אור זוהר']]],
                ['loopSize', 'range', 'גודל הלולאה', 54, 36, 96, 2],
                ['pointsPerItem', 'range', 'נקודות למוצר', 10, 1, 50, 1],
                ['comboSeconds', 'range', 'זמן לרצף (שניות)', 1.5, 0.5, 5, 0.1],
                ['comboBonus', 'range', 'תוספת לכל שלב ברצף', 5, 0, 50, 1],
                ['allBonus', 'range', 'בונוס על כל המוצרים', 50, 0, 500, 10],
                ['showScore', 'check', 'להציג תוצאה בסוף סיבוב', true]
            ],
            // A round lists the caught products and when, in milliseconds since the rope came out.
            score(round, settings, { productIds }) {
                const picks = round?.picks;
                if (!Array.isArray(picks) || !picks.length || picks.length > productIds.length) return null;
                const available = new Set(productIds);
                let last = -Infinity;
                let streak = 0;
                let combo = 0;
                let score = 0;
                for (const pick of picks) {
                    // A product is caught once a round, and time only moves forward.
                    if (!available.delete(pick?.id) || !Number.isInteger(pick.at) || pick.at < 0 ||
                        pick.at > 600000 || pick.at < last) return null;
                    streak = pick.at - last <= settings.comboSeconds * 1000 ? streak + 1 : 1;
                    last = pick.at;
                    combo = Math.max(combo, streak);
                    score += settings.pointsPerItem + (streak - 1) * settings.comboBonus;
                }
                const all = picks.length > 1 && !available.size;
                if (all) score += settings.allBonus;
                return { score, items: picks.length, combo, all };
            }
        }
    };

    const defaults = id => Object.fromEntries(games[id].fields.map(([key, , , value]) => [key, value]));
    // The saved `gaming` section filled in with each game's defaults.
    const settings = (gaming, id) => {
        const look = { ...defaults(id), ...gaming?.games?.[id] };
        look.enabled = look.enabled && gaming?.enabled !== false;
        return look;
    };

    function validValue([, type, , , first, max], value) {
        if (type === 'check') return typeof value === 'boolean';
        if (type === 'range') return typeof value === 'number' && value >= first && value <= max;
        return first.some(([option]) => option === value);
    }
    const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    const valid = gaming => isObject(gaming) && Object.entries(gaming).every(([key, value]) => {
        if (key === 'enabled') return typeof value === 'boolean';
        return key === 'games' && isObject(value) && Object.entries(value).every(([id, look]) =>
            Object.hasOwn(games, id) && isObject(look) && Object.entries(look).every(([name, setting]) => {
                const field = games[id].fields.find(([fieldKey]) => fieldKey === name);
                return Boolean(field) && validValue(field, setting);
            }));
    });

    const api = { games, defaults, settings, valid };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.gameRegistry = api;
}(typeof window === 'undefined' ? {} : window));
