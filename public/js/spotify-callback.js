(async function () {
    const status = document.getElementById('spotifyCallbackStatus');
    const params = new URLSearchParams(location.search);
    history.replaceState(null, '', location.pathname);
    if (params.get('error')) {
        status.textContent = 'החיבור ל-Spotify בוטל או נכשל.';
        return;
    }
    try {
        const response = await fetch('/manage/spotify/complete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: params.get('code'), state: params.get('state') })
        });
        if (!response.ok) throw new Error('Spotify authorization failed');
        status.textContent = 'Spotify מחובר. אפשר לחזור לניהול.';
    } catch (error) {
        status.textContent = 'לא ניתן לחבר את Spotify. יש לנסות שוב דרך הניהול.';
    }
}());
