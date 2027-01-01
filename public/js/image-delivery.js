// Tells the server how fast this device's connection is, so pictures can be sized to match.
(function () {
    const measured = () => /(?:^|;\s*)imgNet=(slow|medium|fast)(?:;|$)/.test(document.cookie);
    const remember = tier => {
        document.cookie = `imgNet=${tier}; path=/; max-age=1800; SameSite=Lax`;
    };

    function tierFor(mbps, settings) {
        if (mbps < settings.slowMbps) return 'slow';
        return mbps >= settings.fastMbps ? 'fast' : 'medium';
    }

    async function measure() {
        const started = performance.now();
        const response = await fetch('/image-delivery/probe', { cache: 'no-store' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const { byteLength } = await response.arrayBuffer();
        return byteLength * 8 / 1000 / Math.max(1, performance.now() - started);
    }

    async function detect() {
        if (measured()) return;
        const response = await fetch('/image-delivery/client', { cache: 'no-store' });
        if (!response.ok) return;
        const settings = await response.json();
        if (!settings.adaptive) return;
        const connection = navigator.connection;
        if (connection?.saveData || /2g/.test(connection?.effectiveType || '')) return remember('slow');
        if (settings.speedTest) return remember(tierFor(await measure(), settings));
        if (connection?.effectiveType === '3g') remember('slow');
    }

    window.imageDelivery = { measure, tierFor };
    // After the page's own downloads, so the test neither slows them nor is slowed by them.
    const start = () => {
        const run = () => detect().catch(error => console.warn(error));
        window.setTimeout(run, 1500);
        // Screens that stay open for hours measure again once the last result expires.
        window.setInterval(run, 31 * 60 * 1000);
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start);
}());
