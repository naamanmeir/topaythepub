const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ejs = require('ejs');

function composer(coarse = false) {
    const listeners = {};
    let sends = 0;
    const input = {
        style: {},
        scrollHeight: 100,
        clientWidth: 200,
        isConnected: true,
        addEventListener: (type, listener) => { listeners[type] = listener; }
    };
    const context = {
        window: {
            getComputedStyle: () => ({ borderTopWidth: '1px', borderBottomWidth: '1px' }),
            matchMedia: () => ({ matches: coarse })
        },
        document: { getElementById: () => ({ click: () => sends++ }) }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/board-composer.js'), 'utf8'), context);
    context.setupBoardComposer(input);
    return { input, listeners, sends: () => sends, resize: () => context.resizeBoardComposer(input) };
}

test('composer resizes on input and when cleared', () => {
    const { input, listeners, resize } = composer();
    assert.equal(input.style.height, '102px');
    input.scrollHeight = 180;
    listeners.input();
    assert.equal(input.style.height, '182px');
    input.scrollHeight = 42;
    resize();
    assert.equal(input.style.height, '44px');
});

test('desktop Enter sends, but modified and composing Enter do not', () => {
    const { listeners, sends } = composer();
    let prevented = 0;
    const key = extra => listeners.keydown({
        key: 'Enter', preventDefault: () => prevented++, ...extra
    });
    key({});
    key({ shiftKey: true });
    key({ isComposing: true });
    key({ ctrlKey: true });
    assert.equal(sends(), 1);
    assert.equal(prevented, 1);
});

test('touch keyboard Enter remains available for a new line', () => {
    const { listeners, sends } = composer(true);
    let prevented = false;
    listeners.keydown({ key: 'Enter', preventDefault: () => { prevented = true; } });
    assert.equal(sends(), 0);
    assert.equal(prevented, false);
});

for (const remote of [false, true]) {
    test(`${remote ? 'remote' : 'local'} composer follows the visible mobile viewport and restores its layout`, () => {
        function element() {
            const listeners = {};
            const properties = {};
            const classes = new Set();
            return {
                listeners, properties, classes,
                style: {
                    setProperty: (name, value) => { properties[name] = value; },
                    removeProperty: name => { delete properties[name]; }
                },
                classList: {
                    add: name => classes.add(name),
                    remove: name => classes.delete(name),
                    contains: name => classes.has(name)
                },
                addEventListener: (type, handler) => { listeners[type] = handler; },
                removeEventListener: type => { delete listeners[type]; }
            };
        }
        const viewport = Object.assign(element(), { height: 800, offsetTop: 0, scale: 1 });
        const send = element();
        const board = Object.assign(element(), { querySelector: () => send });
        if (remote) board.classList.add('remoteMboardPage');
        const body = element();
        const input = Object.assign(element(), {
            scrollHeight: 40, clientWidth: 200, isConnected: true, closest: () => board
        });
        const window = Object.assign(element(), {
            visualViewport: viewport,
            matchMedia: () => ({ matches: true }),
            getComputedStyle: () => ({ borderTopWidth: '1px', borderBottomWidth: '1px' })
        });
        const document = { body, activeElement: input };
        const context = { window, document };
        vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/board-composer.js'), 'utf8'), context);
        const cleanup = context.setupBoardComposer(input);
        const container = remote ? body : board;
        input.listeners.focus();
        assert.equal(container.classes.has('boardKeyboardOpen'), false);
        assert.deepEqual(container.properties, {});
        viewport.height = 480;
        viewport.offsetTop = 24;
        viewport.listeners.resize();
        assert.equal(container.properties['--board-viewport-height'], '480px');
        assert.equal(container.properties['--board-viewport-top'], '24px');
        assert.equal(container.classes.has('boardKeyboardOpen'), true);
        viewport.scale = 1.5;
        viewport.listeners.scroll();
        assert.equal(container.classes.has('boardKeyboardOpen'), false);
        viewport.scale = 1;
        viewport.listeners.scroll();
        assert.equal(container.classes.has('boardKeyboardOpen'), true);

        let prevented = false;
        send.listeners.pointerdown({ pointerType: 'touch', preventDefault: () => { prevented = true; } });
        assert.equal(prevented, true);
        prevented = false;
        send.listeners.pointerdown({ pointerType: 'mouse', preventDefault: () => { prevented = true; } });
        assert.equal(prevented, false);
        document.activeElement = null;
        send.listeners.pointerdown({ pointerType: 'touch', preventDefault: () => { prevented = true; } });
        assert.equal(prevented, false);

        viewport.height = 800;
        viewport.offsetTop = 0;
        viewport.listeners.resize();
        assert.equal(container.classes.has('boardKeyboardOpen'), false);
        viewport.listeners.scroll();
        assert.equal(container.classes.has('boardKeyboardOpen'), false);
        viewport.height = 480;
        viewport.listeners.resize();
        assert.equal(container.classes.has('boardKeyboardOpen'), true);
        input.listeners.blur();
        assert.equal(container.classes.has('boardKeyboardOpen'), false);
        assert.deepEqual(container.properties, {});
        input.listeners.focus();
        cleanup();
        assert.deepEqual(viewport.listeners, {});
        assert.deepEqual(send.listeners, {});
        assert.equal(container.classes.has('boardKeyboardOpen'), false);
    });
}

test('both board composers default to right-to-left text', () => {
    const local = require('../module/html/messageBoard/boardWindow').buildHtml({}, []);
    const template = fs.readFileSync(require.resolve('../views/remoteMessage.ejs'), 'utf8');
    const remote = ejs.render(template, {
        boardTools: require('../module/html/messageBoard/boardTools'), boardUi: {}, lang: 'he',
        msgHeader: '', msgInputPlaceholder: '', msgButtonAddPicture: '',
        msgButtonRemovePicture: '', msgButtonSend: '', msgButtonSendError: '',
        msgOtherSideIsTypingMessage: '', mBoardPlaceHolder: '',
        photobotIsPaintingMessage: '', photobotIsPaintingApaintingMessage: ''
    });

    for (const html of [local, remote]) {
        assert.match(html, /<textarea\b[^>]*\bid="postInput"[^>]*\bdir="rtl"/);
    }
});

test('both boards keep the original bot messages inside the composer', () => {
    const tools = require('../module/html/messageBoard/boardTools');
    const ui = require('../ui/he.json').ui[0];
    const local = require('../module/html/messageBoard/boardWindow').buildHtml(ui, []);
    const template = fs.readFileSync(require.resolve('../views/remoteMessage.ejs'), 'utf8');
    const remote = ejs.render(template, {
        boardTools: tools, boardUi: ui, lang: 'he', msgHeader: '', msgInputPlaceholder: '',
        msgButtonAddPicture: '', msgButtonRemovePicture: '', msgButtonSend: '', msgButtonSendError: '',
        msgOtherSideIsTypingMessage: '', mBoardPlaceHolder: '',
        photobotIsPaintingMessage: '', photobotIsPaintingApaintingMessage: ''
    });
    for (const html of [local, remote]) {
        assert.match(html, /id="postInputDiv"[^>]*>[\s\S]*?<textarea\b[\s\S]*?<\/textarea>\s*<span class="boardPresence"/);
        assert.ok(html.includes(`data-chatbot="${tools.escapeHtml(ui.otherSideIsTypingMessage)}"`));
        assert.ok(html.includes(`data-painter="${tools.escapeHtml(ui.photobotIsPainting)}"`));
        assert.ok(html.includes(`data-painting="${tools.escapeHtml(ui.photobotIsPaintingPainting)}"`));
        assert.match(html, /<select id="boardFontSize" aria-label="גודל טקסט">/);
        assert.doesNotMatch(html, /<label[^>]*>גודל טקסט<\/label>/);
        assert.match(html, /class="mBoardHelpButton"[^>]*aria-label="עזרה בפורום"[^>]*>\?<\/button>/);
    }
});
