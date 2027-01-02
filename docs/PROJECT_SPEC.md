# ToPayThePub — Project Spec

This is a plain-language description of what the repository currently implements.
It is based on the running entry point (`app.js`) and the routers it mounts. It is
not a description of planned or unfinished architecture.

## 1. What the app does

ToPayThePub is a pub tab and ordering web app. Customers select their account,
choose products, and record a purchase. Staff can manage customers and products,
view or export account/order data, and use pub message boards.

The interface uses EJS, browser JavaScript and CSS. The server uses Express and
MariaDB. The interface supports English and Hebrew; Hebrew is the default.

## 2. Main people and access

The app has staff accounts with a numeric access class. Route access uses an
inclusive limit: a session is allowed when its class is less than or equal to
that route's limit. In practice, lower numbers have more access.

| Area | Access limit |
| --- | ---: |
| Admin account management | 0 |
| Management | 50 |
| Accounting | 75 |
| Main app, customer actions, in-person board and events | 100 |

The main login uses a username and password. Passwords are checked/stored with
bcrypt, and successful logins use an Express session stored in MariaDB. The
customer ordering screen is a separate flow: it selects a customer record and
does not ask that customer for a staff password.

Personal phone mode at `/personal/` uses a separate long-lived session and
installable app shell. A visitor signs in using a manager-generated, customer-bound
single-use link. Anyone holding that link can impersonate its customer.
Personal orders use the session's customer ID and cannot access staff or kiosk
routes. Personal users can view that customer's history, change their nickname,
delete their last order, and use the shared forum including pinning and deletion.
Staff system posts remain inaccessible to personal sessions.
These permissions are not identity verified. Language is device-local. Order retries use a database
request table and the order and balance update are transactional.
The personal app shares the main shop layout, selected theme and background;
managers can enable separate personal colors. Its
customer field is read-only and language, installation and logout are in the side menu.
Product cards use the kiosk's configured card appearance, quantity controls,
scrollbar and image pinch zoom while retaining personal ordering restrictions.
Both versions use `public/js/product-card.js` for product markup, quantity badges
and delegated activation. The kiosk's server renderer adapts database rows to this
same component; personal mode imports the original file through its shared-asset
allowlist. Personal updates reconcile cards by product ID, preserving unchanged
elements, images, focus and scrolling; only changed fields and quantities are
written. Closed order confirmations are not redrawn.
Template-created cards are adopted into the page document before applying body
settings. Font assets under `/fonts` are public, like CSS, so personal sessions do
not require a kiosk login to display the shared typography.
Order confirmation shares the kiosk's renderer, localized labels, product-image
rows, total, customer name and payer number, button layout and native modal dialog.
Personal confirmation preserves the cart when cancelled; uncertain submissions
retain their saved request ID for safe retries and cannot be cancelled.
Success and deletion receipts share the kiosk's renderer and six-second receipt
card. Unread messages resume after the receipt closes and are never dismissed by
it. Both apps use the same deletion-review markup and control binding, with
itemized quantities, total, payer details, compact buttons and a close button.
Their native modal keeps the account window underneath; cancellation restores
focus without rebuilding the account. Submission locks every dismissal control.
Kiosk deletion is submitted once; uncertain outcomes stay locked and direct the
user to staff, while known refusals allow cancellation. Personal mode retains its
existing deletion permissions and stale-order checks, and kiosk still forbids
deleting paid orders. Receipt details come from the committed deletion transaction.
The personal account window shows read-only game-score badges using the kiosk's
renderer and user-window score settings (best/total, rounds and picking level).
Only the signed-in customer's stored scores are read; hidden or unplayed games
leave no empty badges. Scores load when the account opens or refreshes, and with
visible-app polling only while the account is open, not while shopping.
The credit/balance button launches fruit picking by dragging a basket on a
stretching vine. Personal and kiosk modes load the same `badge-pick.js` engine and
`game-registry.js` rules, with a thin personal adapter for session-scoped APIs.
Both use `module/tools/gameScoring.js` to validate and serialize scored rounds
against server progress. Game points never change credit, balances or orders.
The existing `gaming.games.picking.enabled` and name-field settings (`pick`,
`pickCount`, `pickLevels`, `pickHearts`, `pickText`) configure both apps, including
fruit/flower/pub/party themes. Disabling gaming or choosing no picking disables
the personal launcher. Scores and levels persist for the signed-in customer;
opening the account after playing retrieves the latest saved score badges.
Order submission and account dialogs block launch. Logout, hidden pages and
Escape cancel active play without saving a round; moving fruits respect the
power-saving FPS limit and stop when resting. Only the picking game can submit
scores through the personal API; same-origin checks and HTTP action auditing apply.
The compact personal greeting area has no separate background panel and uses the
kiosk's original stylesheets for its account and credit controls. Shared hint
styles support both the kiosk paragraph and personal native button; personal
overrides retain auto-height layout, a 50px minimum account button with a larger
label/avatar, and a 44px minimum credit touch target.
Credit displays only the amount, with its full balance/game label retained for
accessibility. Credit uses at most 40% of the row (160px maximum), leaving the
remaining width to the account button (up to 240px), without hiding or truncating
the amount.
Both apps load the same `name-invite.js` and `name-invite.css` for configured
animated hints, including frames, fonts, fade/unroll transitions and decorations.
The shared appearance helper applies these settings even without a kiosk name
input; personal mode does not attach kiosk sign-in invitations or order guides.
Native credit buttons participate in the same hint selectors as kiosk paragraphs.
Hidden/idle pages pause hints through the shared power-rest state, while motion-off
and reduced-motion rules still disable their effects. Header gestures already use
the original `touch-forest.js` and `touch-nag.js` with the kiosk's current settings.
The read-only personal customer field reuses the kiosk's frame/font dressing,
including configured font scale, without changing identity or binding invitation
effects. Element-pack tone and decoration rules apply to native credit buttons as
well as kiosk paragraphs. Shared stylesheet ordering is retained.
Configured border outlines cover both credit element types and pause their shared
animation when the page enters power-rest.
The initial appearance includes ticker settings from `themeScenes.configParts`,
so selected-theme ticker borders match the later configuration response from the
first paint; the same field list builds the personal polling response.
It separates the account button from credit, with spacing below the header.
Scores occupy no shopping
space; their shared container moves into the account window. The greeting retains
room for the collapsed message toggle and follows RTL/LTR and text-size settings.
The personal shell embeds the selected, public appearance before first paint
and uses the kiosk's configured loader. Readiness follows the personal session or
registration flow rather than kiosk-only controls, with the same bounded timeout.
The header, top menu and side menu share the kiosk's renderers and layout.
The side menu shares sliding, timeout and keyboard behavior and offers style,
about, installation, fullscreen, language and personal logout, without staff
actions. The scrolling-message bar shares the kiosk's collapse toggle and
greeting-row/footer placement. Device style choices use the same offered themes
and linked appearance parts; personal colors remain an optional override.
The personal user window shares the kiosk's account-card and history renderer,
including the configured button sizes, info style, history layout and ID visibility.
Personal users can search orders by details or order number and filter by inclusive
system-date boundaries. Its summary counts displayed orders and totals their
positive charges and credits separately; these are not lifetime statistics.
Refresh updates the profile, balance and history without closing the window,
preserving filters and unsaved nickname edits. Message history includes text and
audio with pagination; browsing it does not mark unread messages as dismissed.
Personal-session SSE connections count as terminals and can receive manager
terminal broadcasts, subject to personal-session validity. Personal streams
receive the applicable shared notifications without obtaining staff access.
Personal live-update streams reconnect every 30 seconds to revalidate the
session; scheduled reconnects are not reported as connection errors.
The management connections section shows storefront and personal connection
counts separately and labels both types in the live event connection list.
Reconnection refreshes the product list, and price or
availability changes require reviewing the cart again.
Managers can configure availability, ordering, appearance,
announcements and idle-session duration. They can revoke personal sessions,
restrict existing products per customer, send targeted messages and create
single-use registration links with a lifetime of 1–720 hours (default 24).
Managers can create and copy a fresh link directly from a selected customer's
management panel; previously created links cannot be retrieved.
The recipient confirms the name without a password. Links cannot be used while
personal mode is disabled; older links retain their original expiry. Link expiry
does not end existing sessions. Links are bearer credentials and must be sent
privately; they do not verify identity.
The registration welcome, title and introduction are configurable in Hebrew
and English and empty by default. The registration page does not display an
identity warning.
Managers can list registered customers, see signed-in sessions and approximate
visible-app presence within two minutes, block personal access, add private
manager notes and edit shared kiosk/accounting customer details. Existing valid
sessions are recovered without an original registration date; old logged-out
registrations cannot be recovered. Blocking revokes personal sessions and is
also checked within new order transactions.
Managers can create, edit, enable and delete private-message automation rules
under Messages. Triggers are first personal registration, exact login count,
every order, order-count multiples, and recurring selected weekdays and times.
Counters start with this version, counting personal sign-ins and kiosk
selections, and personal, kiosk and WhatsApp orders. Unregistered and blocked
customers are counted but do not receive event messages. Orders and messages
are committed transactionally; a repeated personal-order request is not counted
twice. Variable availability is listed per trigger in the editor.
Stored personal messages, including messages created before read tracking, appear
one at a time in the same popup as terminal broadcasts. Closing one marks it read
for the account; unread messages are retained across sessions and devices.
Terminal broadcasts are live-only and are not stored.

Schedules use the [system time zone](#system-time); every missed occurrence is processed after
downtime for the currently registered, unblocked audience, in batches of 50
per scheduler run. Updating schedule parameters or re-enabling a rule starts
from the change. A local time skipped by the spring clock change is skipped,
and a repeated local time is sent once. Scheduled delivery and its next due
time are transactional, and background actions use the shared audit log.
The default welcome rule is seeded once; deleting it does not recreate it.
Historical registrations that could not be recovered may be considered new.
The personal session-status endpoint returns `{ "client": null }` when no
customer is registered; protected personal endpoints still require a session.

### QR code login

A manager-created QR link opens a shared kiosk session (class 100, username
`public`) without a password; it is not an account in the users table, so that
name cannot be typed into the login page. The link and visit IDs in the session
tell QR visitors apart. A
browser with a valid session keeps it, whatever its class. Links expire (at most
365 days at a time) and can be paused, revoked, given a new code, limited by
entry count, session length, weekdays and opening hours (system time zone; a
window past midnight belongs to the day it starts). The link and visit are
checked on each request. Pause, revoke, replace and disconnect end visits.

`GET /q` changes nothing: the page reads the code from the URL fragment, which is
not sent to the server or logged, and posts it to `/q/login`. That POST requires
a same-origin JSON request and limits failed attempts, including blocked scans,
to 30 per address per 15 minutes. Each entry and blocked scan of a known code is
stored with its time, IP address, device summary, user agent and the browser's
device report (a fixed list of fields, length-limited and unverified); entries
also keep last activity and order count and total. The IP is Express's request
address at login time, not the device's identity; it depends on the trusted
proxy configuration and may be shared or change. IP addresses in the manager
QR tables and details are isolated left-to-right, including in the Hebrew UI.
The selected code's usage section follows its configuration and poster controls;
its table scrolls within a maximum height of 45vh or 360px, whichever is smaller.

The manager can edit the QR entry page title and invalid-code message in Hebrew
and English under communication → QR login → entry-page text, plus messages for
paused entry, opening hours, full capacity, rate limits, connection failures and
other entry errors. They apply to all
links; empty values use the corresponding translated defaults. The message is
edited in foldable sections with paired Hebrew/English fields (stacked on mobile)
and one shared save bar. The invalid-code message is
shared by expired, revoked and invalid codes, preserving the existing response
behavior. Titles and messages are stored in the UI configuration and rendered
as text, not HTML. `GET` and `POST /manage/qr-login/page-title` require manager
access; the POST also requires same-origin JSON and is recorded by the audit middleware.

Each order placed in a QR session is also copied to `<orders table>_qr_orders`
with its visit, so the history survives archiving or deletion of the order; the
log shows it as open, paid or removed. Audit entries made in a QR session carry
`visitId`, which the visit details use as its activity timeline (last 200). The
customer history and orders table mark QR orders (matched by order ID, customer
and total). Deleting a code keeps its visits and orders.

`GET /manage/qr-login/live` is a manager-only SSE invalidation stream, revalidating
the staff session before each write. Persisted audit actions and live activity
trigger updates (coalesced for 100 ms); a ten-second heartbeat updates timed
status. The visible QR tab refreshes usage, orders, entries and an open visit
timeline without resetting unsaved editor fields or previously loaded history.
Hidden tabs close the stream; reconnects reload current data.
The main QR log section includes an actions table backed by
`GET /manage/qr-login/actions`: the newest 200 persisted audit entries across up
to 100 matching visits, joined with code, device and IP. It reuses the detail
timeline's action formatting and refreshes on live notifications. Action dates
are filtered separately from login dates; read-only requests excluded from the
audit log remain excluded.

The 64-bit code is the first 8 bytes of an HMAC-SHA256 of a random nonce, keyed
with `ACCESS_TOKEN_SECRET`; the database keeps the nonce and a SHA-256 of the
code. This is a bearer credential with full wall-kiosk rights, not proof of
identity. QR sessions cannot open `/report`.

The saved poster design is JSON: library images are stored as paths under
`public/img` (device uploads as data URLs, 700 KB together), with position and
width in percent of the page. The centre image is limited to 28% of the code's
width. Media renames and forced removals update saved designs.

### Live client activity

The management tab's connections section shows one foldable line per session
that has an open event stream or made a request in the last two minutes: user,
kiosk customer, IP, forwarded address, device, user agent, open pages, QR visit
details and the last 30 actions. `GET /manage/status/live` (manager only)
streams the list on every change and every 10 seconds, while the section's page
is open. The data is held in memory only, is lost on restart and is separate
from the audit log: it includes reads such as customer searches, but no search
or message text, queries or request bodies beyond customer, product and quantity
numbers. Actions handled entirely in the browser are not visible.

## 3. Main user flows

The kiosk order review is modal: while preparing, reviewing or submitting an
order, the shop is blocked and duplicate clicks cannot submit again. If a
submission's outcome is unknown, the review stays locked and asks the customer
to contact staff rather than retry. Shop Design allows managers to configure
the Hebrew and English name prompts and empty-order message globally; blank
values use the translated defaults. Sizing and typography are saved per theme.

### Staff login

1. `/` shows the login page, or redirects a valid session to `/app`.
2. `POST /login` checks the credentials and regenerates the staff session ID.
3. `/logout` removes the app's session record and ends the session.

Missing or invalid sessions are redirected to `/login`. A valid session without
access to a requested area returns to its permitted landing page. A valid
session has a username and an integer access class from 0 to 100. Staff sessions
are checked against the account ID and session version on each request. Changing
a staff username, role, or password invalidates that account's existing
sessions, as does deleting the account. Sessions created before this change
must sign in again. Startup adds the `session_version` column to the configured
staff user table; the database account needs the existing schema-migration
permissions. Upgrade all app instances together so older instances cannot
continue accepting or updating sessions without version checks.

### Customer purchase

1. Search for a customer by name or nickname.
2. Select the customer and view their account and purchase history.
3. Choose product quantities and review a price confirmation.
4. Confirm to save an order and add its total to the customer's running sum.
5. The customer can request deletion of their most recent order and change
   their nickname.

Prices and totals are stored as integers. The interface labels displayed amounts
with the shekel symbol.

### Staff management and accounting

Staff can add, edit and delete customers and products; upload product images;
inspect customer orders; manage displayed board messages and shop appearance;
create verified customer-and-order backups; generate and save CSV reports; and
close reporting periods after reviewing the open-charge preview. Closing saves
and verifies a full snapshot, clears all customer sums, and marks currently
unreported orders as reported in one InnoDB transaction. It is not proof of payment.
See [accounting reports and external Drive delivery](ACCOUNTING_REPORTS.md).

The management, accounting and admin screens use responsive layouts and
collapsible sections. The management menu stays visible while scrolling, and
product and report tables can scroll independently. Staff can select an
existing image for a product from the image picker or add a new product using
the collapsible image pool.

The manager-only **חנות → אספקה** page tracks supply quantities, minimums,
suppliers, and received deliveries with costs. Low-stock items are highlighted.
Quantities are adjusted manually or by recording deliveries; the latest 100
deliveries are shown. Product-to-supply quantities can optionally be configured.
Order counting starts disabled; once enabled, new kiosk and personal orders deduct
their mapped supplies, even into negative stock. Unmapped products do not deduct
anything. Deleting a counted order restores its recorded quantities, even if
counting was subsequently disabled. Earlier orders are not counted retroactively.
Counting requires InnoDB order, product and supply tables. Product availability
remains separate from supply quantities; a shortage does not block orders.

Management and admin customer and order statistics follow the financial report
rule: only customers whose current account number is at least 50 are included.
Orders without a matching customer are excluded, and changing a customer's account
number changes whether their historical orders are included. Product, staff and
message counts are not filtered.

### Pub message boards

The in-person and personal forums can show and post messages, upload images,
pin or delete posts, and refresh content. Board text can trigger chatbot,
and image-generation features where configured.
In the admin panel, the in-person forum's inactivity close timer can be set
from 1 to 7200 seconds or disabled with 0; it defaults to 90 seconds. Pointer,
keyboard, typing and wheel activity renew the timer. Customer logout retains
its separate inactivity timer and does not close an open forum. Changes are
sent to connected shop terminals. Personal forums are unaffected.
Posts cannot be text-selected; their action menu still offers copying. The
composer remains selectable and editable.
The composer grows as text is entered and scrolls when it reaches its height
limit. On desktop, Enter sends and Shift+Enter adds a line; on touch devices,
Enter adds a line and the send button posts the message.
The forum stays nearly full viewport height, including at small screen sizes.
On touch devices, it fits the visible viewport while the on-screen keyboard is
open and returns to its normal height when the keyboard closes. Tapping send
posts without dismissing the keyboard, so another message can be entered.
Forum text size can be set to small, medium or large for the current browser
session. Changing it keeps the same message in view.

The device remembers the last message read in the forum. New posts do not move a
reader who has scrolled up; a button shows how many are unread and jumps to
them. Reopening returns to the same place, with a divider before the first post
that arrived since. Sending a post jumps to the end.

The size control and the info (**i**) button sit in the forum header,
in one row with the title and close button. The info button offers basic
guidance and lists configured commands when enabled. Tapping a forum
image opens a viewer with zoom, download and image
copy controls; image copying depends on browser clipboard support.
Forum image uploads accept JPEG, PNG, WebP and GIF up to 20 MiB and 40 million
total pixels (including animation frames), with at most 100 frames. Images are
re-encoded as WebP, automatically oriented, stripped of metadata and resized to
fit 2048 pixels per side. Lossless encoding is preferred when close in size;
otherwise quality-focused compression retains transparency and animation.
Uploads require a same-host browser Origin. Two
uploads can be processed at once; if the forum is busy, the draft remains
available for retry. Upload failures retain the draft.
Live posts continue to refresh during image selection and upload; the board
catches up after returning from the picker or a suspended page without clearing
the image preview or message draft. Failed post refreshes are retried.
The composer shows its prompt as an info tip over the empty text box, in the
name field's frame and font. The tip cycles through anonymous typing counts
(excluding the viewer’s own tab) and the original animated bot messages.
When the composer contains text, the tip is hidden and the draft is
never replaced. Activity is also announced to screen readers. Typing status
expires after inactivity or disconnection; no draft text is sent for presence.
For each bot, managers can configure a busy notice to appear immediately,
after its current response, after a delay (five seconds by default), or not at
all, and edit its Hebrew and English text. Requests made while busy are not
queued or processed later. Pending delayed or after-response notices are
coalesced per bot and language. Presence, bot activity and pending notices are
in memory and shared by clients of one Node process; multiple processes or
hosts require a shared transport before they can exchange these updates.
Managers can optionally allow chatbot follow-ups without its name, either for
the same browser session or anyone. A successful chatbot reply must be among
the preceding 1–20 board posts and within 1–120 minutes, as configured; each
successful reply renews the window. Failed or busy requests do not renew it.
The window is held in one Node process and is lost on restart. Painter commands
do not implicitly call the chatbot.
Changes apply to new posts immediately after saving; recent successful replies
are tracked in memory even while follow-ups are disabled, so enabling them can
apply to an existing conversation.
The painter also has optional follow-ups for text posts, configured in the
robot automation settings. They are disabled by default; the default scope
when enabled is anyone, with a five-post, ten-minute window. Managers can
select the same browser session instead, set limits of 1–20 posts and 1–120
minutes, and customize the follow-up instruction. Each request generates a
new image from the previous description plus accumulated additional requests,
preserving picture/painting mode and product-image handling; it does not edit
the previous image. Explicit painter commands start a new description.
Explicit chatbot and instruction commands take priority over painter
follow-ups; an eligible painter follow-up takes priority over an implicit
chatbot follow-up. Only a successfully generated and posted image renews the
window and its description. Busy requests are not queued and failed requests
are not added to the description. This context is in memory, lost on restart,
and tracked even while follow-ups are disabled.
Chatbot fast replies are enabled by default, including for existing settings.
The automation page can disable this mode to restore full-context behavior.
Fast replies send at most 2,000 characters of priority-ranked facts (or the
smaller configured facts/summary limit), six recent forum posts within 1,200
characters (or smaller configured limits), and two history messages with up
to 1,000 characters each. The current user request is kept intact. In fast
mode the forum uses the latest posts instead of the configured historical
range, and facts/forum summaries do not make additional AI calls. Replies
are instructed to be brief unless the user asks for detail. Facts, forum
context and optional search are prepared concurrently in both modes. Search
still uses its privacy-preserving AI decision and reports failures explicitly;
it is not silently skipped. Fast search uses up to three sources and 1,000
characters per source, with a 768-token Brave context budget instead of 2,048.
Provider generation time remains outside the
application's control.
The automation page also has a relevance section, enabled by default. It
assigns topic tags, a 0–100 relevance score for the current request, and a
separate 0–100 filtering level to facts, forum posts, prior conversation and
search results. Scoring uses local English/Hebrew word overlap, matching rule
tags, levels and a small recency bonus for conversation context; no AI calls
are added. It is lexical matching, not semantic understanding. Different
wording or implicit references can be missed; lower the threshold or disable
relevance filtering if broader context is needed.
Editable rules persist in the private bot configuration. Each rule targets
all sources or one source, and matches comma-separated keywords/phrases,
`#123` for an exact fact/post ID, or an exact search-source URL. Rules add
tags; the last matching rule sets the level. A level of zero excludes the
item. Automatic topic tags supplement configured tags. Defaults require
level 10 and score 25, with six items per source (history is capped at two
and fast search at three). Items rank by score, then level and recency, with
duplicate text removed. Selected forum/history items retain chronological
order. Tags, level and score accompany the selected context sent to the AI.
Saved fact priorities still apply separately: priority zero stays excluded,
and priority-100 facts retain exclusivity and bypass relevance/level/count
filters. Existing character budgets still apply. Current requests and system
instructions are never filtered. Search runs its existing private decision
first; if filtering leaves no usable results it explicitly reports that
current information could not be verified. Disabling relevance restores the
previous context selection, independently of fast-reply mode.
Managers can opt in to on-demand Brave LLM Context or Tavily search in a
separate live-information section for replies from any chat provider. The model decides whether a search is
needed and generates at most one query from recent conversation; the query
goes to the chosen search service and results are untrusted context for the answer. Queries may
contain conversation data despite instructions to omit sensitive information.
This needs the selected service's API key (and a plan supporting LLM Context
for Brave) and can incur
additional model and search charges. Search is off by default and is not used
for summaries, instruction rewrites, translations or image generation. Search
errors are surfaced; an empty result is communicated as unverified. Managers can
request concise replies and suppress search-process commentary, and select
source links, source names without links, or neither. When links are disabled,
common URLs and citation markers are stripped only from search-backed replies.
Other formatting and source-name suppression are model guidance, not guarantees.
The old chatbot search switch migrates to the new section when no new switch
has been saved; existing enabled configurations stay enabled.
Managers can edit the saved chatbot facts, including the first baseline fact,
reorder them for prompt context, and remove empty rows from the management
panel. Each fact has a priority from 0 to 100: 0 excludes it from chatbot
context, 50 is neutral, and 100 excludes lower-priority saved facts. Priorities
rank background facts only; the current request and system instructions remain
authoritative. When a context character limit is reached, lower-priority facts
are omitted before higher-priority facts; this does not delete database rows.
Fact IDs remain stable when their display/prompt order changes.
For replies without a name trigger, managers can configure a focus rule, its
prompt, background priority and recent-forum priority (0–10), and the number of
recent posts (1–20). By default the rule requests a neutral, message-focused
reply, uses saved facts only when explicitly requested, and prioritizes recent
forum posts. Saved facts are still sent to the AI at priority 0 so explicit
requests can use them. The recent-post selection excludes posts made after the
message being answered. It sends recent text posts to the AI even when the general
forum-knowledge switch is off; set the follow-up forum priority to 0 to prevent
this, or disable the focus rule to retain normal chatbot behavior. Explicit
name triggers and the painter are unaffected. Provider instructions are
guidance, not a guarantee of generated tone or content.
Managers can create, edit, pin, enable or delete text posts in the messages
section. These posts are shared with the message board, so editing or deleting
one also changes the board. Only pinned, enabled, unexpired posts appear in the
shop display. Temporary posts expire after their configured number of minutes.
Pinning a message from the forum re-enables it and clears any earlier expiry.
A message added to an open display is shown first, ahead of the order and
priority rules. Pinned forum messages carry a 📌 mark.
The messages section also controls visibility, position, speed, text styling,
and manual or priority-grouped random order.

The client loads display messages from the database, updates them when posts
change, and checks again every 10 seconds for missed updates and expiry.
Messages are displayed as text; reduced-motion settings stop the animation.

### Robot credit alerts

`module/tools/botAlerts.js` checks every logged bot error for a billing failure
(HTTP 402, depleted or insufficient credit, Tavily plan limits). Ordinary rate
limits and timeouts are ignored. In that case the robot answers the forum post
with a short "out of credit" line (editable in the command settings for each
language), and the error list shows `Out of credit at <provider>`. An active alert is logged as `[BOT_ALERT]`,
audited (`/bots/budget-alert`, `/bots/budget-alert-cleared`), stored beside the
bot settings, and cleared when the affected robot next replies successfully.

The "התראות על קרדיט רובוטים" bot settings choose the channels: the management
banner (default, administrators only), the shop terminals' scrolling bar, and a
popup to admins, named users or everyone. Terminal and popup delivery reaches
only connected screens; it is not queued. A continuing failure is re-sent after
the configured interval.

## 4. Route reference

### Hardware connection foundation

`/hardware/connect` is a device-authenticated WebSocket upgrade endpoint, not
a browser session endpoint. It requires TLS directly or an HTTPS reverse proxy
on loopback, and a per-unit username and password. Managers create and edit accounts,
reveal recoverable passwords and remove accounts on the hardware page; usernames are also
device IDs, and passwords are 4–64 printable ASCII characters. Password hashes
and encrypted recoverable passwords are stored in a private file outside the
repository, with the path optionally overridden by `HARDWARE_DEVICES_FILE`.
The private encryption key is stored in a sibling `.key` file and must be
backed up with the account file; a missing or invalid key is not replaced if
encrypted passwords exist. The key does not protect against compromise of the
application account. Existing hash-only passwords require a reset for reveal.
Old token-only accounts are disabled and
must be assigned new passwords. Account changes take effect immediately and
username or password changes or removal disconnect active sockets. ESP32
firmware verifies the server hostname and certificate using bundled public CA
roots or an explicitly configured private CA. A pre-flashed unit accepts its
Wi-Fi, server address and pre-created device credentials through its local
setup portal; this uses a shared setup password and local HTTP, so setup must
be performed in a trusted location. The manager hardware page provides a
local Web Serial installer with prebuilt board-specific images; installation
events are audited through HTTP middleware. It writes selected flash regions,
not the entire flash, and only preserves settings with the project partition
layout. After a successful write and restart, the installer closes and shows a
persistent completion message above the refreshed units list, including any
port-release or audit warnings. Connection status continues to refresh every
five seconds; installation success does not imply the unit is online. The
manager-only `GET /manage/hardware/devices` lists configured units without
credentials. A heartbeat detects lost connections; connection counts and
timestamps persist across restarts, while current connection state is
process-local. Last-seen persistence may lag by up to a minute while connected.
Per-unit connection activity is read from the existing audit log using a
server-generated reference; events before references were assigned cannot
be linked retroactively. Password reveal is a manager-only, no-store,
same-origin POST and is audited by the HTTP middleware. Authentication attempts
are rate limited and audited via the shared action audit API, without usernames
or passwords. Hardware is disabled
on the agent port. Devices cannot control Spotify. Timed digital output
sequences for successful orders are described in the hardware guide. See
[hardware setup](../hardware/README.md).
Managers can also choose an audio destination, which plays an unarchived
audio-library clip on all connected shop and personal devices, kiosk (shop)
devices only, the triggering device, or the personal devices of selected
customers (chosen by name). The triggering device exists only for orders, order
deletion and kiosk login or logout; WhatsApp orders have none, and a manual test
of it plays on kiosks. Devices receive audio only while connected with sound
enabled, and browsers require an earlier user interaction before playing.
Delivery is immediate and best effort: no eligible connection is shown as a
warning, and one parallel group can hold one audio action.
The external devices page contains controller and Spotify settings and status.
Managers configure named WS2812 or analog RGB strips separately from rules,
including wiring and a default color (initially blue). A nullable per-customer
color is editable in the kiosk and personal account windows. Firmware 1.4.0
keeps the most recent valid login's color until the login changes; logout or
session invalidation restores the previous valid login's color or each strip's
default. Personal sessions remain logged in until logout, expiry or revocation;
kiosk logins are cleared on server restart. Pre-existing personal sessions
without a recorded RGB login time use their last activity at first observation.
Reconciliation occurs on changes and at five-second intervals; a disconnected
strip retains its last color and is reconciled on reconnection. Stop turns off
all controller outputs; do not treat the strip as a safety control. Rewiring or
deleting a configured strip requires the original controller online so the old
output can be released. Configured strips reserve their pins while lit.
Customer RGB interaction actions use the event customer's color or the strip
default; login state is reapplied on the next reconciliation. Missing or changed
strip configurations invalidate queued actions.
The interactions page lets managers select hardware, Spotify and/or message destinations
and shows the corresponding action choices. It configures best-effort ESP32 digital-output, three-channel RGB,
whole-strip WS2812, timed or latched relay and Spotify actions. Triggers include
successful kiosk/personal orders, order minimums and customer order-count
multiples (also for WhatsApp), kiosk customer selection and logout, first
personal registration, manager personal messages, new manager display-board
posts, display broadcasts, manual stock changes at or below a threshold, and
weekly schedules in the system time zone, and a customer successfully deleting an
order from the kiosk or personal app (not manager deletions or a cancelled
WhatsApp draft). The original order trigger remains limited
to kiosk/personal orders. Order counts are the existing automation counters,
not backfilled history; deleting the personal profile resets its counter.
Orders do not decrement stock. Each changed stock value at or below the threshold
fires independently. Schedules are process-local and skip occurrences missed
while stopped. Customer/product filters apply only where the event supplies
them; customer-playlist actions require a customer-specific event. Manager-message
triggers optionally match full message text exactly, case-sensitively after
trimming surrounding whitespace, and display broadcasts can filter by
all-screen or selected-screen audience. Message actions persist a public board
post or broadcast to currently connected, authenticated shop displays, or show a
temporary announcement in the scrolling line of connected shop displays; no
recipients is reported as a failure. Automatic messages do not fire
manager-message triggers, avoiding loops. Tests send messages for real. Message
text is stored in private rule configuration but never in the action audit.
A macro can combine controllers, Spotify and messages in sequential or parallel groups; Spotify-only
rules require no controller. Separate rules run concurrently on independent
resources. Firmware 1.3.0 supports separate pins on one controller in parallel;
older or unidentified firmware reserves the entire controller. Analog RGB
reserves three pins and one of two concurrent RGB slots. Overlapping macros
reserve their resources and wait in arrival order, with up to 20 waiting jobs
per resource and no fixed saved-rule count. Spotify uses the
existing playback lock and volume limit. An in-flight Spotify request cannot
be undone by stopping a controller. RGB fades are
included in each activation's duration. Sound output is a disabled placeholder.
Connected firmware reports its version, board and capabilities. A manager can
test a rule or stop a controller and clear its waiting queue.
Rules persist privately; active and queued jobs are process-local. Device
acknowledgements, bounded per-resource queues, expiry, local off timers and the
shared action audit API are used; these are not safety-critical controls. An
output failure after a sequence starts requests a controller stop when supported
and audits that cleanup; controller stops cancel all active outputs on that
controller and may turn off latched outputs from other rules.
Managers configure the Spotify client ID, redirect URI and optional Client
Secret on the external devices page; saved settings override optional environment defaults. Invalid
configuration disables Spotify without stopping the application.
Authorization uses the server-side Authorization Code flow when a Client
Secret is saved, and PKCE otherwise. The secret and access and refresh tokens
are stored in private files outside the repository and the secret is not
returned to the browser. Spotify is disabled on the agent port.
Customers can save playlists owned by the connected account. Only matching
custom interactions can queue a random customer-playlist track. Customers can
choose share (the default) or takeover in either account UI. A separate
customer-choice interaction snapshots that choice with the playlist at enqueue
time. Takeover immediately continues the customer playlist; share plays one
track after the current track, or immediately if playback is idle or paused,
and attempts to restore the observed next item, including an item without
playlist context. When paused, it checks the exposed Spotify queue for the
next item; without one it plays the customer track and then pauses. If Spotify
rejects queue access, returns invalid queue data, or the next item is unsupported,
it still plays the track, then pauses and reports that restoration was unavailable.
Temporary API or network errors can delay playback. Share attempts
restoration even after manual changes and may
override them. Exact queue restoration and later playlist continuation are not
guaranteed by Spotify's API; failed or uncertain operations are reported.
The existing customer-track action retains its previous timing behavior. The serialized
worker either waits for the current track or switches immediately according to
the interaction's timing, then tries to restore a previously playing playlist
or album. An immediate switch restores the interrupted track and position.
When playback is paused
or has no playlist or album context, it starts the customer's playlist at the
selected track and lets Spotify continue normally. It uses the active device
when no device is configured, or the sole available device when none is active.
Queue restoration and manual-change
detection are best effort; failures do not undo purchases. Requests are
deduplicated per order; a manager can test with a selected customer without
creating an order, using the same persisted playback queue and restoration. The
interaction completes on enqueue, not playback; a restart before enqueue can
lose its in-memory job. Queued requests survive rule changes. Automatic order
songs outside interactions are removed; managers can use
play, pause, previous and next test buttons in Spotify settings. Tests use the
shared playback lock and can cancel an active customer-song request; pending
legacy automatic requests are retired, while in-flight requests can recover.
Disconnect deletes tokens, assignments and request history. See the
[Spotify setup](../README.md#spotify-playback-controls).
An ESP32 with no saved Wi-Fi starts a local setup access point; holding its
configured BOOT button for five seconds also enters setup. The entered network
is saved only after a successful connection. The shared setup password and
local HTTP provisioning are not suitable for untrusted environments.

The paths below are mounted by `app.js`; subpaths are relative to the shown
prefix. `:data` is a path parameter.

### Login and app

| Prefix | Methods and paths | Purpose |
| --- | --- | --- |
| `/` | `GET /`, `GET /login`, `POST /login`, `GET /logout` | Staff login/session |
| `/` | `GET /lang/:lang` | Set session language (`he` or `en`) |
| `/app` | `GET /`, `/messages`, `/theme`, `/ui-config` | App shell, language data and appearance config |
| `/app` | `GET /header`, `/topMenu`, `/sideMenu`, `/floatMenu`, `/content`, `/contentScript`, `/about`, `/footer` | App interface fragments |
| `/app` | `GET /getProducts/`, `/getProductsJson/` | Product list for the ordering UI |
| `/q` | `GET /`, `POST /login` | Public QR link landing page and [QR code login](#qr-code-login) |
| `/manage/qr-login` | `GET /links`, `GET /links/:id?base=<site address>`, `GET /links/:id/visits`, `GET /visits`, `GET /visits/:id`, `GET /orders`, `GET /actions`, `GET /live`, `POST /links`, `/settings`, `/design`, `/pause`, `/resume`, `/revoke`, `/delete`, `/disconnect`, `/new-code` | Manager-only QR link control, live usage, action timeline and poster design |
| `/personal` | Personal registration, session, products, ordering, account, forum and image endpoints | Personal app with a separate session |
| `/manage/personal` | Settings, registered users, customer details and policies, product restrictions, messages, invitations and session revocation | Manager-only personal app configuration |

### Customer ordering (`/client`)

| Method and path | Purpose |
| --- | --- |
| `POST /searchName/` | Search customer names/nicknames |
| `POST /userLogin/`, `POST /userLogout/`, `POST /userAutoLogout/` | Customer screen entry/exit |
| `POST /getUserPage/` | Customer details, purchase history and saved game scores |
| `POST /changeNick/` | Change customer nickname |
| `POST /requestOrderPage/` | Validate quantities and build order confirmation |
| `POST /placeOrder/` | Save purchase and update customer sum |
| `POST /deleteLastOrderConfirm/`, `POST /deleteLastOrder/` | Review and delete most recent purchase |
| `POST /getDisplayInfo/` | Fetch messages for the shop display |
| `GET /windowIsOpen/`, `GET /windowIsClose/` | Client window status hooks |
| `POST /game-score` | Score a game round for the logged-in customer |
| `GET /game-scores` | Read saved game scores for the logged-in customer |

### Games

Every game is an entry in `public/js/game-registry.js` (settings fields and
scoring rules) plus a script that plays it; the design page builds its "🎮 משחקים"
section from the registry. Games are configured in the `gaming` part of the UI
settings. The browser sends what happened in a round and the server calculates
the points; each round is one row in `<orders table>_game_scores` (customer,
game, score, items, best combo, time). Best and total are computed from those
rows, and deleting a customer deletes them. The user window displays compact
gold score badges for games the customer has played, with best and total points
by default and the picking level. In design → user window, managers can hide
scores, choose best/total/both, and toggle round counts and picking levels.
These settings can be linked to a theme. Users with no rounds get no empty
score section. Scores are loaded when the window opens, without polling or
animations. Scores have no reward use; a
round counts even if its order is later cancelled, and the round data comes from
the customer's browser, so do not attach rewards without tighter checks.

Dragging from the signed-in badge starts a separate picking game
(`badge-pick.js`), registered as `picking`. With `nameInvite.pickLevels` on,
clearing a round moves that customer up a level. Rounds send timed pick/trap
events; the server checks the saved level and calculates points and bonuses
with the shared registry rules, then stores the round and progress. The game
loads best score/level from the server on login; local storage is only a cache
updated after successful writes. Failed writes notify the player and do not
advance the cache. Earlier device-only results are not imported as verified
server scores. Levels add
moving patterns, bugs that spill fruit, single-fruit rounds and a time limit.
Bugs also take points and hearts (`nameInvite.pickHearts`, 0 disables damage),
and from level 4 they crawl toward the basket. The best score is kept on the
server. Movement is off in power saver and reduced motion.

The first game, `lasso`, starts by dragging from the small round 🪢 button beside
the usage guide's sign under the name field (with the usage guide off, from the
"pick what you fancy" label, which needs the order guide turned on): each product
caught is added to the order, and scores points plus a combo and a catch-them-all
bonus. Products already in the order are not caught.

On the kiosk the usage guide sits in a fixed panel under the name field. The area
above the field has one fixed height: a small invitation to write a name before
sign-in, then the customer's greeting and page button.
### Management (`/manage`)

| Methods and paths | Purpose |
| --- | --- |
| `GET /` | Management page |
| `GET /theme`, `POST /theme`, `GET /ui-config`, `POST /ui-config` | Read and save shop appearance settings |
| `GET /background-images`, `GET /background-folders` | List background assets |
| `GET /message-board/posts`, `POST /message-board/post`, `/message-board/pinned-text`, `/message-board/custom`, `/message-board/delete`, `/message-board/delete-many`, `/message-board/remove-image` | Manage messages, update pinned text without changing its display settings, delete up to 10,000 selected posts per request, and remove conversation images without deleting their text; image files remain on disk |
| `GET /getItemImgs`, `GET /getProducts/` | Load product/image lists |
| `POST /searchNameManage/:data`, `/insertClient/:data`, `/deleteClient/:data`, `/editClientFields/:data`, `/getUserDetails/:data`, `/deleteLastOrder/:data`, `/updateNameList/` | Find, maintain and import customer data |
| `POST /getAllData/:data`, `/requestReportArchive/:data`, `/getUserOrders/:data`; `GET /getItemsBought/`, `/getListOfArchiveReport/` | Query current and archived records |
| `POST /insertProduct/:data`, `/editProduct/:data`, `/deleteProduct/:data`, `/uploadItemImg`, `/uploadItemImgOld` | Maintain products and images |
| `POST /product-image/:id` | Update a product's image from the existing image pool |
| `GET /supply`; `POST /supply/item`, `/supply/adjust`, `/supply/supplier`, `/supply/delivery`, `/supply/recipe`, `/supply/counting` | Manage supply inventory, suppliers, received deliveries and optional order counting |
| `POST /backupTable/`; legacy `GET /removeOldBackups/`, `/resetClientsDataAfterRead/` | Verified customer/order backup; legacy mutation GETs return 405 |
| `GET /infotables`, `/retable/` | Information tables and table recreation |
| `GET /status/audit?before=<offset>` | Manager-only action-log page; newest first, `no-store` |

### Accounting (`/accountant`)

`GET /` redirects managers to `/manage#accounting`; accounting-only staff receive
the same workspace in a restricted staff page. Data and maintenance routes are:

- `POST /getAllData/:data`, `POST /requestReportArchive/:data`
- `GET /getListOfArchiveReport/`
- `GET /createFileReportOrders/`, `GET /createFileReportClients/`
- `POST /backupTable/`
- Legacy `GET /removeOldBackups/` and `GET /resetClientsDataAfterRead/` return
  405 without changing data.

The page, all accounting APIs and `/report` files require class 75 or lower
(accounting, managers and admins), with QR sessions explicitly excluded.
The reporting workspace is an internal management tab, with a restricted staff
shell for accounting-only users. Two live-section buttons open only unreported orders by time and
buyers by last activity, with precise list columns, CSV/Google-sync export and
print/PDF. Full backups load read-only through the same lists. The date-analysis
section combines current and fully archived orders without duplicate IDs, separates
archived-only totals, and provides daily buckets for future graphs. Customer-only
archives remain available as buyer lists but cannot reconstruct missing transactions.
Lists open only on button presses. Search, full order details, totals, warnings,
immutable saved history, verified backups and explicit closing.

New `/accountant/reports` routes:

- `GET /preview`, `/recent` (today and yesterday in system time), `/history`, `/:id`
- `POST /save`, `/backup`, `/close` (preview fingerprint and explicit confirmation)
- `POST /legacy` saves a read-only buyer list from an allowlisted customer archive
- `GET /:id?snapshot=1` views a full backup snapshot
- `GET /:id/download?type=clients|orders|simple|order-list|order-details|buyers`, `/:id/backup`
- `GET /:id/pdf?type=order-list|order-details|buyers&sort=newest|oldest` returns a PDF download
- `POST /:id/export` writes the saved CSV to a private local outbox, not Google Drive.

Google Drive authorization and synchronization are configured externally;
local export success is never reported as upload success.

`getAllData` accepts scope numbers: 1 = orders, 2 = customer accounts above 50,
3 = all customers, 4 = positive customer balances, 5 = grouped unreported orders.

### Message boards and live events

| Prefix | Methods and paths | Purpose |
| --- | --- | --- |
| `/mboard` | `GET /openBoard`, `/reloadPosts/`, `/windowIsOpen/`, `/windowIsClose/`; `POST /insertPost/`, `/pinPost/`, `/deletePost/`, `/insertImage` | In-person board |
| `/events` | `GET /`, `/status`, `/refreshClients`, `/audio/:id` | Server-sent events (SSE) and recipient-scoped audio |

The board prefix also provides `GET /presence` (SSE) and
`POST /presence/typing` for authenticated, per-connection forum activity.
The browser uses the existing `/events` stream for presence as well as other
live events, avoiding a second long-lived connection for each open forum tab.

### Admin (`/secretadminpanel`)

- `GET /` opens the admin page.
- `POST /createUser` creates a staff account.
- `GET /system-time` and `POST /system-time` read and save the
  [system time zone](#system-time) (System Time tab; admins only).
- `POST /restart` requests a Nodemon restart; it is available only when the app
  was started with `npm start` under Nodemon.
- `GET /port-settings` and `POST /port-settings` read and save distinct main
  and localhost-only agent ports. Saved ports override the `APP_PORT` and
  `APP_AGENT_PORT` environment defaults and apply on the next startup. The
  agent port does not isolate shared application data.

## 5. Data stored

Table names come from environment variables (`DB_TABLE_*`). `app.js` creates
these tables at startup if they do not exist.

| Record | Main fields | What it represents |
| --- | --- | --- |
| Users | `userId`, `class`, `user`, `password` | Staff accounts and access class |
| Sessions | `sessionId`, `time`, `userClass`, `userName`, `session` | App session records |
| QR login links | `id`, `nonce`, `code_hash`, `label`, `created_by`, `expires_at`, `revoked_at`, `uses`, `paused`, `max_entries`, `session_minutes`, `open_from`, `open_to`, `open_days`, `design` | Time-limited kiosk links (`<orders table>_qr_logins`) |
| QR login visits | `id`, `link_id`, `result`, `entered_at`, `last_seen_at`, `ended_at`, `ip`, `device`, `orders`, `total`, `link_label`, `device_id`, `user_agent`, `details` | QR entries, blocked scans and per-visit usage (`<orders table>_qr_visits`) |
| QR login orders | `id`, `visit_id`, `order_id`, `client_id`, `client`, `info`, `total`, `created_at` | Orders placed from QR visits (`<orders table>_qr_orders`) |
| Customers | `id`, `last_action`, `sum`, `account`, `name`, `nick` | Customer identity and running balance |
| Orders | `orderid`, `sign`, `time`, `info`, `sum`, `clientid`, `client` | Purchases and report status |
| Products | `itemid`, `itemorder`, `stock`, `price`, `itemname`, `itemimgpath` | Shop products and image paths |
| Supplies | items, suppliers, deliveries, product mappings, order consumption and settings | InnoDB tables prefixed `<orders table>_supply_`; supply quantities are separate from product menu availability |
| Posts | `postid`, `date`, `user`, `post`, `img`, `pin`, display settings | Board posts and shop-display messages |
| Facts | `factid`, `date`, `level` (chatbot priority 0–100), `fact`, `sort_order` | Ordered text facts used by the app |

Customer records are linked to orders by customer ID. Reports can be saved as
CSV files. New immutable reports and full customer/order snapshots are stored in
`<orders table>_accounting_reports`; JSON backup downloads support independent
retention. Legacy customer-table snapshots remain readable.
Board uploads are stored under `public/img/posts/`.

### Media library

The manage page "ספריית מדיה" tab covers every image in the `library`, `items`,
`photobot`, `posts`, `outro`, `bgAnim` and `abirim` folders of `public/img`
(`ui`, `anim` and `qrCode` are system or generated and excluded). Robot painter
images are therefore included through `photobot`. Logic is in
`module/tools/mediaLibrary.js` and `module/tools/mediaReferences.js`, served at
`/manage/media` by `routes/router_manage_media.js` (staff session, same-origin
writes). Images are identified by their path relative to `public/img`.
The media page has separate image-library and sound-library tabs; image upload
is a section inside the image-library tab.
New painter images notify open management pages after saving; the active media,
product-image and background pickers refresh, and reopening a tab reloads its
images. From the media viewer, a manager can select an image as a draft shop
background (which still requires saving the theme), or copy it to `items` for
use in products without moving or changing the original forum image.

Actions are POST verbs (`upload`, `remove`, `rename`, `move`, `duplicate`,
`edit`) with paths in the JSON body, so the audit middleware records
`/manage/media/<verb>` without file names. Uploads go to `library` and are
validated with sharp (JPEG, PNG, WebP, GIF; 20 MB, 40 MP). Edits (rotate, flip,
trim, crop, resize, brightness, saturation, grayscale) work on a copy or replace
the original; animated images are not editable.
`duplicate` optionally accepts a destination folder; without one it continues
to create the copy beside the original.
The media library, product image pickers and background picker support filename
and file-type filters plus ascending and descending name, modification-date and
file-size sorting. Filtering only changes the visible list, not saved image or
background selections. The background-image endpoint retains its path-only
response by default and supplies metadata when `metadata=1`.

The kiosk loading spinner is configured under Design (`loader` in
`ui-config.json`, validated by `module/tools/loaderConfig.js`): ring, dots or a
chosen image with animation, speed, size, colour, and a list of texts (one per
line) from which one is picked on each load.

#### Storage report

The media page's "נפח אחסון" tab shows what the system stores, from
`GET /manage/media/storage` (`module/tools/storageReport.js`). Each scan reads
the project folder (symlinks are not followed) and the database table estimates;
it runs only when the tab comes into view or on refresh, and writes nothing.
Sizes are file lengths, not allocated disk blocks. The tab shows free disk
space, categories sorted by size with their ten largest files (every table for
the database), and these checks: product or post pictures and sound clips that
are missing from disk, sound files outside the library, removed clips still
kept, pictures nothing refers to, and leftover `.tmp` files. A source that
cannot be read is named and its checks are skipped.

Cleanup uses the existing tools: image categories open the image library (which
has a "לא בשימוש" filter for bulk delete), sounds open the sound library, and
the picture cache has its usual clear button. Logs, shared images and reports
are shown only.

#### Image delivery

Pictures in `items`, `posts`, `photobot`, `library`, `abirim`, `outro` and
`bgAnim` are sent through `module/tools/imageDelivery.js`, which resizes and
re-encodes them (WebP by default, optionally AVIF) and caches the copies in
`data/image-cache`. Stored files are never changed, icons and QR codes are left
alone, and the original is sent whenever a copy would not be smaller. The same
access checks apply as before. `?original=1` returns the stored file (editors,
downloads and QR export use it), `?w=` asks for a width and `?w=full` for the
enlarged view. Each browser measures its speed with
`/image-delivery/probe` and reports `slow`, `medium` or `fast` in the `imgNet`
cookie (30 minutes); the `Save-Data` header counts as slow. Managers set
quality, widths, format, speed thresholds and cache limits in the media
library's "הגדרות מסירה" tab (`imageDelivery` in `ui-config.json`, saved through
`/manage/image-delivery`).

Sounds are stored as WAV and sent through `module/tools/audioCompression.js`,
which re-encodes them with `ffmpeg` (MP3 by default, optionally AAC or Opus) at
a bitrate that follows the same connection tiers, and keeps the copies in memory
only. The original WAV is sent when compression is off or fails. Shop sound
effects are cached by the browser for `audioCacheHours`; voice messages and live
broadcasts stay `no-store`. Management playback uses the stored files.

Usage is detected from products, board posts, the `ui-config.json` backgrounds
and loader image, and text references in `public/css`, `public/js` and `views`. Rename and move
rewrite product, post and background references (and roll back on failure);
products keep their image only inside `items`, posts only inside `posts` or
`photobot`, otherwise the move is refused. Removing an in-use image requires
confirmation (`force`) and clears the references (posts lose the image,
products revert to `img/items/1.png`, backgrounds are dropped). Images
referenced by site code are protected from rename, move
and removal; images used dynamically by code are not detected.

### Client audio

The kiosk and personal app have a sound toggle in the top-right
header area. Sound defaults
to on and the preference is stored in the browser, shared across these pages
on the same origin. Muting stops current playback. Browser autoplay rules may
prevent playback until a user interacts with the page; blocked sounds are not
replayed. Audio failures do not change order or messaging outcomes.

The management design and media pages map product selection, successful
orders, sent forum posts, received forum posts and received manager messages
independently to a built-in tone, silence or a library file. New forum posts
and images send a separate live sound event to other sessions; board refreshes
and reconnections do not themselves play it. Multiple tabs sharing a staff
session are treated as the same sender. Settings are refreshed on reconnect
and when changed.

The design and media pages provide the same library controls for
uploading, recording, previewing, renaming and removing sounds. Managers can
sort by name or upload order, or save a shared manual order using the up/down
buttons. They can search and select multiple sounds, then remove them or rename
them with a shared base name and sequential numbers. Batch operations use
individual requests; failures are reported and remain selected for retry.
Stale manual-order changes are rejected and the list is refreshed.
Removing a sound resets any interactions using it to their default tones and
notifies connected clients. Removed files are archived rather than erased so
previously saved personal messages remain playable; they cannot be selected
or sent again through the library.
The library lists scroll within the management pages and adapt to mobile
screens. Successful uploads, renames, removals and reordering notify connected
manager pages over the existing event stream; interaction settings changes also
refresh those pages. Reconnection refreshes missed changes. Unsaved names and
still-valid sound selections are preserved during refresh; a removed selection
is reported.

The selectable library includes original synthesized presets, including a
cash-register sound and vowel-like sounds. Presets are generated from the
application code without modifying existing library data on read. Managers can
rename, reorder, assign and archive them like uploaded clips; preset IDs and
audio remain stable so saved messages continue to play after upgrades. Editing a
preset saves a new library clip instead of replacing the preset.
The send-audio section also provides upload and recording controls; its new
recording or upload is selected for preview and sending after it is saved.
The messages picker and each interaction selector have a preview button.
Interaction previews play the current draft choice (including built-in tones)
without saving it; the button is disabled for silence. Preview failures are
shown in the corresponding status area.

The browser converts supported source formats to 16 kHz mono 16-bit PCM WAV.
If browser decoding is unavailable or fails, the server uses `ffmpeg` from
PATH to decode the upload instead, subject to its installed codec support.
FFmpeg is required for this fallback; errors are reported if it is unavailable
or the file cannot be decoded. Microphone access requires permission and HTTPS
or localhost. Inputs are limited to 10 MiB and a manager-configurable 1–300
seconds (default 60); server decoding is bounded by time and concurrency.
The shared recording editor offers live microphone metering and waveform,
pause/resume, waveform or numeric range selection, playback, delete, trim,
fade-in, fade-out and undo. Recordings must be saved explicitly. Existing clips
can be edited in place or saved as new clips; replacement requires confirmation
and changes all references, including previously sent personal messages.
Library and editor actions use compact touch-sized icon buttons with accessible
names and tooltips; recording and selection playback controls reflect their state.
Editor playback controls sit immediately above the waveform's beginning.
On the waveform, one finger selects or adjusts a range; normally two fingers
pinch to zoom and drag to pan. A separate touch-selection mode uses two fingers
to adjust the current range instead. Up to 16 additional non-overlapping
ranges can be saved for effect processing; the current range is also included.
Buttons provide zoom and pan without touch. Effects can be previewed without
changing the clip and applied with undo: two granular, duration-preserving pitch
variants, pitch with speed, reverb, delay (mixed or wet-only), doubling, reverse,
loop, random slices, stutter, robot, distortion, tremolo, low-pass and bitcrush.
Speed can be set from 0.125× to 4× and changes pitch as well as duration.
Up to eight effects can be arranged serially, mixed in parallel, or arranged
in two serial chains mixed in parallel, with a wet/dry mix per effect.
Parallel branches are averaged; for duration-changing
effects shorter branches are silent after they end. The preview covers the span
from the first to last selected range, and applying unchanged settings uses the
previewed result. Effect intensity controls
the mix or slice length where applicable. Effect tails are confined to the
selection, and speed changes its length. Processing happens locally in a worker;
Save As creates a separate clip. Pitch shifting is granular and may introduce
audible artifacts. The editor limits processed audio to 300 seconds, and the
configured library limit still applies when saving.
The library uses a wide sortable list. Visible clips get locally generated
waveform previews on demand, with one background worker at a time; clicking a
waveform seeks and plays the clip, and each row has a play/pause button beside
the beginning of its waveform.
Playheads track the audio position, seeking and editor selection loops; their
shared animation pauses when hidden or power saving is resting.
Selection playback starts on request, loops until paused or stopped, resumes
from the paused position, and follows changes to the selected range. Without intersection observation, clicking
the waveform also loads its preview. Opening a clip places its basic editor in
that row, including when sorted, while effects are in the advanced section.
An open editor remains visible during filtering, and an edit whose source is
removed stays available for saving as a new clip.
Concurrent changes are detected before replacement. Lowering the limit does not
remove existing clips; clips longer than the new limit must be shortened before
saving. If recording stops late, it is trimmed to the limit and reported.
The library stores up to 200 active uploaded clips plus presets and an index under
`data/audio/`, outside public static directories. It creates a `.gitignore`
there on first write. The process needs write access to this directory; back
it up together with the database and do not run multiple writer processes
against the same library. Archived files are retained indefinitely, do not
count toward the active limit, and increase disk usage; files and their index
must be retained for saved messages.
Nodemon ignores `data/audio/` so library writes do not restart the server or
interrupt active connections. Changes to the Nodemon configuration require
restarting Nodemon itself.
Managers can select multiple audio files for sequential upload; each retains
its own filename as its initial library name, and individual failures are
reported without undoing successful uploads. A custom name applies to a single
file or recording. Stored WAV filenames use a sanitized sound name with a
number appended on collision. Renaming updates the stored filename while
retaining its stable ID. A management button organizes legacy UUID-named files,
including archived clips, without changing their IDs; it can be retried after
an error. Built-in synthesized presets are generated in memory, not stored as
files. Never expose the folder directly: saved messages and unassigned clips
are served only through authorized endpoints.

Managers can use `GET /manage/status/audio/recipients` for eligible connected
kiosk and personal recipients, then `POST /manage/status/audio`
with JSON containing `audience` (`loggedIn` or `selected`), `ids` for selected
connection IDs, and exactly one of `cue` (`interaction`, `order`, `message`)
or `wav` (base64 WAV data) or `audioId` (a library file ID). The messages page
provides live delivery to all or selected connections. The response counts
connections sent the event, not successful playback, and offline clients do
not receive live clips.

For registered, unblocked personal-app users, the messages page can instead
save audio for all or selected users. `GET /manage/status/audio/users` lists
eligible recipients; `POST /manage/status/audio/saved` accepts an `audioId`,
1–1000 distinct numeric `ids`, and a UUIDv4 `requestId`. Inserts are atomic
and require InnoDB customer, directory and message tables. Repeating the same
request ID and recipients returns the saved result without inserting again;
reusing it with different recipients or a different clip is a conflict. The
page retains the request ID for retries with the same selection while open.
Eligible online recipients also receive the clip live; offline recipients see
the saved message later. If live delivery fails after saving, the response and
management page report the partial failure without undoing saved messages.
Personal messages provide a play button and remain replayable in account
history after dismissal. Saved audio is retrieved by message ID with a
customer ownership check. Client library endpoints serve only currently
configured interaction files, not private library clips.

These manager requests require a manager session and same-origin JSON. The
existing HTTP audit middleware records mutations without audio data, names,
message text, request IDs or recipient IDs. Startup adds nullable audio
columns and an idempotency index to the existing personal-message table.

Direct inline clips must be PCM WAV, mono or stereo, 8- or 16-bit, 8–48 kHz,
at most 400 KiB and 10 seconds. Library clips use the configured duration and
10 MiB limit. At most 16 clips and 64 MiB total are held in memory for two minutes;
they disappear on restart. Clip reads require an eligible recipient session,
are not cached, and are limited to sessions selected at send time. Tabs sharing
an authorized session can access the same live clip. Arbitrary audio URLs are
not supported.

### Action auditing

The global action audit API is `module/tools/auditLog.js`. `app.js` mounts its
`middleware` after sessions and before the app routers. It records POST, PUT,
PATCH and DELETE requests except the explicitly listed read-only and presence
paths. It also records the legacy mutation GETs listed in `getActions` and the
language switch. A new endpoint should use a mutation method for an action;
do not add a separate `recordAction` call for that same HTTP request. If a
legacy GET must change state, add its normalized path to `getActions` and test
it. Do not exclude a new write endpoint as a read or presence update. Normal
reads and polling are intentionally not logged.

The middleware records an HTTP status, not proof of a successful database
change. For flows such as redirecting login, handlers can set
`req.auditOutcome` to `authenticated`, `denied`, `succeeded`, or `failed`;
an interrupted response is recorded as `connection_closed`. Customer identity
is derived from the session or safe numeric request identifiers. Personal
sessions are not verified identity.

For an auditable action outside an HTTP request (for example a scheduled job),
use the same singleton and await it:

```js
const auditLog = require('../module/tools/auditLog'); // path relative to the caller
await auditLog.recordAction({
    action: '/jobs/cleanup',
    outcome: 'succeeded',
    subjectId: 123
});
```

Use fixed, developer-defined action names, not request data. `recordAction`
accepts only `action` (a `/`-prefixed path of up to 200 ASCII letters, digits,
`_`, `:`, `/`, `.`, and `-` after the leading slash), `method` (`GET`, `POST`,
`PUT`, `PATCH`, `DELETE`, or `SYSTEM`; default `SYSTEM`), `status` (HTTP
100–599 or `null`; default `null`), `actor` (`{ staff: username }`,
`{ customerId: positiveInteger }`, or `null`), `attemptedUser` (1–100 ASCII
letters/digits), positive integer `subjectId`, `orderId` and `visitId` (the QR
login visit, added by the middleware), `items` (up to 30
`{ id, quantity }` pairs, positive integer IDs and quantities 1–99), and
`outcome` (`authenticated`, `denied`, `connection_closed`, `succeeded`, or
`failed`). The API supplies the timestamp and rejects unknown or invalid fields.
Use only necessary identifiers; never log passwords, tokens, cookies, session
IDs, message text, arbitrary user input, request bodies, or query strings.
Await the promise and surface failures; the HTTP middleware reports write
failures to the server console. Do not create another action logger or use the
older `actionsLogger`/`ordersLogger` for new actions.

Entries are appended to `log/audit.jsonl` and shown under the Management status
tab. Historical files such as `log/orders.log` remain on disk but are not part
of the viewer; mounted kiosk orders and nickname changes no longer append to
the older order/action logs. Error and connection-diagnostic loggers remain separate.
The inactive refactored routers, controllers and services still contain legacy
action-log examples; migrate those to the shared audit API before mounting them.
Logging is queued and is not a transaction with the action: process crashes or
storage failures can leave gaps. Protect and retain the log appropriately.

## 6. Appearance and language

- Language files are `ui/en.json` and `ui/he.json`; the session language can be
  switched with `/lang/en` or `/lang/he`.
- Shop themes are color and setting presets (`public/js/theme-presets.js`) over
  the base `style.css`: a main theme and two editable copies. See
  [shop themes](SHOP_THEMES.md).
- Design → saved presets (ערכות שמורות) stores named sets of design settings,
  alongside the three themes. Managers tick groups sorted by the page that
  edits them (shop design, messages, QR login, personal app); loading applies
  only the ticked groups the preset holds. Saved copies are always captured
  from the live settings by `module/tools/uiPresets.js` into
  `config/ui-presets.json`; preset images count as used in the media library.
  QR poster designs, access/behavior settings and hardware are not included.
  Routes: `GET`/`POST /manage/presets` and
  `POST /manage/presets/:id/{rename,overwrite,apply,delete}`.
- The shop appearance settings include background modes/images and a scrolling
  display bar. Communication → messages has separate forum and scrolling
  message tabs. The scrolling-message tab edits pinned post text, adds pinned
  messages, and provides a separate design section. Its settings
  cover visibility, position, effect (scroll, fade, slide, zoom, flip, bounce,
  typewriter or random), timing (a message too wide for the bar fades in,
  waits, slides to its last word and only then counts its display time; the
  wait and slide speed are settings), direction, order, priority emphasis, text
  styling, and the effect and duration of interaction-event announcements.
- Appearance settings are read and written through `module/tools/uiConfigStore.js`
  and `config/ui-config.json`; the messages themselves are stored in MariaDB.
- The side menu's About opens a game-like window (`module/html/main/about.js`,
  `public/js/about-window.js`, `public/css/about-window.css`): apples to pick, a
  character who tells the credits line by line, and buttons for GitHub, forum,
  style and install. It closes with ✕, the close button, a tap outside, Escape,
  back, or after a minute untouched.
- The login and ordering screens use responsive layouts. The ordering screen's
  default theme is light; manager-selected themes and background settings still
  apply. The customer grid, account search and order controls adapt to mobile.

## 7. Runtime and configuration

- Start command: `npm start` (runs `nodemon app.js`).
- Required runtime configuration is supplied through environment variables:
  app name/port/mode, MariaDB connection and table names, session name/secret,
  default staff credentials and external-service
  keys where those integrations are used.
- `express.json` and URL-encoded request bodies are limited to 1 MB. The app
  uses Helmet, a rate limiter, Express sessions, static assets and EJS views.
- The `config/index.js` module documents centralized defaults and validation,
  but the active `app.js` and database module read `process.env` directly.

### System time

`module/tools/systemTime.js` is the only source of local time. An admin selects
the IANA time zone in the System Time tab of `/secretadminpanel`; it is saved in
`config/system-time.json` and defaults to `UTC`. The clock itself comes from the
server (keep it NTP-synchronized).

- The Node process and database sessions always run in UTC, overriding any
  `TZ` environment value. `DATETIME` values are stored in UTC (existing rows are
  assumed to be UTC) and converted only for display, dates, file names and
  schedules. `DATE` columns are calendar dates and are not converted again.
- Server code uses `format`, `parts`, `date`, `timestamp`, `iso` and `dayRange`;
  do not use `CURDATE()`, fixed zones or local `Date` getters. Browser code
  passes `globalThis.systemTimeZone` (from `/js/system-time.js`) to formatters.
- A change applies immediately in the process that saved it, including pending
  and interaction schedules. Other running instances load it after a restart,
  and open pages after a reload.
- Log and audit timestamps include the local time; audit entries use ISO 8601
  with the zone offset.

## 8. Implementation notes for review

- `app.js` mounts `router_manage.js`, `router_accountant.js`, `router_client.js`,
  and the other non-refactored routers. Parallel `*_refactored.js` routers and
  controllers/services/repositories exist but are not the active routes.
- Startup calls database initialization without awaiting it before opening the
  HTTP listener.
- `npm test` is a placeholder that exits with “no test specified”; no automated
  project test suite is configured there.
- `docs/PROJECT_OVERVIEW_2026-02-13.md` contains an earlier architecture map;
  this file focuses on current mounted routes and stored data.
