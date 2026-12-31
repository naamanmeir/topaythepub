# Accounting reports and external Google Drive delivery

## Staff workflow

Open **דוחות וחשבונאות** from management. Accounting access (class 75 or lower,
including managers and admins) is required for the page, APIs, CSV downloads
and old report files. Kiosk and QR sessions cannot read reports.

1. Preview **open charges** or **transactions by dates**. Dates are inclusive
   calendar days in the displayed system time zone.
2. Check totals and warnings; search by customer name or account number.
   Open-charge customer totals use current positive balances. Transaction totals
   use included orders. Dated reports use order totals, not current balances.
3. Save the report before downloading or exporting. Saved reports are immutable;
   later customer edits, orders and system-time changes do not alter them.
4. Download the customer CSV for the payment-system handoff, or the detailed
   order CSV. The customer CSV preserves the existing column layout, UTF-8 BOM
   and formatted shekel amounts. Spreadsheet formula prefixes in text are escaped.
   The exact external payment-system import contract still needs confirmation.
5. Print the complete report, or use the browser's Save as PDF option.

Charges and closed/reported orders **do not establish that payment was received**.
Eligibility remains account number 50 or above, evaluated when the snapshot is
taken. Missing customers and lower-numbered accounts are excluded from report
rows and called out in warnings.

## Backups and closing

**Create verified backup** stores all customers and all orders, including excluded
accounts, in an immutable JSON payload in `<orders table>_accounting_reports`.
The payload is read back and verified before commit. History shows the latest
100 records and offers a full JSON download for backup and closed-period records.
Download and retain backups outside the database: a snapshot in the same database
is not disaster recovery. Existing customer-table archives remain readable.

Closing is a separate confirmed POST operation using the current open-charge
preview's fingerprint. It locks customers before orders, rejects changed data
or unmatched eligible balances, saves and verifies the full backup, and resets
all customer balances and marks all open orders reported in one transaction.
Last-order deletion also locks the customer before the order and commits its
balance change atomically, so it cannot subtract a balance across a period reset.
Accounts excluded from CSV reports are also reset; the preview explicitly shows
this wider scope. Backup failure or reset failure rolls back the whole operation.
Old reset and backup-deletion GET routes no longer change data.

The customer, order and report tables must use **InnoDB**. The application refuses
unsafe operations rather than silently converting existing tables. The database
user needs permission to create the report table and read/write these tables.
No production schema or engine conversion is performed during agent testing.

If a closing response is interrupted, refresh history and inspect the closed
report before retrying. Never assume a network failure means the commit failed.
JSON downloads are for independent retention and controlled administrator recovery;
there is no automatic restore button. Retain normal MariaDB backups as well,
since these snapshots do not cover the entire application's other tables.

## Private outbox and Google Drive

The **export to sync folder** button writes the saved customer CSV atomically
to a private local outbox. Re-exporting a report uses the same filename.
Files are mode `0600`; the directory must be `0700` and cannot be inside `public`.
The default is `data/accounting-outbox/`, excluded from Git.
`ACCOUNTING_OUTBOX_DIR` can specify another absolute private directory.

Local export does **not** upload to Google Drive. The UI explicitly reports that
upload status is unverified. No Google credentials or tokens are held by this app.

Recommended external setup:

1. Create a dedicated Google Drive folder and share it only with the accounting
   recipients that need it. Confirm how their external payment system consumes
   files, including whether repeated imports are deduplicated.
2. Separately install/configure [rclone's Google Drive backend](https://rclone.org/drive/).
   Use your own Google OAuth client ID; current rclone documentation warns against
   relying on its retiring shared client ID. Keep authorization files outside this
   repository, restrict their permissions and never paste credentials into reports
   or chat. Configure the narrowest workable access for the dedicated folder.
3. Run synchronization under the application user, or another deliberately configured
   identity that can read the private files without making them world-readable.
4. Test with a synthetic CSV and `--dry-run` first. A representative external
   command, with real paths and the destination folder ID substituted, is:

   ```sh
   rclone copy /absolute/private/outbox accounting-drive: \
     --drive-root-folder-id DESTINATION_FOLDER_ID \
     --include 'pub_clients_*.csv' --dry-run
   ```

5. After checking the destination, remove `--dry-run`. Prefer `copy`, not `sync`,
   so local cleanup cannot delete accounting's remote files. Verify the file
   actually appears in the shared folder before importing it into the payment
   system. If scheduled outside this app, monitor exit status and handle errors.

Do not include JSON backups in this shared handoff folder: they contain more
customer and order information than the payment CSV. No external sync, sharing
permissions, scheduled uploader or payment import is activated automatically.

HTTP save, backup, close and export actions use the existing audit middleware.
The audit contains fixed action names, actor and outcome/status, not CSV content,
report fingerprints, filenames, request bodies or credentials.
