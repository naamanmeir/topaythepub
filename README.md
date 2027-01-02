# topaythepub

simple pub menu ordering
real simple storing user input to database

node.js
mariadb
express
ejs
fs
line read

Requires Node.js 22 or newer.

## Application ports

`npm start` uses the main port (`APP_PORT`, default 3000). Agents use
`npm run start:agent`, which listens only on localhost using `APP_AGENT_PORT`
(default 3091). Configure both in **Admin > Ports**; saved settings override
the environment defaults and apply the next time each instance starts. The
settings are local to this installation in `config/ports.json`. An occupied
port must be freed or changed; the app does not stop other processes.

A separate port does **not** isolate the database, sessions, files, scheduled
jobs or external services. Use isolated test resources before starting the
agent server or testing mutations. Automated tests should use `listen(0)`.

## Project specification

See [docs/PROJECT_SPEC.md](docs/PROJECT_SPEC.md) for a code-derived overview of the
application, its workflows, routes, data, and current implementation notes.

## ESP32 hardware foundation

The management **התקנים חיצוניים > בקרים (ESP32) > יחידות חומרה** section combines unit status, search,
account management and connection activity in one scrollable list. It refreshes
every five seconds while open. Devices cannot control Spotify.

In **אינטראקציות > אינטראקציות לבקרים ולספוטיפיי**, managers can configure
sequences for orders, kiosk customer sign-in and sign-out, first personal-app
registration, manager messages, stock changes, and scheduled times.
Order triggers also include a minimum total and every Nth customer order; the
count uses the existing automation counter, not historical orders before that
counter began, and resets if the personal profile is deleted. The original
order trigger covers kiosk and personal orders; the new total and milestone
triggers also cover WhatsApp orders. Customer and product filters are available
where the event identifies them.
Stock alerts fire on each manager stock change at or below the selected
threshold. Orders do not reduce stock. Schedules use Israel time and skip
occurrences missed while the server is stopped. Manager-message triggers cover
direct personal messages, newly created manager display-board posts, or display
broadcasts, as selected. Actions include digital outputs, three-channel RGB,
whole-strip WS2812 color, relay control, Spotify playback and messages.
Manager-message triggers can optionally match the full text exactly (case
sensitive, ignoring surrounding whitespace); display broadcasts can also
filter all-screen versus selected-screen sends. Interactions can post a message
to the public board or send it to currently connected, authenticated shop
displays. Board messages persist; display messages are not delivered to
disconnected screens and fail if no display receives them. Automated messages
do not trigger manager-message rules. Testing an interaction sends its messages
for real. Message filters and action text are stored in the private interactions
configuration but are not written to the action audit log. Actions can target
different controllers and run sequentially or in parallel groups. Separate
Spotify and hardware rules can run independently. Firmware 1.3.0 enables
parallel outputs on different pins of one controller; older firmware serializes
them. RGB actions support fades; relay actions may be timed or latched.
Managers can configure WS2812 or analog RGB strips under ESP32 hardware, with a
blue default color. Customers can choose a color in either customer window.
The most recent valid kiosk or personal login determines the strip color;
logout restores the previous login or the configured default. A customer-color
interaction briefly sets that customer's color before login state is reapplied.
This requires firmware 1.4.0; see the hardware guide for wiring and limitations.
Speaker playback is a placeholder, not yet implemented. See the
[hardware guide](hardware/README.md#digital-output-interactions) before wiring.

Managers can create a separate username and password for each unit, edit its
username or password, view a saved password, or remove the account.
The username is the device ID (1–32 ASCII letters, numbers, `_` or `-`).
Passwords are 4–64 printable ASCII characters; a four-digit PIN is accepted.
Username or password changes and deletions disconnect the unit immediately.
Re-enter changed credentials on the device.

Passwords are stored as bcrypt hashes and recoverable encrypted values in a
private file outside the repository:
by default under `~/.config/topaythepub/<installation-id>/hardware.json` for
the application user, or at the existing `HARDWARE_DEVICES_FILE` path. The
default file is created when the first account is saved; an explicitly
configured file must already exist and be owned by the application user with
mode `0600`. Changes take effect without restarting the server. Hardware is
disabled on the agent port. Five attempts per unit and 120 attempts per source
address are allowed per minute. A short PIN is easy to guess, even with limits;
prefer a longer password.

The encryption key is stored beside the account file as `hardware.json.key`
(or `<HARDWARE_DEVICES_FILE>.key`) with mode `0600`. Back up both files
securely. The key on the same host protects against accidental exposure of
the account file, not compromise of the application account. A missing or
invalid key prevents password reveal and saving new passwords; it is not
silently replaced. Existing hash-only passwords cannot be displayed until
reset. Managers can reveal passwords for 30 seconds; protect manager access.
The connection count and last connection, disconnection and seen times persist
across restarts; active status is live, and last-seen persistence may lag by
up to a minute while connected. Connection activity uses the existing audit
log and starts when tracking is enabled; earlier events cannot be attributed
to a unit retroactively.

The old long-token authentication is no longer accepted. Existing entries are
shown as requiring a password; managers must reset each one, update the unit's
firmware, and enter its new credentials. Until changed, legacy token entries
cannot authenticate; they remain on disk until the next account change
replaces that unit's token with a password.

The hardware manager page can install firmware over USB from a supported
computer's Chrome or Edge browser. See the
[browser installer instructions](hardware/README.md#install-from-the-manager-page)
for supported boards, preservation limits and image rebuilding.

On first boot an ESP32 without saved device settings starts a setup network.
The manager enters Wi-Fi, server address and pre-created device credentials
there. Hold BOOT for five seconds to configure it again. The shared setup
password and its security limitations are described in the
[hardware setup guide](hardware/README.md#configure-or-change-the-device).

Protect device passwords, setup details and configured devices. Invalid or
insecure hardware configuration files prevent application startup.

The application currently serves HTTP, so put a TLS reverse proxy **on the
same host** in front of `/hardware/connect`, with WebSocket upgrades enabled.
The proxy must overwrite `X-Forwarded-Proto` with `https` for requests received
over HTTPS, forward `Authorization` and `X-Device-Id`, and not log these
headers. The server trusts this header only from a loopback connection; protect
the host and do not let untrusted local processes access the backend. The ESP32
must reach the proxy using a hostname matching its certificate. No plaintext
device connections are accepted. Firmware includes public CA roots for
validating the certificate; private CAs require configuration. For setup and firmware instructions see
[hardware/README.md](hardware/README.md).

## Spotify playback controls

For private, personal use, create a Spotify developer application. Open
**Management > התקנים חיצוניים > הגדרות Spotify**, enter its Client ID and the
callback URL, and save. The Client Secret is optional: when provided the server
uses Spotify's Authorization Code flow; otherwise it uses PKCE. The secret is
never displayed after saving. Leave its field blank to keep it, or select
removal to return to PKCE. When changing Client ID, replace or remove the
existing secret. The Client ID must be Spotify's 32-character alphanumeric
Client ID, not a dashboard API key or shorter identifier. Use `https://YOUR-HOST/manage/spotify/callback`, or
`http://127.0.0.1:PORT/manage/spotify/callback` for local use. Register the
exact same callback URL in the Spotify developer dashboard. Access the
manager over HTTPS through a reverse proxy on the same host, or directly
through `http://127.0.0.1` for local testing. Configure proxies not to log
the callback query string, which contains the authorization code.

The app stores its connection settings, optional Client Secret and tokens in a private directory under
the application user's `~/.config/topaythepub/` directory, outside the
repository. Protect that directory and its backups. Existing valid
`SPOTIFY_CLIENT_ID`, `SPOTIFY_REDIRECT_URI`, and `SPOTIFY_TOKEN_FILE`
environment settings remain supported until settings are saved in the panel.
Invalid environment settings no longer stop the app; correct them in the
panel. Disconnect a connected account before changing its connection settings;
disconnecting also removes playlist assignments and request history.

Link your Spotify Premium account. If it was linked before playlist support was
added, link it again to grant playlist access. Optionally select a Spotify
Connect device and a fallback playlist, set the volume limit, and save the
settings. Use the play, pause, previous and next test buttons there to check
the selected device (or the active device when none is selected). These tests
change playback and can cancel an active customer-song request. Spotify may not
support every control on every device. If a test reports Spotify status 404,
open Spotify on a device, start playback and select that device; a 403 can
indicate account, permission or device restrictions. Server-side failures are
reported separately; check the server log for their cause.

Automatic playback actions are configured through interactions. Under
**אינטראקציות לבקרים ולספוטיפיי**, select the **Spotify**
destination (and optionally hardware). Select
**הזמנה מוצלחת**, optionally set customer and product filters, and select
**שיר אקראי מהפלייליסט המועדף של המזמין**. Choose whether to play
after the current song or switch immediately, then enable and save the interaction.
No rule is created automatically. If a playlist or album is playing, the
customer song plays at the selected time and playback is then restored. An
immediate switch resumes the interrupted track at its previous position.
If playback is paused or has no playlist or album context, the
customer's playlist continues normally instead. Customer-playlist actions also
work for other customer-specific events; scheduled, stock and public-message
events can use ordinary Spotify controls instead. An available Spotify Connect
device is required; when none is active, select one in settings if several
are available.
The customer must have a playlist saved; otherwise the interaction reports a
failure. To test it without a sale, select a customer with a saved playlist next
to the interaction and press the test button. For customer filters, playlist
assignment and tests, type at least two characters and select a name from the
results. The test affects real playback,
uses the chosen timing and the same restoration behavior. Each order produces at
most one music request, even if multiple rules match. The former automatic
order-song option has been removed.
Pending requests from the former option are cancelled during startup; requests
already playing are allowed to finish recovery.

The interaction action finishes when it queues the request, not when the song
finishes; later interaction steps do not wait for playback or restoration. The
interaction job is in memory until it queues the durable Spotify request, so a
restart before that point can lose it. Disabling a rule does not cancel a
request already queued. See the recent Spotify requests for playback outcomes.

Customers can save or remove a playlist link on their kiosk or personal
account page and choose **משתף** (share) or **משתלט** (take over); a manager
can also assign a playlist by customer ID without changing the saved choice.
Existing customers default to share. To honor this choice, add the separate
Spotify interaction **הפלייליסט המועדף לפי בחירת הלקוח (משתף / משתלט)**.
The choice and playlist are captured when the request is queued.
Takeover immediately starts the customer's playlist at a random track and leaves
it playing. Share waits for the current song if one is playing; otherwise it
starts the customer song immediately. It then attempts to resume the actual
next song and its context. If playback was paused, it checks Spotify's
available queue; if there is no previous next song, it plays the customer song
and then pauses. If the next item is unsupported or the queue cannot be read
because Spotify rejects access or returns invalid data, it still plays the
customer song, then pauses and reports the restoration failure. Temporary API
or network errors may still delay playback. Share attempts restoration even if playback
is changed during the customer song, so it may override a manual change.
Playlist contents
must be accessible to, and under Spotify's current restrictions owned by, the
single connected home account. Other customers do not connect their Spotify
accounts. Personal mode and kiosk customer selection do not verify identity.

Requests are handled one at a time. The original customer-track action retains
its selected timing and fallback behavior; detected manual changes can cancel
it. Polling means transitions may take a few seconds, and changes or a missed
transition can cancel a waiting request. Spotify does not provide a way to
replace or fully restore its queue, so even share mode cannot guarantee the
original queue or playlist continuation. If the next item has no usable
context, or Spotify rejects that context, only that item is restarted. Device,
API and network failures can prevent restoration; uncertain operations are
reported rather than blindly repeated. Playback and queue failures never undo an order; a database failure
while saving a music request is reported in server logs and that request may
be lost. Pending and waiting requests expire after 30 minutes. The manager
page lists recent outcomes; uncertain playback outcomes are not automatically
repeated.

Back up the orders database and its `_spotify_settings`, `_spotify_playlists`
and `_spotify_requests` tables together. Disconnecting Spotify deletes the
local token, saved playlist assignments and request history. Access can also
be revoked in Spotify account settings. The
agent-port instance cannot connect to Spotify or run the Spotify worker.

## Install on a phone

Open the site over HTTPS, sign in, and select **Install app** in the main menu.
On Android, follow the browser's install prompt or its menu instructions. On
iPhone, use Share > Add to Home Screen (open the site in Safari if needed).
The installed app opens from the home screen and still needs an internet
connection for orders and other live data.

The browser favicon is served publicly at `/favicon.ico` from
`public/favicon.ico`, including before sign-in.

## Personal phone mode

Open `/personal/` over HTTPS and search for a customer already in the pub list.
After confirming the name, the phone stays signed in until logout, session
revocation, browser-data removal or the configured inactivity limit (one year
by default). Install it separately using the app's install button, or on iPhone
using Share > Add to Home Screen. An internet connection is required.

Name selection is not identity verification: anyone can choose another person's
name, place orders, view their order history, change their nickname and delete
their last order. Personal users also have full access to the shared forum,
including posting, pinning and deleting posts. Staff system posts remain
unavailable in personal mode. Do not treat personal mode as
secure authentication. Language is stored on the device. Orders use
current server prices, and a pending order can be retried safely after a
connection failure. The startup schema creates an
`<orders table>_personal_requests` table to retain retry identifiers; keep it
with the orders database and backups. Personal ordering requires InnoDB
customer, orders, request, settings, profile and directory tables; otherwise orders are
rejected.

Managers (class 50 or lower) can open **אפליקציה אישית** in Management to
enable or pause access and orders; change the inactivity
limit, colors, registration welcome, title and introduction text in Hebrew and
English, and announcement; manage targeted messages and
product lists; or revoke all personal sessions or one customer's sessions.
The **הוראות** tab in Management contains an illustrated Hebrew guide for
adding a customer and sending a personal registration link. It can also be
opened separately for printing; the management URL requires manager access.
The standalone HTML file in `docs/instructions` can be shared separately.
The personal app uses the main shop's ordering layout, selected theme and background.
Managers can enable separate personal colors;
previously customized personal colors remain enabled.
Registration welcome text is empty by default.
The selected customer is shown in a read-only field; language, install and logout
are in the side menu. Product cards, quantity controls, scrollbar and image pinch
zoom follow the kiosk's configured product-card settings.
Product markup, quantity badges and activation share one `product-card.js`
component. Personal updates retain existing cards and images instead of replacing
the grid; kiosk-specific and personal ordering rules remain in their adapters.
Order confirmation uses the same renderer and modal styling as the kiosk,
including product images, greeting, payer number and button layout. Cancelling
keeps the personal cart; uncertain submissions keep their saved request ID for
safe retries.
Success and deletion use the kiosk's receipt cards; unread messages resume after
the receipt closes. Both apps share the modern, itemized deletion dialog and
control binding, keeping the account window underneath and locking dismissal
during submission. Kiosk uncertain outcomes require staff assistance rather than
retrying. Personal deletion permissions and transactional stale-order checks,
and kiosk paid-order restrictions, remain unchanged.
The personal balance display also shows the customer's stored game scores and
badges, following the kiosk's score-display settings. Drag from the credit/balance
button to stretch a vine and collect fruit into a basket. Personal and kiosk modes
share the game engine and server scoring; points never change account credit or
orders. Configure both using the existing gaming enable switch and name-field
picking options (theme, item count, levels, hearts and completion text).
Scores and progress persist for the signed-in customer. Play stops when hidden
or logged out and respects power saving.
The personal credit area is a compact, unboxed account/credit row below the header.
Its controls use the original kiosk stylesheets, including the shared hint-button
appearance; personal overrides only handle responsive sizing and game interaction.
Personal mode also loads the kiosk's animated-hint controller and stylesheet:
configured frames, fonts, fade/unroll effects and moving decorations work on its
native credit button. Header touch effects use the same current touch engine and
settings. Hidden/idle pages pause hint effects; motion-off and reduced-motion
preferences remain respected.
The read-only customer field shares the kiosk's frame/font dressing without
attaching its sign-in effects. Element-pack decoration/tone rules cover both credit
element types. Initial paint and later refreshes carry the same selected-theme
ticker borders, colors and styling, using the shared scene field list.
Score badges live in My account and load on opening or refreshing it, leaving
more space for products and orders without fetching display scores while shopping.
Startup embeds the selected theme and optional personal colors before first paint,
and shares the configured kiosk loader without waiting for kiosk-only controls.
The header, greeting row, sliding side menu and scrolling-message collapse
toggle share the kiosk's components. Style, about and fullscreen are available
without granting staff access.
The personal user window uses the kiosk's account-card and history design.
It adds order search/date filters, displayed-order charges and credits, account
refresh, and paginated text/audio message history. Refresh keeps filters and
unsaved nickname edits; browsing message history does not dismiss unread messages.
Product changes arrive through the same live notifications as the kiosk.
Unchanged cart items remain selected; price changes or unavailable items close
the review so the customer can check the order again.
Stored personal messages appear one at a time in the main app's popup on refresh
or within 30 seconds in a visible personal app. Dismissal marks a message read
for the account, including on other devices; existing messages start unread.
Connected personal apps also appear as terminals for live manager broadcasts,
which are not stored. Announcements refresh within 30 seconds. Restrictions apply to new orders server-side. An unrestricted
customer sees all currently available products, including newly added ones.
Revocation takes effect on the next personal API request.

The manager panel lists registered customers, their registration date when
known, last recorded activity, signed-in sessions and sessions active in the
last two minutes. Presence is approximate: only a visible app checks in every
30 seconds. Multiple sessions do not necessarily represent different physical
devices. Existing valid sessions are added when the list is opened or they next
check in; their original registration date is unknown, and earlier logged-out
registrations cannot be recovered. The list persists after logout.
Managers can block personal access, add manager-only notes, and edit a customer's
name, nickname and account number. These customer fields are shared with the
kiosk and accounting. Blocking revokes existing personal sessions and prevents
new personal registrations and orders; it does not block the kiosk.
**Delete user** removes only the personal registration: it disconnects all devices,
clears personal messages, pending links, counters and product settings, and lets
the customer register again with a new link. The kiosk customer, orders, block
state and manager notes are kept.

Under **Messages → Automatic personal messages**, managers can add, edit,
enable or delete rules. Triggers include first personal registration, an exact
login count, every order, every multiple of an order count, and selected days
and times. An enabled welcome rule is created on first setup. The editor lists
and inserts the variables available for each trigger.

Counts start at zero when this version is installed. Logins count kiosk
customer selections and personal sign-ins; orders count kiosk, personal and
WhatsApp orders. Activity is counted for all customers, but private messages
are sent only to registered, unblocked personal customers. Deleting or
archiving orders does not reduce the count. Scheduled rules use
the system time zone (set by an admin in the System Time tab of
`/secretadminpanel`; default `UTC`), send to registered, unblocked customers at delivery time, and
catch up every missed occurrence after downtime. Changing a schedule or
re-enabling a rule starts its schedule from that change. A nonexistent local
time during the spring clock change is skipped; a repeated time is sent once.
Historical registrations that could
not be recovered may be considered new.

In the first section of Personal settings, a manager searches for and selects
an existing customer, chooses a link lifetime in hours (1–720, default 24),
then generates, copies and sends the link privately. The recipient opens it and
confirms the displayed name; no password is needed. Each link works once and cannot be used after expiry or
while personal mode is disabled. Previously generated links keep their original
expiry. Expiration does not end an established session; existing sessions remain
connected subject to the configured inactivity limit and revocation.
A link is a bearer credential, not proof of identity: anyone holding it can
sign in as that customer. If registration fails after a link is consumed,
create a new link. Restart the app (or run
`npm run init-db`) to create the personal settings, profile, invitation,
message, automation, counter and directory tables; back them up with the orders database.

## QR code login

Managers (class 50 or lower) open **כניסה בקוד QR** in Management to create a
named link that lasts from 1 hour to 365 days (default 7 days). A new phone that
scans the code enters the customer kiosk as a client (class 100) without a
password. A browser that is already signed in (manager, accountant, system admin
or kiosk) keeps its session and level. The same page designs an A4 poster
(title, texts, icon, colors and images), then downloads or prints it, or shares it
and the link. Up to 12 pictures from the media library (or uploaded from the
device) can be dragged, resized and repeated on the page. A library picture can
also be the page background or replace the icon in the middle of the code, whose
size is adjustable up to a limit that keeps it scannable. The media library
counts saved posters as image users: renaming updates them and forced deletion
removes the picture from them.

The codes are listed one compact row each, with quick buttons to pause or
resume, copy the link, print the poster and disconnect visitors (delete, for a
revoked or expired code). The new-code form, the log, and each code's settings,
usage and poster are folded until opened. Unfolding a code allows you to:

- rename it, set a new validity, pause and resume it, or revoke it for good;
- replace the code itself, so printed copies stop working;
- limit the number of entries (0 is unlimited), disconnect a visitor after a
  number of minutes, and restrict entry to weekdays and hours (system time);
- disconnect one visitor or all of them;
- see entries, devices, blocked scans, orders, totals and each visit;
- delete a revoked or expired code (its visit and order history is kept).

Pausing, revoking and replacing the code disconnect its visitors. The entry limit
only stops new entries.

### Which phone made which order

Every entry gets a number (`#12`). **מי הזמין ומאיפה** on the same page lists
the orders made from QR logins and all the logins, filtered by code, date and
text (customer, item, IP, device, or `#number`). **פרטים** shows the login, its
orders and its actions from the audit log (login, orders with items and customer,
order deletion, logout). The customer history and the orders table mark each QR
order with its login number, code, device and IP.

While the QR tab is visible, a live connection automatically updates code usage,
login and order lists, and the open visit's action timeline. It reconnects after
network interruptions and pauses when the tab or browser page is hidden.
The main **מי הזמין ומאיפה** section also shows a live actions table, without
opening visit details: login, customer selection/logout, changes, orders and
other recorded actions. It shows the latest 200 audited actions across up to
100 matching visits, with the login number, code, device and IP. Date filters
apply to action time; code/device/IP filters select visits. Read-only requests
excluded from the audit log are not listed.
Updates preserve the open editor, unsaved settings/poster edits and loaded
history. A ten-second heartbeat also refreshes time-dependent status.

Recorded per phone: IP address, user agent, a random device ID kept in that
browser, and what the browser reveals (operating system, language, time zone,
screen, connection type and similar; the model and exact versions only on some
browsers over HTTPS). The scan page does not mention this, so tell customers
another way. Browser values can be faked, clearing browser storage or private browsing changes the device ID,
and no phone number, MAC address or location is collected. Nothing is deleted
automatically.

The IP is captured when the QR login is attempted. Behind a reverse proxy, it
depends on the proxy configuration: the app trusts one proxy hop. Configure the
proxy to overwrite client-supplied forwarding headers with the actual client
address, and restrict direct access to the app to trusted peers. For a local
nginx proxy, set `proxy_set_header X-Real-IP $remote_addr;` and
`proxy_set_header X-Forwarded-For $remote_addr;` on the application location.
If another proxy is in front of nginx, configure nginx's real-IP handling for
that trusted proxy first. NAT or a VPN may make multiple devices share an IP;
old recorded addresses cannot be corrected automatically.

Set **site address** on that page to the address phones can reach (not
`localhost`). Sharing and copying need HTTPS. After upgrading, run `npm install`
and restart the app (the startup schema creates `<orders table>_qr_logins`,
`<orders table>_qr_visits` and `<orders table>_qr_orders`).

The link is a shared key: anyone who photographs the poster can use it, including
from outside the pub. Visitors have the same rights as the wall kiosk: they can
pick any customer, order, delete unpaid orders, change nicknames and moderate the
forum. Staff pages and accounting reports are blocked. Prefer short lifetimes and
revoke a link that has leaked; revocation takes effect on the next request.

The link is `<site address>/q#<code>`, served by this app; no external URL
shortener is used. The 64-bit code is derived from a random value with
HMAC-SHA256 and `ACCESS_TOKEN_SECRET`; only its hash is stored. Changing that
secret invalidates printed codes.

## Sharing forum images

Signed-in forum users can long-press an image and choose **Share image**.
After confirmation, the app copies the image and shows a public link that can
be copied or shared. Anyone with the link can view it without signing in.
Links do not expire and remain accessible after the original post is deleted.
The copy includes any image metadata. System images cannot be shared.

Shared copies are stored in `log/shared-images/`; keep this directory on
persistent storage and back it up if links must survive deployments. To revoke
a link, delete its corresponding file from that directory. Recipients may
already have saved copies. Original forum uploads remain session-protected.

Missing local forum and product images are omitted from the shop and forum;
their database records are not deleted. Management marks unavailable message
images so they can be removed, and missing saved background images are skipped.
Restoring a file makes it available again on the next refresh.

## Management status

The management status tab includes a paginated action log. It records action
requests, their response status, staff or personal-session identity when known,
and validated attempted staff usernames on login,
relevant numeric IDs, and order product IDs and quantities. It does not record passwords, tokens, request bodies,
or query strings. A successful HTTP status does not guarantee that a legacy
operation succeeded, and interrupted requests are marked separately. Routine reads
and presence updates are excluded. Entries
are stored in `log/audit.jsonl`; retain and protect this file as appropriate.
Only actions recorded after this feature is enabled appear in this log.
Writes are queued after the response and are not transactional with database
changes; a crash or storage failure can leave gaps. Write failures are reported
on the server console.

All new auditable actions must use the shared audit API in
[`module/tools/auditLog.js`](module/tools/auditLog.js), not a new logger or a
legacy action log. HTTP mutations are recorded by the middleware mounted in
`app.js`; do not log the same request again in its handler. For background or
other non-HTTP actions, call and await the same API:

```js
const auditLog = require('../module/tools/auditLog'); // adjust path as needed
await auditLog.recordAction({
    action: '/jobs/cleanup', // fixed action name, never user input
    outcome: 'succeeded',
    subjectId: 123
});
```

The full field contract, error handling, privacy rules, and HTTP exclusions are
in the [project specification](docs/PROJECT_SPEC.md#action-auditing).
Operational errors and connection diagnostics remain separate from action
auditing; do not put credentials or sensitive data in either.

The **ניהול** tab (user class 50 or lower) contains store, finance, terminal,
system-information and console sections, plus **נתונים** for reports, archives,
backups and the accounting reset. Store and system snapshots
have separate refresh controls; connection counts refresh every 20 seconds
while the Management or Messages tab is open and visible. Today's orders use the database server's
calendar. Order values refer to saved orders, not payments; unreported orders
are those not yet marked by the accounting reset. Customer and order statistics
in the management and admin panels include only customers whose current account
number is at least 50, as in the financial reports. Orders for deleted customers
are excluded; changing an account number also changes which historical orders
are included. Product, staff and message counts are unaffected. Event connections are not
necessarily unique terminals. Disk space is for the
filesystem containing the application. No credentials or environment variables
are exposed. These values describe the current server process and host, not
other instances in a multi-server deployment.

The **הודעות** tab contains foldable forum-message and **הודעה ללקוחות**
sections. The latter sends a plain-text popup to all connected
shop terminals or selected connections, including terminals without a currently
selected customer. Messages are live only; disconnected terminals do not
receive them later. The displayed count is the number of connections written
to, not a read receipt.

The forum-message list can be filtered by scrolling-display eligibility,
pinned status, text or image, and an inclusive creation-date range. It can be
ordered newest or oldest first; undated older records appear last and are
excluded when a date range is set. Dates use the database server's calendar.
**Save all changes** saves edited messages even if a filter hides them. If a
save fails, the remaining edits stay in the list for retry.
Display eligibility is checked when the list is refreshed (it does not indicate
whether the scrolling display itself is enabled). Existing undated messages
cannot be assigned a reliable creation date retroactively.

## Message board bots

The board commands in `ui/he.json` and `ui/en.json` trigger David and the
picture/painting bot. For new configurations, set `GEMINI_API_KEY` to use
Google Gemini (`GEMINI_CHAT_MODEL`, default `gemini-3.8-flash`) and Nano Banana
(`GEMINI_IMAGE_MODEL`, default `gemini-3.1-flash-lite-image`). Google offers a
limited free tier for Flash, but Nano Banana image API requests require paid
access and can incur charges. See [Google's image model pricing](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite-image#pricing).
Google may use free-tier content to improve its products; review its terms
before use.

OpenAI, Anthropic, Hugging Face Inference Providers, and xAI/Grok are also
available in the panel. Create a Hugging Face token with Inference Providers
permission. Set `HUGGINGFACE_API_KEY` (or the legacy
`HUGGINGFACE_CIRCULUS`) for Hugging Face and `XAI_API_KEY` for Grok. Model
defaults are configurable with `HUGGINGFACE_CHAT_MODEL` and `GROK_CHAT_MODEL`,
or directly in the panel. Grok requests disable server-side conversation
storage. Existing saved chatbot provider choices are preserved; saved painter
configurations without a provider continue using Hugging Face. To switch
providers, select one in the panel and save. Image prompt translation is off
by default, so the original language is sent to the image provider. When
enabled in the panel, translation uses `OPENAI_API_KEY` and the configured
OpenAI chat model.
Use [`.env.example`](./.env.example) as a safe environment template; copy it to
the ignored `.env` file and fill in only the credentials you use.

Users up to class 50 can change bot settings, commands, and API keys
under **אוטומטים** in the management panel. Changes apply to new requests.
The page groups chatbot settings and knowledge, image bot settings, commands
and instructions, and service and maintenance into four menus.
The chatbot's **מידע עדכני מהאינטרנט** section is off by default. Select
[Brave LLM Context](https://api-dashboard.search.brave.com/documentation/services/llm-context)
or [Tavily Search](https://docs.tavily.com/documentation/api-reference/endpoint/search)
and set `BRAVE_SEARCH_API_KEY` or `TAVILY_API_KEY` in `.env` or the panel.
The panel's saved key overrides the environment key; deleting the saved key
restores the environment key as the default. Never commit API keys.
It works with Google, OpenAI, Anthropic, Hugging Face, and Grok chat models:
the model first decides whether to search, then can send one query to the chosen
service for a reply. This adds model calls, latency and potentially search
charges. Queries may be derived from the conversation and sent to the search
service; do not enable it for sensitive
conversations without reviewing the service's data policies. The model is instructed
not to include sensitive information, but this is not guaranteed. Search results
may be incomplete or wrong, and unsupported models or search failures produce
an error rather than silently pretending to have live information. The setting
does not apply to the painter, translations, summaries or instruction rewrites.
For search-backed replies, managers can request shorter text, suppress
search-process commentary, and choose links, source names without links, or
neither. Links and common citation markers are removed from the latter two
choices. The model controls wording and source-name suppression, so those
preferences are not guaranteed and sources are less verifiable without links.
The chatbot can optionally accept follow-ups without its name from the same
browser session or everyone. Managers set the recent-post limit (1–20) and
timeout (1–120 minutes); successful chatbot replies renew the window. The
window is process-local and clears on restart. Image generation still requires
its trigger. Settings apply to new posts immediately after saving, without a
restart. Recent successful replies are tracked in memory even while follow-ups
are disabled, so enabling them can affect an existing conversation.
For triggerless follow-ups, the configurable focus rule defaults to a neutral,
message-focused response, with saved background facts used only when requested.
Facts are still sent to the AI at priority 0, so they are available on request.
The rule sends recent forum posts to the AI even when general forum knowledge is off.
Set the follow-up forum priority to 0 to prevent this, or disable the rule to
use normal chatbot behavior.
Keys are never returned to the browser. Settings and saved keys are stored in
plaintext in a private `bots.json` file under
`~/.config/topaythepub/<installation-id>/` (directory mode 0700, file mode
0600), outside the repository. Set `BOT_CONFIG_DIR` to use another private
directory, for example on a persistent volume. Protect and back up this file as
a secret. An existing configuration directory must already have private
permissions (0700). Use HTTPS to protect keys submitted through the panel.
A saved key overrides its environment variable; deleting it falls
back to the environment variable. Model and provider environment variables
provide defaults until settings are saved in the panel.

The same panel lets administrators customize the generic bot failure messages
shown on the board in Hebrew and English. Detailed bot errors are recorded in
the existing `log/errors.log` and can be viewed there under **שגיאות אוטומטים**;
older entries are loaded in pages. The log may contain provider diagnostics,
so restrict access to it and follow the deployment's log retention policy.
Image generation parameters are optional and depend on provider/model support.
