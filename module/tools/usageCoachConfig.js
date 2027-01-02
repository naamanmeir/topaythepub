const { defaults, choices, ranges } = require('../../public/js/usage-coach');

function validValue(key, value) {
    if (!Object.hasOwn(defaults, key)) return false;
    if (choices[key]) return choices[key].some(([option]) => option === value);
    if (ranges[key]) return typeof value === 'number' && value >= ranges[key][0] && value <= ranges[key][1];
    if (typeof defaults[key] === 'boolean') return typeof value === 'boolean';
    return typeof value === 'string' && value.length <= 300;
}

const valid = settings => Boolean(settings) && typeof settings === 'object' && !Array.isArray(settings) &&
    Object.entries(settings).every(([key, value]) => validValue(key, value));

module.exports = { valid };
