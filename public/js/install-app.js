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
        window.alert(messageUi.installAppInstalled);
        return;
    }

    if (installPrompt) {
        const prompt = installPrompt;
        installPrompt = null;
        try {
            await prompt.prompt();
        } catch (error) {
            console.error('Unable to open install prompt:', error);
            window.alert(messageUi.installAppError);
        }
        return;
    }

    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    window.alert(isIos ? messageUi.installAppIos : messageUi.installAppBrowser);
}
