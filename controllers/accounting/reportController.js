'use strict';

const db = require('../../module/database/db');

function exportLegacy(type) {
    return async (req, res) => {
        try {
            const report = await db.accounting.save();
            res.type('text/plain').send(`/accountant/reports/${report.id}/download?type=${type}`);
        } catch (error) {
            console.error('Legacy accounting export failed; status:', error.status || 500);
            res.status(error.status || 500).send(error.status ? error.message : 'יצירת הדוח נכשלה.');
        }
    };
}

module.exports = { createOrdersReport: exportLegacy('orders'), createClientsReport: exportLegacy('clients') };
