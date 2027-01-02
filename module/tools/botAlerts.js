// Detects "the robot ran out of credit" failures and alerts the configured channels.
const { errorLogger } = require('../logger');
const botConfigStore = require('./botConfigStore');
const adminEvents = require('./adminEvents');

const providerPatterns = [
    ['google', /google gemini/i], ['openai', /\bopenai\b/i], ['anthropic', /\banthropic\b/i], ['grok', /\bgrok\b/i],
    ['brave', /\bbrave\b/i], ['tavily', /\btavily\b/i], ['huggingface', /hugging ?face/i]
];
const billingWording = /prepayment credits|credits? (are |is )?depleted|insufficient[_ ]quota|billing_hard_limit|credit balance is too low|used all available credits|monthly spending limit|included credits|payment required|out of credits/i;

const painterBot = bot => bot === 'painter';

// Returns null unless the error means the provider account has no credit left.
function classify(error, bot, settings) {
    const message = String(error?.message || error || '');
    const status = Number(error?.status || error?.httpResponse?.status || /request failed \((\d{3})\)/i.exec(message)?.[1]) || null;
    const named = providerPatterns.find(([, pattern]) => pattern.test(message))?.[0];
    const planLimit = named === 'tavily' && (status === 432 || status === 433);
    if (status !== 402 && !planLimit && !billingWording.test(message)) return null;
    const configured = painterBot(bot) ? settings?.painter.provider : settings?.chatbot.provider;
    return { provider: named || configured || 'unknown', status };
}

const botName = bot => painterBot(bot) ? 'painter' : 'chatbot';

function createBotAlerts({ store = botConfigStore, events, audit, logger = errorLogger, notify = adminEvents.notify, now = Date.now } = {}) {
    const clientEvents = () => events || require('../../routes/router_client_events');
    const auditLog = () => audit || require('./auditLog');

    async function record(action, outcome) {
        try {
            await auditLog().recordAction({ action, method: 'SYSTEM', outcome });
        } catch (error) {
            logger.error(`Unable to audit bot alert: ${error.message}`);
        }
    }

    async function deliver(alert, config) {
        const sends = [];
        if (config.terminals) {
            sends.push(clientEvents().sendEventTo({ type: 'ticker', text: config.message },
                client => client.shop && !client.personal));
        }
        if (config.users !== 'none') {
            const names = new Set(config.userNames.split(',').map(name => name.trim().toLowerCase()).filter(Boolean));
            const isAdmin = client => !client.personal && Number.isFinite(client.userClass) && client.userClass <= 50;
            const wanted = {
                all: () => true,
                admins: isAdmin,
                listed: client => names.has(String(client.user || client.customer || '').toLowerCase())
            }[config.users];
            sends.push(clientEvents().sendEventTo({ type: 'message', text: config.message }, wanted));
        }
        try {
            await Promise.all(sends);
        } catch (error) {
            logger.error(`Bot alert delivery failed (${alert.provider}): ${error.message}`);
        }
    }

    async function raise(bot, error) {
        const settings = store.getSettings();
        const config = settings.alerts;
        const found = config.enabled && classify(error, bot, settings);
        if (!found) return null;
        const time = now();
        const alerts = store.getAlerts();
        let alert = alerts.find(item => item.provider === found.provider);
        const isNew = !alert;
        if (isNew) {
            alert = { provider: found.provider, bots: [], status: found.status, since: time, count: 0, notifiedAt: null };
            alerts.push(alert);
        }
        if (!alert.bots.includes(botName(bot))) alert.bots.push(botName(bot));
        alert.lastAt = time;
        alert.count++;
        const due = alert.notifiedAt === null || time - alert.notifiedAt >= config.repeatMinutes * 60000;
        if (due) {
            alert.notifiedAt = time;
            alert.dismissed = false;
        }
        store.setAlerts(alerts);
        notify('botAlertsChanged');
        if (due) {
            logger.error(`[BOT_ALERT] ${JSON.stringify({ state: 'no-credit', provider: alert.provider, bot: botName(bot), status: alert.status })}`);
            await Promise.all([isNew && record('/bots/budget-alert', 'failed'), deliver(alert, config)]);
        }
        return alert;
    }

    // A successful reply proves that this robot has credit again.
    async function resolve(bot) {
        const alerts = store.getAlerts();
        if (!alerts.some(alert => alert.bots.includes(botName(bot)))) return;
        for (const alert of alerts) alert.bots = alert.bots.filter(name => name !== botName(bot));
        const remaining = alerts.filter(alert => alert.bots.length);
        store.setAlerts(remaining);
        notify('botAlertsChanged');
        if (remaining.length < alerts.length) await record('/bots/budget-alert-cleared', 'succeeded');
    }

    function list() {
        if (!store.getSettings().alerts.management) return [];
        return store.getAlerts().filter(alert => !alert.dismissed)
            .map(({ provider, bots, status, since, lastAt, count }) => ({ provider, bots, status, since, lastAt, count }));
    }

    function dismiss(provider) {
        const alerts = store.getAlerts();
        const alert = alerts.find(item => item.provider === provider);
        if (!alert) return false;
        alert.dismissed = true;
        store.setAlerts(alerts);
        notify('botAlertsChanged');
        return true;
    }

    // Alerting must never break the bot reply that triggered it.
    const safely = action => async (...args) => {
        try {
            return await action(...args);
        } catch (error) {
            logger.error(`Bot alert failed: ${error.message}`);
            return null;
        }
    };

    return { raise: safely(raise), resolve: safely(resolve), list, dismiss };
}

module.exports = createBotAlerts();
module.exports.createBotAlerts = createBotAlerts;
module.exports.classify = classify;
