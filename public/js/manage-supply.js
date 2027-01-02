'use strict';

(() => {
    const root = document.getElementById('supplyWorkspace');
    const status = document.getElementById('supplyStatus');
    const form = id => document.getElementById(id);
    let data;
    let busy = false;
    function controls() {
        root.querySelectorAll('input, select, button').forEach(element => { element.disabled = busy || !data; });
        root.setAttribute('aria-busy', String(busy));
    }
    function message(value, error = false) {
        status.textContent = value;
        status.dataset.error = String(error);
    }
    async function request(path, body) {
        const response = await fetch('/manage/supply' + path, body === undefined ? { cache: 'no-store' } : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'הפעולה נכשלה');
        return result;
    }
    function cell(row, value) {
        const td = document.createElement('td');
        td.textContent = value ?? '';
        row.appendChild(td);
        return td;
    }
    function button(container, label, action) {
        const element = document.createElement('button');
        element.type = 'button';
        element.textContent = label;
        element.addEventListener('click', action);
        container.appendChild(element);
    }
    function options(select, rows, key, label) {
        const selected = select.value;
        select.replaceChildren();
        const empty = document.createElement('option');
        empty.value = '';
        empty.textContent = 'בחירה';
        select.appendChild(empty);
        for (const row of rows) {
            const option = document.createElement('option');
            option.value = row[key];
            option.textContent = row[label];
            select.appendChild(option);
        }
        select.value = selected;
    }
    function render() {
        const itemRows = form('supplyItems');
        const supplierRows = form('supplySuppliers');
        const deliveryRows = form('supplyDeliveries');
        const recipeRows = form('supplyRecipes');
        for (const body of [itemRows, supplierRows, deliveryRows, recipeRows]) body.replaceChildren();
        for (const item of data.items) {
            const row = document.createElement('tr');
            const low = Number(item.quantity) <= Number(item.minimum);
            if (low) row.classList.add('supply-low');
            cell(row, low ? `${item.name} · מלאי נמוך` : item.name);
            cell(row, `${item.quantity} ${item.unit}`);
            cell(row, item.minimum);
            const controls = cell(row, '');
            const input = document.createElement('input');
            input.type = 'number';
            input.step = '0.001';
            input.setAttribute('aria-label', `שינוי כמות ${item.name}`);
            controls.appendChild(input);
            button(controls, 'עדכון', () => action(async () => {
                if (!input.value) throw new Error('יש להזין שינוי כמות');
                await request('/adjust', { id: item.id, quantity: input.value });
            }));
            button(cell(row, ''), 'עריכה', () => {
                const fields = form('supplyItemForm').elements;
                for (const key of ['id', 'name', 'unit', 'minimum']) fields[key].value = item[key];
                fields.name.focus();
            });
            itemRows.appendChild(row);
        }
        for (const supplier of data.suppliers) {
            const row = document.createElement('tr');
            for (const key of ['name', 'phone', 'email']) cell(row, supplier[key]);
            button(cell(row, ''), 'עריכה', () => {
                const fields = form('supplySupplierForm').elements;
                for (const key of ['id', 'name', 'phone', 'email']) fields[key].value = supplier[key];
                fields.name.focus();
            });
            supplierRows.appendChild(row);
        }
        for (const delivery of data.deliveries) {
            const row = document.createElement('tr');
            for (const value of [new Date(delivery.received_at).toLocaleString('he-IL'), delivery.item_name,
                delivery.supplier_name, `${delivery.quantity} ${delivery.unit}`, delivery.cost]) cell(row, value);
            deliveryRows.appendChild(row);
        }
        const items = new Map(data.items.map(item => [Number(item.id), item]));
        const products = new Map(data.products.map(product => [Number(product.itemid), product]));
        for (const recipe of data.recipes) {
            const row = document.createElement('tr');
            cell(row, products.get(Number(recipe.product_id))?.itemname || `#${recipe.product_id}`);
            const item = items.get(Number(recipe.item_id));
            cell(row, item?.name || `#${recipe.item_id}`);
            cell(row, `${recipe.quantity} ${item?.unit || ''}`);
            button(cell(row, ''), 'הסרה', () => action(() => request('/recipe', {
                productId: recipe.product_id, itemId: recipe.item_id, quantity: '0'
            })));
            recipeRows.appendChild(row);
        }
        const delivery = form('supplyDeliveryForm').elements;
        const recipe = form('supplyRecipeForm').elements;
        options(delivery.itemId, data.items, 'id', 'name');
        options(delivery.supplierId, data.suppliers, 'id', 'name');
        options(recipe.itemId, data.items, 'id', 'name');
        options(recipe.productId, data.products, 'itemid', 'itemname');
        form('supplyCounting').checked = data.counting;
    }
    async function load() {
        data = await request('');
        render();
    }
    async function action(fn) {
        if (busy) return;
        busy = true;
        controls();
        try {
            await fn();
            await load();
            message('נשמר.');
        } catch (error) {
            message(error.message, true);
        } finally {
            busy = false;
            controls();
        }
    }
    for (const [id, path] of [['supplyItemForm', '/item'], ['supplySupplierForm', '/supplier'],
        ['supplyDeliveryForm', '/delivery'], ['supplyRecipeForm', '/recipe']]) {
        const element = form(id);
        element.addEventListener('submit', event => {
            event.preventDefault();
            const values = Object.fromEntries(new FormData(element));
            action(async () => {
                await request(path, values);
                element.reset();
                if (element.elements.id) element.elements.id.value = '';
            });
        });
        element.addEventListener('reset', () => { if (element.elements.id) element.elements.id.value = ''; });
    }
    form('supplyCounting').addEventListener('change', async event => {
        if (busy) {
            event.target.checked = data.counting;
            return;
        }
        if (event.target.checked && !await window.uiConfirm('להפעיל ספירה? מוצרים ללא קישור אינם מפחיתים מלאי.')) {
            event.target.checked = data.counting;
            return;
        }
        action(async () => {
            try { await request('/counting', { enabled: event.target.checked }); }
            catch (error) { event.target.checked = data.counting; throw error; }
        });
    });
    window.loadSupply = async () => {
        if (busy) return;
        busy = true;
        controls();
        try { await load(); message(''); }
        catch (error) { message(error.message, true); }
        finally { busy = false; controls(); }
    };
    controls();
})();
