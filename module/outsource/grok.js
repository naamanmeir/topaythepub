require('dotenv').config();
const botConfig = require('../tools/botConfigStore');

const REQUEST_TIMEOUT_MS = 900000;

exports.chatCompletion = async function(instructions, conversation, settings) {
    const apiKey = botConfig.getSecret('grok');
    if (!apiKey) throw new Error('XAI_API_KEY not set');

    const input = [
        ...instructions.map(content => ({ role: 'system', content })),
        ...conversation
    ];
    const response = await fetch('https://api.grok.com/v1/responses', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model: settings.grokModel,
            input,
            store: false,
            ...(settings.grokMaxTokens != null ? { max_output_tokens: settings.grokMaxTokens } : {})
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!response.ok) throw new Error(`Grok request failed (${response.status}): ${await response.text()}`);
    const data = await response.json();
    const outputText = data.output_text || data.output
        ?.filter(item => item.type === 'message')
        .flatMap(item => item.content || [])
        .filter(item => item.type === 'output_text')
        .map(item => item.text)
        .join('');
    if (typeof outputText !== 'string' || !outputText.trim()) throw new Error('Grok returned an empty response');
    return outputText;
};
