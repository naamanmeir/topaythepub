const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('instruction rows can move up and down while preserving their order', () => {
    const rows = {
        children: [],
        insertBefore(node, reference) {
            this.children.splice(this.children.indexOf(node), 1);
            this.children.splice(this.children.indexOf(reference), 0, node);
        }
    };
    const items = ['first', 'second', 'third'].map(value => {
        const row = { value };
        Object.defineProperties(row, {
            previousElementSibling: { get: () => rows.children[rows.children.indexOf(row) - 1] || null },
            nextElementSibling: { get: () => rows.children[rows.children.indexOf(row) + 1] || null }
        });

        rows.children.push(row);
        return row;
    });
    const context = { document: { addEventListener() {} } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/bot-config.js'), 'utf8'), context);

    assert.equal(context.movePairRow(rows, items[0], 'up'), false);
    assert.equal(context.movePairRow(rows, items[1], 'down'), true);
    assert.deepEqual(rows.children.map(row => row.value), ['first', 'third', 'second']);
    assert.equal(context.movePairRow(rows, items[2], 'up'), true);
    assert.deepEqual(rows.children.map(row => row.value), ['third', 'first', 'second']);
    assert.equal(context.movePairRow(rows, items[1], 'down'), false);
});

test('relevance rule editor preserves saved tags and levels and supports adding and removing rows', () => {
    const walk = root => [root, ...root.children.flatMap(walk)];
    function element(tag) {
        return {
            tagName: tag.toUpperCase(), children: [], dataset: {}, listeners: {},
            append(...items) {
                for (const item of items) { item.parent = this; this.children.push(item); }
            },
            addEventListener(type, handler) { this.listeners[type] = handler; },
            querySelectorAll(selector) {
                return walk(this).filter(item => selector === '.botRelevanceRule' && item.className?.split(' ').includes('botRelevanceRule'));
            },
            querySelector(selector) {
                const key = selector.match(/data-rule="([^"]+)"/)?.[1];
                return walk(this).find(item => item.dataset.rule === key);
            },
            remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
        };
    }
    let dirtyEvents = 0;
    const context = { Event: class {}, document: {
        createElement: element, addEventListener() {},
        getElementById: () => ({ dispatchEvent() { dirtyEvents++; } })
    } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/bot-config.js'), 'utf8'), context);
    context.fixture = { settings: { relevance: { rules: [
        { source: 'facts', match: '#12', tags: ['hours', 'opening'], level: 80 }
    ] } } };
    vm.runInNewContext('botConfigData = fixture; editor = buildRelevanceRulesField({ key: "relevance" }, { key: "rules", type: "relevanceRules", label: "Rules" })', context);
    assert.deepEqual(JSON.parse(JSON.stringify(context.readRelevanceRules(context.editor))), context.fixture.settings.relevance.rules);
    context.editor.children.at(-1).listeners.click();
    const rows = context.editor.querySelectorAll('.botRelevanceRule');
    rows[1].querySelector('[data-rule="match"]').value = 'opening hours';
    rows[1].querySelector('[data-rule="tags"]').value = 'schedule, hours';
    rows[1].querySelector('[data-rule="level"]').value = '0';
    rows[0].children.at(-1).listeners.click();
    assert.deepEqual(JSON.parse(JSON.stringify(context.readRelevanceRules(context.editor))), [
        { source: 'all', match: 'opening hours', tags: ['schedule', 'hours'], level: 0 }
    ]);
    assert.equal(dirtyEvents, 2);
});

test('chatbot settings are grouped without dropping fields or their values', () => {
    function element(tag) {
        return {
            tagName: tag.toUpperCase(), children: [], dataset: {}, listeners: {},
            append(...items) { this.children.push(...items); },
            replaceChildren() { this.children = []; },
            querySelectorAll() { return []; },
            querySelector() { return null; },
            after() {},
            addEventListener(type, handler) { this.listeners[type] = handler; }
        };
    }
    function descendants(root) {
        const result = [];
        const visit = node => {
            if (!node || typeof node !== 'object') return;
            result.push(node);
            for (const child of node.children || []) visit(child);
        };
        visit(root);
        return result;
    }
    const elements = Object.fromEntries(
        ['botConfigSections', 'botCredentials', 'botFactsSection', 'botConfigForm']
            .map(id => [id, element('div')])
    );
    const context = {
        document: {
            createElement: element,
            getElementById: id => elements[id],
            addEventListener() {}
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/bot-config.js'), 'utf8'), context);
    context.fixture = {
        sections: [{ key: 'chatbot', label: 'Chatbot', fields: [
            { key: 'enabled', label: 'Enabled', type: 'boolean' },
            { key: 'provider', label: 'Provider', type: 'select', options: ['google', 'openai', 'anthropic', 'huggingface', 'grok'] },
            { key: 'followUpMinutes', label: 'Minutes', type: 'number', min: 1, max: 120 },
            { key: 'googleModel', label: 'Google model', type: 'string' },
            { key: 'googleMaxTokens', label: 'Google max tokens', type: 'optionalNumber', min: 1, max: 32768 },
            { key: 'openaiModel', label: 'OpenAI model', type: 'string' },
            { key: 'openaiMaxTokens', label: 'OpenAI max tokens', type: 'optionalNumber', min: 1, max: 32768 },
            { key: 'anthropicModel', label: 'Anthropic model', type: 'string' },
            { key: 'maxTokens', label: 'Anthropic max tokens', type: 'number', min: 1, max: 8192 },
            { key: 'huggingfaceModel', label: 'Hugging Face model', type: 'string' },
            { key: 'huggingfaceMaxTokens', label: 'Hugging Face max tokens', type: 'optionalNumber', min: 1, max: 32768 },
            { key: 'grokModel', label: 'Grok model', type: 'string' },
            { key: 'grokMaxTokens', label: 'Grok max tokens', type: 'optionalNumber', min: 1, max: 32768 },
            { key: 'systemPrompt', label: 'System prompt', type: 'text', max: 4000, allowEmpty: true },
            { key: 'factsLimit', label: 'Facts', type: 'number', min: 1, max: 100 },
            { key: 'futureSetting', label: 'Future', type: 'string' }
        ] }],
        settings: { chatbot: {
            enabled: true, provider: 'google', followUpMinutes: 10,
            googleModel: 'google-model', googleMaxTokens: null,
            openaiModel: 'openai-model', openaiMaxTokens: 500,
            anthropicModel: 'anthropic-model', maxTokens: 800,
            huggingfaceModel: 'hf-model', huggingfaceMaxTokens: null,
            grokModel: 'grok-model', grokMaxTokens: 2000,
            systemPrompt: '', factsLimit: 50, futureSetting: 'kept'
        } },
        credentials: {}
    };
    vm.runInNewContext('botConfigData = fixture; renderBotConfig()', context);
    const groups = elements.botConfigSections.children[0].children[1].children;
    assert.deepEqual(groups.map(group => group.children[0].textContent), [
        'הפעלה וספק', 'מודלים והנחיות', 'המשך שיחה ללא קריאה בשם', 'עובדות וזיכרון'
    ]);
    const fields = groups.map(group => descendants(group.children[1]).filter(item => item.dataset.field));
    assert.deepEqual(fields.map(group => group.map(input => input.dataset.field)), [
        ['enabled', 'provider', 'futureSetting'],
        ['googleModel', 'googleMaxTokens', 'openaiModel', 'openaiMaxTokens', 'anthropicModel', 'maxTokens', 'huggingfaceModel', 'huggingfaceMaxTokens', 'grokModel', 'grokMaxTokens', 'systemPrompt'],
        ['followUpMinutes'], ['factsLimit']
    ]);
    assert.equal(fields[0][0].checked, true);
    assert.equal(fields[0][1].value, 'google');
    assert.equal(fields[0][2].value, 'kept');
    assert.deepEqual(fields[1].map(input => input.value), [
        'google-model', '', 'openai-model', 500, 'anthropic-model', 800,
        'hf-model', '', 'grok-model', 2000, ''
    ]);
    assert.equal(fields[2][0].value, 10);
    assert.equal(fields[3][0].value, 50);
    const panels = descendants(groups[1]).filter(item => item.dataset.providerPanel);
    assert.deepEqual(panels.filter(panel => !panel.hidden).map(panel => panel.dataset.providerPanel), ['google']);
    fields[0][1].value = 'grok';
    fields[0][1].listeners.change();
    assert.deepEqual(panels.filter(panel => !panel.hidden).map(panel => panel.dataset.providerPanel), ['grok']);
});

test('robot panel sections are sorted into the shared menu', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    assert.doesNotMatch(template, /id="chatbot" data-no-subnav/);
});

test('fact editor can reorder all rows and edit the first fact', async () => {
    function element(tag) {
        return {
            tagName: tag.toUpperCase(), children: [], dataset: {}, listeners: {},
            append(...items) { this.children.push(...items); },
            replaceChildren(...items) { this.children = items; },
            addEventListener(type, handler) { this.listeners[type] = handler; },
            setAttribute(name, value) { this[name] = value; },
            focus() {},
            click() { return this.listeners.click?.({ currentTarget: this }); }
        };
    }
    const elements = {
        botFactsList: element('div'),
        botFactCleanup: element('button'),
        botFactsLog: element('p')
    };
    let facts = [
        { id: 1, fact: 'Base fact', level: 50, enabled: true },
        { id: 2, fact: '', level: 50, enabled: true }
    ];
    const requests = [];
    const context = {
        document: {
            createElement: element,
            getElementById: id => elements[id],
            addEventListener() {}
        },
        fetch: async (url, options) => {
            const body = JSON.parse(options.body);
            requests.push({ url, method: options.method, body });
            if (url.endsWith('/order')) facts = body.ids.map(id => facts.find(item => item.id === id));
            else if (url.endsWith('/1')) Object.assign(facts.find(item => item.id === 1), body);
            return { ok: true, json: async () => ({ facts: facts.map(item => ({ ...item })) }) };
        },
        window: { uiConfirm: () => true }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/bot-config.js'), 'utf8'), context);

    context.renderBotFacts(facts);
    assert.equal(elements.botFactsList.children[1].className.includes('is-empty'), true);
    await elements.botFactsList.children[0].children[5].children.find(button => button.textContent === '↓').click();
    assert.deepEqual(Array.from(facts, item => item.id), [2, 1]);
    assert.deepEqual(requests[0], { url: '/manage/bot-facts/order', method: 'PUT', body: { ids: [2, 1] } });

    const baseRow = elements.botFactsList.children.find(row => row.dataset.factId === 1);
    baseRow.children[5].children.find(button => button.textContent === 'עריכה').click();
    baseRow.children[2].value = 'Updated base fact';
    baseRow.children[4].value = '100';
    await baseRow.children[5].children.find(button => button.textContent === 'שמירה').click();
    assert.equal(facts.find(item => item.id === 1).fact, 'Updated base fact');
    assert.equal(facts.find(item => item.id === 1).level, 100);
    assert.deepEqual(requests[1], { url: '/manage/bot-facts/1', method: 'PUT', body: { fact: 'Updated base fact', level: 100 } });
});

test('invalid configuration fields open their section for correction', () => {
    const handlers = {};
    const form = {
        addEventListener(type, handler) { handlers[type] = handler; }
    };
    const context = {
        document: {
            addEventListener(type, handler) { if (type === 'DOMContentLoaded') handler(); },
            getElementById(id) { return id === 'botConfigForm' ? form : { addEventListener() {} }; }
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/bot-config.js'), 'utf8'), context);
    const section = { open: false };
    handlers.invalid({ target: { closest: () => section } });
    assert.equal(section.open, true);
});
