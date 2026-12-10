const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('personal quantity control announces the count and removes one item', () => {
    const script = fs.readFileSync(require.resolve('../public/personal/personal.js'), 'utf8');
    const elements = [];
    const changes = [];
    const context = {
        cart: { 5: 2 },
        pending: null,
        busy: false,
        t: key => key,
        money: amount => String(amount),
        changeQuantity: (...args) => changes.push(args),
        document: {
            createElement(tag) {
                const element = {
                    tag, attributes: {}, children: [],
                    classList: { toggle() {} },
                    setAttribute(name, value) { this.attributes[name] = value; },
                    addEventListener() {},
                    append(...children) { this.children.push(...children); }
                };
                elements.push(element);
                return element;
            }
        }
    };
    vm.runInNewContext(script.slice(script.indexOf('function createProduct('), script.indexOf('function changeQuantity(')), context);
    context.createProduct({ id: 5, name: 'Tea', price: 2 });
    assert.equal(elements.some(element => element.className === 'favorite'), false);
    const count = elements.find(element => element.className === 'itemCount');
    assert.equal(count.textContent, '2');
    assert.equal(count.attributes['aria-label'], 'decrease: Tea (2)');
    assert.equal(count.hidden, false);
    let stopped = false;
    count.onclick({ stopPropagation() { stopped = true; } });
    assert.equal(stopped, true);
    assert.deepEqual(changes, [[5, -1]]);
});
