'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { stringify } = require('csv-stringify/sync');
const { randomUUID } = require('node:crypto');

const configurationError = message => Object.assign(new Error(message), { status: 503 });

function text(value) {
    const string = String(value ?? '');
    return /^[\s]*[=+\-@\t\r\n]/.test(string) ? "'" + string : string;
}

function reportFilename(report, type = 'clients') {
    const dates = report.orders.map(row => row.date);
    if (!dates.length && ['clients', 'buyers'].includes(type)) {
        dates.push(...report.clients.map(row => row.lastAction).filter(Boolean));
    }
    const days = dates.map(value => {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:[ T]|$)/.test(value)) {
            throw new Error('Invalid export date');
        }
        const day = value.slice(0, 10);
        const parsed = new Date(day);
        if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
            throw new Error('Invalid export date');
        }
        return day;
    }).sort();
    const short = day => day.slice(2).replace(/-/g, '');
    const range = days.length ? `${short(days[0])}-${short(days[days.length - 1])}` : 'empty';
    return `pub_${type}_${range}.csv`;
}

function reportCsv(report, type = 'clients') {
    if (!['clients', 'orders', 'simple', 'order-list', 'order-details', 'buyers'].includes(type)) throw Object.assign(new Error('Invalid CSV type'), { status: 400 });
    const orders = [...report.orders].sort((a, b) => b.date.localeCompare(a.date) || b.orderid - a.orderid);
    if (type === 'order-list') return stringify(orders.map(row => [
        row.date.slice(0, 16), text(row.accountName ?? row.client), row.sum.toFixed(2), row.account
    ]), { bom: true, header: true, columns: ['תאריך ושעה', 'שם מלא', 'סכום', 'מספר משתמש'] });
    if (type === 'order-details') return stringify(orders.map(row => [
        row.date.slice(0, 16), text(row.accountName ?? row.client), row.sum.toFixed(2), row.account,
        row.orderid, text(row.info), row.sign === 0 ? 'פתוחה' : 'מדווחת',
        row.source === 'archive' ? 'ארכיון בלבד' : report.snapshotView ? 'גיבוי' : 'נוכחי'
    ]), { bom: true, header: true, columns: ['תאריך ושעה', 'שם מלא', 'סכום', 'מספר משתמש', 'מזהה עסקה', 'פרטים', 'מצב דיווח', 'מקור'] });
    if (type === 'buyers') {
        if (report.clients.some(row => !row.lastAction)) throw Object.assign(new Error('This old report does not contain precise last activity; open its full backup if available'), { status: 409 });
        const buyers = [...report.clients].sort((a, b) => b.lastAction.localeCompare(a.lastAction) || a.id - b.id);
        return stringify(buyers.map(row => [text(row.name), row.lastAction.slice(0, 16), row.sum.toFixed(2), row.account]),
            { bom: true, header: true, columns: ['שם מלא', 'פעילות אחרונה', 'סך החוב', 'מספר משתמש'] });
    }
    if (type === 'simple') {
        const names = new Map(report.clients.map(row => [row.id, row.name]));
        return stringify(orders.map(row => [row.sum.toFixed(2), row.date.slice(0, 16),
            text(row.accountName ?? names.get(row.clientid) ?? row.client)]),
        { bom: true, header: true, columns: ['סכום', 'תאריך', 'שם מלא'] });
    }
    const rows = type === 'clients'
        ? report.clients.map(row => ['', row.account, text(row.name), text('פאב ' + row.date), '₪ ' + row.sum.toFixed(2)])
        : orders.map(row => [row.orderid, row.account, text(row.client), text(row.info), row.date, row.sum]);
    return stringify(rows, { bom: true, header: true, columns: type === 'clients'
        ? ['', 'מס. לקוח', 'שם לקוח', 'פרטים', 'סכום']
        : ['תג עסקה', 'מס. לקוח', 'שם לקוח', 'פרטים', 'תאריך', 'סכום'] });
}

function createOutbox(directory = process.env.ACCOUNTING_OUTBOX_DIR ||
    path.join(__dirname, '../../data/accounting-outbox')) {
    async function exportReport(report, type = 'clients') {
        if (typeof report.id !== 'string' || !/^[a-f0-9-]{36}$/.test(report.id)) throw new Error('Save a report before export');
        const csv = reportCsv(report, type);
        if (!path.isAbsolute(directory)) throw configurationError('Accounting outbox must be an absolute private path');
        await fs.mkdir(directory, { recursive: true, mode: 0o700 });
        const real = await fs.realpath(directory);
        const publicRoot = await fs.realpath(path.join(__dirname, '../../public'));
        if (real === publicRoot || real.startsWith(publicRoot + path.sep)) throw configurationError('Accounting outbox cannot be inside public');
        const stat = await fs.stat(real);
        if ((stat.mode & 0o077) !== 0) throw configurationError('Accounting outbox permissions must be 0700');
        const filename = reportFilename(report, type);
        const destination = path.join(real, filename);
        const temporary = path.join(real, '.' + randomUUID() + '.tmp');
        try {
            const file = await fs.open(temporary, 'wx', 0o600);
            try {
                await file.writeFile(csv);
                await file.sync();
            } finally {
                await file.close();
            }
            await fs.rename(temporary, destination);
        } finally {
            await fs.rm(temporary, { force: true });
        }
        return { filename, status: 'local-only' };
    }
    return { exportReport };
}

module.exports = { reportCsv, reportFilename, createOutbox };
