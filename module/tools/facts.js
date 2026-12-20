const db = require('../database/db');
const botConfig = require('./botConfigStore');

// All facts with their on/off state, oldest first.
exports.listFacts = async function() {
    const disabled = botConfig.getDisabledFactIds();
    return (await db.dbGetFactsList()).map(row => {
        const level = row.level == null ? 50 : Number(row.level);
        return {
            id: row.id, fact: row.fact,
            level: Number.isSafeInteger(level) && level >= 0 && level <= 100 ? level : 50,
            enabled: !disabled.has(row.id)
        };
    });
};

// Only enabled facts are ever given to the robots.
exports.listActiveFacts = async function() {
    return (await exports.listFacts()).filter(row => row.enabled && typeof row.fact === 'string' && row.fact.trim());
};
