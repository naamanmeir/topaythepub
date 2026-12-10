const defaults = Object.freeze({
    enabled: true,
    orderingEnabled: true,
    sessionDays: 365,
    welcomeHeadingHe: '',
    welcomeHeadingEn: '',
    welcomeTitleHe: '',
    welcomeTitleEn: '',
    welcomeHe: '',
    welcomeEn: '',
    announcementHe: '',
    announcementEn: '',
    useCustomColors: false,
    primaryColor: '#a64e2a',
    backgroundColor: '#f8f4ec'
});

function validate(settings) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings) ||
        Object.keys(settings).length !== Object.keys(defaults).length ||
        Object.keys(settings).some(key => !Object.hasOwn(defaults, key))) {
        throw new Error('Invalid personal settings');
    }
    for (const key of ['enabled', 'orderingEnabled', 'useCustomColors']) {
        if (typeof settings[key] !== 'boolean') throw new Error('Invalid personal settings');
    }
    if (!Number.isInteger(settings.sessionDays) || settings.sessionDays < 1 || settings.sessionDays > 365) {
        throw new Error('Invalid personal settings');
    }
    for (const key of ['welcomeHeadingHe', 'welcomeHeadingEn', 'welcomeTitleHe', 'welcomeTitleEn',
        'welcomeHe', 'welcomeEn', 'announcementHe', 'announcementEn']) {
        if (typeof settings[key] !== 'string' || settings[key].length > 1000) throw new Error('Invalid personal settings');
    }
    for (const key of ['primaryColor', 'backgroundColor']) {
        if (typeof settings[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(settings[key])) throw new Error('Invalid personal settings');
    }
    return settings;
}

function normalize(settings) {
    if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
        const migrated = { ...settings };
        if (Object.hasOwn(migrated, 'registrationEnabled')) {
            if (typeof migrated.registrationEnabled !== 'boolean') throw new Error('Invalid personal settings');
            delete migrated.registrationEnabled;
        }
        for (const key of ['welcomeHeadingHe', 'welcomeHeadingEn', 'welcomeTitleHe', 'welcomeTitleEn']) {
            if (!Object.hasOwn(migrated, key)) migrated[key] = defaults[key];
        }
        if (!Object.hasOwn(migrated, 'useCustomColors')) {
            migrated.useCustomColors = typeof migrated.primaryColor === 'string' &&
                typeof migrated.backgroundColor === 'string' &&
                (migrated.primaryColor.toLowerCase() !== defaults.primaryColor ||
                 migrated.backgroundColor.toLowerCase() !== defaults.backgroundColor);
        }
        return validate(migrated);
    }
    return validate(settings);
}

module.exports = { defaults, validate, normalize };
