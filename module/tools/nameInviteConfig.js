const { choices, ranges } = require('../../public/js/name-invite');

const checks = {
    ...Object.fromEntries(Object.entries(choices)
        .map(([key, options]) => [key, value => options.some(([option]) => option === value)])),
    ...Object.fromEntries(Object.entries(ranges)
        .map(([key, [min, max]]) => [key, value => typeof value === 'number' && value >= min && value <= max])),
    // Saved by earlier versions: the field's typed prompt and its settings, and tipReveal (now tipAppear).
    typing: value => typeof value === 'boolean',
    sparks: value => typeof value === 'boolean',
    wake: value => typeof value === 'boolean',
    tipLeave: value => typeof value === 'boolean',
    tipReveal: value => typeof value === 'boolean',
    bubble: value => ['below', 'above', 'none'].includes(value),
    icon: value => ['finger', 'wave', 'pen', 'beer', 'leaf', 'none'].includes(value),
    bubbleSize: value => typeof value === 'number' && value >= 0.8 && value <= 2,
    celebrate: value => typeof value === 'boolean',
    guideItems: value => typeof value === 'boolean',
    pickLevels: value => typeof value === 'boolean',
    ...Object.fromEntries(['inviteText', 'chooseText', 'notFoundText', 'needNameText', 'needItemsText', 'guidePickText', 'guideOrderText',
        'pickText']
        .map(key => [key, value => typeof value === 'string' && value.length <= 100])),
    color: value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
    emojis: value => typeof value === 'string' && value.length <= 60,
    text: value => typeof value === 'string' && value.length <= 200
};

function valid(settings) {
    return Boolean(settings) && typeof settings === 'object' && !Array.isArray(settings) &&
        Object.entries(settings).every(([key, value]) => Object.hasOwn(checks, key) && checks[key](value));
}

module.exports = { valid, choices };
