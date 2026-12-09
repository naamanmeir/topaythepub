require('dotenv').config();
const botConfig = require('../tools/botConfigStore');

const REQUEST_TIMEOUT_MS = 60000;

async function generate(model, body) {
    const apiKey = botConfig.getSecret('google');
    if (!apiKey) throw new Error('GEMINI_API_KEY not set');
    let response;
    try {
        response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
    } catch (error) {
        if (error.name === 'TimeoutError') {
            throw new Error(`Google Gemini did not respond within ${REQUEST_TIMEOUT_MS / 1000} seconds (model: ${model})`, { cause: error });
        }
        throw error;
    }
    if (!response.ok) throw new Error(`Google Gemini request failed (${response.status}): ${await response.text()}`);
    return response.json();
}

function responseParts(data) {
    const candidate = data.candidates?.[0];
    if (!candidate?.content?.parts?.length) {
        const reason = data.promptFeedback?.blockReason || candidate?.finishReason || 'no content';
        throw new Error(`Google Gemini returned no content: ${reason}`);
    }
    return candidate.content.parts.filter(part => !part.thought);
}

exports.chatCompletion = async function(instructions, conversation, settings) {
    const body = {
        contents: conversation.map(message => ({
            role: message.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: message.content }]
        })),
        ...(instructions.length ? { systemInstruction: { parts: [{ text: instructions.join('\n\n') }] } } : {}),
        ...(settings.googleMaxTokens != null ? { generationConfig: { maxOutputTokens: settings.googleMaxTokens } } : {})
    };
    const data = await generate(settings.googleModel, body);
    const text = responseParts(data).filter(part => typeof part.text === 'string').map(part => part.text).join('');
    if (!text.trim()) throw new Error(`Google Gemini returned no text: ${data.candidates?.[0]?.finishReason || 'empty response'}`);
    return text;
};

exports.generateImage = async function(prompt, settings) {
    const imageConfig = settings.googleAspectRatio !== 'default' ? { aspectRatio: settings.googleAspectRatio } : undefined;
    const data = await generate(settings.googleModel, {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...(imageConfig ? { imageConfig } : {}) }
    });
    const parts = responseParts(data);
    const image = parts.find(part => part.inlineData?.mimeType?.startsWith('image/'))?.inlineData;
    if (!image) {
        const detail = parts.filter(part => typeof part.text === 'string').map(part => part.text).join('').slice(0, 1000);
        throw new Error(`Google Gemini returned no image (${data.candidates?.[0]?.finishReason || 'empty response'})${detail ? `: ${detail}` : ''}`);
    }
    if (typeof image.data !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(image.data)) {
        throw new Error('Google Gemini returned invalid image data');
    }
    const buffer = Buffer.from(image.data, 'base64');
    if (!buffer.length) throw new Error('Google Gemini returned an empty image');
    return new Blob([buffer], { type: image.mimeType });
};
