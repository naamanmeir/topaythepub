# Accounting reports and external Google Drive delivery

## Staff workflow

Open the **הנהלת חשבונות** tab inside management; it does not open another browser
window. Existing `/accountant` links send managers to `/manage#accounting`.
Accounting-only staff retain the same workspace in a restricted staff shell,
without gaining access to manager APIs. Accounting access (class 75 or lower,
including managers and admins) is required for the page, APIs, CSV downloads
and old report files. Kiosk and QR sessions cannot read reports.

1. **Open orders by time** opens one row per unreported order with exactly four
   columns: date/hour/minute, full account name, amount and user/account number.
   The two live-section buttons use open-charge data; reported/closed orders
   remain available through backup history and date exploration, not the live list.
2. **Open charges (חיובים פתוחים)** opens four columns: full name, precise last
   activity, total amount owed and user number, ordered by last activity. Only
   positive balances for accounts 50
   and above are included, ordered newest-first. Search and oldest-first sorting
   are available in both lists. This button appears first on the page.
3. Each list has **PDF**, **CSV**, **Google** and **Print**.
   PDF saves the preview and downloads a server-generated PDF,
   with the same dated filename; it includes the whole list in the selected time
   order, regardless of the search box. PDF/CSV/Google actions automatically
   save the preview first and reject a changed-data fingerprint rather than
   exporting different data silently. Saved records are immutable. Google delivery
   still uses an external sync process, not a direct upload.
4. History offers **save new backup**, **load orders** and **load buyers** using the
   same viewer and export actions. Loading a full backup is read-only and uses
   its complete saved snapshot and time zone, not the live database. Old customer
   archives can be loaded as buyer lists and saved/exported, but do not contain
   individual transactions. Older saved summaries without precise last activity
   cannot export a fabricated minute-precision buyer list; use a full backup.
5. **Activity between dates** searches all full backups and the current order
   table, not only the 100 visible history entries. Dates are inclusive system-zone
   calendar days. Duplicate order IDs retain the latest backup version, and a
   current order always overrides its archived versions. Archived-only orders
   remain visible even when their customer is no longer in the live database.
   They may have been deleted later: archive-only amounts are explicitly separated
   from current amounts, and neither is claimed to be verified income or payment.
   Customer-only archives cannot reconstruct missing transactions.
6. Date exploration includes separate source totals and daily buckets
   (`date`, `orders`, `currentAmount`, `archivedOnlyAmount`), providing structured
   input for future activity graphs and peak analysis. The optional full-detail
   view/export adds order ID, description, reported status and source. These are
   operational charge records, not a replacement for a payment/expense ledger.

Lists open only on button presses, never when entering accounting. Export text
neutralizes spreadsheet formula prefixes; CSV files use UTF-8 with BOM. Legacy
client, order and simple CSV API formats remain available for compatibility.

Charges and closed/reported orders **do not establish that payment was received**.
Eligibility remains account number 50 or above, evaluated when the snapshot is
taken. Lower-numbered accounts are test accounts: they are left out of report
rows without any notice. Orders with no matching customer are excluded and
called out in warnings.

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

The **save to Google as CSV** button writes the saved selected-list CSV atomically
to a private local outbox.
Export filenames are `pub_<type>_<YYMMDD-YYMMDD>`, from the earliest/latest
included order dates, for example `pub_order-list_261231-270101.csv`. This
applies to CSV downloads, outbox files, JSON backups and the suggested PDF name.
Buyer lists without orders use their last activity dates; lists without either
end in `_empty`. Dates use the report's local calendar dates, not the requested
range or export time.
Names are not unique: a later outbox export with the same type and date range
replaces the earlier file (and `rclone copy` then updates it on Drive). Browsers
may add their own suffix, such as `(1)`, to repeated downloads.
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
     --include 'pub_order-list_*.csv' --include 'pub_buyers_*.csv' --dry-run
   ```

5. After checking the destination, remove `--dry-run`. Prefer `copy`, not `sync`,
   so local cleanup cannot delete accounting's remote files. Verify the file
   actually appears in the shared folder before importing it into the payment
   system. If scheduled outside this app, monitor exit status and handle errors.

Include `pub_order-details_*.csv` only if accounting also needs full-detail exports.
Legacy CSV API formats remain available. Confirm the selected import format with
the payment system before enabling imports.
Do not include JSON backups in this shared handoff folder: they contain more
customer and order information than the payment CSV. No external sync, sharing
permissions, scheduled uploader or payment import is activated automatically.

HTTP save, backup, close and export actions use the existing audit middleware.
The audit contains fixed action names, actor and outcome/status, not CSV content,
report fingerprints, filenames, request bodies or credentials.

### Scaling the date-analysis feature

The current implementation reads immutable full backups in keyset batches of 25
and deduplicates selected orders server-side. This bounds each SQL fetch but still
requires scanning the backup payloads, and the returned order list is not paginated.
For large history volumes, the next step is an indexed historical order projection
with provenance and versions, paginated range queries and hourly/day aggregate
endpoints. Do not add graphs on top of unlabelled or double-counted snapshot totals.
