(function (root) {
    'use strict';

    const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

    function parts(labels, profile, items, total) {
        const currency = esc(labels.orderConfirmCurrency);
        return {
            orderConfirmHeader: `<h2 id="orderConfirmTitle">${esc(labels.orderConfirmTitle)}</h2>
                <p class="orderConfirmHello">${esc(labels.orderConfirmHello)} <b>${esc(profile.nick)}</b> ${esc(labels.orderConfirmHelloSign)}</p>
                <p class="orderConfirmLead">${esc(labels.orderConfirmPleaseAprove)}</p>`,
            orderConfirmItems: items.map(item => `<li class="orderConfirmItem">
                <span class="orderConfirmImage">${item.image ? `<img src="${esc(item.image)}" alt="">` : ''}</span>
                <span class="orderConfirmDetails">
                    <strong>${esc(item.quantity)} × ${esc(item.name)}</strong>
                    <small>${esc(labels.orderConfirmPrice)} ${currency}${esc(item.price)}</small>
                </span>
                <strong class="orderConfirmLineSum">${currency}${esc(item.sum)}</strong>
            </li>`).join(''),
            orderConfirmTotal: `<span>${esc(labels.orderConfirmTotalSum)}</span><strong>${currency}${esc(total)}</strong>`,
            orderConfirmAccount: `<span>${esc(labels.orderConfirmToName)} <b>${esc(profile.name)}</b></span>
                <span>${esc(labels.orderConfirmToAccount)} <b>${esc(profile.account)}</b></span>`
        };
    }

    function buildHtml(labels, profile, items, total) {
        const content = parts(labels, profile, items, total);
        return `<div id="OrderConfirmWindow">
            <button type="button" id="orderConfirmCloseButton" aria-label="${esc(labels.orderConfirmButtonNo)}">×</button>
            <header class="orderConfirmHeader">${content.orderConfirmHeader}</header>
            <ul class="orderConfirmItems">${content.orderConfirmItems}</ul>
            <div class="orderConfirmTotal">${content.orderConfirmTotal}</div>
            <p class="orderConfirmAccount">${content.orderConfirmAccount}</p>
            <div id="windowButtons">
                <button type="button" id="orderConfirmButtonYes" class="windowButton yes">${esc(labels.orderConfirmButtonYes)}</button>
                <button type="button" id="orderConfirmButtonNo" class="windowButton no">${esc(labels.orderConfirmButtonNo)}</button>
            </div>
        </div>`;
    }

    function update(dialog, labels, profile, items, total) {
        for (const [className, html] of Object.entries(parts(labels, profile, items, total))) {
            dialog.querySelector(`.${className}`).innerHTML = html;
        }
        dialog.querySelector('#orderConfirmCloseButton').setAttribute('aria-label', labels.orderConfirmButtonNo);
        dialog.querySelector('#orderConfirmButtonYes').textContent = labels.orderConfirmButtonYes;
        dialog.querySelector('#orderConfirmButtonNo').textContent = labels.orderConfirmButtonNo;
    }

    const api = { buildHtml, update };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.orderConfirm = api;
}(typeof window === 'undefined' ? {} : window));
