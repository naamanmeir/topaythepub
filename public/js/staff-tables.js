function openStaffTable(table, title) {
    const tableWindow = window.open('', title, 'width=1000,height=800');
    if (!tableWindow) {
        window.uiAlert('לא ניתן לפתוח את הטבלה. יש לאפשר חלונות קופצים.');
        return;
    }

    const doc = tableWindow.document;
    doc.documentElement.lang = 'he';
    doc.documentElement.dir = 'rtl';
    doc.body.className = 'staff-panel report-page';
    const viewport = doc.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1.0';
    const stylesheet = doc.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = new URL('/css/staff.css', window.location.origin).href;
    doc.head.replaceChildren(viewport, stylesheet);
    doc.title = title;

    table.removeAttribute('style');
    table.removeAttribute('border');
    table.removeAttribute('align');
    table.removeAttribute('width');
    table.querySelectorAll('tr').forEach(row => row.removeAttribute('style'));
    const container = doc.createElement('div');
    container.className = 'report-table-scroll';
    container.tabIndex = 0;
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label', title);
    container.appendChild(table);
    doc.body.replaceChildren(container);
    tableWindow.focus();
}
