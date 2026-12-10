'use strict';

const timezone = 'Asia/Jerusalem';
const variables = {
    name: { label: 'שם', max: 198 },
    nick: { label: 'כינוי', max: 198 },
    login_count: { label: 'מספר כניסות מאז הפעלת המערכת', max: 20 },
    order_count: { label: 'מספר הזמנות מאז הפעלת המערכת', max: 20 },
    order_id: { label: 'מספר ההזמנה', max: 20 },
    order_total: { label: 'סכום ההזמנה בשקלים', max: 20 }
};
const triggers = {
    first_login: { label: 'כניסה אישית ראשונה', variables: ['name', 'nick'] },
    login_count: { label: 'מספר כניסות מדויק', variables: ['name', 'nick', 'login_count'] },
    order: { label: 'לאחר כל הזמנה', variables: ['name', 'nick', 'order_count', 'order_id', 'order_total'] },
    order_count: { label: 'כל כפולה של מספר הזמנות', variables: ['name', 'nick', 'order_count', 'order_id', 'order_total'] },
    schedule: { label: 'ימים ושעה קבועים', variables: ['name', 'nick'] }
};
const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function localParts(date) {
    return Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
}

function nextSchedule(after, time, days, previousOccurrence = null) {
    const previous = previousOccurrence && localParts(previousOccurrence);
    const previousDate = previous && `${previous.year}-${previous.month}-${previous.day}`;
    let timestamp = Math.floor(after.getTime() / 60000) * 60000 + 60000;
    for (let i = 0; i < 15 * 24 * 60; i++, timestamp += 60000) {
        const parts = localParts(new Date(timestamp));
        if (days.includes(weekdays.indexOf(parts.weekday)) && `${parts.hour}:${parts.minute}` === time &&
            `${parts.year}-${parts.month}-${parts.day}` !== previousDate) return new Date(timestamp);
    }
    throw new Error('Unable to calculate next automation schedule');
}

function validate(rule) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) ||
        typeof rule.name !== 'string' || !rule.name.trim() || rule.name.trim().length > 100 ||
        !Object.hasOwn(triggers, rule.trigger) || typeof rule.enabled !== 'boolean' ||
        typeof rule.message !== 'string' || !rule.message.trim() || rule.message.length > 1000) {
        throw new Error('Invalid automation');
    }
    const threshold = rule.trigger === 'order_count' || rule.trigger === 'login_count' ? rule.threshold : null;
    if (threshold !== null && (!Number.isSafeInteger(threshold) || threshold < 1 || threshold > 1000000000)) {
        throw new Error('Invalid automation count');
    }
    if ((rule.trigger === 'order_count' || rule.trigger === 'login_count') && threshold === null) {
        throw new Error('Invalid automation count');
    }
    let time = null;
    let days = null;
    if (rule.trigger === 'schedule') {
        if (typeof rule.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time) ||
            !Array.isArray(rule.days) || !rule.days.length ||
            rule.days.some(day => !Number.isInteger(day) || day < 0 || day > 6) ||
            new Set(rule.days).size !== rule.days.length) throw new Error('Invalid automation schedule');
        time = rule.time;
        days = [...rule.days].sort((a, b) => a - b);
    }
    let invalid = false;
    const expanded = rule.message.replace(/\{\{([^{}]*)\}\}/g, (match, key) => {
        if (!triggers[rule.trigger].variables.includes(key)) {
            invalid = true;
            return '';
        }
        return 'x'.repeat(variables[key].max);
    });
    if (invalid || expanded.includes('{{') || expanded.includes('}}') || expanded.length > 1000) {
        throw new Error('Invalid automation variables or message length');
    }
    return { name: rule.name.trim(), trigger: rule.trigger, enabled: rule.enabled,
        message: rule.message.trim(), threshold, time, days };
}

function render(message, values) {
    return message.replace(/\{\{([a-z_]+)\}\}/g, (_, key) => String(values[key]));
}

module.exports = { validate, render, nextSchedule, triggers, variables, timezone };
