require('dotenv').config();
const db = require('../database/db');
const facts = require('../tools/facts');
const { chatCompletion } = require('./openai');
const botConfig = require('../tools/botConfigStore');
const google = require('./google');
const forumContext = require('../tools/forumContext');

let lastExchange = [];

exports.chatbotIsBusy = 0;

async function complete(instructions, conversation, settings) {
    const provider = settings.provider;
    let reply;
    if (provider === 'google') {
        reply = await google.chatCompletion(instructions, conversation, settings);
    } else if (provider === 'openai') {
        reply = await chatCompletion([
            ...instructions.map(content => ({ role: 'system', content })),
            ...conversation
        ], { maxTokens: settings.openaiMaxTokens });
    } else if (provider === 'anthropic') {
        const apiKey = botConfig.getSecret('anthropic');
        if (!apiKey) throw new Error('CLAUDE_API_KEY not set');
        const response = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01'
            },
            body: JSON.stringify({
                model: settings.anthropicModel,
                max_tokens: settings.maxTokens,
                ...(instructions.length ? { system: instructions.join('\n\n') } : {}),
                messages: conversation
            })
        });
        if (!response.ok) throw new Error(`Anthropic request failed (${response.status}): ${await response.text()}`);
        const data = await response.json();
        reply = data.content?.filter(block => block.type === 'text').map(block => block.text).join('');
    } else {
        throw new Error(`Unsupported CHATBOT_PROVIDER: ${provider}`);
    }
    return reply;
}


const summaryCache = new Map();

// Condenses text with the chat model; results are cached by content so repeated questions cost nothing.
async function summarizeText(text, maxChars, purpose, settings) {
    const key = JSON.stringify([settings.provider, purpose, maxChars, text]);
    if (summaryCache.has(key)) return summaryCache.get(key);
    const summary = await complete([`Condense the following ${purpose} into at most ${maxChars} characters. Keep names, dates, decisions and the main topics, in the original language. Reply with the condensed text only.`], [{ role: 'user', content: text }], settings);
    if (typeof summary !== 'string' || !summary.trim()) throw new Error('Chatbot returned an empty summary');
    if (summaryCache.size >= 30) summaryCache.delete(summaryCache.keys().next().value);
    summaryCache.set(key, summary.trim());
    return summary.trim();
}

exports.talkToDavid = async function(userInput, options = {}) {
    const config = botConfig.getSettings();
    const settings = config.chatbot;
    let active = await facts.listActiveFacts();
    let factLines = active.map(row => row.fact);
    const factsLength = active.reduce((total, row) => total + row.fact.length, 0);
    if (settings.summarizeFacts) {
        if (factsLength > settings.factsSummaryChars) {
            try {
                factLines = [await summarizeText(factLines.join('\n'), settings.factsSummaryChars, 'facts and background data', settings)];
            } catch (error) {
                console.error('Facts summary failed:', error.message);
                factLines = [factLines.join('\n').slice(-settings.factsSummaryChars)];
            }
        }
    } else if (factsLength > settings.factsLimit) {
        // Only an enabled fact is forgotten; disabled ones are kept for later.
        const oldest = active.find(row => row.id > 1);
        if (oldest) await db.dbRemoveFactById(oldest.id);
        factLines = (await facts.listActiveFacts()).map(row => row.fact);
    }

    const instructions = [...(settings.systemPrompt ? [settings.systemPrompt] : []), ...factLines];
    const forum = await forumContext.buildForumContext(config.forum, userInput, (text, maxChars) => summarizeText(text, maxChars, 'forum conversation', settings));
    if (forum) instructions.push(`Recent messages from the forum, oldest first. Use them as context when the user asks about them or about what was said; do not repeat them unless asked:\n${forum}`);
    const stateless = Array.isArray(options.history);
    const conversation = [...(stateless ? options.history : lastExchange), { role: 'user', content: userInput }];
    const reply = await complete(instructions, conversation, settings);
    if (typeof reply !== 'string' || !reply.trim()) throw new Error('Chatbot returned an empty response');
    if (!stateless) lastExchange = [{ role: 'user', content: userInput }, { role: 'assistant', content: reply }];
    return reply;
};

const rewriteCache = new Map();

// Rewrites a fixed admin message in David's voice; no facts or conversation history are sent.
exports.rewriteAsDavid = async function(message) {
    const config = botConfig.getSettings();
    const key = JSON.stringify([config.chatbot.provider, config.instructions.rewritePrompt, message]);
    if (rewriteCache.has(key)) return rewriteCache.get(key);
    const reply = await complete([config.instructions.rewritePrompt], [{ role: 'user', content: message }], config.chatbot);
    if (typeof reply !== 'string' || !reply.trim()) throw new Error('Chatbot returned an empty response');
    if (rewriteCache.size >= 100) rewriteCache.delete(rewriteCache.keys().next().value);
    rewriteCache.set(key, reply.trim());
    return reply.trim();
};
