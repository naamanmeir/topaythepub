const test = require('node:test');
const assert = require('node:assert/strict');

const mariadbPath = require.resolve('mariadb');
const queries = [];
process.env.DB_TABLE_POSTS = 'test_posts';
require.cache[mariadbPath] = {
    id: mariadbPath, filename: mariadbPath, loaded: true,
    exports: { createPool: () => ({ query: async (sql, values) => {
        queries.push({ sql, values });
        return { affectedRows: 1 };
    } }) }
};
const db = require('../module/database/db');

test('display query filters pinned, enabled and unexpired messages in manual order', async () => {
    await db.dbGetDisplayPosts();
    const sql = queries.at(-1).sql;
    assert.match(sql, /pin = 1/);
    assert.match(sql, /display_enabled = 1/);
    assert.match(sql, /display_expires_at IS NULL OR display_expires_at > NOW\(\)/);
    assert.match(sql, /ORDER BY display_order ASC, postid ASC/);
    assert.doesNotMatch(sql, /COALESCE\(user, 0\) <> 77/);
    await db.dbGetDisplayPosts(true);
    assert.match(queries.at(-1).sql, /COALESCE\(user, 0\) <> 77/);
});

test('message text and settings are persisted with parameterized queries', async () => {
    await db.dbInsertManagePost('new message', 5, 2, 1, 0);
    assert.equal(queries.at(-1).values[1], 'new message');
    await db.dbUpdateDisplayPost(42, 1, 0, 5, 2, 1, 1, 'edited message');
    assert.match(queries.at(-1).sql, /post = \?/);
    assert.deepEqual(queries.at(-1).values.slice(-3), [1, 'edited message', 42]);
    await db.dbUpdateDisplayPost(42, 1, 0, 5, 2, 1, null);
    assert.doesNotMatch(queries.at(-1).sql, /post = \?/);
});

test('pinned text edits preserve display settings and check the previous text', async () => {
    await db.dbUpdatePinnedPostText(42, 'old', 'new');
    assert.match(queries.at(-1).sql, /SET post = \? WHERE postid = \? AND pin = 1 AND BINARY post <=> BINARY \?/);
    assert.deepEqual(queries.at(-1).values, ['new', 42, 'old']);
});

test('management lists image-only posts and removes images without deleting text', async () => {
    await db.dbGetManagePosts();
    assert.match(queries.at(-1).sql, /DATE_FORMAT\(date, '%Y-%m-%d'\) AS date/);
    assert.match(queries.at(-1).sql, /AS display_active/);
    assert.match(queries.at(-1).sql, /display_expires_at IS NULL OR display_expires_at > NOW\(\)/);
    assert.match(queries.at(-1).sql, /OR \(img IS NOT NULL AND img <> '' AND img <> '0'\)/);
    await db.dbRemovePostImage(42);
    assert.match(queries.at(-1).sql, /SET img = '0'/);
    assert.doesNotMatch(queries.at(-1).sql, /SET post/);
    assert.deepEqual(queries.at(-1).values, [42]);
});

test('bulk deletion uses one parameterized statement', async () => {
    await db.dbDeletePostsByIds([7, 42]);
    assert.match(queries.at(-1).sql, /DELETE FROM test_posts WHERE postid IN \(\?, \?\)/);
    assert.deepEqual(queries.at(-1).values, [7, 42]);
});

test('new management messages receive the database calendar date', async () => {
    await db.dbInsertManagePost('message', 5, 0, 1, 0);
    assert.match(queries.at(-1).sql, /\(user, post, img, date,/);
    assert.match(queries.at(-1).sql, /VALUES \(\?, \?, 0, \?/);
    assert.match(queries.at(-1).values[2], /^\d{4}-\d{2}-\d{2}$/);
});

test('forum image sharing looks up a post using a scalar parameter', async () => {
    await db.dbGetPostById(42);
    assert.match(queries.at(-1).sql, /WHERE postid = \?/);
    assert.deepEqual(queries.at(-1).values, [42]);
});

test('forum bot context can be limited to posts before the current message', async () => {
    await db.dbGetPostsForBots(5, '', 42n);
    assert.match(queries.at(-1).sql, /postid < \? ORDER BY postid DESC LIMIT \?/);
    assert.deepEqual(queries.at(-1).values, [42n, 5]);
    await db.dbGetPostsForBots(3, '2026-01-01');
    assert.doesNotMatch(queries.at(-1).sql, /postid < \?/);
    assert.deepEqual(queries.at(-1).values, ['2026-01-01', 3]);
});
