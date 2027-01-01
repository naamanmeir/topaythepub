'use strict';

const PDFDocument = require('pdfkit');
const bidi = require('bidi-js')();

const font = name => require.resolve(`dejavu-fonts-ttf/ttf/${name}.ttf`);
const money = value => value.toFixed(2);

// The font engine reverses Hebrew words itself but knows nothing about mixed text or
// mirrored brackets, so split into runs of one direction and order them right to left.
function visualRuns(value) {
    const string = String(value ?? '').replace(/\s+/g, ' ');
    if (!string) return [];
    const { levels } = bidi.getEmbeddingLevels(string, 'rtl');
    const runs = [];
    for (let index = 0; index < string.length; index++) {
        const last = runs[runs.length - 1];
        const kind = string[index] === ' ' ? 'space' : /[\u0590-\u05ff]/.test(string[index]) ? 'hebrew' : 'other';
        if (last && kind !== 'space' && last.kind === kind && last.level === levels[index]) last.text += string[index];
        else runs.push({ text: string[index], level: levels[index], kind });
    }
    const highest = Math.max(...runs.map(run => run.level));
    for (let level = highest; level > 0; level--) {
        for (let start = 0; start < runs.length; start++) {
            let end = start;
            while (end < runs.length && runs[end].level >= level) end++;
            if (end > start) runs.splice(start, end - start, ...runs.slice(start, end).reverse());
            start = end;
        }
    }
    return runs.map(run => {
        if (!(run.level % 2) || run.kind === 'hebrew') return run.text;
        return [...run.text].reverse().map(char => bidi.getMirroredCharacter(char) || char).join('');
    });
}

function table(report, type) {
    if (type === 'buyers') return {
        title: 'חיובים פתוחים',
        columns: [['שם מלא', 3], ['פעילות אחרונה', 2], ['סך החוב ₪', 1], ['מספר משתמש', 1.2]],
        totals: `קונים: ${report.clients.length}   סה״כ חוב: ${money(report.total)} ₪`,
        rows: report.clients.map(row => ({ time: row.lastAction || '', id: row.id,
            cells: [row.name, (row.lastAction || '').slice(0, 16), money(row.sum), row.account] }))
    };
    const details = type === 'order-details';
    return {
        title: 'הזמנות לפי זמן',
        columns: [['תאריך ושעה', 2.1], ['שם מלא', 2.4], ['סכום ₪', 1], ['מספר משתמש', 1.2],
            ...(details ? [['מזהה עסקה', 1.1], ['פרטים', 3.5], ['מצב דיווח', 1.1], ['מקור', 1.2]] : [])],
        totals: `הזמנות: ${report.orders.length}   סה״כ: ${money(report.orderTotal)} ₪`,
        rows: report.orders.map(row => ({ time: row.date, id: row.orderid,
            cells: [row.date.slice(0, 16), row.accountName ?? row.client, money(row.sum), row.account,
                ...(details ? [row.orderid, row.info, row.sign === 0 ? 'פתוחה' : 'מדווחת',
                    row.source === 'archive' ? 'ארכיון בלבד' : report.snapshotView ? 'גיבוי' : 'נוכחי'] : [])] }))
    };
}

function reportPdf(report, type = 'order-list', sort = 'newest') {
    if (!['order-list', 'order-details', 'buyers'].includes(type)) throw Object.assign(new Error('Invalid PDF type'), { status: 400 });
    const { title, columns, totals, rows } = table(report, type);
    const direction = sort === 'oldest' ? 1 : -1;
    rows.sort((a, b) => direction * (a.time.localeCompare(b.time) || a.id - b.id));

    const doc = new PDFDocument({ size: 'A4', layout: type === 'order-details' ? 'landscape' : 'portrait',
        margin: 28, bufferPages: true, info: { Title: title } });
    doc.registerFont('regular', font('DejaVuSans'));
    doc.registerFont('bold', font('DejaVuSans-Bold'));
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const bottom = doc.page.height - 40;
    const weight = columns.reduce((sum, column) => sum + column[1], 0);
    const widths = columns.map(column => width * column[1] / weight);

    // Breaks a value into lines that fit, keeping words in reading order.
    function wrap(value, limit) {
        const lines = [''];
        for (let word of String(value ?? '').split(/\s+/).filter(Boolean)) {
            const line = lines[lines.length - 1];
            const joined = line ? `${line} ${word}` : word;
            if (doc.widthOfString(joined) <= limit) lines[lines.length - 1] = joined;
            else {
                if (line) lines.push('');
                while (doc.widthOfString(word) > limit && word.length > 1) {
                    let size = word.length - 1;
                    while (size > 1 && doc.widthOfString(word.slice(0, size)) > limit) size--;
                    lines[lines.length - 1] = word.slice(0, size);
                    lines.push('');
                    word = word.slice(size);
                }
                lines[lines.length - 1] = word;
            }
        }
        return lines;
    }
    function draw(value, right, y) {
        const runs = visualRuns(value);
        let x = right - runs.reduce((sum, run) => sum + doc.widthOfString(run), 0);
        for (const run of runs) {
            if (run.trim()) doc.text(run, x, y, { lineBreak: false });
            x += doc.widthOfString(run);
        }
    }
    let y = doc.page.margins.top;
    function line(value, name, size) {
        doc.font(name).fontSize(size).fillColor('#25352e');
        draw(value, left + width, y);
        y += size + 8;
    }
    function row(cells, header = false) {
        doc.font(header ? 'bold' : 'regular').fontSize(9);
        const lines = cells.map((cell, index) => wrap(cell, widths[index] - 8));
        let offset = 0;
        let remaining = Math.max(...lines.map(cell => cell.length));
        while (remaining) {
            let fit = Math.floor((bottom - y - 7) / 12);
            if (fit < 1) {
                doc.addPage();
                y = doc.page.margins.top;
                if (!header) row(columns.map(column => column[0]), true);
                doc.font(header ? 'bold' : 'regular').fontSize(9);
                fit = Math.floor((bottom - y - 7) / 12);
            }
            const count = Math.min(fit, remaining);
            const height = count * 12 + 7;
            if (header) doc.rect(left, y, width, height).fill('#e8f2eb');
            doc.fillColor('#25352e');
            let right = left + width;
            lines.forEach((cell, index) => {
                cell.slice(offset, offset + count).forEach((value, i) => draw(value, right - 4, y + 4 + i * 12));
                right -= widths[index];
            });
            y += height;
            doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).stroke('#dfe8e1');
            offset += count;
            remaining -= count;
        }
    }

    line(title, 'bold', 15);
    line(`${report.createdAt.slice(0, 16).replace('T', ' ')}   ${report.timeZone}`, 'regular', 8);
    line(totals, 'bold', 10);
    for (const warning of report.warnings) {
        doc.font('regular').fontSize(8);
        for (const part of wrap(warning, width)) line(part, 'regular', 8);
    }
    row(columns.map(column => column[0]), true);
    for (const item of rows) row(item.cells);

    const pages = doc.bufferedPageRange().count;
    for (let page = 0; page < pages; page++) {
        doc.switchToPage(page);
        doc.page.margins.bottom = 0;
        doc.font('regular').fontSize(8).fillColor('#52665a')
            .text(`${page + 1} / ${pages}`, left, doc.page.height - 28, { width, align: 'center', lineBreak: false });
    }
    doc.end();
    return doc;
}

module.exports = { reportPdf, visualRuns };
