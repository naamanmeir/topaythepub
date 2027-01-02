const assert = require('node:assert/strict');
const test = require('node:test');
const about = require('../module/html/main/about');

for (const lang of ['he', 'en']) {
    test(`about window has all its texts and ways to close (${lang})`, () => {
        const ui = require(`../ui/${lang}.json`).ui[0];
        const html = about.buildHtml(ui);
        assert.ok(!html.includes('undefined'));
        for (let line = 1; line <= 7; line++) assert.ok(html.includes(ui[`aboutLine${line}`]));
        assert.equal(html.match(/data-about="close"/g).length, 2);
        assert.ok(html.includes(`href="${ui.aboutLink1}"`));
    });
}
