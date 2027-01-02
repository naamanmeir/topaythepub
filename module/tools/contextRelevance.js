const STOP_WORDS = new Set(('a an the and or to of in on at for with is are was be it this that do does did can could would should please tell me about what how when where why who you your we our ' +
    'i my david דייויד דיויד דוד של את עם על זה זו אלה הוא היא הם הן אני אתה אתם אנחנו לי לנו מה איך מתי איפה למה האם אפשר בבקשה תן תני תגיד').split(' '));
const SOURCES = ['facts', 'forum', 'search', 'history'];

function normalize(text) {
    return String(text).normalize('NFKC').toLowerCase().replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
}

function words(text) {
    return normalize(text).split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 1 && !STOP_WORDS.has(word));
}

function validRules(rules) {
    return Array.isArray(rules) && rules.length <= 100 && rules.every(rule =>
        rule && Object.keys(rule).length === 4 && ['all', ...SOURCES].includes(rule.source) &&
        typeof rule.match === 'string' && rule.match.trim().length > 0 && rule.match.length <= 200 &&
        !/[\r\n]/.test(rule.match) &&
        Array.isArray(rule.tags) && rule.tags.length <= 8 && new Set(rule.tags.map(normalize)).size === rule.tags.length &&
        rule.tags.every(tag => typeof tag === 'string' && tag.trim().length > 0 && tag.length <= 40 && /^[\p{L}\p{N} _-]+$/u.test(tag)) &&
        Number.isSafeInteger(rule.level) && rule.level >= 0 && rule.level <= 100);
}

function matches(rule, source, item, text) {
    if (rule.source !== 'all' && rule.source !== source) return false;
    const match = rule.match.trim();
    if (match.startsWith('#')) return ['facts', 'forum'].includes(source) && match.slice(1) === String(item.id);
    if (/^https?:\/\//i.test(match)) return source === 'search' && match === item.id;
    return match.split(',').some(term => {
        const tokens = words(term);
        return tokens.length > 0 && text.includes(` ${tokens.join(' ')} `);
    });
}

function rank(items, source, query, settings, limit = settings?.maxPerSource) {
    if (!settings?.enabled) return items;
    const queryWords = [...new Set(words(query))];
    const scored = items.map((item, index) => {
        const tokens = words(item.text);
        const frequency = new Map();
        for (const token of tokens) frequency.set(token, (frequency.get(token) || 0) + 1);
        const automaticTags = [...frequency].filter(([token]) => token.length <= 40)
            .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([token]) => token);
        const tags = [];
        let level = item.level ?? 50;
        const matchText = ` ${tokens.join(' ')} `;
        for (const rule of settings.rules) {
            if (matches(rule, source, item, matchText)) {
                level = rule.level;
                tags.push(...rule.tags.map(normalize));
            }
        }
        const allTags = [...new Set([...tags, ...automaticTags, source])].slice(0, 8);
        const searchable = new Set([...tokens, ...words(tags.join(' '))]);
        const overlap = queryWords.filter(word => searchable.has(word)).length;
        const topical = queryWords.length ? overlap / queryWords.length : 0;
        const recency = ['forum', 'history'].includes(source) ? 15 * (index + 1) / items.length : 0;
        const relevance = item.mandatory ? 100 : Math.min(100, Math.round(topical * 80 + level * 0.2 +
            (queryWords.length && !overlap ? 0 : recency)));
        return { ...item, tags: allTags, level, relevance, index };
    }).filter(item => item.mandatory || (item.level > 0 && item.level >= settings.minLevel && item.relevance >= settings.minScore));
    scored.sort((a, b) => Number(Boolean(b.mandatory)) - Number(Boolean(a.mandatory)) ||
        b.relevance - a.relevance || b.level - a.level || b.index - a.index);
    const seen = new Set();
    return scored.filter(item => {
        const key = normalize(item.text);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).filter((item, index) => item.mandatory || index < limit).map(({ index, ...item }) => item);
}

function annotation(item) {
    return item.relevance === undefined ? ''
        : `[relevance ${item.relevance}/100; level ${item.level}/100; tags: ${item.tags.join(', ')}] `;
}

module.exports = { rank, annotation, validRules };
