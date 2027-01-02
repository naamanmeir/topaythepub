// Settings of the header animations; the engine is public/js/touch-forest.js.
const nag = require('../../public/js/touch-nag');
const styles = ['flowers', 'tree', 'butterflies', 'petals', 'fireflies', 'hearts', 'stars', 'confetti', 'bubbles',
    'fireworks', 'rainbow', 'snow', 'leaves', 'mushrooms', 'pines', 'bees', 'ladybugs', 'dandelion', 'balloons',
    'bear', 'sunshine', 'birds', 'beers', 'music', 'campfire', 'rain', 'spiral', 'sakura', 'grove', 'palms',
    'mountains', 'ocean', 'aurora', 'heartTree', 'lovebirds', 'kisses', 'friends', 'smileys', 'party', 'discoball',
    'lasers', 'equalizer', 'dancers', 'pets', 'sweets', 'space', 'magic'];
const between = (min, max) => value => typeof value === 'number' && value >= min && value <= max;
const list = value => Array.isArray(value) && new Set(value).size === value.length &&
    value.every(style => styles.includes(style));
const oneOf = (...options) => value => options.includes(value);
const checks = {
    dragMode: oneOf('trail', 'follow', 'off'),
    dragMotion: oneOf('stay', 'fling', 'fall', 'rise'),
    dragStyle: oneOf('same', 'mix', ...styles),
    releaseAt: oneOf('finger', 'header', 'none'),
    dragGap: between(20, 200),
    dragSize: between(0.2, 1.5),
    dragLife: between(0.2, 4),
    dragScatter: between(0, 150),
    dragSpeed: between(0, 1),
    dragReach: between(0, 600),
    followCount: value => Number.isInteger(value) && value >= 1 && value <= 10,
    followLag: between(0, 1),
    maxFingers: value => Number.isInteger(value) && value >= 1 && value <= 5,
    multiStyle: oneOf('different', 'same'),
    multiBoost: between(0, 1),
    ...Object.fromEntries(nag.fields.map(field => [field.key, field.type === 'range' ? between(field.min, field.max)
        : field.type === 'color' ? value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
            : field.type === 'text' ? value => typeof value === 'string' && value.length <= field.length
                : oneOf(...field.options.map(([value]) => value), ...field.key === 'nagBursts' ? styles : [])])),
    off: value => list(value) && value.length < styles.length,
    // Saved by themes made before `off` replaced it; no longer read.
    styles: list,
    spread: value => ['near', 'medium', 'wide', 'page'].includes(value),
    fadeIn: between(0, 3),
    duration: between(1, 10),
    fadeOut: between(0, 5),
    pressTime: between(0.3, 5),
    spring: between(0, 1),
    springTime: between(0.3, 3),
    react: between(0, 2)
};

function valid(settings) {
    return Boolean(settings) && typeof settings === 'object' && !Array.isArray(settings) &&
        Object.entries(settings).every(([key, value]) => Object.hasOwn(checks, key) && checks[key](value));
}

module.exports = { valid, styles };
