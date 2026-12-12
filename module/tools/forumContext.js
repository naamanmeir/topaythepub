const db = require('../database/db');

const ALL_SCOPE_ROWS = 2000;
const NAMES = { 75: 'David', 76: 'Painter' };

const localDate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function sinceFor(settings) {
    if (settings.scope === 'days') {
        const start = new Date();
        start.setDate(start.getDate() - settings.days + 1);
        return localDate(start);
    }
    return settings.scope === 'since' && settings.sinceDate ? settings.sinceDate : '';
}

const formatLine = row => `${row.date ? `[${row.date}] ` : ''}${NAMES[row.user] || `User ${row.user}`}: ${String(row.post).replace(/\s+/g, ' ').trim()}`;

// Newest lines that fit; used when no summary is wanted or the summary fails.
function newestThatFit(lines, maxChars) {
    const kept = [];
    let total = 0;
    for (const line of lines.slice().reverse()) {
        if (total + line.length + 1 > maxChars && kept.length) break;
        kept.push(line.length > maxChars ? line.slice(0, maxChars) : line);
        total += line.length + 1;
    }
    return kept.reverse().join('\n');
}

// Returns the forum transcript allowed by the settings, or '' when disabled/empty.
// summarize(text, maxChars) is only called when the transcript exceeds maxChars and summarizing is on.
exports.buildForumContext = async function(settings, currentPost, summarize, beforePostId) {
    if (!settings || !settings.enabled) return '';
    // A date range without a date falls back to the latest messages.
    const scope = settings.scope === 'since' && !settings.sinceDate ? 'latest' : settings.scope;
    const rows = (await db.dbGetPostsForBots(scope === 'latest' ? settings.latestCount : ALL_SCOPE_ROWS, sinceFor({ ...settings, scope }), beforePostId)).reverse();
    // The question being answered is sent separately, so drop its copy from the transcript.
    if (beforePostId == null && currentPost && rows.length && rows[rows.length - 1].post === currentPost && !NAMES[rows[rows.length - 1].user]) rows.pop();
    const lines = rows.map(formatLine);
    if (!lines.length) return '';
    const text = lines.join('\n');
    if (text.length <= settings.maxChars) return text;
    if (settings.summarize && summarize) {
        try {
            const summary = await summarize(text, settings.maxChars);
            if (summary) return summary.slice(0, settings.maxChars);
        } catch (error) {
            console.error('Forum summary failed:', error.message);
        }
    }
    return newestThatFit(lines, settings.maxChars);
};
