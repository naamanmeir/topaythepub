(function () {
    const statuses = [document.getElementById('spotifyStatus'), document.getElementById('spotifyInteractionStatus')];
    const device = document.getElementById('spotifyDevice');
    const playback = document.getElementById('spotifyPlayback');
    const controls = document.querySelectorAll('[data-spotify-action]');
    let settingsLoaded = false;
    let configLoaded = false;

    function setStatus(message) {
        statuses.forEach(status => { status.textContent = message; });
    }

    async function api(endpoint, body) {
        const response = await fetch(`/manage/spotify/${endpoint}`, body === undefined ?
            { cache: 'no-store' } :
            { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!response.ok || !(response.headers.get('content-type') || '').includes('application/json')) {
            const error = new Error(`Spotify request failed (${response.status})`);
            if ((response.headers.get('content-type') || '').includes('application/json')) {
                const data = await response.json();
                error.code = data.error;
            }
            throw error;
        }
        return response.json();
    }

    function enabled(value) {
        controls.forEach(button => { button.disabled = !value; });
    }

    async function load() {
        try {
            if (!configLoaded) {
                const config = await api('config');
                document.getElementById('spotifyClientId').value = config.clientId;
                document.getElementById('spotifyClientSecretStatus').textContent = config.hasClientSecret ?
                    'Client Secret שמור' : 'לא נשמר Client Secret';
                document.getElementById('spotifyRedirectUri').value = config.redirectUri ||
                    `${location.origin}/manage/spotify/callback`;
                configLoaded = true;
            }
            const state = await api('status');
            document.getElementById('spotifyDisconnect').disabled = !state.configured;
            const [settings, requests] = await Promise.all([api('settings'), api('requests')]);
            if (!settingsLoaded) {
                document.getElementById('spotifyAutomationEnabled').checked = settings.enabled;
                document.getElementById('spotifyNormalPlaylist').value = settings.normalPlaylist ?
                    `https://open.spotify.com/playlist/${settings.normalPlaylist}` : '';
                document.getElementById('spotifyMaxVolume').value = settings.maxVolume;
                settingsLoaded = true;
            }
            const requestList = document.getElementById('spotifyRequests');
            requestList.replaceChildren();
            requests.forEach(item => {
                const row = document.createElement('li');
                row.textContent = `#${item.orderId} — ${item.status}${item.error ? ` (${item.error})` : ''}`;
                if (item.status === 'failed' && ['device_not_playing', 'empty_playlist', 'playlist_unavailable',
                    'invalid_settings', 'service_unavailable'].includes(item.error)) {
                    const retry = document.createElement('button');
                    retry.type = 'button';
                    retry.textContent = 'ניסיון חוזר';
                    retry.addEventListener('click', async () => {
                        retry.disabled = true;
                        try {
                            await api('retry', { orderId: Number(item.orderId) });
                            await load();
                        } catch (error) {
                            setStatus('לא ניתן לנסות שוב את הבקשה.');
                            retry.disabled = false;
                        }
                    });
                    row.append(retry);
                }
                requestList.append(row);
            });
            enabled(state.connected);
            if (!state.configured || !state.connected) {
                device.replaceChildren(new Option('המכשיר הפעיל', ''));
                playback.textContent = '';
                setStatus(state.configError ? 'הגדרות Spotify אינן תקינות. תקנו ושמרו אותן כאן.' :
                    state.configured ? 'Spotify אינו מחובר.' : 'יש להזין ולשמור הגדרות חיבור Spotify.');
                return;
            }
            if (state.expired) await api('refresh', {});
            const [devices, current] = await Promise.all([api('devices'), api('playback')]);
            const selected = device.value || settings.deviceId || '';
            device.replaceChildren(new Option('המכשיר הפעיל', ''));
            (devices.devices || []).filter(item => item.id && !item.is_restricted).forEach(item => {
                device.add(new Option(`${item.name}${item.is_active ? ' (פעיל)' : ''}`, item.id));
            });
            if (Array.from(device.options).some(option => option.value === selected)) device.value = selected;
            playback.textContent = current ? (current.is_playing ? 'הנגן פעיל.' : 'הנגן מושהה.') : 'אין נגן פעיל.';
            setStatus('Spotify מחובר.');
        } catch (error) {
            enabled(false);
            playback.textContent = '';
            setStatus('לא ניתן לטעון את Spotify. בדקו את החיבור ונסו שוב.');
            console.error('Unable to load Spotify state');
        }
    }

    document.getElementById('spotifySaveConfig').addEventListener('click', async () => {
        try {
            await api('config', {
                clientId: document.getElementById('spotifyClientId').value.trim(),
                clientSecret: document.getElementById('spotifyClientSecret').value,
                removeClientSecret: document.getElementById('spotifyRemoveClientSecret').checked,
                redirectUri: document.getElementById('spotifyRedirectUri').value.trim()
            });
            document.getElementById('spotifyClientSecret').value = '';
            document.getElementById('spotifyRemoveClientSecret').checked = false;
            configLoaded = false;
            await load();
            setStatus('הגדרות החיבור נשמרו. כעת ניתן לחבר את Spotify.');
        } catch (error) {
            setStatus(error.code === 'spotify_connected' ? 'יש לנתק את Spotify לפני שינוי ההגדרות.' :
                error.code === 'invalid_config' ? 'בדקו את ה-Client ID, ה-Client Secret ואת כתובת החזרה. בשינוי Client ID יש להזין או להסיר את הסוד השמור.' :
                'לא ניתן לשמור את הגדרות Spotify. בדקו את יומן השרת.');
        }
    });
    document.getElementById('spotifyConnect').addEventListener('click', async () => {
        try {
            const result = await api('authorize', {});
            location.assign(result.url);
        } catch (error) {
            setStatus('לא ניתן להתחיל חיבור ל-Spotify.');
        }
    });
    document.getElementById('spotifyDisconnect').addEventListener('click', async () => {
        if (!window.confirm('ניתוק Spotify ימחק את רשימות הלקוחות ואת היסטוריית בקשות השירים. להמשיך?')) return;
        try {
            await api('disconnect', {});
            settingsLoaded = false;
            await load();
        } catch (error) {
            setStatus('לא ניתן לנתק את Spotify.');
        }
    });
    document.getElementById('spotifyRefresh').addEventListener('click', load);
    document.getElementById('spotifySaveSettings').addEventListener('click', async () => {
        try {
            await api('settings', {
                enabled: document.getElementById('spotifyAutomationEnabled').checked,
                deviceId: device.value,
                normalPlaylist: document.getElementById('spotifyNormalPlaylist').value,
                maxVolume: document.getElementById('spotifyMaxVolume').valueAsNumber
            });
            setStatus('הגדרות Spotify נשמרו.');
        } catch (error) {
            setStatus('לא ניתן לשמור הגדרות. להפעלה נדרשים מכשיר ורשימת ברירת מחדל תקינים.');
        }
    });
    document.getElementById('spotifySaveCustomer').addEventListener('click', async () => {
        try {
            await api('customer-playlist', {
                clientId: document.getElementById('spotifyCustomerId').valueAsNumber,
                playlist: document.getElementById('spotifyCustomerPlaylist').value
            });
            setStatus('רשימת הלקוח נשמרה.');
        } catch (error) {
            setStatus('לא ניתן לשמור רשימה. בדקו את הלקוח ואת גישת החשבון לרשימה.');
        }
    });
    document.getElementById('spotifyShowQueue').addEventListener('click', async () => {
        try {
            const state = await api('status');
            if (state.expired) await api('refresh', {});
            const queue = await api('queue');
            document.getElementById('spotifyQueueStatus').textContent = `פריטים בתור: ${(queue.queue || []).length}`;
        } catch (error) {
            document.getElementById('spotifyQueueStatus').textContent = 'לא ניתן לטעון את התור.';
        }
    });
    controls.forEach(button => button.addEventListener('click', async () => {
        let action = button.dataset.spotifyAction;
        let value;
        if (action === 'volume') value = document.getElementById('spotifyVolume').valueAsNumber;
        if (action === 'seek') value = document.getElementById('spotifySeek').valueAsNumber * 1000;
        if (action === 'repeat') value = document.getElementById('spotifyRepeat').value;
        if (action === 'context') value = document.getElementById('spotifyNormalPlaylist').value;
        if (action === 'queue') value = document.getElementById('spotifyQueueTrack').value;
        if (action.startsWith('shuffle-')) {
            value = action === 'shuffle-on';
            action = 'shuffle';
        }
        try {
            const state = await api('status');
            if (state.expired) await api('refresh', {});
            await api('control', { action, ...(value === undefined ? {} : { value }), ...(device.value ? { deviceId: device.value } : {}) });
            await load();
        } catch (error) {
            setStatus('הפעולה נכשלה. בדקו את המכשיר ואת חשבון Spotify.');
        }
    }));
    enabled(false);
    window.loadSpotify = load;
}());
