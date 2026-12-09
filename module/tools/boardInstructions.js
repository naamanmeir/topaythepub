const chatbot = require('../outsource/chatbot');
const botErrors = require('./botErrors');

// Longest matching command wins, so a command containing another one is not shadowed.
exports.findInstruction = function(post, settings) {
    if (!settings || !settings.enabled) return null;
    const text = post.toLowerCase();
    return settings.items
        .filter(item => item.send !== false && text.includes(item.command.trim().toLowerCase()))
        .sort((a, b) => b.command.length - a.command.length)[0] || null;
};

// Returns the text David says for an instruction; falls back to the original message if rewriting fails.
exports.sayInstruction = async function(instruction) {
    try {
        return await chatbot.rewriteAsDavid(instruction.message);
    } catch (error) {
        botErrors.logBotError('instructions', error);
        return instruction.message;
    }
};

exports.publicInstructions = function(settings) {
    return settings.enabled
        ? { enabled: true, title: settings.helpTitle, commands: settings.items.map(item => item.send === false ? { command: item.command, text: item.message } : { command: item.command }) }
        : { enabled: false, title: '', commands: [] };
};
