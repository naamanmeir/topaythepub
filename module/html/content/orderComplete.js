const { escapeHtml } = require('../messageBoard/boardTools');

exports.buildHtml = function (messageClient, messageUi, { name, items, total }) {
    const rows = items.map(item =>
        `<li><span>${escapeHtml(item.name)}</span><strong>× ${escapeHtml(item.quantity)}</strong></li>`).join('');
    return `
        <div class="orderSuccess">
            <svg class="orderSuccessCheck" viewBox="0 0 52 52" aria-hidden="true">
                <circle cx="26" cy="26" r="24"/>
                <path d="M15 27l7 7 15-16"/>
            </svg>
            <h2>${messageClient.orderResponse5}</h2>
            <p class="orderSuccessAccount">${messageClient.orderResponse4} <strong>${escapeHtml(name)}</strong></p>
            <p class="orderSuccessLabel">${messageClient.orderResponse1}</p>
            <ul>${rows}</ul>
            <p class="orderSuccessTotal">
                <span>${messageClient.orderResponse2}</span>
                <strong>${messageUi.orderConfirmCurrency}${escapeHtml(total)}</strong>
                <span>${messageClient.orderResponse3}</span>
            </p>
            <span class="orderSuccessTimer"></span>
        </div>`;
};
