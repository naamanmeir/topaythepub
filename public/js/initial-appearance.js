// Themes the server-rendered parts before the first paint, using the settings embedded in the page.
(function () {
    const element = document.getElementById('initialUiConfig');
    if (!element) return;
    try {
        const config = JSON.parse(element.textContent);
        applyTheme(config.theme || 'default');
        applyBackgroundMode(config.backgroundMode || 'none');
        applyUiConfig(config);
    } catch (error) {
        console.error('Unable to apply initial UI settings:', error);
    }
})();
