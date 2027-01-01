'use strict';

function createSupplyStore(pool, orderTable, productTable) {
    const table = suffix => {
        if (!orderTable) throw new Error('Orders table is not configured');
        return '`' + (orderTable + '_supply_' + suffix).replace(/`/g, '``') + '`';
    };
    const products = '`' + String(productTable || '').replace(/`/g, '``') + '`';
    const items = table('items');
    const suppliers = table('suppliers');
    const deliveries = table('deliveries');
    const recipes = table('recipes');
    const consumption = table('consumption');
    const settings = table('settings');

    const schema = [
        `CREATE TABLE IF NOT EXISTS ${items} (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL, unit VARCHAR(30) NOT NULL,
            quantity DECIMAL(14,3) NOT NULL DEFAULT 0, minimum DECIMAL(14,3) NOT NULL DEFAULT 0) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS ${suppliers} (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL, phone VARCHAR(50) NOT NULL DEFAULT '', email VARCHAR(150) NOT NULL DEFAULT '')
            ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS ${deliveries} (id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
            item_id INT NOT NULL, supplier_id INT NOT NULL, quantity DECIMAL(14,3) NOT NULL,
            cost DECIMAL(14,2) NOT NULL, received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX (item_id), INDEX (supplier_id)) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS ${recipes} (product_id INT NOT NULL, item_id INT NOT NULL,
            quantity DECIMAL(14,3) NOT NULL, PRIMARY KEY (product_id, item_id)) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS ${consumption} (order_id BIGINT NOT NULL, item_id INT NOT NULL,
            quantity DECIMAL(14,3) NOT NULL, PRIMARY KEY (order_id, item_id)) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS ${settings} (id INT NOT NULL PRIMARY KEY, counting TINYINT NOT NULL DEFAULT 0) ENGINE=InnoDB`,
        `INSERT IGNORE INTO ${settings} (id, counting) VALUES (1, 0)`
    ];
    const invalid = message => Object.assign(new Error(message), { status: 400 });
    const missing = message => Object.assign(new Error(message), { status: 404 });
    function text(value, max, required = true) {
        if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f]/.test(value) || (required && !value.trim())) throw invalid('ערך טקסט לא תקין');
        return value.trim();
    }
    function id(value) {
        const n = Number(value);
        if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647) throw invalid('מזהה לא תקין');
        return n;
    }
    function amount(value, decimals = 3, allowNegative = false) {
        if (typeof value !== 'string' && typeof value !== 'number') throw invalid('כמות לא תקינה');
        const str = String(value).trim();
        if (!new RegExp(`^${allowNegative ? '-?' : ''}\\d{1,9}(?:\\.\\d{1,${decimals}})?$`).test(str)) throw invalid('כמות לא תקינה');
        return str;
    }
    async function transaction(fn) {
        const connection = await pool.getConnection();
        let started = false;
        try {
            await connection.beginTransaction();
            started = true;
            const result = await fn(connection);
            await connection.commit();
            started = false;
            return result;
        } catch (error) {
            if (started) await connection.rollback();
            throw error;
        } finally { connection.release(); }
    }
    async function list() {
        const [itemRows, supplierRows, deliveryRows, recipeRows, productRows, settingRows] = await Promise.all([
            pool.query(`SELECT id, name, unit, quantity, minimum FROM ${items} ORDER BY name, id`),
            pool.query(`SELECT id, name, phone, email FROM ${suppliers} ORDER BY name, id`),
            pool.query(`SELECT d.id, d.quantity, d.cost, d.received_at, i.name AS item_name, i.unit,
                s.name AS supplier_name FROM ${deliveries} d JOIN ${items} i ON i.id = d.item_id
                JOIN ${suppliers} s ON s.id = d.supplier_id ORDER BY d.id DESC LIMIT 100`),
            pool.query(`SELECT product_id, item_id, quantity FROM ${recipes} ORDER BY product_id, item_id`),
            pool.query(`SELECT itemid, itemname FROM ${products} ORDER BY itemname, itemid`),
            pool.query(`SELECT counting FROM ${settings} WHERE id = 1`)
        ]);
        if (!settingRows.length) throw new Error('Supply settings not initialized');
        return { items: itemRows, suppliers: supplierRows, deliveries: deliveryRows.map(row => ({ ...row, id: String(row.id) })), recipes: recipeRows,
            products: productRows, counting: Number(settingRows[0].counting) === 1 };
    }
    async function saveItem(data) {
        const name = text(data.name, 100);
        const unit = text(data.unit, 30);
        const minimum = amount(data.minimum);
        if (data.id !== undefined && data.id !== null && data.id !== '') {
            const result = await pool.query(`UPDATE ${items} SET name = ?, unit = ?, minimum = ? WHERE id = ?`,
                [name, unit, minimum, id(data.id)]);
            if (!result.affectedRows) throw missing('הפריט לא נמצא');
        } else {
            await pool.query(`INSERT INTO ${items} (name, unit, minimum) VALUES (?, ?, ?)`, [name, unit, minimum]);
        }
    }
    async function adjust(data) {
        const itemId = id(data.id);
        const quantity = amount(data.quantity, 3, true);
        if (Number(quantity) === 0) throw invalid('יש להזין שינוי שאינו אפס');
        const result = await pool.query(`UPDATE ${items} SET quantity = quantity + ? WHERE id = ?`, [quantity, itemId]);
        if (!result.affectedRows) throw missing('הפריט לא נמצא');
    }
    async function saveSupplier(data) {
        const name = text(data.name, 100);
        const phone = text(data.phone, 50, false);
        const email = text(data.email, 150, false);
        if (data.id !== undefined && data.id !== null && data.id !== '') {
            const result = await pool.query(`UPDATE ${suppliers} SET name = ?, phone = ?, email = ? WHERE id = ?`,
                [name, phone, email, id(data.id)]);
            if (!result.affectedRows) throw missing('הספק לא נמצא');
        } else await pool.query(`INSERT INTO ${suppliers} (name, phone, email) VALUES (?, ?, ?)`, [name, phone, email]);
    }
    async function receive(data) {
        const itemId = id(data.itemId);
        const supplierId = id(data.supplierId);
        const quantity = amount(data.quantity);
        const cost = amount(data.cost, 2);
        if (Number(quantity) <= 0) throw invalid('כמות המשלוח חייבת להיות חיובית');
        await transaction(async connection => {
            const found = await connection.query(`SELECT id FROM ${suppliers} WHERE id = ? FOR UPDATE`, [supplierId]);
            if (!found.length) throw missing('הספק לא נמצא');
            const result = await connection.query(`UPDATE ${items} SET quantity = quantity + ? WHERE id = ?`, [quantity, itemId]);
            if (!result.affectedRows) throw missing('הפריט לא נמצא');
            await connection.query(`INSERT INTO ${deliveries} (item_id, supplier_id, quantity, cost) VALUES (?, ?, ?, ?)`,
                [itemId, supplierId, quantity, cost]);
        });
    }
    async function saveRecipe(data) {
        const productId = id(data.productId);
        const itemId = id(data.itemId);
        const quantity = amount(data.quantity);
        if (Number(quantity) === 0) {
            const result = await pool.query(`DELETE FROM ${recipes} WHERE product_id = ? AND item_id = ?`, [productId, itemId]);
            if (!result.affectedRows) throw missing('הקישור לא נמצא');
            return;
        }
        await transaction(async connection => {
            const product = await connection.query(`SELECT itemid FROM ${products} WHERE itemid = ? FOR UPDATE`, [productId]);
            const item = await connection.query(`SELECT id FROM ${items} WHERE id = ? FOR UPDATE`, [itemId]);
            if (!product.length || !item.length) throw missing('המוצר או הפריט לא נמצאו');
            await connection.query(`INSERT INTO ${recipes} (product_id, item_id, quantity) VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE quantity = VALUES(quantity)`, [productId, itemId, quantity]);
        });
    }
    async function setCounting(data) {
        if (typeof data.enabled !== 'boolean') throw invalid('מצב ספירה לא תקין');
        if (data.enabled) {
            const names = [orderTable, productTable, ...['items', 'suppliers', 'deliveries', 'recipes', 'consumption', 'settings']
                .map(suffix => orderTable + '_supply_' + suffix)];
            const engines = await pool.query(`SELECT TABLE_NAME AS tableName, ENGINE AS engine FROM information_schema.TABLES
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${names.map(() => '?').join(', ')})`, names);
            if (engines.length !== names.length || engines.some(row => String(row.engine).toLowerCase() !== 'innodb')) {
                throw Object.assign(new Error('ספירת מלאי דורשת טבלאות InnoDB'), { status: 409 });
            }
        }
        const result = await pool.query(`UPDATE ${settings} SET counting = ? WHERE id = 1`, [data.enabled ? 1 : 0]);
        if (!result.affectedRows) throw new Error('Supply settings not initialized');
    }

    async function countOrder(connection, orderId, orderItems) {
        const rows = await connection.query(`SELECT counting FROM ${settings} WHERE id = 1 LOCK IN SHARE MODE`);
        if (!rows.length) throw new Error('Supply settings not initialized');
        if (!Number(rows[0].counting)) return;
        if (!Array.isArray(orderItems) || !orderItems.length) throw new Error('Order items required for supply counting');
        const amounts = new Map();
        for (const orderItem of orderItems) {
            const productId = id(orderItem.id);
            const qty = Number(orderItem.quantity);
            if (!Number.isSafeInteger(qty) || qty < 1) throw invalid('כמות הזמנה לא תקינה');
            const mapped = await connection.query(`SELECT item_id, quantity FROM ${recipes} WHERE product_id = ? ORDER BY item_id`, [productId]);
            for (const row of mapped) {
                const scaled = Math.round(Number(row.quantity) * 1000) * qty;
                const total = (amounts.get(Number(row.item_id)) || 0) + scaled;
                if (!Number.isSafeInteger(total) || total > 99999999999999) throw invalid('כמות המלאי גדולה מדי');
                amounts.set(Number(row.item_id), total);
            }
        }
        for (const [itemId, scaled] of [...amounts].sort((a, b) => a[0] - b[0])) {
            const quantity = (scaled / 1000).toFixed(3);
            const result = await connection.query(`UPDATE ${items} SET quantity = quantity - ? WHERE id = ?`, [quantity, itemId]);
            if (!result.affectedRows) throw new Error('Mapped supply not found');
            await connection.query(`INSERT INTO ${consumption} (order_id, item_id, quantity) VALUES (?, ?, ?)`, [orderId, itemId, quantity]);
        }
    }
    async function restoreOrder(connection, orderId) {
        const rows = await connection.query(`SELECT item_id, quantity FROM ${consumption} WHERE order_id = ? ORDER BY item_id FOR UPDATE`, [orderId]);
        for (const row of rows) {
            const result = await connection.query(`UPDATE ${items} SET quantity = quantity + ? WHERE id = ?`, [row.quantity, row.item_id]);
            if (!result.affectedRows) throw new Error('Consumed supply not found');
        }
        if (rows.length) await connection.query(`DELETE FROM ${consumption} WHERE order_id = ?`, [orderId]);
    }
    return { schema, list, saveItem, adjust, saveSupplier, receive, saveRecipe, setCounting, countOrder, restoreOrder };
}

module.exports = { createSupplyStore };
