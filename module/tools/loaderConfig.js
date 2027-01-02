const localImages = require('../utils/localImages');

// A list of loading texts, one per line.
function textList(value) {
    return typeof value === 'string' && value.length <= 2000 &&
        value.split('\n').every(line => line.length <= 60);
}

function pickText(value) {
    const lines = value.split('\n').map(line => line.trim()).filter(Boolean);
    return lines[Math.floor(Math.random() * lines.length)] || '';
}

// Animated drawings in views/partials/loader-art.ejs.
const scenes = ['tree', 'forest', 'sprout', 'flower', 'leaves', 'mushrooms', 'rain', 'butterfly',
    'beer', 'cheers', 'barrel', 'campfire', 'lantern', 'blossom', 'waves', 'night', 'hearts', 'together', 'smile',
    'disco', 'dancers'];
const choices = {
    style: [...scenes, 'image', 'random'],
    animation: ['sway', 'grow', 'float', 'heartbeat', 'dance', 'hop', 'spin', 'disco'],
    speed: ['slow', 'normal', 'fast']
};
const defaults = { style: 'tree', image: '', animation: 'sway', speed: 'normal', size: 96,
    color: '', showText: true, textHe: '', textEn: '' };
const checks = {
    image: value => value === '' || (typeof value === 'string' && localImages.backgroundImage('img/' + value)),
    size: value => Number.isInteger(value) && value >= 32 && value <= 200,
    color: value => value === '' || /^#[0-9a-f]{6}$/i.test(value),
    showText: value => typeof value === 'boolean',
    textHe: textList,
    textEn: textList
};
for (const [key, values] of Object.entries(choices)) checks[key] = value => values.includes(value);

function valid(loader) {
    return Boolean(loader) && typeof loader === 'object' && !Array.isArray(loader) &&
        Object.entries(loader).every(([key, value]) => Object.hasOwn(checks, key) && checks[key](value));
}

// Saved values that stopped being valid, such as a deleted image, fall back to the defaults.
function resolve(loader) {
    const result = { ...defaults };
    for (const key of Object.keys(defaults)) {
        if (loader && loader[key] !== undefined && checks[key](loader[key])) result[key] = loader[key];
    }
    if (result.style === 'image' && !result.image) result.style = defaults.style;
    // A new scene on every load.
    if (result.style === 'random') result.style = scenes[Math.floor(Math.random() * scenes.length)];
    return result;
}

module.exports = { valid, resolve, pickText, scenes };
