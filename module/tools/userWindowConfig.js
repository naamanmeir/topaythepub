// The signed-in customer's window: what it shows and how big its buttons are.
const defaults = { buttons: 'small', info: 'card', history: 'rows', text: 'normal', showId: true, showOrderId: false,
    showGameScores: true, gameScoreDetails: 'both', showGameRounds: false, showGameLevel: true };
const choices = {
    buttons: ['small', 'medium', 'large'],
    info: ['card', 'tags', 'plain'],
    history: ['rows', 'table'],
    text: ['normal', 'large'],
    gameScoreDetails: ['best', 'total', 'both']
};

const validValue = (key, value) => Object.hasOwn(defaults, key) &&
    (choices[key] ? choices[key].includes(value) : typeof value === 'boolean');

const valid = settings => Boolean(settings) && typeof settings === 'object' && !Array.isArray(settings) &&
    Object.entries(settings).every(([key, value]) => validValue(key, value));

const resolve = saved => ({ ...defaults, ...(valid(saved) ? saved : {}) });

module.exports = { defaults, choices, valid, resolve };
