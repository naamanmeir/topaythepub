const db = require('../../database/db');

const maxAge = 120 * 60 * 1000;

function createTracker(bot = 'Chatbot') {
    const sessions = new Map();
    let latest;

    function prune(now) {
        for (const [id, exchange] of sessions) {
            if (now - exchange.time > maxAge) sessions.delete(id);
        }
        if (latest && now - latest.time > maxAge) latest = undefined;
    }

    function recordReply(sessionId, postId, context) {
        if (postId == null) throw new Error(`${bot} reply has no post ID`);
        const now = Date.now();
        prune(now);
        const exchange = { postId: String(postId), time: now, context };
        latest = exchange;
        if (sessionId) sessions.set(sessionId, exchange);
    }

    async function getReply(sessionId, currentPostId, settings) {
        if (!settings?.enabled) return undefined;
        if (currentPostId == null) throw new Error('Forum post has no post ID');
        const now = Date.now();
        prune(now);
        const exchange = settings.scope === 'all' ? latest : sessions.get(sessionId);
        if (!exchange || now - exchange.time > settings.minutes * 60000) return undefined;
        const recent = await db.dbGetRecentPostIdsBefore(currentPostId, settings.posts);
        return recent.some(post => String(post.postid) === exchange.postId) ? exchange : undefined;
    }

    async function shouldReply(sessionId, currentPostId, settings) {
        return Boolean(await getReply(sessionId, currentPostId, settings));
    }

    return { recordReply, getReply, shouldReply };
}

module.exports = { ...createTracker(), createTracker };
