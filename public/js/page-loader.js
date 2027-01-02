// Reveals the parts of the kiosk that load separately once all are in place, so nothing jumps into view.
(function () {
    const maxWaitMs = 6000;
    const settleMs = 150;
    const root = document.documentElement;
    let background = null;

    function backgroundLoaded() {
        const url = /url\(['"]?(.*?)['"]?\)/.exec(document.body.style.getPropertyValue('--bg-image'))?.[1];
        if (!url) return true;
        if (!background) {
            background = new Image();
            background.src = url;
        }
        return background.complete;
    }

    // Each part that has to be in place, so the bar can show how many are.
    function checks() {
        const filled = id => document.getElementById(id)?.childElementCount > 0;
        const personal = document.body.classList?.contains('personal-page');
        return [
            Boolean(window.latestUiConfig),
            ...(personal ? [window.personalPageLoaded === true] : [
                ['divHeader', 'divTopMenu', 'divSideMenu', 'divFooter'].every(filled),
                Boolean(document.getElementById('searchClear')?.textContent),
                Boolean(document.getElementById('productsDiv')?.className)
            ]),
            Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
                .every(link => !link.getAttribute('href') || link.sheet),
            document.fonts?.status !== 'loading',
            Array.from(document.querySelectorAll('#divFullPage img'))
                .every(image => image.loading === 'lazy' || image.complete),
            backgroundLoaded()
        ];
    }

    const started = Date.now();
    let readySince = 0;
    let progress = 0;
    const timer = window.setInterval(() => {
        if (document.hidden) return;
        const now = Date.now();
        const results = checks();
        const passed = results.filter(Boolean).length;
        const loader = document.getElementById('pageLoader');
        progress = Math.max(progress, passed / results.length);
        loader?.style.setProperty('--loader-progress', progress);
        readySince = passed === results.length ? readySince || now : 0;
        if (now - started < maxWaitMs && (!readySince || now - readySince < settleMs)) return;
        window.clearInterval(timer);
        loader?.style.setProperty('--loader-progress', 1);
        // The guide writes its sign now, so it fades in with the rest rather than popping up later.
        root.classList.add('page-ready');
        window.usageCoach?.sync?.();
        window.setTimeout(() => loader?.remove(), 600);
    }, 50);
})();
