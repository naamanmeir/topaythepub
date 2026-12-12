const db = require('../../database/db');

const sessions = new Map();
let latest;
const maxAge = 120 * 60 * 1000;

function prune(now) {
    for (const [id, exchange] of sessions) {
        if (now - exchange.time > maxAge) sessions.delete(id);
    }
    if (latest && now - latest.time > maxAge) latest = undefined;
}

function recordReply(sessionId, postId) {
    if (postId == null) throw new Error('Chatbot reply has no post ID');
    const now = Date.now();
    prune(now);
    const exchange = { postId: String(postId), time: now };
    latest = exchange;
    if (sessionId) sessions.set(sessionId, exchange);
}

async function shouldReply(sessionId, currentPostId, settings) {
    if (!settings?.enabled) return false;
    if (currentPostId == null) throw new Error('Forum post has no post ID');
    const now = Date.now();
    prune(now);
    const exchange = settings.scope === 'all' ? latest : sessions.get(sessionId);
    if (!exchange || now - exchange.time > settings.minutes * 60000) return false;
    const recent = await db.dbGetRecentPostIdsBefore(currentPostId, settings.posts);
    return recent.some(post => String(post.postid) === exchange.postId);
}

module.exports = { recordReply, shouldReply };
