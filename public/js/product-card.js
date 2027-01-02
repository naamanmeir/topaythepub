(function (root) {
    'use strict';

    const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
    const bindings = new WeakMap();
    const text = (element, value) => { if (element.textContent !== value) element.textContent = value; };
    function attribute(element, name, value) {
        if (element.getAttribute(name) === value) return;
        if (value === null) element.removeAttribute(name);
        else element.setAttribute(name, value);
    }
    function selected(element, name, value) {
        if (element.classList.contains(name) !== value) element.classList.toggle(name, value);
    }

    function buildHtml(product, labels) {
        return `<button type="button" class="item${product.image ? ' has-image' : ''}" id="item${esc(product.id)}"
            data-product-id="${esc(product.id)}" aria-label="${esc(labels.add)}: ${esc(product.name)}" aria-disabled="false">
            ${product.image ? `<img src="${esc(product.image)}" alt="" loading="lazy">` : ''}
            <itemName>${esc(product.name)}</itemName>
            <itemPrice>${product.price > 0 ? `${esc(labels.currency)}${esc(product.price)}` : ''}</itemPrice>
            <span class="itemDec" role="button" tabindex="0" aria-label="${esc(labels.remove)}: ${esc(product.name)}">−</span>
            <span class="itemAdd" aria-hidden="true">+</span>
            <span class="itemCount" id="itemCount${esc(product.id)}" aria-live="polite"></span>
        </button>`;
    }

    function create(document, product, labels) {
        const template = document.createElement('template');
        template.innerHTML = buildHtml(product, labels);
        return document.adoptNode(template.content.firstElementChild);
    }

    function quantity(card, amount, disabled = false) {
        const count = card.querySelector('.itemCount');
        const data = card.ownerDocument.body.dataset;
        const removable = amount > 0 && data.cardsSteps !== 'on' && data.cardsRemove === 'on';
        text(count, amount ? String(amount) : '');
        selected(card, 'has-count', amount > 0);
        if (card.disabled !== disabled) card.disabled = disabled;
        attribute(card, 'aria-disabled', String(disabled));
        attribute(count, 'role', removable ? 'button' : null);
        attribute(count, 'tabindex', removable ? '0' : null);
        attribute(count, 'aria-label', removable ? `${card.querySelector('.itemDec').getAttribute('aria-label')} (${amount})` : null);
    }

    function update(card, product, labels, amount, disabled) {
        text(card.querySelector('itemName'), String(product.name));
        text(card.querySelector('itemPrice'), product.price > 0 ? `${labels.currency}${product.price}` : '');
        attribute(card, 'aria-label', `${labels.add}: ${product.name}`);
        attribute(card.querySelector('.itemDec'), 'aria-label', `${labels.remove}: ${product.name}`);
        let image = card.querySelector('img');
        if (product.image) {
            if (!image) {
                image = card.ownerDocument.createElement('img');
                image.alt = '';
                image.loading = 'lazy';
                card.insertBefore(image, card.firstElementChild);
            }
            attribute(image, 'src', product.image);
        } else if (image) image.remove();
        selected(card, 'has-image', Boolean(product.image));
        quantity(card, amount, disabled);
    }

    function render(container, products, labels, quantities = {}, disabled = false) {
        const existing = new Map(Array.from(container.children, card => [card.id, card]));
        let cursor = container.firstElementChild;
        for (const product of products) {
            const id = `item${product.id}`;
            const card = existing.get(id) || create(container.ownerDocument, product, labels);
            existing.delete(id);
            update(card, product, labels, quantities[product.id] || 0, disabled);
            if (card !== cursor) container.insertBefore(card, cursor);
            cursor = card.nextElementSibling;
        }
        existing.forEach(card => card.remove());
    }

    function bind(container, onAdd) {
        if (bindings.has(container)) {
            bindings.set(container, onAdd);
            return;
        }
        bindings.set(container, onAdd);
        container.addEventListener('click', event => {
            const card = event.target.closest?.('.item');
            if (!card || card.parentElement !== container || card.disabled || card.getAttribute('aria-disabled') === 'true') return;
            bindings.get(container)(Number(card.dataset.productId));
        });
    }

    const api = { buildHtml, create, quantity, render, bind };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.productCard = api;
}(typeof window === 'undefined' ? {} : window));
