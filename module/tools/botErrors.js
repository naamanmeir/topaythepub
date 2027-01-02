const fs = require('fs/promises');
const path = require('path');
const { errorLogger } = require('../logger');
const botConfig = require('./botConfigStore');
const adminEvents = require('./adminEvents');
const botAlerts = require('./botAlerts');

const logFile = path.resolve('log/errors.log');
const chunkSize = 256 * 1024;
const pageSize = 50;

function errorDetails(error, seen = new Set()) {
    if (!error || seen.has(error) || seen.size >= 10) return '';
    seen.add(error);
    const description = error.stack || error.message || String(error);
    const code = error.code ? `\nCode: ${error.code}` : '';
    const causes = [error.cause, ...(Array.isArray(error.errors) ? error.errors : [])]
        .map(cause => errorDetails(cause, seen)).filter(Boolean);
    return `${description}${code}${causes.map(cause => `\nCaused by: ${cause}`).join('')}`;
}

function logBotError(bot, error) {
    let message;
    let stack;
    try {
        const noCredit = botAlerts.classify(error, bot);
        // The provider's full reply stays in the details below the short message.
        const text = noCredit ? `Out of credit at ${noCredit.provider}${noCredit.status ? ` (${noCredit.status})` : ''}`
            : error.message || String(error);
        message = botConfig.redactSecrets(text).slice(0, 4000);
        stack = botConfig.redactSecrets(errorDetails(error)).slice(0, 12000);
    } catch (redactionError) {
        message = 'Bot error details unavailable because credentials could not be checked';
        stack = '';
    }
    errorLogger.error(`[BOT_ERROR] ${JSON.stringify({ bot, message, stack })}`);
    adminEvents.notify('botErrorsChanged');
    botAlerts.raise(bot, error);
}

async function listBotErrors(before, file = logFile) {
    let handle;
    try {
        handle = await fs.open(file, 'r');
    } catch (error) {
        if (error.code === 'ENOENT') return { errors: [], nextBefore: null };
        throw error;
    }
    try {
        const { size } = await handle.stat();
        const end = before === undefined ? size : Math.min(before, size);
        const start = Math.max(0, end - chunkSize);
        const buffer = Buffer.alloc(end - start);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
        const data = buffer.subarray(0, bytesRead);
        let first = 0;
        if (start > 0) {
            const newline = data.indexOf(10);
            first = newline < 0 ? data.length : newline + 1;
        }
        let cursor = data.length;
        if (cursor && data[cursor - 1] === 10) cursor--;
        const errors = [];
        while (cursor > first) {
            const previous = data.lastIndexOf(10, cursor - 1);
            const lineStart = Math.max(first, previous + 1);
            const line = data.subarray(lineStart, cursor).toString('utf8').replace(/\r$/, '');
            const match = line.match(/^(.{19}) \[ERROR\]: \[BOT_ERROR\] (.*)$/);
            const legacy = line.match(/^(.{19}) \[ERROR\]: Board bot failed: (.*)$/);
            if (match) {
                let entry;
                try {
                    entry = JSON.parse(match[2]);
                } catch (error) {
                    errors.push({ time: match[1], bot: 'unknown', message: 'Invalid bot error entry', stack: '' });
                }
                if (entry) {
                    errors.push({
                        time: match[1], bot: botConfig.redactSecrets(entry.bot || 'unknown'),
                        message: botConfig.redactSecrets(entry.message || ''),
                        stack: botConfig.redactSecrets(entry.stack || '')
                    });
                }
            } else if (legacy) {
                errors.push({ time: legacy[1], bot: 'unknown', message: botConfig.redactSecrets(legacy[2]), stack: '' });
            }
            cursor = lineStart > first ? lineStart - 1 : first;
            if (errors.length === pageSize) return { errors, nextBefore: start + lineStart || null };
        }
        return { errors, nextBefore: start > 0 ? (start + first < end ? start + first : start) : null };
    } finally {
        await handle.close();
    }
}

module.exports = { logBotError, listBotErrors };
