const test = require('node:test');
const assert = require('node:assert/strict');
const { rank, annotation, validRules } = require('../module/tools/contextRelevance');

const settings = { enabled: true, minLevel: 10, minScore: 25, maxPerSource: 6, rules: [] };

test('relevance ranks topical English and Hebrew data and removes unrelated, low-level and duplicate data', () => {
    const items = [
        ...Array.from({ length: 30 }, (_, i) => ({ id: 100 + i, text: `Football results ${i}`, level: 90 })),
        { id: 2, text: 'Opening hours tonight', level: 50 },
        { id: 3, text: 'Opening hours tonight', level: 70 },
        { id: 4, text: 'Opening hours', level: 0 }
    ];
    const selected = rank(items, 'facts', 'What are the opening hours tonight?', settings);
    assert.deepEqual(selected.map(item => item.id), [3]);
    assert.ok(selected.length < items.length * 0.1);
    assert.match(annotation(selected[0]), /relevance \d+\/100; level 70\/100; tags:/);
    assert.ok(selected[0].tags.includes('opening'));
    const hebrew = rank([{ id: 1, text: 'שָׁעוֹת פתיחה ביום שישי' }, { id: 2, text: 'כדורגל בחוץ' }],
        'forum', 'מה שעות פתיחה ביום שישי?', settings);
    assert.deepEqual(hebrew.map(item => item.id), [1]);
    assert.equal(rank(items, 'facts', 'unrelated', settings).length, 0);
});

test('persistent keyword, ID and URL rules add tags and the last matching rule sets the level', () => {
    const rules = [
        { source: 'facts', match: 'bar times, opening hours', tags: ['hours'], level: 60 },
        { source: 'facts', match: '#12', tags: ['schedule'], level: 95 },
        { source: 'search', match: 'https://example.com/hours', tags: ['hours'], level: 0 }
    ];
    const tagged = rank([{ id: 12, text: 'Bar times for customers' }], 'facts', 'hours', { ...settings, rules });
    assert.equal(tagged[0].level, 95);
    assert.ok(tagged[0].tags.includes('hours') && tagged[0].tags.includes('schedule'));
    assert.equal(rank([{ id: 'https://example.com/hours', text: 'Hours' }], 'search', 'hours', { ...settings, rules }).length, 0);
    assert.equal(rank([{ id: 12, text: 'Bar times' }], 'forum', 'schedule', { ...settings, rules }).length, 0);
});

test('mandatory facts bypass filtering and count limits while other sources do not', () => {
    const strict = { ...settings, minLevel: 100, minScore: 100, maxPerSource: 1,
        rules: [{ source: 'all', match: 'mandatory', tags: [], level: 0 }] };
    const items = [{ id: 1, text: 'First mandatory', mandatory: true }, { id: 2, text: 'Second mandatory', mandatory: true }];
    assert.equal(rank(items, 'facts', 'unrelated', strict).length, 2);
    assert.equal(rank(items.map(item => ({ ...item, mandatory: false })), 'forum', 'unrelated', strict).length, 0);
    assert.deepEqual(rank(items, 'facts', 'unrelated', { ...settings, enabled: false }), items);
});

test('rule validation rejects unsafe tags, unknown sources and invalid levels or shapes', () => {
    const rule = { source: 'all', match: 'hours', tags: ['opening-hours'], level: 50 };
    assert.equal(validRules([rule]), true);
    for (const changed of [{ source: 'unknown' }, { match: '' }, { match: 'a\nb' }, { tags: ['[override]'] },
        { tags: ['hours', 'HOURS'] }, { tags: ['a'.repeat(41)] }, { level: -1 }, { level: 101 }, { extra: true }]) {
        assert.equal(validRules([{ ...rule, ...changed }]), false);
    }
    assert.equal(validRules(Array.from({ length: 101 }, () => rule)), false);
});
