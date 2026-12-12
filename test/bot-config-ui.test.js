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

test('chatbot settings are grouped without dropping fields or their values', () => {
    function element(tag) {
        return {
            tagName: tag.toUpperCase(), children: [], dataset: {},
            append(...items) { this.children.push(...items); },
            replaceChildren() { this.children = []; },
            querySelectorAll() { return []; },
            querySelector() { return null; },
            after() {}
        };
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
            { key: 'followUpMinutes', label: 'Minutes', type: 'number', min: 1, max: 120 },
            { key: 'googleModel', label: 'Model', type: 'string' },
            { key: 'factsLimit', label: 'Facts', type: 'number', min: 1, max: 100 },
            { key: 'futureSetting', label: 'Future', type: 'string' }
        ] }],
        settings: { chatbot: { enabled: true, followUpMinutes: 10, googleModel: 'model', factsLimit: 50, futureSetting: 'kept' } },
        credentials: {}
    };
    vm.runInNewContext('botConfigData = fixture; renderBotConfig()', context);
    const groups = elements.botConfigSections.children[0].children[1].children;
    assert.deepEqual(groups.map(group => group.children[0].textContent), [
        'הפעלה וספק', 'מודלים והנחיות', 'המשך שיחה ללא קריאה בשם', 'עובדות וזיכרון'
    ]);
    const fields = groups.map(group => group.children[1].children.map(label => label.children[1]));
    assert.deepEqual(fields.map(group => group.map(input => input.dataset.field)), [
        ['enabled', 'futureSetting'], ['googleModel'], ['followUpMinutes'], ['factsLimit']
    ]);
    assert.equal(fields[0][0].checked, true);
    assert.equal(fields[0][1].value, 'kept');
    assert.equal(fields[1][0].value, 'model');
    assert.equal(fields[2][0].value, 10);
    assert.equal(fields[3][0].value, 50);
});

test('robot panel keeps its sections on one page instead of building a submenu', () => {
    const page = {
        hasAttribute: name => name === 'data-no-subnav',
        querySelector() { throw new Error('Sections should not be converted to tabs'); }
    };
    const context = {
        window: {},
        document: { querySelectorAll: () => [page] }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/manage-tabs.js'), 'utf8'), context);
    context.window.buildManageTabs(page);
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    assert.match(template, /id="chatbot" data-no-subnav/);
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
