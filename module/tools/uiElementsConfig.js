const { defaults, choices } = require('../../public/js/ui-elements');

const validValue = (key, value) => Object.hasOwn(defaults, key) && (choices[key]
    ? choices[key].some(([option]) => option === value)
    : typeof value === 'string' && value.length <= 8);

const valid = settings => Boolean(settings) && typeof settings === 'object' && !Array.isArray(settings) &&
    Object.entries(settings).every(([key, value]) => validValue(key, value));

module.exports = { valid };
