// Reveals the parts of the kiosk that load separately once all are in place, so nothing jumps into view.
(function () {
    const maxWaitMs = 6000;
    const settleMs = 150;
    const root = document.documentElement;

    function isReady() {
        const filled = id => document.getElementById(id)?.childElementCount > 0;
        return Boolean(window.latestUiConfig
            && ['divHeader', 'divTopMenu', 'divSideMenu', 'divFooter'].every(filled)
            && document.getElementById('searchClear')?.textContent
            && document.getElementById('productsDiv')?.className
            && Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
                .every(link => !link.getAttribute('href') || link.sheet)
            && document.fonts?.status !== 'loading'
            && Array.from(document.querySelectorAll('#divFullPage img'))
                .every(image => image.loading === 'lazy' || image.complete));
    }

    const started = Date.now();
    let readySince = 0;
    const timer = window.setInterval(() => {
        const now = Date.now();
        readySince = isReady() ? readySince || now : 0;
        if (now - started < maxWaitMs && (!readySince || now - readySince < settleMs)) return;
        window.clearInterval(timer);
        root.classList.add('page-ready');
        window.setTimeout(() => document.getElementById('pageLoader')?.remove(), 500);
    }, 50);
})();
