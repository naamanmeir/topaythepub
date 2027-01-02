(function (root) {
    'use strict';

    const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

    function infoCard(labels, profile, look, scores = '') {
        const chip = (label, value) => `<span class="userInfoChip"><span>${esc(label)}</span> <b>${esc(value)}</b></span>`;
        const initial = Array.from(String(profile.name ?? '').trim())[0] || '';
        return `<div class="windowTop userInfoCard" data-buttons="${esc(look.buttons)}" data-info="${esc(look.info)}" data-text="${esc(look.text)}">
            <span class="userAvatar" aria-hidden="true">${esc(initial)}</span>
            <div class="userInfoWho">
            <b class="userInfoName" aria-label="${esc(labels.userPageName)} ${esc(profile.name)}">${esc(profile.name)}</b>
            <div class="userInfoChips">${chip(labels.userPageAccount, profile.account)}${
            look.showId ? chip(labels.userPageId, profile.id) : ''}</div>${scores}</div></div>`;
    }

    function historyTable(labels, orders, look) {
        const rows = look.history === 'rows';
        const idHead = look.showOrderId ? `<th>${esc(labels.userPageTableId)}</th>` : '';
        const head = rows
            ? `<th>${esc(labels.userPageTableDetails)}</th><th>${esc(labels.userPageTableSum)}</th>${idHead}`
            : `<th>${esc(labels.userPageTableSign)}</th><th>${esc(labels.userPageTableSum)}</th>
                <th>${esc(labels.userPageTableDetails)}</th><th>${esc(labels.userPageTableDate)}</th>${idHead}`;
        const body = orders.map((order, index) => {
            const signed = Number(order.sign) === 1;
            const sign = esc(signed ? labels.userPageOrderSignYes : labels.userPageOrderSignNo);
            const time = esc(String(order.time ?? '').replace(/^(\d{4})-(\d\d)-(\d\d) /, '$3.$2.$1, '));
            const info = esc(String(order.info ?? '').replace(/[\s,]+$/, ''));
            const id = look.showOrderId ? `<td class="orderNumber">${esc(order.id)}</td>` : '';
            const cells = rows
                ? `<td class="orderDetails">${info}<small class="orderWhen">${time}</small></td>
                    <td class="orderSum">${esc(order.sum)}${sign ? ` <span class="orderMark">${sign}</span>` : ''}</td>${id}`
                : `<td>${sign}</td><td class="orderSum">${esc(order.sum)}</td><td class="orderDetails">${info}</td><td>${time}</td>${id}`;
            return `<tr class="${index % 2 ? 'tableOdd' : 'tableEven'} ${signed ? 'orderSignYes' : 'orderSignNo'}">${cells}</tr>`;
        }).join('');
        return `<div id="userInfoTableDiv" class="userInfoTableDiv">
            <table id="userInfoTable" class="userInfoTable" data-history="${esc(look.history)}"><tbody>
            <tr class="tableHead">${head}</tr>${body}</tbody></table></div>`;
    }

    function filterOrders(orders, { search = '', from = '', to = '' } = {}) {
        const query = search.trim().toLocaleLowerCase();
        return orders.filter(order => {
            const day = String(order.time ?? '').slice(0, 10);
            if ((from || to) && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
            return (!query || `${order.info ?? ''} ${order.id}`.toLocaleLowerCase().includes(query)) &&
                (!from || day >= from) && (!to || day <= to);
        });
    }

    function summary(orders) {
        const cents = orders.reduce((result, order) => {
            const amount = Math.round(Number(order.sum) * 100);
            if (amount > 0) result.spent += amount;
            if (amount < 0) result.credits -= amount;
            return result;
        }, { spent: 0, credits: 0 });
        return { count: orders.length, spent: cents.spent / 100, credits: cents.credits / 100 };
    }

    const api = { infoCard, historyTable, filterOrders, summary };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.userAccount = api;
}(typeof window === 'undefined' ? {} : window));
