// Management banner for robots that ran out of provider credit.
(function () {
    const banner = document.getElementById('botAlertBanner');
    if (!banner) return;
    const providers = {
        google: ['Google Gemini', 'https://aistudio.google.com/billing'],
        openai: ['OpenAI', 'https://platform.openai.com/settings/organization/billing'],
        anthropic: ['Anthropic', 'https://console.anthropic.com/settings/billing'],
        grok: ['xAI Grok', 'https://console.x.ai'],
        huggingface: ['Hugging Face', 'https://huggingface.co/settings/billing'],
        brave: ['Brave Search', 'https://api-dashboard.search.brave.com'],
        tavily: ['Tavily', 'https://app.tavily.com']
    };
    const bots = { chatbot: 'הצ׳אטבוט', painter: 'רובוט התמונות' };

    function element(tag, text) {
        const node = document.createElement(tag);
        node.textContent = text;
        return node;
    }

    async function dismiss(provider, button) {
        button.disabled = true;
        try {
            const response = await fetch('/manage/bot-alerts/dismiss', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider })
            });
            if (!response.ok) throw new Error(response.status);
            await refresh();
        } catch (error) {
            console.error('Unable to dismiss bot alert:', error);
            button.disabled = false;
        }
    }

    function render(alerts) {
        banner.replaceChildren(...alerts.map(alert => {
            const [name, url] = providers[alert.provider] || [alert.provider];
            const row = element('div', '');
            row.className = 'botAlertRow';
            row.append(element('strong', `⚠️ נגמר הקרדיט ב-${name}`),
                element('span', `${alert.bots.map(bot => bots[bot] || bot).join(' ו')} לא זמין · ${alert.count} ניסיונות שנכשלו · מאז ${new Date(alert.since).toLocaleString('he-IL')}`));
            if (url) {
                const link = element('a', 'לחידוש הקרדיט');
                link.href = url;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                row.append(link);
            }
            const close = element('button', 'הבנתי');
            close.type = 'button';
            close.addEventListener('click', () => dismiss(alert.provider, close));
            row.append(close);
            return row;
        }));
        banner.hidden = !alerts.length;
    }

    async function refresh() {
        try {
            const response = await fetch('/manage/bot-alerts', { cache: 'no-store' });
            // Only administrators see robot alerts.
            if (response.status === 403) return;
            if (!response.ok) throw new Error(response.status);
            render((await response.json()).alerts);
        } catch (error) {
            console.error('Unable to load bot alerts:', error);
        }
    }

    window.refreshBotAlerts = refresh;
    refresh();
})();
