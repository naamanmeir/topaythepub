// Themes the server-rendered parts before the first paint, using the settings embedded in the page.
(function () {
    const element = document.getElementById('initialUiConfig');
    if (!element) return;
    try {
        const config = JSON.parse(element.textContent);
        applyTheme(config.theme || 'default');
        applyBackgroundMode(config.backgroundMode || 'none');
        applyUiConfig(config);
        if (config.personalColors) {
            document.body.classList.add('personal-custom-colors');
            document.body.style.setProperty('--personal-primary', config.personalColors.primary);
            document.body.style.setProperty('--personal-background', config.personalColors.background);
            document.body.style.setProperty('--buttonYes', config.personalColors.primary);
        }
    } catch (error) {
        console.error('Unable to apply initial UI settings:', error);
    }
})();
