// Our own dropdown, message and question windows instead of the browser's.
// Every single-choice <select> is picked up automatically; uiAlert, uiConfirm and
// uiPrompt replace alert, confirm and prompt and must be awaited.
(function () {
    const words = () => document.documentElement.lang === 'en'
        ? { ok: 'OK', cancel: 'Cancel' }
        : { ok: 'אישור', cancel: 'ביטול' };

    const element = (tag, className, text) => {
        const node = document.createElement(tag);
        node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };

    const button = (className, text, onClick) => {
        const node = element('button', className, text);
        node.type = 'button';
        node.addEventListener('click', onClick);
        return node;
    };

    // `fill` builds the window and returns what should get the focus.
    function openWindow(className, fill) {
        return new Promise(resolve => {
            const dialog = element('dialog', `uiDialog ${className}`);
            dialog.dir = document.documentElement.dir || 'rtl';
            const panel = element('div', 'uiDialogPanel');
            dialog.appendChild(panel);
            let done = false;
            const finish = value => {
                if (done) return;
                done = true;
                dialog.close();
                dialog.remove();
                resolve(value);
            };
            const focus = fill(panel, finish, dialog);
            // The press that opened the window must not also act inside it.
            let pressed = false;
            dialog.addEventListener('pointerdown', () => { pressed = true; });
            dialog.addEventListener('click', event => {
                if (event.detail && !pressed) {
                    event.preventDefault();
                    event.stopPropagation();
                } else if (event.target === dialog) {
                    finish(null);
                }
            }, true);
            dialog.addEventListener('contextmenu', event => event.preventDefault());
            dialog.addEventListener('cancel', event => {
                event.preventDefault();
                event.stopPropagation();
                finish(null);
            });
            document.body.appendChild(dialog);
            dialog.showModal();
            focus?.focus();
            focus?.scrollIntoView?.({ block: 'nearest' });
        });
    }

    function ask(message, { question, input, danger } = {}) {
        return openWindow('uiMessage', (panel, finish, dialog) => {
            const text = element('p', 'uiDialogText', String(message));
            panel.appendChild(text);
            dialog.setAttribute('role', 'alertdialog');
            dialog.setAttribute('aria-label', String(message));
            let field;
            if (input !== undefined) {
                field = element('input', 'uiDialogInput');
                field.value = input;
                field.dir = 'auto';
                field.addEventListener('keydown', event => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        finish(field.value);
                    }
                });
                panel.appendChild(field);
            }
            const row = element('div', 'uiDialogButtons');
            const ok = button(danger ? 'uiDialogButton is-danger' : 'uiDialogButton is-main', words().ok,
                () => finish(field ? field.value : true));
            row.appendChild(ok);
            if (question) row.appendChild(button('uiDialogButton', words().cancel, () => finish(null)));
            panel.appendChild(row);
            return field || ok;
        });
    }

    window.uiAlert = message => ask(message).then(() => {});
    window.uiConfirm = (message, options) => ask(message, { ...options, question: true }).then(value => value === true);
    window.uiPrompt = (message, value = '') => ask(message, { question: true, input: value });

    // A list of actions. Each runs inside its own tap, so it may open a file chooser.
    window.uiChoose = items => openWindow('uiPicker', (panel, finish) => {
        const list = element('div', 'uiPickerList');
        for (const item of items) {
            list.appendChild(button('uiPickerOption', item.label, () => {
                finish(null);
                item.run();
            }));
        }
        panel.append(list, button('uiDialogButton', words().cancel, () => finish(null)));
        return list.firstElementChild;
    });

    let picking = false;
    async function pick(select) {
        if (picking) return;
        picking = true;
        select.focus({ preventScroll: true });
        const choice = await openWindow('uiPicker', (panel, finish, dialog) => {
            const name = select.getAttribute('aria-label') || select.labels?.[0]?.textContent.trim().split('\n')[0];
            if (name) dialog.setAttribute('aria-label', name);
            const list = element('div', 'uiPickerList');
            list.setAttribute('role', 'listbox');
            let group = null;
            let selected;
            for (const option of select.options) {
                if (option.hidden) continue;
                const heading = option.parentElement.tagName === 'OPTGROUP' ? option.parentElement.label : null;
                if (heading && heading !== group) list.appendChild(element('div', 'uiPickerGroup', heading));
                group = heading;
                const row = button('uiPickerOption', option.label, () => finish(option.index));
                row.setAttribute('role', 'option');
                row.setAttribute('aria-selected', String(option.selected));
                row.disabled = option.matches(':disabled');
                row.style.fontFamily = option.style.fontFamily;
                if (option.selected) selected = row;
                list.appendChild(row);
            }
            list.addEventListener('keydown', event => {
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                event.preventDefault();
                const rows = [...list.querySelectorAll('button:not(:disabled)')];
                const step = event.key === 'ArrowDown' ? 1 : -1;
                rows[(rows.indexOf(document.activeElement) + step + rows.length) % rows.length]?.focus();
            });
            panel.append(list, button('uiDialogButton', words().cancel, () => finish(null)));
            return selected || list.querySelector('button:not(:disabled)');
        });
        picking = false;
        if (choice === null || choice === select.selectedIndex) return;
        select.selectedIndex = choice;
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
    }

    const selectOf = event => {
        const select = event.target.closest?.('select');
        return select && !select.matches(':disabled') && !select.multiple && select.size <= 1 ? select : null;
    };
    const open = (event, select) => {
        event.preventDefault();
        pick(select);
    };

    let touch = null;
    document.addEventListener('touchstart', event => {
        touch = selectOf(event) && event.touches.length === 1 ? event.touches[0] : null;
    }, { capture: true, passive: true });
    // Cancelling the tap keeps the phone's own list closed; a scroll is left alone.
    document.addEventListener('touchend', event => {
        const select = selectOf(event);
        const end = event.changedTouches[0];
        if (select && touch && event.cancelable &&
            Math.hypot(end.clientX - touch.clientX, end.clientY - touch.clientY) < 10) open(event, select);
        touch = null;
    }, { capture: true, passive: false });
    document.addEventListener('mousedown', event => {
        const select = selectOf(event);
        if (select && !event.button) open(event, select);
    }, true);
    document.addEventListener('keydown', event => {
        const select = selectOf(event);
        if (select && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) open(event, select);
    }, true);
}());
