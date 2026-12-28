(function () {
    async function request(path) {
        const response = await fetch('/manage/personal/' + path, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Customer request failed (${response.status})`);
        return response.json();
    }

    window.createCustomerPicker = function ({ input, results, status, search, onSelect = () => {}, onInput = () => {} }) {
        let selected = null;
        let sequence = 0;
        let timer;

        function setCustomer(customer) {
            clearTimeout(timer);
            sequence++;
            selected = customer ? Number(customer.id) : null;
            input.value = customer ? customer.name + (customer.nick && customer.nick !== customer.name ? ` (${customer.nick})` : '') : '';
            results.replaceChildren();
        }

        input.addEventListener('input', () => {
            clearTimeout(timer);
            const current = ++sequence;
            selected = null;
            const query = input.value.trim();
            results.replaceChildren();
            status.textContent = '';
            onInput();
            if (query.length < 2) return;
            timer = setTimeout(async () => {
                try {
                    const customers = await (search ? search(query) : request('customers?q=' + encodeURIComponent(query)));
                    if (current !== sequence) return;
                    if (!Array.isArray(customers)) throw new Error('Invalid customer search response');
                    if (!customers.length) results.textContent = 'לא נמצאו משתמשים.';
                    for (const customer of customers) {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.textContent = customer.name + (customer.nick && customer.nick !== customer.name ? ` (${customer.nick})` : '');
                        button.onclick = () => {
                            setCustomer(customer);
                            onSelect(selected);
                        };
                        results.append(button);
                    }
                } catch (error) {
                    if (current !== sequence) return;
                    console.error('Customer search failed');
                    status.textContent = 'חיפוש המשתמשים נכשל.';
                }
            }, 250);
        });

        return {
            getSelected: () => selected,
            setCustomer,
            async load(id) {
                setCustomer(null);
                if (!id) return;
                const current = sequence;
                input.value = 'טוען משתמש...';
                try {
                    const customer = await request('customers/' + encodeURIComponent(id));
                    if (current !== sequence) return;
                    if (Number(customer.id) !== Number(id) || typeof customer.name !== 'string') throw new Error('Invalid customer response');
                    setCustomer(customer);
                } catch (error) {
                    if (current !== sequence) return;
                    console.error('Customer lookup failed');
                    status.textContent = 'לא ניתן לטעון את המשתמש. בחרו משתמש מחדש או נקו את השדה.';
                }
            }
        };
    };
}());
