require('dotenv').config();
const botConfig = require('../tools/botConfigStore');

exports.chatCompletion = async function(messages, options = {}) {
    const apiKey = botConfig.getSecret('openai');
    if (!apiKey) throw new Error('OPENAI_API_KEY not set');
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model: botConfig.getSettings().chatbot.openaiModel,
            messages,
            ...(options.maxTokens != null ? { max_completion_tokens: options.maxTokens } : {})
        })
    });
    if (!response.ok) throw new Error(`OpenAI request failed (${response.status}): ${await response.text()}`);
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('OpenAI returned an empty response');
    return content;
};
