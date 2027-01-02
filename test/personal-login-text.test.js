const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { defaults } = require('../module/tools/personalSettings');

test('registration page has no public name-selection form', () => {
    const html = fs.readFileSync(require.resolve('../public/personal/index.html'), 'utf8');
    const registration = html.split('<section id="registration"')[1].split('</section>')[0];
    assert.match(html, /id="divHeader" hidden/);
    assert.doesNotMatch(registration, /id="search"/);
    assert.match(registration, /id="acceptInvite"/);
    assert.doesNotMatch(registration, /data-text="(?:searchLabel|searchHint|warning)"|data-placeholder=/);
});

test('registration intro displays only the configured language as text', () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const ids = ['registrationHeading', 'registrationTitle', 'registrationText', 'registrationIntro',
        'announcement'];
    const elements = Object.fromEntries(ids.map(id => [id, { textContent: '', hidden: false }]));
    const context = {
        window: {},
        personalConfig: { ...defaults, appearance: {}, scroll: {} },
        language: 'he', appearanceSignature: '',
        document: { body: { classList: { toggle() {} }, style: { setProperty() {}, removeProperty() {} } } },
        applyTheme() {}, applyBackgroundMode() {}, applyUiConfig() {}, applyThemeSettings() {},
        $: id => elements[id]
    };
    vm.runInNewContext(script.slice(script.indexOf('function applyPersonalConfig()'), script.indexOf('async function loadPersonalMessages(')), context);
    context.applyPersonalConfig();
    assert.equal(elements.registrationIntro.hidden, true);
    assert.equal(elements.registrationHeading.hidden, true);
    assert.equal(elements.registrationTitle.hidden, true);
    assert.equal(elements.registrationText.hidden, true);
    context.personalConfig.welcomeHeadingHe = 'שלום';
    context.personalConfig.welcomeTitleHe = '<img src=x>';
    context.personalConfig.welcomeEn = 'English introduction';
    context.applyPersonalConfig();
    assert.equal(elements.registrationIntro.hidden, false);
    assert.equal(elements.registrationHeading.textContent, 'שלום');
    assert.equal(elements.registrationTitle.textContent, '<img src=x>');
    assert.equal(elements.registrationText.hidden, true);
    context.language = 'en';
    context.applyPersonalConfig();
    assert.equal(elements.registrationHeading.hidden, true);
    assert.equal(elements.registrationTitle.hidden, true);
    assert.equal(elements.registrationText.textContent, 'English introduction');
    context.personalConfig.welcomeEn = '  ';
    context.applyPersonalConfig();
    assert.equal(elements.registrationIntro.hidden, true);
});

test('invitation view requires a valid link and resets the confirmation control', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const ids = ['registration', 'invitePanel', 'acceptInvite', 'inviteName'];
    const elements = Object.fromEntries(ids.map(id => [id, { hidden: false, disabled: true, textContent: '' }]));
    let response = { name: 'Alice' };
    let notice;
    const context = {
        client: null, inviteToken: null, hidePersonalShop() {},
        $: id => elements[id], t: key => key, showNotice: value => { notice = value; },
        api: async () => {
            if (response instanceof Error) throw response;
            return response;
        },
        console: { error() {} }
    };
    vm.runInNewContext(script.slice(script.indexOf('async function showRegistration()'), script.indexOf("$('acceptInvite').onclick")), context);
    await context.showRegistration();
    assert.equal(elements.registration.hidden, true);
    assert.equal(notice, 'inviteRequired');
    context.inviteToken = 'token';
    await context.showRegistration();
    assert.equal(elements.registration.hidden, false);
    assert.equal(elements.acceptInvite.disabled, false);
    assert.equal(elements.inviteName.textContent, 'inviteFor Alice');
    assert.equal(notice, '');
    response = Object.assign(new Error('invalid_invite'), { status: 404 });
    await context.showRegistration();
    assert.equal(elements.registration.hidden, true);
    assert.equal(elements.invitePanel.hidden, true);
    assert.equal(notice, 'inviteInvalid');
});

test('changing language during a settings refresh discards stale shell labels and reloads them', async () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const requests = [];
    const applied = [];
    let resolveFirst;
    const context = {
        refreshingPersonal: false, language: 'he', document: { hidden: false }, client: null,
        personalConfig: { enabled: true },
        api: url => {
            requests.push(url);
            return requests.length === 1 ? new Promise(resolve => { resolveFirst = resolve; })
                : Promise.resolve({ enabled: true, label: 'English' });
        },
        applyPersonalConfig: () => applied.push(context.personalConfig.label),
        console
    };
    vm.runInNewContext(script.slice(script.indexOf('async function refreshPersonalStatus()'),
        script.indexOf('setInterval(() => { if (!document.hidden) refreshPersonalStatus(); }')), context);
    const first = context.refreshPersonalStatus();
    context.language = 'en';
    resolveFirst({ enabled: true, label: 'Hebrew' });
    await first;
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, ['config?lang=he', 'config?lang=en']);
    assert.deepEqual(applied, ['English']);
});
