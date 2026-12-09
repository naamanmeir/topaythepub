const db = require('../database/db');
const botConfig = require('./botConfigStore');

// All facts with their on/off state, oldest first.
exports.listFacts = async function() {
    const disabled = botConfig.getDisabledFactIds();
    return (await db.dbGetFactsList()).map(row => ({ id: row.id, fact: row.fact, enabled: !disabled.has(row.id) }));
};

// Only enabled facts are ever given to the robots.
exports.listActiveFacts = async function() {
    return (await exports.listFacts()).filter(row => row.enabled && String(row.fact).trim());
};
