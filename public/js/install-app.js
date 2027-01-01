let installPrompt = null;

window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
});

window.addEventListener('appinstalled', () => {
    installPrompt = null;
});

async function installApp() {
    if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
        showOrderNotice(messageUi.installAppInstalled, 'info');
        return;
    }

    if (installPrompt) {
        const prompt = installPrompt;
        installPrompt = null;
        try {
            await prompt.prompt();
        } catch (error) {
            console.error('Unable to open install prompt:', error);
            showOrderNotice(messageUi.installAppError);
        }
        return;
    }

    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    // Long instructions; tapping the card closes it sooner.
    showOrderNotice(isIos ? messageUi.installAppIos : messageUi.installAppBrowser, 'info', 12000);
}
