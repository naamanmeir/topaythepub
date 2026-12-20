require('dotenv').config();
const { InferenceClient } = require('@huggingface/inference');
const botConfig = require('../tools/botConfigStore');

exports.chatCompletion = async function(instructions, conversation, settings) {
    const apiKey = botConfig.getSecret('huggingface');
    if (!apiKey) throw new Error('HUGGINGFACE_API_KEY (or HUGGINGFACE_CIRCULUS) not set');

    const client = new InferenceClient(apiKey);
    const response = await client.chatCompletion({
        model: settings.huggingfaceModel,
        messages: [
            ...instructions.map(content => ({ role: 'system', content })),
            ...conversation
        ],
        ...(settings.huggingfaceMaxTokens != null ? { max_tokens: settings.huggingfaceMaxTokens } : {})
    });
    const content = response.choices?.[0]?.message?.content;
    const text = typeof content === 'string'
        ? content
        : Array.isArray(content)
            ? content.filter(part => part.type === 'text').map(part => part.text).join('')
            : '';
    if (!text.trim()) throw new Error('Hugging Face returned an empty response');
    return text;
};
