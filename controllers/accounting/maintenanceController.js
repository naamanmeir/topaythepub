'use strict';

const db = require('../../module/database/db');

async function createBackup(req, res) {
    try {
        const report = await db.accounting.backup();
        res.type('text/plain').send('גיבוי לקוחות והזמנות אומת ונשמר: ' + report.id);
    } catch (error) {
        console.error('Accounting backup failed; status:', error.status || 500);
        res.status(error.status || 500).send(error.status ? error.message : 'הגיבוי נכשל. לא אופסו יתרות.');
    }
}

function resetClientsData(req, res) {
    res.set('Allow', 'POST').status(405).send('סגירת תקופה זמינה רק במסך הדוחות, לאחר תצוגה מקדימה ואישור.');
}

function removeOldBackups(req, res) {
    res.status(405).send('גיבויים נשמרים. מחיקת גיבויים אינה זמינה דרך קישור.');
}

module.exports = { createBackup, resetClientsData, removeOldBackups };
