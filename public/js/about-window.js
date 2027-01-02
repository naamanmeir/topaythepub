// Opens the about window and runs its little games. It closes with ✕, the button at the
// bottom, a tap outside, Escape, the back button, or by itself when left alone.
(function () {
    const idleMs = 60000;
    let dialog;
    let idle;

    const close = () => dialog?.open && dialog.close();

    function restartIdle() {
        clearTimeout(idle);
        idle = setTimeout(close, idleMs);
    }

    const actions = {
        close,
        forum: () => { close(); callMessageBoard(); },
        style: () => { close(); openStylePicker(); },
        install: () => { close(); installApp(); },
        talk(button) {
            const lines = [...button.querySelectorAll('.aboutLines > span')];
            const now = lines.findIndex(line => !line.hidden);
            lines[now].hidden = true;
            lines[(now + 1) % lines.length].hidden = false;
        }
    };

    function pick(apple) {
        apple.classList.add('is-picked');
        apple.disabled = true;
        const apples = [...dialog.querySelectorAll('.aboutApple')];
        const picked = apples.filter(item => item.disabled).length;
        const score = dialog.querySelector('.aboutScore');
        const all = picked === apples.length;
        score.textContent = all ? score.dataset.done : `🧺 ${picked} / ${apples.length}`;
        dialog.querySelector('.aboutScene').classList.toggle('is-done', all);
        if (!all) return;
        const opened = dialog;
        setTimeout(() => {
            if (opened !== dialog || !opened.open) return;
            apples.forEach(item => {
                item.disabled = false;
                item.classList.remove('is-picked');
            });
            opened.querySelector('.aboutScene').classList.remove('is-done');
            score.textContent = score.dataset.hint;
        }, 2500);
    }

    window.openAbout = function (content) {
        dialog?.remove();
        dialog = document.createElement('dialog');
        dialog.className = 'aboutWindow';
        dialog.innerHTML = content;
        let pressedOutside = false;
        // The dialog itself is only hit on its backdrop; its content covers the rest.
        dialog.addEventListener('pointerdown', event => {
            restartIdle();
            pressedOutside = event.target === dialog;
        });
        dialog.addEventListener('click', event => {
            if (event.target === dialog) {
                if (pressedOutside) close();
                return;
            }
            const apple = event.target.closest('.aboutApple');
            if (apple) return pick(apple);
            const button = event.target.closest('[data-about]');
            if (button) actions[button.dataset.about](button);
        });
        dialog.addEventListener('keydown', restartIdle);
        const opened = dialog;
        dialog.addEventListener('close', () => {
            if (opened === dialog) clearTimeout(idle);
            opened.remove();
        });
        document.body.appendChild(dialog);
        dialog.showModal();
        restartIdle();
    };

    window.addEventListener('popstate', close);
}());
