const { escapeHtml } = require('../messageBoard/boardTools');

exports.buildHtml = function (messageClient, messageUi, { name, clientId, info, total }) {
    // Orders are stored as "item - 2, item - 1, "; item names may contain commas.
    const rows = String(info ?? '').replace(/,\s*$/, '').split(/(?<= - \d+), /).map(line => {
        const [, item = line, quantity] = line.match(/^(.*) - (\d+)$/) || [];
        return `<li><span>${escapeHtml(item)}</span>${quantity ? `<strong>× ${quantity}</strong>` : ''}</li>`;
    }).join('');
    return `
        <div class="orderSuccess orderRemoved">
            <svg class="orderSuccessCheck" viewBox="0 0 52 52" aria-hidden="true">
                <circle cx="26" cy="26" r="24"/>
                <path d="M15 18h22M22 18v-4h8v4M18 18l2 21h12l2-21M23 24v9M29 24v9"/>
            </svg>
            <h2>${messageClient.orderDeleteResponse5}</h2>
            <p class="orderSuccessLabel">${messageClient.orderDeleteResponse1}</p>
            <ul>${rows}</ul>
            <p class="orderSuccessTotal">
                <span>${messageClient.orderDeleteResponse2}</span>
                <strong>${messageUi.orderConfirmCurrency}${escapeHtml(total)}</strong>
                <span>${messageClient.orderDeleteResponse3}</span>
            </p>
            <p class="orderSuccessAccount">${messageClient.orderDeleteResponse4} <strong>${escapeHtml(name)} (${escapeHtml(clientId)})</strong></p>
            <span class="orderSuccessTimer"></span>
        </div>`;
};
