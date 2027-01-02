// Live refresh of admin lists when the server announces a change (shared /events stream).
(function () {
    if (!window.EventSource) return;
    const editing = selector => Boolean(document.querySelector(selector));
    const typingIn = selector => {
        const active = document.activeElement;
        return Boolean(active && active.matches('input:not([type="checkbox"]), textarea, select') && active.closest(selector));
    };
    const refreshPainterPickers = () => {
        window.refreshVisibleMediaLibrary?.();
        if (document.getElementById('products')?.style.display === 'block') getItemImagesAsHtml();
        if (document.getElementById('shopTheme')?.style.display === 'block') {
            loadBackgroundFolders();
            loadBackgroundImages();
        }
    };
    const refreshers = {
        factsChanged: () => {
            if (!botConfigLoaded || editing('#botFactsList input[type="text"]:not([readonly]), #botFactsList textarea:not([readonly])') || typingIn('#botFactsSection')) return;
            requestBotFacts('GET');
        },
        botErrorsChanged: () => { if (botConfigLoaded) loadBotErrors(true); },
        botAlertsChanged: () => window.refreshBotAlerts?.(),
        reloadItems: () => { if (typeof getProducts === 'function' && !typingIn('#products')) getProducts(); },
        reloadPosts: () => {
            if (typeof loadDisplayMessages === 'function' && !typingIn('#messages')
                && canRefreshDisplayMessages()) loadDisplayMessages(true);
            if (!typingIn('#tickerSection')) window.refreshTickerMessages?.(true);
        },
        audioLibraryChanged: () => window.refreshAudioManager?.(),
        soundConfig: () => window.refreshAudioManager?.(),
        painterImageCreated: refreshPainterPickers
    };
    const timers = {};
    const source = new EventSource('/events');
    source.addEventListener('open', () => {
        window.refreshAudioManager?.();
        window.refreshBotAlerts?.();
        refreshPainterPickers();
    });
    source.addEventListener('message', event => {
        let name;
        try { name = JSON.parse(event.data); } catch (error) { return; }
        if (!Object.hasOwn(refreshers, name)) return;
        clearTimeout(timers[name]);
        timers[name] = setTimeout(() => {
            try { refreshers[name](); } catch (error) { console.error('Live refresh failed:', error); }
        }, 300);
    });
})();
