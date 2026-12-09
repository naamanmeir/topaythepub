const { chatCompletion } = require('./openai');
const botConfig = require('../tools/botConfigStore');

exports.askForTranslation = async function(input) {
    if (typeof input !== 'string' || !input.trim()) throw new Error('Translation input is empty');
    return chatCompletion([
        { role: 'system', content: botConfig.getSettings().painter.translationPrompt },
        { role: 'user', content: input }
    ]);
};
