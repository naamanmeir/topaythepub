(function (root) {
    'use strict';

    const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

    function complete(client, ui, { name, items, total }) {
        const rows = items.map(item =>
            `<li><span>${esc(item.name)}</span><strong>× ${esc(item.quantity)}</strong></li>`).join('');
        return `<div class="orderSuccess">
            <svg class="orderSuccessCheck" viewBox="0 0 52 52" aria-hidden="true">
                <circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/>
            </svg>
            <h2>${esc(client.orderResponse5)}</h2>
            <p class="orderSuccessAccount">${esc(client.orderResponse4)} <strong>${esc(name)}</strong></p>
            <p class="orderSuccessLabel">${esc(client.orderResponse1)}</p>
            <ul>${rows}</ul>
            <p class="orderSuccessTotal"><span>${esc(client.orderResponse2)}</span>
                <strong>${esc(ui.orderConfirmCurrency)}${esc(total)}</strong><span>${esc(client.orderResponse3)}</span></p>
            <span class="orderSuccessTimer"></span>
        </div>`;
    }

    function itemRows(info) {
        // Product names may contain commas; split only after an order quantity.
        return String(info ?? '').replace(/,\s*$/, '').split(/(?<= - \d+), /).map(line => {
            const [, item = line, quantity] = line.match(/^(.*) - (\d+)$/) || [];
            return `<li><span>${esc(item)}</span>${quantity ? `<strong>× ${quantity}</strong>` : ''}</li>`;
        }).join('');
    }

    function deleted(client, ui, { name, clientId, info, total }) {
        const rows = itemRows(info);
        return `<div class="orderSuccess orderRemoved">
            <svg class="orderSuccessCheck" viewBox="0 0 52 52" aria-hidden="true">
                <circle cx="26" cy="26" r="24"/>
                <path d="M15 18h22M22 18v-4h8v4M18 18l2 21h12l2-21M23 24v9M29 24v9"/>
            </svg>
            <h2>${esc(client.orderDeleteResponse5)}</h2>
            <p class="orderSuccessLabel">${esc(client.orderDeleteResponse1)}</p><ul>${rows}</ul>
            <p class="orderSuccessTotal"><span>${esc(client.orderDeleteResponse2)}</span>
                <strong>${esc(ui.orderConfirmCurrency)}${esc(total)}</strong><span>${esc(client.orderDeleteResponse3)}</span></p>
            <p class="orderSuccessAccount">${esc(client.orderDeleteResponse4)} <strong>${esc(name)} (${esc(clientId)})</strong></p>
            <span class="orderSuccessTimer"></span>
        </div>`;
    }

    function deleteConfirm(client, ui, profile, order, canDelete = Number(order.sign) === 0) {
        const paid = Number(order.sign) !== 0;
        const back = !order.orderId || (paid && !canDelete) ? ui.deleteorderConfirmButtonBack : ui.deleteorderConfirmButtonNo;
        const details = order.orderId ? `
            ${paid && !canDelete ? `<p><b>${esc(client.orderDeletePaid)}</b></p>` : ''}
            <p class="orderConfirmLead">${esc(paid ? ui.deleteorderPaidDate : ui.deleteorderConfirmDate)} ${esc(order.time)}</p>
            <ul class="orderConfirmItems deleteConfirmItems">${itemRows(order.info)}</ul>
            <div class="orderConfirmTotal"><span>${esc(ui.deleteorderConfirmSum)}</span>
                <strong>${esc(ui.orderConfirmCurrency)}${esc(order.sum)}</strong></div>
            <p class="orderConfirmAccount">
                <span>${esc(ui.deleteorderConfirmClient)} <b>${esc(profile.name)}</b></span>
                <span>${esc(ui.deleteorderConfirmAccount)} <b>${esc(profile.account)}</b></span>
            </p>` : `<p>${esc(client.orderDeleteNone)}</p>`;
        return `<div id="deleteOrderConfirmWindow">
            <button type="button" id="deleteOrderConfirmCloseButton" aria-label="${esc(back)}">×</button>
            <header class="orderConfirmHeader"><h2 id="deleteOrderConfirmTitle">${esc(ui.deleteorderConfirmTitle)}</h2></header>
            ${details}<div id="windowButtons">
            <button type="button" id="deleteOrderConfirmButtonNo" class="windowButton yes">${esc(back)}</button>
            ${order.orderId && canDelete ? `<button type="button" id="deleteOrderConfirmButtonYes" class="windowButton no">${esc(ui.deleteorderConfirmButtonYes)}</button>` : ''}
        </div></div>`;
    }

    function bindDeleteConfirm(dialog, onCancel, onConfirm) {
        dialog.querySelector('#deleteOrderConfirmCloseButton').onclick = onCancel;
        dialog.querySelector('#deleteOrderConfirmButtonNo').onclick = onCancel;
        const confirm = dialog.querySelector('#deleteOrderConfirmButtonYes');
        if (confirm) confirm.onclick = onConfirm;
        dialog.oncancel = event => {
            event.preventDefault();
            onCancel();
        };
    }

    const api = { complete, deleted, deleteConfirm, bindDeleteConfirm };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.orderReceipt = api;
}(typeof window === 'undefined' ? {} : window));
