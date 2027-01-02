const test = require('node:test');
const assert = require('node:assert/strict');

const filename = require.resolve('../module/database/db');
const queries = [];
const beforeIds = [];
let rows = [];
require.cache[filename] = { id: filename, filename, loaded: true, exports: {
    dbGetPostsForBots: async (limit, since, before) => {
        queries.push([limit, since]);
        beforeIds.push(before);
        return rows.filter(row => before == null || row.postid < before).slice(0, limit);
    }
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

test('a post ID limits recent context to earlier posts without dropping identical text', async () => {
    rows = [
        { postid: 4, user: 2, post: 'later message' },
        { postid: 2, user: 1, post: 'same question' },
        { postid: 1, user: 75, post: 'earlier reply' }
    ];
    const text = await buildForumContext(base, 'same question', null, 3);
    assert.equal(beforeIds.at(-1), 3);
    assert.equal(text, 'David: earlier reply\nUser 1: same question');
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

test('relevance fits strongest forum posts into the budget before restoring chronological order', async () => {
    rows = [
        { postid: 3, user: 1, post: 'hours tomorrow maybe' },
        { postid: 2, user: 1, post: 'Opening hours tonight' },
        { postid: 1, user: 1, post: 'Football scores' }
    ];
    const relevance = { enabled: true, minLevel: 10, minScore: 25, maxPerSource: 6, rules: [] };
    const text = await buildForumContext({ ...base, maxChars: 140, relevance }, 'Opening hours tonight', null, 4);
    assert.ok(text.length <= 140);
    assert.match(text, /^\[relevance \d+\/100; level 50\/100; tags:/);
    assert.match(text, /Opening hours tonight/);
    assert.doesNotMatch(text, /tomorrow|Football/);
});
