const test = require('node:test');
const assert = require('node:assert/strict');
const { searchNames } = require('../module/tools/nameSearch');

const clients = ['אבי דניאל', 'דניאל', 'דני', 'טליה', 'שלום', 'נועם', 'מיכל', 'David']
    .map((nick, index) => ({ id: index + 1, nick, name: nick }));
const found = typed => searchNames(clients, typed).map(client => (client.near ? '~' : '') + client.nick);

test('whole and beginning matches come before names that only contain the letters', () => {
    assert.deepEqual(found('דני'), ['דני', 'דניאל', 'אבי דניאל']);
    assert.equal(found('ני')[0], 'אבי דניאל');
    assert.deepEqual(found('שלומ'), ['שלום']);
});

test('a mistyped name is suggested', () => {
    assert.ok(found('תל').includes('~טליה'), 'similar letters');
    assert.ok(found('לש').includes('~שלום'), 'swapped letters');
    assert.ok(found('נעם').includes('~נועם'), 'missing vav');
    assert.ok(found('מיבל').includes('~מיכל'), 'wrong letter');
    assert.deepEqual(found('akuo'), ['~שלום'], 'Hebrew name on an English keyboard');
    assert.deepEqual(found('גשהןג'), ['~David'], 'English name on a Hebrew keyboard');
    assert.deepEqual(found('Davod'), ['~David']);
});

test('nothing is guessed from one letter or from unrelated text', () => {
    assert.deepEqual(found('ז'), []);
    assert.deepEqual(found('זזזז'), []);
    assert.deepEqual(found("'"), []);
});
