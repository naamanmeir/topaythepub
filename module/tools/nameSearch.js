// The kiosk's name search: real matches first, then near ones for a mistyped name.
const MAX_MATCHES = 5;
const MAX_NEAR = 3;
const ENOUGH = 3; // With this many real matches, guesses would only be in the way.

const finals = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const normalize = text => String(text || '').toLowerCase()
    .replace(/[\u0591-\u05C7'"`׳״.\-]/g, '')
    .replace(/[ךםןףץ]/g, letter => finals[letter])
    .replace(/\s+/g, ' ').trim();

// Letters that sound alike.
const alike = new Set(['טת', 'כק', 'כח', 'אע', 'אה', 'בו', 'סש', 'ck', 'cs', 'sz', 'iy', 'ae']
    .flatMap(pair => [pair, pair[1] + pair[0]]));
// Hebrew often leaves these out, or adds them.
const optional = new Set(['ו', 'י']);
const indel = letter => optional.has(letter) ? 0.5 : 1;

const english = "qwertyuiopasdfghjklzxcvbnm";
const hebrew = "/'קראטוןםפשדגכעיחלךזסבהנמצ";

// The same keys pressed with the keyboard in the other language.
function otherKeyboard(text) {
    const raw = String(text || '').toLowerCase().trim();
    if (/^[a-z ]+$/.test(raw)) return raw.replace(/[a-z]/g, key => hebrew[english.indexOf(key)]);
    if (/^[א-ת ]+$/.test(raw)) {
        return raw.replace(/[א-ת]/g, letter => english[hebrew.indexOf(letter)] || letter);
    }
    return '';
}

// How far what was typed is from the closest beginning of `word`.
function distance(typed, word) {
    const a = Array.from(typed);
    const b = Array.from(word).slice(0, a.length + 2);
    const rows = [[0]];
    b.forEach((letter, j) => { rows[0][j + 1] = rows[0][j] + indel(letter); });
    for (let i = 1; i <= a.length; i++) {
        rows[i] = [rows[i - 1][0] + indel(a[i - 1])];
        for (let j = 1; j <= b.length; j++) {
            const swap = a[i - 1] === b[j - 1] ? 0 : alike.has(a[i - 1] + b[j - 1]) ? 0.5 : 1;
            let cost = Math.min(rows[i - 1][j - 1] + swap, rows[i - 1][j] + indel(a[i - 1]),
                rows[i][j - 1] + indel(b[j - 1]));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                cost = Math.min(cost, rows[i - 2][j - 2] + 0.6);
            }
            rows[i][j] = cost;
        }
    }
    return Math.min(...rows[a.length]);
}

// Short names allow only the likeliest slips.
const allowed = length => length < 2 ? 0 : length === 2 ? 0.6 : length < 5 ? 1 : 2;

const wordsOf = texts => texts.flatMap(text => [text, ...text.split(' ')]);

function matchRank(query, nick, name) {
    if (nick === query || name === query) return 0;
    if (nick.startsWith(query)) return 1;
    if (wordsOf([nick, name]).some(word => word.startsWith(query))) return 2;
    return query.split(' ').slice(0, 4).some(part => nick.includes(part) || name.includes(part)) ? 3 : null;
}

// `clients` come most recently active first, which stays the order between equals.
function searchNames(clients, typed) {
    const query = normalize(typed);
    if (!query) return [];
    const converted = normalize(otherKeyboard(typed));
    const length = Array.from(query).length;
    const matches = [];
    const rest = [];
    for (const { id, nick, name } of clients) {
        const own = normalize(nick);
        const full = normalize(name);
        const rank = matchRank(query, own, full);
        const client = { id, nick, name };
        if (rank === null) rest.push({ client, words: wordsOf([own, full]).filter(Boolean) });
        else matches.push({ client, rank });
    }
    const result = matches.sort((a, b) => a.rank - b.rank).slice(0, MAX_MATCHES).map(match => match.client);
    if (result.length >= ENOUGH || length < 2) return result;

    const near = [];
    for (const { client, words } of rest) {
        const score = Array.from(converted).length > 1 && words.some(word => word.startsWith(converted)) ? 0
            : Math.min(...words.map(word => distance(query, word)), Infinity);
        if (score <= allowed(length)) near.push({ client: { ...client, near: true }, score });
    }
    return result.concat(near.sort((a, b) => a.score - b.score).slice(0, MAX_NEAR).map(match => match.client));
}

module.exports = { searchNames, normalize, otherKeyboard, distance };
