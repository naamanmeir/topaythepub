(function () {
    const status = document.getElementById('spotifyStatus');
    const device = document.getElementById('spotifyDevice');
    const playback = document.getElementById('spotifyPlayback');
    const connect = document.getElementById('spotifyConnect');
    const testStatus = document.getElementById('spotifyTestStatus');
    const customerPicker = window.createCustomerPicker({ input: document.getElementById('spotifyCustomerSearch'),
        results: document.getElementById('spotifyCustomerResults'), status });
    const testButtons = [
        ['play', document.getElementById('spotifyTestPlay')],
        ['pause', document.getElementById('spotifyTestPause')],
        ['previous', document.getElementById('spotifyTestPrevious')],
        ['next', document.getElementById('spotifyTestNext')]
    ];
    let settingsLoaded = false;
    let configLoaded = false;
    let connected = false;
    let testing = false;

    function updateTestButtons() {
        testButtons.forEach(([, button]) => { button.disabled = !connected || testing; });
    }

    function setStatus(message) {
        status.textContent = message;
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
                error.spotifyStatus = data.spotifyStatus;
            }
            throw error;
        }
        return response.json();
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
            connected = Boolean(state.configured && state.connected);
            updateTestButtons();
            document.getElementById('spotifyDisconnect').disabled = !state.configured;
            const clientId = document.getElementById('spotifyClientId').value.trim();
            connect.disabled = !state.configured || !/^[a-zA-Z0-9]{32}$/.test(clientId);
            const [settings, requests] = await Promise.all([api('settings'), api('requests')]);
            if (!settingsLoaded) {
                document.getElementById('spotifyNormalPlaylist').value = settings.normalPlaylist ?
                    `https://open.spotify.com/playlist/${settings.normalPlaylist}` : '';
                document.getElementById('spotifyMaxVolume').value = settings.maxVolume;
                settingsLoaded = true;
            }
            const requestList = document.getElementById('spotifyRequests');
            requestList.replaceChildren();
            const states = { pending: 'ממתין בתור', waiting: 'ממתין לסיום השיר', starting: 'מתחיל',
                playing: 'מנגן', restoring: 'משחזר ניגון', done: 'הושלם', skipped: 'דולג', failed: 'נכשל' };
            const errors = { automatic_retired: 'האוטומציה הישנה בוטלה', expired: 'זמן ההמתנה הסתיים',
                manual_change: 'הניגון השתנה', device_not_playing: 'המכשיר אינו מנגן',
                device_unavailable: 'לא נמצא מכשיר זמין. פתחו את Spotify ובחרו מכשיר בהגדרות הניגון.',
                invalid_settings: 'חסרות הגדרות ניגון', empty_playlist: 'הפלייליסט ריק',
                restore_unavailable: 'לא ניתן לשחזר את הניגון או את השיר הבא במכשיר הזה.',
                playlist_unavailable: 'הפלייליסט אינו זמין', playlist_removed: 'הפלייליסט הוסר',
                order_removed: 'ההזמנה הוסרה', customer_removed: 'הלקוח הוסר', service_unavailable: 'Spotify אינו זמין',
                start_uncertain: 'לא ניתן לאשר את התחלת הניגון', restore_uncertain: 'לא ניתן לאשר את השחזור',
                playback_timeout: 'זמן הניגון הסתיים', invalid_state: 'מצב הבקשה אינו תקין' };
            requests.forEach(item => {
                const row = document.createElement('li');
                row.textContent = `${item.source === 'test' ? 'בדיקה' : item.source === 'event' ? 'אירוע' : `#${item.orderId}`} — ${states[item.status] || 'מצב לא ידוע'}${item.error ? ` (${errors[item.error] || 'שגיאה'})` : ''}`;
                requestList.append(row);
            });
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
            connected = false;
            updateTestButtons();
            connect.disabled = true;
            playback.textContent = '';
            setStatus('לא ניתן לטעון את Spotify. בדקו את החיבור ונסו שוב.');
            console.error('Unable to load Spotify state');
        }
    }

    for (const [action, button] of testButtons) {
        button.addEventListener('click', async () => {
            if (!connected || testing) return;
            testing = true;
            updateTestButtons();
            testStatus.textContent = 'שולח פקודת בדיקה...';
            try {
                await api('test-playback', { action, deviceId: device.value });
                await load();
                testStatus.textContent = 'פקודת הבדיקה התקבלה ב-Spotify.';
            } catch (error) {
                if (error.code === 'not_connected') connected = false;
                const spotifyErrors = {
                    400: 'Spotify דחה את הפקודה. בדקו שהמכשיר תומך בה.',
                    401: 'Spotify דחה את ההרשאה. בדקו את החיבור וההרשאות.',
                    403: 'Spotify דחה את הפעולה. בדקו הרשאות, חשבון Premium והגבלות המכשיר.',
                    404: 'Spotify לא מצא את הנגן. פתחו את Spotify במכשיר, התחילו לנגן ובחרו אותו ברשימה.',
                    429: 'Spotify הגביל בקשות. המתינו ונסו שוב.'
                };
                testStatus.textContent = error.code === 'spotify_busy' ? 'Spotify עסוק. נסו שוב בעוד רגע.' :
                    error.code === 'audit_failed' ? 'רישום הפעולה נכשל. בדקו את יומן השרת.' :
                    error.code === 'not_connected' ? 'Spotify אינו מחובר.' :
                    error.code === 'spotify_api_error' ? `שגיאת Spotify (${error.spotifyStatus}): ${spotifyErrors[error.spotifyStatus] || 'השירות דחה את הבקשה. נסו שוב ובדקו את מצב Spotify.'}` :
                    error.code === 'spotify_unreachable' ? 'לא ניתן להגיע ל-Spotify מהשרת. בדקו את חיבור השרת לאינטרנט.' :
                    error.code === 'playback_test_failed' ? 'בדיקת הניגון נכשלה בשרת. בדקו את יומן השרת.' :
                    'בדיקת הניגון נכשלה. בדקו את החיבור ונסו שוב.';
            } finally {
                testing = false;
                updateTestButtons();
            }
        });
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
            setStatus(error.code === 'not_configured' ? 'יש לשמור תחילה את Client ID וכתובת החזרה.' :
                'לא ניתן להתחיל חיבור ל-Spotify.');
        }
    });
    document.getElementById('spotifyDisconnect').addEventListener('click', async () => {
        if (!await window.uiConfirm('ניתוק Spotify ימחק את רשימות הלקוחות ואת היסטוריית בקשות השירים. להמשיך?', { danger: true })) return;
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
                deviceId: device.value,
                normalPlaylist: document.getElementById('spotifyNormalPlaylist').value,
                maxVolume: document.getElementById('spotifyMaxVolume').valueAsNumber
            });
            setStatus('הגדרות Spotify נשמרו.');
        } catch (error) {
            setStatus('לא ניתן לשמור הגדרות. בדקו את המכשיר ורשימת ברירת המחדל.');
        }
    });
    document.getElementById('spotifySaveCustomer').addEventListener('click', async () => {
        const clientId = customerPicker.getSelected();
        if (!clientId) {
            setStatus('בחרו לקוח מתוצאות החיפוש.');
            return;
        }
        try {
            await api('customer-playlist', {
                clientId,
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
    window.loadSpotify = load;
}());
