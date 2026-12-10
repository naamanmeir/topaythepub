const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function longPress(script, systemPost) {
    let timer;
    let currentMenu;
    const calls = [];
    const board = {};
    const controls = {};
    const post = {
        id: 'postImg42',
        classList: { contains: name => name === 'systemPost' && systemPost },
        getElementsByTagName: () => [{ src: 'https://example.test/img/posts/image.webp' }],
        appendChild: menu => { currentMenu = menu; }
    };
    const posts = { addEventListener() {} };
    const context = {
        window: { addEventListener() {} },
        divMessageBoard: board,
        document: {
            querySelector: () => board,
            getElementById: id => id === 'contextMenu' ? currentMenu : post,
            createElement: () => ({
                setAttribute() {},
                querySelector: selector => controls[selector] ||= { style: {}, addEventListener() {} },
                scrollIntoView() {}
            })
        },
        setTimeout: callback => { timer = callback; return 1; },
        clearTimeout() {},
        addBoardShareAction: (...args) => calls.push(args)
    };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(require.resolve(`../public/js/${script}`), 'utf8'), context);
    context.testPosts = posts;
    vm.runInContext('postsDiv = testPosts', context);
    context.postContextMenu({
        target: { closest: selector => selector === '.postDisplay' ? post : null }
    });
    timer();
    return { calls, board, currentMenu };
}

for (const script of ['script_mboard.js', 'script_remoteBoard.js']) {
    test(`${script} offers sharing for a long-pressed image but not a system QR`, () => {
        const normal = longPress(script, false);
        assert.equal(normal.calls.length, 1);
        assert.equal(normal.calls[0][0], normal.currentMenu);
        assert.equal(normal.calls[0][1], normal.board);
        assert.equal(normal.calls[0][2], '42');
        assert.equal(normal.calls[0][3], 'https://example.test/img/posts/image.webp');
        assert.equal(longPress(script, true).calls.length, 0);
    });
}
