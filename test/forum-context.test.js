const test = require('node:test');
const assert = require('node:assert/strict');

const filename = require.resolve('../module/database/db');
const queries = [];
let rows = [];
require.cache[filename] = { id: filename, filename, loaded: true, exports: {
    dbGetPostsForBots: async (limit, since) => { queries.push([limit, since]); return rows.slice(); }
} };
const { buildForumContext } = require('../module/tools/forumContext');

const base = { enabled: true, scope: 'latest', latestCount: 3, days: 2, sinceDate: '', maxChars: 1000, summarize: false };
const newestFirst = [
    { date: '2026-12-09', user: 2, post: 'what do you think?' },
    { date: '2026-12-09', user: 75, post: 'I like it' },
    { date: null, user: 1, post: 'we should paint\nthe wall' }
];

test('forum context is empty when disabled and lists messages oldest first with speakers', async () => {
    rows = newestFirst;
    assert.equal(await buildForumContext({ ...base, enabled: false }), '');
    assert.equal(await buildForumContext(base, 'something else'),
        'User 1: we should paint the wall\n[2026-12-09] David: I like it\n[2026-12-09] User 2: what do you think?');
    assert.deepEqual(queries.at(-1), [3, '']);
});

test('the question being answered is not repeated in the transcript', async () => {
    rows = newestFirst;
    assert.equal((await buildForumContext(base, 'what do you think?')).includes('what do you think?'), false);
});

test('day and date scopes query by date and an empty date falls back to latest', async () => {
    rows = newestFirst;
    await buildForumContext({ ...base, scope: 'days', days: 1 });
    const today = new Date();
    const expected = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    assert.equal(queries.at(-1)[1], expected);
    await buildForumContext({ ...base, scope: 'since', sinceDate: '2026-01-05' });
    assert.equal(queries.at(-1)[1], '2026-01-05');
    await buildForumContext({ ...base, scope: 'since' });
    assert.deepEqual(queries.at(-1), [3, '']);
});

test('long forums are summarized or cut to the newest messages within the maximum', async () => {
    rows = [{ date: null, user: 2, post: 'b'.repeat(60) }, { date: null, user: 1, post: 'a'.repeat(60) }];
    const cut = await buildForumContext({ ...base, maxChars: 90 });
    assert.equal(cut, `User 2: ${'b'.repeat(60)}`);
    const summarized = await buildForumContext({ ...base, maxChars: 90, summarize: true }, '', async (text, max) => { assert.equal(max, 90); return 'short summary'; });
    assert.equal(summarized, 'short summary');
    const failed = await buildForumContext({ ...base, maxChars: 90, summarize: true }, '', async () => { throw new Error('down'); });
    assert.equal(failed, cut);
});
