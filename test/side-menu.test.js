const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('shared side menu toggles, closes safely and keeps dialogs usable across menu refreshes', () => {
    const timers = new Map();
    let nextTimer = 0;
    const doc = { handlers: {}, addEventListener(name, handler) { this.handlers[name] = handler; } };
    const button = { handlers: {}, attributes: {}, focused: false,
        addEventListener(name, handler) { this.handlers[name] = handler; },
        setAttribute(name, value) { this.attributes[name] = value; },
        contains: target => target === button,
        focus() { this.focused = true; } };
    const menu = { ownerDocument: doc, style: {}, handlers: {},
        addEventListener(name, handler) { this.handlers[name] = handler; },
        contains: target => target === menu };
    const window = {
        clearTimeout: id => timers.delete(id),
        setTimeout: (run, delay) => { timers.set(++nextTimer, { run, delay }); return nextTimer; }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/side-menu.js'), 'utf8'), { window });
    const controller = window.setupSideMenu(menu, button);
    button.handlers.click();
    assert.equal(menu.inert, false);
    assert.equal(menu.style.width, 'min(15rem, 82vw)');
    assert.equal(button.attributes['aria-expanded'], 'true');
    assert.equal(timers.size, 1);
    controller.open();
    assert.equal(timers.size, 1);
    doc.handlers.click({ target: { closest: () => ({}) } });
    assert.equal(menu.inert, false);
    doc.activeElement = menu;
    doc.handlers.keydown({ key: 'Escape' });
    assert.equal(menu.inert, true);
    assert.equal(button.focused, true);
    assert.equal(timers.size, 0);
    controller.open();
    menu.handlers.click({ target: { closest: selector => selector === '#closeSideMenu' } });
    assert.equal(menu.inert, true);
    controller.open();
    doc.handlers.click({ target: { closest: () => null } });
    assert.equal(menu.inert, true);
    controller.open();
    const timer = [...timers.values()][0];
    assert.equal(timer.delay, 10000);
    timer.run();
    assert.equal(menu.inert, true);
});
