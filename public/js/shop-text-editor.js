(function () {
    const form = document.getElementById('shopTextForm');
    const fields = document.getElementById('shopTextFields');
    const status = document.getElementById('shopTextStatus');
    const keys = ['placeholderHe', 'placeholderFocusHe', 'emptyOrderHe', 'unknownNameHe',
        'placeholderEn', 'placeholderFocusEn', 'emptyOrderEn', 'unknownNameEn'];
    let loaded = false;
    async function load() {
        if (loaded && !window.confirm('לטעון מחדש ולבטל שינויים שלא נשמרו?')) return;
        fields.disabled = true;
        try {
            const response = await fetch('/manage/shop-text', { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const data = await response.json();
            keys.forEach(key => { form.elements[key].value = data[key]; });
            fields.disabled = false;
            loaded = true;
            status.textContent = '';
        } catch (error) {
            console.error('Unable to load shop text:', error);
            status.textContent = 'לא ניתן לטעון טקסט. נסו לטעון מחדש.';
        }
    }
    form.addEventListener('submit', async event => {
        event.preventDefault();
        fields.disabled = true;
        try {
            const body = Object.fromEntries(keys.map(key => [key, form.elements[key].value]));
            const response = await fetch('/manage/shop-text', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const data = await response.json();
            keys.forEach(key => { form.elements[key].value = data[key]; });
            status.textContent = 'הטקסט נשמר.';
        } catch (error) {
            console.error('Unable to save shop text:', error);
            status.textContent = 'שמירת הטקסט נכשלה.';
        } finally {
            fields.disabled = false;
        }
    });
    document.getElementById('shopTextReload').addEventListener('click', load);
    load();
}());
