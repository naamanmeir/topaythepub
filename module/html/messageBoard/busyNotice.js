const db = require('../../database/db');
const clientEvents = require('../../../routes/router_client_events');
const botErrors = require('../../tools/botErrors');

const after = new Map();
const delayed = new Map();
const generations = { chatbot: 0, painter: 0 };
const active = { chatbot: null, painter: null };

function begin(bot) {
    active[bot] = ++generations[bot];
}

function current(bot) {
    return active[bot];
}

async function publish(notice) {
    try {
        await db.dbInsertPost(notice.text, notice.user);
        clientEvents.sendEvents('reloadPosts');
    } catch (error) {
        botErrors.logBotError('busy-notification', error);
    }
}

function notify(bot, settings, text, lang, generation = current(bot)) {
    const notice = { text, user: bot === 'chatbot' ? 75 : 76 };
    const key = `${bot}:${lang}`;
    if (settings.mode === 'during') {
        void publish(notice);
    } else if (settings.mode === 'after') {
        if (generation === null || generation !== current(bot)) void publish(notice);
        else if (!after.has(key)) after.set(key, notice);
    } else if (settings.mode === 'delay') {
        if (delayed.has(key)) return;
        const timer = setTimeout(() => {
            delayed.delete(key);
            void publish(notice);
        }, settings.delaySeconds * 1000);
        timer.unref();
        delayed.set(key, timer);
    } else if (settings.mode !== 'ignore') {
        throw new Error('Invalid busy notification mode');
    }
}

function finished(bot) {
    active[bot] = null;
    for (const [key, notice] of after) {
        if (key.startsWith(`${bot}:`)) {
            after.delete(key);
            void publish(notice);
        }
    }
}

module.exports = { begin, current, notify, finished };
