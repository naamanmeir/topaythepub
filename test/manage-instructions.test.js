const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const express = require('express');

for (const name of ['../module/database/db', '../module/outsource/chatbot']) {
    const id = require.resolve(name);
    require.cache[id] = { id, filename: id, loaded: true, exports: {} };
}

const app = express();
app.use((req, res, next) => {
    const userClass = req.get('x-class');
    req.session = userClass ? { userid: 'manager', userclass: userClass } : {};
    next();
});
app.use('/manage', require('../module/session/sessionClass')(50), require('../routes/router_manage'));
let server;
let base;

test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('instructions panel embeds and links to the same guide', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    assert.match(template, /data-target="instructions"[^>]*>הוראות<\/button>/);
    const panel = template.split('id="instructions">')[1].split('</iframe>')[0];
    const guide = '/manage/instructions/personal-user-guide';
    assert.ok(panel.includes(`href="${guide}"`));
    assert.ok(panel.includes(`src="${guide}"`));
    assert.match(panel, /<iframe[^>]+title=/s);
});

test('management navigation has the requested right-to-left order and destinations', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const navigation = template.split('id="navbar"')[1].split('</nav>')[0];
    const items = [...navigation.matchAll(/<(button|a)\b([^>]*)>([^<]*)<\/\1>/g)]
        .filter(([, , attributes]) => /(?:data-target|href)=/.test(attributes))
        .map(([, , attributes, label]) => [
            label.trim().replace(/\s+/g, ' '),
            attributes.match(/(?:data-target|href)="([^"]+)"/)[1]
        ]);
    assert.deepEqual(items, [
        ['מוצרים', 'products'],
        ['משתמשים', 'clients'],
        ['אספקה', 'supply'],
        ['עיצוב חנות', 'shopTheme'],
        ['ערכות שמורות', 'uiPresets'],
        ['ספריית מדיה', 'media'],
        ['הודעות', 'messages'],
        ['אפליקציה אישית', 'personalSettings'],
        ['כניסה בקוד QR', 'qrLogin'],
        ['אינטראקציות', 'interactions'],
        ['אוטומטים', 'chatbot'],
        ['התקנים חיצוניים', 'hardware'],
        ['הנהלת חשבונות', 'accounting'],
        ['ניהול', 'manage'],
        ['הוראות', 'instructions'],
        ['מסך משתמש', '/app']
    ]);
    const groups = [...navigation.matchAll(/<div class="manageNavGroup[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/g)]
        .map(([, group]) => ({
            label: group.match(/class="manageNavCategory"[^>]*>([^<]+)/)[1],
            targets: [...group.matchAll(/data-target="([^"]+)"/g)].map(([, target]) => target)
        }));
    assert.deepEqual(groups.slice(0, 4), [
        { label: 'חנות', targets: ['products', 'clients', 'supply'] },
        { label: 'עיצוב', targets: ['shopTheme', 'uiPresets', 'media'] },
        { label: 'תקשורת', targets: ['messages', 'personalSettings', 'qrLogin', 'interactions', 'chatbot', 'hardware'] },
        { label: 'ניהול וכספים', targets: ['accounting', 'manage'] }
    ]);
});

test('ticker and forum messages have separate messages subtabs', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const messages = template.split('id="messages">')[1].split('<!-- clients -->')[0];
    const ticker = messages.split('id="tickerSection">')[1].split('id="forumMessagesSection"')[0];
    assert.match(ticker, /<summary>הודעות רצות<\/summary>/);
    assert.match(ticker, /id="tickerMessagesTable"/);
    assert.match(ticker, /id="tickerNewText"/);
    assert.doesNotMatch(ticker, /id="displayMessagesTable"/);
    assert.match(messages, /id="forumMessagesSection" open/);
    assert.match(messages, /id="displayMessagesTable"/);
    assert.match(ticker, /id="tickerDesignSection">[\s\S]*<summary>עיצוב ותצוגה<\/summary>/);
    assert.match(ticker, /id="scrollEnabled"/);
    assert.match(ticker, /onclick="saveScrollSelection\(\)"/);
    assert.equal((template.match(/id="tickerDesignSection"/g) || []).length, 1);
    assert.equal((template.match(/id="forumMessagesSection"/g) || []).length, 1);
    assert.ok(messages.indexOf('id="broadcastSection"') < messages.indexOf('id="tickerSection"'));
    assert.ok(messages.indexOf('id="tickerSection"') < messages.indexOf('id="forumMessagesSection"'));
    assert.doesNotMatch(template, /data-target="ticker"/);
    const theme = template.split('id="shopTheme">')[1].split('id="personalSettings">')[0];
    assert.doesNotMatch(theme, /id="tickerDesignSection"/);
});

test('obsolete shop text editor is absent from management navigation', () => {
    const template = fs.readFileSync(require.resolve('../views/manage.ejs'), 'utf8');
    const tabs = fs.readFileSync(require.resolve('../public/js/manage-tabs.js'), 'utf8');
    assert.doesNotMatch(template, /shopTextForm|shop-text-editor\.js|טקסט שדה השם והודעת סל ריק/);
    assert.doesNotMatch(tabs, /טקסט שדה השם והודעת סל ריק/);
});

test('navigation opens the instructions panel and deactivates the previous tab', () => {
    const script = fs.readFileSync(require.resolve('../public/js/script-manage.js'), 'utf8');
    const nav = script.slice(script.indexOf('function navtab('), script.indexOf('let auditBefore'));
    const pages = { products: { style: {} }, instructions: { style: {} } };
    const active = new Set(['products']);
    const buttons = ['products', 'instructions'].map(id => ({
        id,
        classList: { add: () => active.add(id), remove: () => active.delete(id) },
        setAttribute(name, value) { this[name] = value; }
    }));
    const context = {
        window: {},
        document: {
            getElementsByClassName: () => Object.values(pages),
            getElementById: id => pages[id],
            querySelectorAll: () => buttons
        },
        setManageStatusActive() {}
    };
    vm.runInNewContext(nav, context);
    context.navtab('instructions', buttons[1]);
    assert.equal(pages.products.style.display, 'none');
    assert.equal(pages.instructions.style.display, 'block');
    assert.deepEqual([...active], ['instructions']);
    assert.equal(buttons[1]['aria-pressed'], 'true');
});

test('the illustrated guide is available only through management access', async () => {
    for (const path of ['/manage/instructions/personal-user-guide', '/manage/instructions/personal-user-guide.html']) {
        const url = `${base}${path}`;
        for (const userClass of [null, '75']) {
            const headers = userClass ? { 'x-class': userClass } : {};
            const response = await fetch(url, { headers, redirect: 'manual' });
            assert.equal(response.status, 302);
        }
        const response = await fetch(url, { headers: { 'x-class': '50' } });
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type'), /text\/html/);
        const html = await response.text();
        assert.match(html, /הוספת משתמש ושליחת קישור לפאב האישי/);
        assert.equal((html.match(/src="data:image\/png;base64,/g) || []).length, 3);
        for (const id of ['text-messages', 'audio-messages', 'automatic-messages', 'forum-touch', 'forum', 'sounds', 'products', 'shop-design']) {
            assert.ok(html.includes(`href="#${id}"`));
            assert.ok(html.includes(`id="${id}"`));
        }
    }
});
