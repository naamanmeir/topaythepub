const choices = {
    style: ['meadow', 'honey', 'clay', 'forest', 'ocean', 'love', 'happy', 'night', 'theme'],
    decor: ['leaves', 'flowers', 'trees', 'hearts', 'together', 'happy', 'disco', 'sea', 'stars', 'none'],
    layout: ['start', 'chat', 'center'],
    direction: ['auto', 'rtl', 'ltr']
};
const ranges = { radius: [0, 28], gap: [2, 24] };

function valid(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
        Object.entries(value).every(([key, setting]) => Object.hasOwn(choices, key)
            ? choices[key].includes(setting)
            : Object.hasOwn(ranges, key) && Number.isInteger(setting) &&
                setting >= ranges[key][0] && setting <= ranges[key][1]);
}

module.exports = { choices, ranges, valid };
