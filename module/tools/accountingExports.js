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

function reportCsv(report, type = 'clients') {
    if (!['clients', 'orders'].includes(type)) throw Object.assign(new Error('Invalid CSV type'), { status: 400 });
    const rows = type === 'clients'
        ? report.clients.map(row => ['', row.account, text(row.name), text('פאב ' + row.date), '₪ ' + row.sum.toFixed(2)])
        : report.orders.map(row => [row.orderid, row.account, text(row.client), text(row.info), row.date, row.sum]);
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
        const filename = `pub_${type}_${report.id}.csv`;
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

module.exports = { reportCsv, createOutbox };
