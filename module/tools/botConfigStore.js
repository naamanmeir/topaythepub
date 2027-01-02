require('dotenv').config();
const fs = require('fs');
const path = require('path');
const os = require('os');
const { createHash, randomUUID } = require('crypto');
const contextRelevance = require('./contextRelevance');

const rootId = createHash('sha256').update(path.resolve(__dirname, '../..')).digest('hex').slice(0, 16);
const configDir = process.env.BOT_CONFIG_DIR || path.join(os.homedir(), '.config', 'topaythepub', rootId);
const configFile = path.join(configDir, 'bots.json');
const translations = { he: require('../../ui/he.json').ui[0], en: require('../../ui/en.json').ui[0] };
const busyNoticeFields = [
    { key: 'busyNoticeMode', label: 'הודעה כשעסוק (הבקשה לא תטופל)', type: 'select', options: ['during', 'after', 'delay', 'ignore'], optionLabels: { during: 'מיד', after: 'אחרי התשובה הנוכחית', delay: 'לאחר השהיה', ignore: 'ללא הודעה' }, default: 'during' },
    { key: 'busyNoticeDelaySeconds', label: 'השהיית הודעת תפוס בשניות', type: 'number', min: 0, max: 3600, default: 5 }
];

const sections = [
    { key: 'chatbot', label: "דייויד - צ'אטבוט", fields: [
        { key: 'enabled', label: 'הפעל צ׳אטבוט', type: 'boolean', default: true },
        { key: 'fastReplies', label: 'תשובות מהירות: הקשר קצר, עד 6 הודעות אחרונות, ללא קריאות סיכום', type: 'boolean', default: true },
        { key: 'followUpEnabled', label: 'אפשר להמשיך שיחה עם הצ׳אטבוט ללא קריאה בשמו', type: 'boolean', default: false },
        { key: 'followUpScope', label: 'מי יכול להמשיך שיחה ללא קריאה בשם', type: 'select', options: ['session', 'all'], optionLabels: { session: 'אותו חיבור לדפדפן בלבד', all: 'כל המשתמשים' }, default: 'session' },
        { key: 'followUpPosts', label: 'תשובת הצ׳אטבוט חייבת להיות בין מספר ההודעות האחרונות', type: 'number', min: 1, max: 20, default: 5 },
        { key: 'followUpMinutes', label: 'משך הזמן המרבי להמשך שיחה בדקות', type: 'number', min: 1, max: 120, default: 10 },
        { key: 'followUpFocusEnabled', label: 'הפעל כללי מיקוד לתשובות ללא קריאה בשם (שולח הודעות פורום אחרונות לספק גם כשידע הפורום כבוי)', type: 'boolean', default: true },
        { key: 'followUpBackgroundPriority', label: 'עדיפות מידע רקע בתשובות ללא קריאה בשם (0 = רק לבקשה מפורשת, 10 = גבוהה)', type: 'number', min: 0, max: 10, default: 0 },
        { key: 'followUpForumPriority', label: 'עדיפות הודעות הפורום האחרונות בתשובות ללא קריאה בשם (0 = ללא שליחה, 10 = גבוהה)', type: 'number', min: 0, max: 10, default: 10 },
        { key: 'followUpForumCount', label: 'מספר הודעות פורום אחרונות למיקוד בתשובות ללא קריאה בשם', type: 'number', min: 1, max: 20, default: 5 },
        { key: 'followUpFocusPrompt', label: 'הנחיה לתשובות ללא קריאה בשם', type: 'text', max: 2000, default: 'Reply neutrally and focus primarily on the user’s latest message and its subject. Use recent forum messages to understand the immediate conversation. Follow the user’s explicit request if they ask for a different style or broader context.' },
        ...busyNoticeFields,
        { key: 'provider', label: 'ספק', type: 'select', options: ['google', 'openai', 'anthropic', 'huggingface', 'grok'], optionLabels: { google: 'Google Gemini', openai: 'OpenAI', anthropic: 'Anthropic', huggingface: 'Hugging Face', grok: 'xAI / Grok' }, default: () => (process.env.CHATBOT_PROVIDER || 'google').toLowerCase() },
        { key: 'googleModel', label: 'מודל Gemini לצ׳אט', type: 'string', max: 150, default: () => process.env.GEMINI_CHAT_MODEL || 'gemini-3.8-flash' },
        { key: 'googleMaxTokens', label: 'מקסימום טוקנים לתשובת Gemini (ריק: ברירת מחדל)', type: 'optionalNumber', min: 1, max: 32768, default: null },
        { key: 'openaiModel', label: 'מודל OpenAI', type: 'string', max: 150, default: () => process.env.OPENAI_CHAT_MODEL || 'gpt-6-luna' },
        { key: 'openaiMaxTokens', label: 'מקסימום טוקנים לתשובת OpenAI (ריק: ברירת מחדל)', type: 'optionalNumber', min: 1, max: 32768, default: null },
        { key: 'anthropicModel', label: 'מודל Anthropic', type: 'string', max: 150, default: () => process.env.CLAUDE_MODEL || 'claude-sonnet-5-5' },
        { key: 'maxTokens', label: 'מקסימום טוקנים לתשובת Anthropic', type: 'number', min: 1, max: 8192, default: 800 },
        { key: 'huggingfaceModel', label: 'מודל Hugging Face', type: 'string', max: 150, default: () => process.env.HUGGINGFACE_CHAT_MODEL || 'deepseek-ai/DeepSeek-V4.1-Flash' },
        { key: 'huggingfaceMaxTokens', label: 'מקסימום טוקנים לתשובת Hugging Face (ריק: ברירת מחדל)', type: 'optionalNumber', min: 1, max: 32768, default: null },
        { key: 'grokModel', label: 'מודל Grok של xAI', type: 'string', max: 150, default: () => process.env.GROK_CHAT_MODEL || 'grok-4.7' },
        { key: 'grokMaxTokens', label: 'מקסימום טוקנים לתשובת Grok (ריק: ברירת מחדל)', type: 'optionalNumber', min: 1, max: 32768, default: null },
        { key: 'systemPrompt', label: 'הנחיה נוספת לצ׳אטבוט', type: 'text', max: 4000, allowEmpty: true, default: '' },
        { key: 'factsLimit', label: 'מקסימום תווים לעובדות שנשלחות לצ׳אטבוט', type: 'number', min: 1, max: 100000, default: 6000 },
        { key: 'summarizeFacts', label: 'סכם את העובדות והמידע הכללי כשהם ארוכים (במקום למחוק עובדות ישנות)', type: 'boolean', default: false },
        { key: 'factsSummaryChars', label: 'אורך מקסימלי בתווים לסיכום העובדות', type: 'number', min: 100, max: 20000, default: 1500 }
    ] },
    { key: 'relevance', label: 'רלוונטיות ותגיות להקשר הצ׳אט', fields: [
        { key: 'enabled', label: 'סנן ודרג מידע לפי הבקשה הנוכחית', type: 'boolean', default: true },
        { key: 'minLevel', label: 'רמה מינימלית למידע (0–100)', type: 'number', min: 0, max: 100, default: 10 },
        { key: 'minScore', label: 'ציון רלוונטיות מינימלי (0–100)', type: 'number', min: 0, max: 100, default: 25 },
        { key: 'maxPerSource', label: 'מקסימום פריטים מכל מקור', type: 'number', min: 1, max: 20, default: 6 },
        { key: 'rules', label: 'כללי תגיות ורמות (הכלל האחרון קובע את הרמה)', type: 'relevanceRules', default: [] }
    ] },
    { key: 'webSearch', label: 'מידע עדכני מהאינטרנט', fields: [
        { key: 'enabled', label: 'אפשר לצ׳אט לחפש מידע עדכני (שאילתות נשלחות לספק החיפוש ועשויות להיות בתשלום)', type: 'boolean', default: false },
        { key: 'provider', label: 'ספק חיפוש', type: 'select', options: ['brave', 'tavily'], optionLabels: { brave: 'Brave Search (LLM Context)', tavily: 'Tavily Search' }, default: 'brave' },
        { key: 'concise', label: 'בקש תשובה קצרה וממוקדת כשבוצע חיפוש', type: 'boolean', default: false },
        { key: 'suppressCommentary', label: 'בקש להסיר הערות מיותרות על החיפוש ולעצב תשובה נקייה', type: 'boolean', default: false },
        { key: 'sources', label: 'הצגת מקורות בתשובות מחיפוש', type: 'select', options: ['links', 'names', 'none'], optionLabels: { links: 'שמות וקישורים', names: 'שמות ללא קישורים', none: 'ללא שמות וקישורים' }, default: 'links' }
    ] },
    { key: 'forum', label: 'ידע מהפורום (הודעות אחרונות לצ׳אטבוט)', fields: [
        { key: 'enabled', label: 'תן לצ׳אטבוט לראות הודעות מהפורום כדי שיוכל להגיב ולענות על שאלות לגביהן', type: 'boolean', default: false },
        { key: 'scope', label: 'טווח הידע מהפורום', type: 'select', options: ['latest', 'days', 'since', 'all'], optionLabels: { latest: 'ההודעות האחרונות', days: 'ימים אחרונים', since: 'מתאריך מסוים', all: 'כל הפורום' }, default: 'latest' },
        { key: 'latestCount', label: 'כמה הודעות אחרונות (בטווח "הודעות אחרונות")', type: 'number', min: 1, max: 1000, default: 30 },
        { key: 'days', label: 'כמה ימים אחורה (בטווח "ימים אחרונים")', type: 'number', min: 1, max: 3650, default: 7 },
        { key: 'sinceDate', label: 'מתאריך (בטווח "מתאריך מסוים"; הודעות ישנות ללא תאריך לא ייכללו)', type: 'date', allowEmpty: true, default: '' },
        { key: 'maxChars', label: 'אורך מקסימלי בתווים של ידע הפורום', type: 'number', min: 200, max: 200000, default: 4000 },
        { key: 'summarize', label: 'כשהפורום ארוך מהמקסימום - דחוס וסכם אותו בעזרת הצ׳אטבוט (אחרת נשארות ההודעות החדשות ביותר)', type: 'boolean', default: false }
    ] },
    { key: 'instructions', label: 'הוראות בלוח (דייויד מנסח מחדש)', fields: [
        { key: 'enabled', label: 'הפעל הוראות ופקודות הוראה בלוח', type: 'boolean', default: false },
        { key: 'helpTitle', label: 'כותרת חלון העזרה (?)', type: 'string', max: 60, default: 'הוראות שימוש' },
        { key: 'rewritePrompt', label: 'הנחיה לניסוח מחדש (נשלחת לצ׳אטבוט יחד עם ההודעה בלבד, ללא עובדות)', type: 'text', max: 1000, default: 'Rewrite the following message so it sounds a little lighter and uses common, everyday wording, as if you (David, the friendly bot of the place) are saying it. Keep the meaning and the original language. Reply with the rewritten message only.' },
        { key: 'items', label: 'הוראות: פקודה והודעה (אם "שליחה לדייויד" מסומן הוא ינסח אותה, אחרת הטקסט מוצג ליד הפקודה בתפריט העזרה)', type: 'pairs', max: 30, default: [] }
    ] },
    { key: 'painter', label: 'רובוט התמונות', fields: [
        { key: 'enabled', label: 'הפעל רובוט תמונות', type: 'boolean', default: true },
        { key: 'followUpEnabled', label: 'אפשר בקשות תמונה נוספות ללא פקודת ציור', type: 'boolean', default: false },
        { key: 'followUpScope', label: 'מי יכול להמשיך בקשת תמונה', type: 'select', options: ['session', 'all'], optionLabels: { session: 'אותו חיבור לדפדפן בלבד', all: 'כל המשתמשים' }, default: 'all' },
        { key: 'followUpPosts', label: 'תמונת הרובוט חייבת להיות בין מספר ההודעות האחרונות', type: 'number', min: 1, max: 20, default: 5 },
        { key: 'followUpMinutes', label: 'משך הזמן המרבי להמשך בקשת תמונה בדקות', type: 'number', min: 1, max: 120, default: 10 },
        { key: 'followUpPrompt', label: 'הנחיה לבקשות תמונה נוספות', type: 'text', max: 2000, default: 'Generate a new image using the previous description and all additional requests below. Apply the latest request to the previous scene, preserving details that the user has not asked to change.' },
        ...busyNoticeFields,
        { key: 'provider', label: 'ספק תמונות (Google עשוי להיות בתשלום)', type: 'select', options: ['google', 'huggingface'], default: 'google' },
        { key: 'googleModel', label: 'מודל תמונות Google / Nano Banana', type: 'string', max: 150, default: () => process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-lite-image' },
        { key: 'googleAspectRatio', label: 'יחס תמונה Google', type: 'select', options: ['default', '1:1', '3:2', '2:3', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'], default: 'default' },
        { key: 'model', label: 'מודל Hugging Face', type: 'string', max: 150, default: () => process.env.HUGGINGFACE_IMAGE_MODEL || 'stabilityai/stable-diffusion-xl-base-1.0' },
        { key: 'stylePreset', label: 'סגנון ציור מוכן (מתווסף לפני התוספת החופשית)', type: 'select', options: ['none', 'ghibli', 'watercolor', 'comic', 'oil-painting', 'pixel-art', 'photorealistic', 'cartoon', 'sketch'], default: 'none' },
        { key: 'paintingStyle', label: 'תוספת לסגנון ציור', type: 'string', max: 500, allowEmpty: true, default: 'ghibli style' },
        { key: 'useFacts', label: 'שלב את העובדות השמורות של הצ׳אטבוט בתיאור התמונה', type: 'boolean', default: false },
        { key: 'factsPriority', label: 'עדיפות הידע הרקע (0 = התעלם, 10 = חובה לשלב)', type: 'number', min: 0, max: 10, default: 3 },
        { key: 'summarizeFacts', label: 'סכם את העובדות בעזרת הצ׳אטבוט לפני שילובן (חוסך תווים; במקרה כשל נעשה קיצור רגיל)', type: 'boolean', default: false },
        { key: 'factsLimit', label: 'מקסימום תווים מהעובדות בתיאור התמונה', type: 'number', min: 1, max: 5000, default: 1000 },
        { key: 'translateEnabled', label: 'תרגם תיאורי תמונה לאנגלית באמצעות OpenAI', type: 'boolean', default: false },
        { key: 'translationPrompt', label: 'הנחיה לתרגום (משתמשת במודל OpenAI של הצ׳אטבוט)', type: 'text', max: 2000, default: 'Translate the user text into English. Return only the translation.' },
        { key: 'steps', label: 'צעדי יצירה Hugging Face (ריק: ברירת מחדל)', type: 'optionalNumber', min: 1, max: 100, default: null },
        { key: 'guidanceScale', label: 'עוצמת הנחיה Hugging Face (ריק: ברירת מחדל)', type: 'optionalDecimal', min: 0, max: 30, default: null },
        { key: 'width', label: 'רוחב Hugging Face בפיקסלים (ריק: ברירת מחדל)', type: 'optionalNumber', min: 64, max: 2048, default: null },
        { key: 'height', label: 'גובה Hugging Face בפיקסלים (ריק: ברירת מחדל)', type: 'optionalNumber', min: 64, max: 2048, default: null }
    ] },
    { key: 'alerts', label: 'התראות על קרדיט רובוטים', fields: [
        { key: 'enabled', label: 'זהה מצב שבו נגמר הקרדיט של ספק והפעל התראה', type: 'boolean', default: true },
        { key: 'management', label: 'הצג התראה בדף הניהול', type: 'boolean', default: true },
        { key: 'terminals', label: 'הצג גם בפס הרץ של מסופי החנות', type: 'boolean', default: false },
        { key: 'users', label: 'שלח גם הודעה קופצת למשתמשים מחוברים', type: 'select', options: ['none', 'admins', 'listed', 'all'], optionLabels: { none: 'לא לשלוח', admins: 'מנהלים בלבד', listed: 'משתמשים מסוימים', all: 'כולם' }, default: 'none' },
        { key: 'userNames', label: 'שמות המשתמשים, מופרדים בפסיקים (ל"משתמשים מסוימים")', type: 'string', max: 500, allowEmpty: true, default: '' },
        { key: 'message', label: 'נוסח ההודעה למסופים ולמשתמשים', type: 'string', max: 300, default: 'הרובוט במנוחה: נגמר הקרדיט. אנא עדכנו את המנהל.' },
        { key: 'repeatMinutes', label: 'חזור על ההתראה אם התקלה נמשכת, אחרי כמה דקות', type: 'number', min: 1, max: 10080, default: 60 }
    ] },
    ...Object.entries(translations).map(([lang, ui]) => ({
        key: `commands_${lang}`, label: lang === 'he' ? 'פקודות בעברית' : 'פקודות באנגלית',
        fields: [
            { key: 'chatbotName1Variations', label: 'שמות הצ׳אטבוט (אחד בכל שורה)', type: 'lines', max: 50, default: ui.chatbotName1Variations },
            ...[
                ['chatbotError', 'הודעת שגיאת צ׳אטבוט למשתמשים'], ['photobotError', 'הודעת שגיאת תמונה למשתמשים'],
                ['chatbotNoCredit', 'תשובת הצ׳אטבוט כשנגמר הקרדיט'], ['photobotNoCredit', 'תשובת רובוט התמונות כשנגמר הקרדיט'],
                ['chatbotBusy', 'הודעת צ׳אטבוט כשהוא עסוק'], ['photobotBusy', 'הודעת רובוט התמונות כשהוא עסוק'],
                ['chatbotRememberCode', 'פקודת זכירה'], ['chatbotForgetCode', 'פקודת שכחה'],
                ['chatbotForgetEverythingCode', 'פקודת שכחת הכל'],
                ['photobotCodeActivate', 'פקודת תמונה'], ['photobotCodeActivatePainting', 'פקודת ציור'],
                ['photobotCodeActivateItemImage', 'פקודת תמונת מוצר'], ['photobotCodeActivateItemImagePainting', 'סימון ציור למוצר']
            ].map(([key, label]) => ({ key, label, type: 'string', max: 200, default: ui[key] }))
        ]
    }))
];

const secrets = {
    google: { label: 'מפתח Google Gemini API', env: 'GEMINI_API_KEY' },
    openai: { label: 'מפתח OpenAI', env: 'OPENAI_API_KEY' },
    anthropic: { label: 'מפתח Anthropic', env: 'CLAUDE_API_KEY' },
    grok: { label: 'מפתח xAI API (Grok)', env: 'XAI_API_KEY' },
    brave: { label: 'מפתח Brave Search API (LLM Context)', env: 'BRAVE_SEARCH_API_KEY' },
    tavily: { label: 'מפתח Tavily Search API', env: 'TAVILY_API_KEY' },
    huggingface: { label: 'אסימון Hugging Face (צ׳אט ותמונות)', env: 'HUGGINGFACE_API_KEY', fallbackEnv: 'HUGGINGFACE_CIRCULUS' }
};

function defaults() {
    return Object.fromEntries(sections.map(section => [section.key, Object.fromEntries(
        section.fields.map(field => [field.key, typeof field.default === 'function' ? field.default() : field.default])
    )]));
}

function readStored() {
    let raw;
    try {
        raw = fs.readFileSync(configFile, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return { settings: {}, secrets: {} };
        throw error;
    }
    let data;
    try {
        data = JSON.parse(raw);
    } catch (error) {
        throw new Error('Invalid bot configuration file', { cause: error });
    }
    if (!data || typeof data !== 'object' || !data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings) ||
        !data.secrets || typeof data.secrets !== 'object' || Array.isArray(data.secrets)) {
        throw new Error('Invalid bot configuration file');
    }
    return data;
}

function getSettings() {
    const stored = readStored().settings;
    const result = defaults();
    if (stored.painter && !Object.hasOwn(stored.painter, 'provider')) result.painter.provider = 'huggingface';
    if (!Object.hasOwn(stored.webSearch || {}, 'enabled') && Object.hasOwn(stored.chatbot || {}, 'webSearchEnabled')) {
        result.webSearch.enabled = stored.chatbot.webSearchEnabled;
    }
    for (const section of sections) {
        const values = stored[section.key] || {};
        for (const field of section.fields) {
            if (Object.hasOwn(values, field.key)) result[section.key][field.key] = values[field.key];
        }
    }
    validateSettings(result);
    return result;
}

function environmentSecrets(item) {
    return [process.env[item.env], item.fallbackEnv ? process.env[item.fallbackEnv] : undefined].filter(Boolean);
}

function environmentSecret(item) {
    return environmentSecrets(item)[0];
}

function getSecret(key) {
    if (!Object.hasOwn(secrets, key)) throw new Error('Unknown bot credential');
    return readStored().secrets[key] || environmentSecret(secrets[key]);
}

function redactSecrets(text) {
    const stored = readStored().secrets;
    let result = String(text);
    const values = new Set();
    for (const [key, item] of Object.entries(secrets)) {
        for (const value of [stored[key], ...environmentSecrets(item)]) if (value) values.add(value);
    }
    for (const value of [...values].sort((a, b) => b.length - a.length)) result = result.split(value).join('[REDACTED]');
    return result
        .replace(/Bearer\s+[^\s"',}]+/gi, 'Bearer [REDACTED]')
        .replace(/\b(?:sk-[a-zA-Z0-9_-]+|hf_[a-zA-Z0-9]+|AIza[0-9A-Za-z_-]{35})\b/g, '[REDACTED]');
}

function getPublicConfig() {
    const stored = readStored();
    return {
        sections: sections.map(section => ({
            ...section, fields: section.fields.map(({ default: unused, ...field }) => field)
        })),
        settings: getSettings(),
        credentials: Object.fromEntries(Object.entries(secrets).map(([key, item]) => [
            key, { label: item.label, source: stored.secrets[key] ? 'saved' : environmentSecret(item) ? 'environment' : 'missing' }
        ]))
    };
}

function validateSettings(settings) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('Invalid settings');
    if (Object.keys(settings).length !== sections.length) throw new Error('Invalid settings sections');
    for (const section of sections) {
        const values = settings[section.key];
        if (!values || typeof values !== 'object' || Array.isArray(values) || Object.keys(values).length !== section.fields.length) {
            throw new Error(`Invalid section: ${section.key}`);
        }
        for (const field of section.fields) {
            const value = values[field.key];
            let valid = false;
            if (field.type === 'boolean') valid = typeof value === 'boolean';
            else if (field.type === 'relevanceRules') valid = contextRelevance.validRules(value);
            else if (field.type === 'number' || field.type === 'optionalNumber') valid = (field.type === 'optionalNumber' && value === null) || (Number.isSafeInteger(value) && value >= field.min && value <= field.max);
            else if (field.type === 'optionalDecimal') valid = value === null || (typeof value === 'number' && Number.isFinite(value) && value >= field.min && value <= field.max);
            else if (field.type === 'date') valid = typeof value === 'string' && (value === '' || (/^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)));
            else if (field.type === 'select') valid = field.options.includes(value);
            else if (field.type === 'pairs') valid = Array.isArray(value) && value.length <= field.max && value.every(item => item && typeof item === 'object' && Object.keys(item).length === (item.send === undefined ? 2 : 3) && (item.send === undefined || typeof item.send === 'boolean')
                && typeof item.command === 'string' && item.command.trim().length > 0 && item.command.length <= 100
                && typeof item.message === 'string' && item.message.trim().length > 0 && item.message.length <= 2000)
                && new Set(value.map(item => item.command.trim().toLowerCase())).size === value.length;
            else if (field.type === 'lines') valid = Array.isArray(value) && value.length > 0 && value.length <= field.max && value.every(line => typeof line === 'string' && line.trim().length > 0 && line.length <= 200);
            else valid = typeof value === 'string' && (field.allowEmpty || value.trim().length > 0) && value.length <= field.max;
            if (!valid) throw new Error(`Invalid setting: ${section.key}.${field.key}`);
        }
    }
}

function writeStored(stored) {
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    const dirStat = fs.lstatSync(configDir);
    if (!dirStat.isDirectory() || (dirStat.mode & 0o077) !== 0) throw new Error('Bot configuration directory must be private');
    const temp = path.join(configDir, `.bots-${randomUUID()}.tmp`);
    try {
        fs.writeFileSync(temp, JSON.stringify(stored, null, 2), { mode: 0o600, flag: 'wx' });
        fs.renameSync(temp, configFile);
    } finally {
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
}

// Facts the admin switched off stay in the database; only their ids are kept here.
function getDisabledFactIds() {
    const ids = readStored().disabledFacts;
    return new Set(Array.isArray(ids) ? ids.filter(Number.isSafeInteger) : []);
}

function setFactEnabled(id, enabled) {
    if (!Number.isSafeInteger(id) || typeof enabled !== 'boolean') throw new Error('Invalid fact state');
    const stored = readStored();
    const disabled = getDisabledFactIds();
    if (enabled) disabled.delete(id); else disabled.add(id);
    stored.disabledFacts = [...disabled].sort((a, b) => a - b);
    writeStored(stored);
}

function removeDisabledFactIds(ids) {
    const removed = new Set(ids);
    const stored = readStored();
    const current = Array.isArray(stored.disabledFacts) ? stored.disabledFacts : [];
    const remaining = current.filter(id => !removed.has(id));
    if (remaining.length !== current.length) {
        stored.disabledFacts = remaining;
        writeStored(stored);
    }
}

function getAlerts() {
    const alerts = readStored().alerts;
    return Array.isArray(alerts) ? alerts : [];
}

function setAlerts(alerts) {
    const stored = readStored();
    stored.alerts = alerts;
    writeStored(stored);
}

function save(settings, updates, clear) {
    validateSettings(settings);
    if (!updates || typeof updates !== 'object' || Array.isArray(updates) || !Array.isArray(clear)) throw new Error('Invalid credentials');
    const stored = readStored();
    for (const [key, value] of Object.entries(updates)) {
        if (!Object.hasOwn(secrets, key) || typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\r\n]/.test(value)) throw new Error('Invalid credential');
        stored.secrets[key] = value.trim();
    }
    for (const key of clear) {
        if (!Object.hasOwn(secrets, key) || Object.hasOwn(updates, key)) throw new Error('Invalid credential');
        delete stored.secrets[key];
    }
    stored.settings = settings;
    writeStored(stored);
    return getPublicConfig();
}

function getBoardSettings(ui, lang) {
    const settings = getSettings();
    return {
        ui: { ...ui, ...settings[`commands_${lang}`] }, lang,
        chatbotEnabled: settings.chatbot.enabled, painterEnabled: settings.painter.enabled,
        chatbotFollowUp: { enabled: settings.chatbot.followUpEnabled, scope: settings.chatbot.followUpScope,
            posts: settings.chatbot.followUpPosts, minutes: settings.chatbot.followUpMinutes },
        painterFollowUp: { enabled: settings.painter.followUpEnabled, scope: settings.painter.followUpScope,
            posts: settings.painter.followUpPosts, minutes: settings.painter.followUpMinutes, prompt: settings.painter.followUpPrompt },
        chatbotBusy: { mode: settings.chatbot.busyNoticeMode, delaySeconds: settings.chatbot.busyNoticeDelaySeconds },
        painterBusy: { mode: settings.painter.busyNoticeMode, delaySeconds: settings.painter.busyNoticeDelaySeconds },
        instructions: settings.instructions
    };
}

module.exports = { getAlerts, setAlerts, getDisabledFactIds, setFactEnabled, removeDisabledFactIds, getSettings, getSecret, getPublicConfig, getBoardSettings, redactSecrets, save };
