const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('order review presents back before confirm', () => {
    const html = fs.readFileSync(require.resolve('../public/personal/index.html'), 'utf8');
    const review = html.split('<section id="review"')[1].split('</section>')[0];
    assert.deepEqual([...review.matchAll(/<button id="([^"]+)"/g)].map(match => match[1]),
        ['cancelReview', 'confirmOrder']);
});

function environment() {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const elements = { divContent: { hidden: false }, review: { hidden: false }, notice: { textContent: '' } };
    const context = {
        productRequestSequence: 0,
        client: { id: 1 },
        cart: { 1: 2, 2: 1 },
        pending: null,
        products: [{ id: 1, price: 2 }, { id: 2, price: 3 }],
        $: id => elements[id],
        t: key => key,
        showNotice: text => { elements.notice.textContent = text; },
        renderShop: () => {},
        api: async () => []
    };
    vm.runInNewContext(script.slice(script.indexOf('async function refreshPersonalProducts()'), script.indexOf('function queueProductRefresh()')), context);
    return { context, elements };
}

test('live product changes preserve unaffected cart items and require review for price or availability changes', async () => {
    const { context, elements } = environment();
    context.api = async () => [{ id: 1, price: 2 }, { id: 2, price: 3 }, { id: 3, price: 1 }];
    await context.refreshPersonalProducts();
    assert.deepEqual(context.cart, { 1: 2, 2: 1 });
    assert.equal(elements.review.hidden, false);
    context.api = async () => [{ id: 1, price: 4 }];
    await context.refreshPersonalProducts();
    assert.deepEqual(context.cart, { 1: 2 });
    assert.equal(elements.review.hidden, true);
    assert.equal(elements.notice.textContent, 'changed');
});

test('pending orders are preserved and stale product responses cannot overwrite newer results', async () => {
    const { context } = environment();
    context.pending = { requestId: 'pending' };
    let resolveOlder;
    context.api = () => new Promise(resolve => { resolveOlder = resolve; });
    const older = context.refreshPersonalProducts();
    context.api = async () => [{ id: 1, price: 4 }];
    await context.refreshPersonalProducts();
    resolveOlder([{ id: 1, price: 2 }, { id: 2, price: 3 }]);
    await older;
    assert.deepEqual(context.cart, { 1: 2, 2: 1 });
    assert.equal(context.pending.requestId, 'pending');
    assert.deepEqual(context.products, [{ id: 1, price: 4 }]);
});
