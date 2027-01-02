const botConfig = require('../tools/botConfigStore');
const factStore = require('../tools/facts');
const google = require('./google');
const huggingface = require('./hug_circulus');
const translate = require('./gpt_translate');
const openai = require('./openai');
const { saveImage } = require('./imageStorage');

exports.photobotIsBusy = 0;

const STYLE_PRESETS = {
    ghibli: 'Studio Ghibli anime style',
    watercolor: 'soft watercolor painting style',
    comic: 'comic book style with bold ink outlines',
    'oil-painting': 'classic oil painting style',
    'pixel-art': 'pixel art style',
    photorealistic: 'photorealistic style',
    cartoon: 'colorful cartoon style',
    sketch: 'hand-drawn pencil sketch style'
};

let summaryCache = { key: '', text: '' };

// Asks the configured chat model to condense the facts; returns '' when that is not possible.
async function summarizeFacts(facts, limit) {
    const key = `${limit}\n${facts.join('\n')}`;
    if (summaryCache.key === key) return summaryCache.text;
    const chat = botConfig.getSettings().chatbot;
    const instructions = [`Condense the following facts into one short paragraph of at most ${limit} characters, keeping only details useful for illustrating a scene. Reply with the paragraph only.`];
    const conversation = [{ role: 'user', content: facts.join('\n') }];
    let text = '';
    if (chat.provider === 'google') text = await google.chatCompletion(instructions, conversation, chat);
    else if (chat.provider === 'openai') text = await openai.chatCompletion([{ role: 'system', content: instructions[0] }, ...conversation], { maxTokens: chat.openaiMaxTokens });
    text = typeof text === 'string' ? text.trim().slice(0, limit) : '';
    if (text) summaryCache = { key, text };
    return text;
}

const PRIORITY_WORDING = [
    '',
    'Very low priority background, ignore it unless it fits naturally; the request above takes priority',
    'Low priority background, use only if clearly relevant; the request above takes priority',
    'Optional background, use only if relevant; the request above takes priority, do not depict it otherwise',
    'Optional background, use where it fits; the request above takes priority',
    'Background knowledge, use where it fits the request; the request above leads',
    'Background knowledge, try to reflect it where it fits the request',
    'Important background, reflect it in the image while still fulfilling the request',
    'Important background, the image should clearly reflect it while fulfilling the request',
    'Very important background, the image must clearly reflect it',
    'Mandatory: the image must be based on this background and include it'
];

const guideline = (input, facts, priority) => `${input.trim()}\n\n${PRIORITY_WORDING[priority]}: ${facts}`;

// Facts are added as background context: summarized if enabled, otherwise the newest ones that fit the limit.
async function withFacts(input, limit, summarize, priority) {
    if (!priority) return input;
    const facts = (await factStore.listActiveFacts()).map(row => String(row.fact).trim()).filter(Boolean);
    if (summarize && facts.length) {
        try {
            const summary = await summarizeFacts(facts, limit);
            if (summary) return guideline(input, summary, priority);
        } catch (error) {
            // The summary uses the chatbot's provider.
            require('../tools/botErrors').logBotError('chatbot', error);
        }
    }
    const selected = [];
    let used = 0;
    for (const fact of facts.reverse()) {
        if (used + fact.length > limit) break;
        selected.unshift(fact);
        used += fact.length;
    }
    return selected.length ? guideline(input, selected.join('; '), priority) : input;
}

exports.askForPhoto = async function(mode, input, item) {
    if (mode !== 1 && mode !== 2) throw new Error('Invalid photobot mode');
    if (typeof input !== 'string' || !input.trim()) throw new Error('Photobot prompt is empty');
    const settings = botConfig.getSettings().painter;
    const described = settings.useFacts ? await withFacts(input, settings.factsLimit, settings.summarizeFacts, settings.factsPriority) : input;
    const prompt = settings.translateEnabled ? await translate.askForTranslation(described) : described;
    if (settings.provider === 'huggingface') return huggingface.askForPhoto(mode, prompt, item);
    if (settings.provider === 'google') {
        const styledPrompt = mode === 2 ? [prompt.trim(), STYLE_PRESETS[settings.stylePreset], settings.paintingStyle].filter(Boolean).join(' ') : prompt.trim();
        return saveImage(await google.generateImage(styledPrompt, settings), item);
    }
    throw new Error(`Unsupported image provider: ${settings.provider}`);
};
