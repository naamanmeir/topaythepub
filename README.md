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

## Project specification

See [docs/PROJECT_SPEC.md](docs/PROJECT_SPEC.md) for a code-derived overview of the
application, its workflows, routes, data, and current implementation notes.

## Install on a phone

Open the site over HTTPS, sign in, and select **Install app** in the main menu.
On Android, follow the browser's install prompt or its menu instructions. On
iPhone, use Share > Add to Home Screen (open the site in Safari if needed).
The installed app opens from the home screen and still needs an internet
connection for orders and other live data.

The browser favicon is served publicly at `/favicon.ico` from
`public/favicon.ico`, including before sign-in.

## Sharing forum images

Signed-in forum users can long-press an image and choose **Share image**.
After confirmation, the app copies the image and shows a public link that can
be copied or shared. Anyone with the link can view it without signing in.
Links do not expire and remain accessible after the original post is deleted.
The copy includes any image metadata. System images, including login QR codes,
cannot be shared.

Shared copies are stored in `log/shared-images/`; keep this directory on
persistent storage and back it up if links must survive deployments. To revoke
a link, delete its corresponding file from that directory. Recipients may
already have saved copies. Original forum uploads remain session-protected.

Missing local forum and product images are omitted from the shop and forum;
their database records are not deleted. Management marks unavailable message
images so they can be removed, and missing saved background images are skipped.
Restoring a file makes it available again on the next refresh.

## Management status

The **ניהול** tab (user class 50 or lower) contains collapsible store, finance,
terminal, system-information and console sections. Store and system snapshots
have separate refresh controls; connection counts refresh every 20 seconds
while the Management or Messages tab is open and visible. Today's orders use the database server's
calendar. Order values refer to saved orders, not payments; unreported orders
are those not yet marked by the accounting reset. Event connections are not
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

OpenAI, Anthropic, and Hugging Face remain available in the panel. Existing
saved chatbot provider choices are preserved; saved painter configurations
without a provider continue using Hugging Face. To switch them, select Google
for each bot and save. Image prompt translation is off by default, so the
original language is sent to the image provider. When enabled in the panel,
translation uses `OPENAI_API_KEY` and the configured OpenAI chat model.

Users up to class 50 can change bot settings, commands, and API keys
under **אוטומטים** in the management panel. Changes apply to new requests.
Keys are never returned to the browser. Settings and saved keys are stored in
plaintext in a private `bots.json` file under
`~/.config/topaythepub/<installation-id>/` (directory mode 0700, file mode
0600), outside the repository. Set `BOT_CONFIG_DIR` to use another private
directory, for example on a persistent volume. Protect and back up this file as
a secret. An existing configuration directory must already have private
permissions (0700). Use HTTPS to protect keys submitted through the panel.
A saved key overrides its environment variable; deleting it falls
back to the environment variable. Model and provider environment variables
provide defaults until settings are saved in the panel. The remote board
currently uses the Hebrew command settings.

The same panel lets administrators customize the generic bot failure messages
shown on the board in Hebrew and English. Detailed bot errors are recorded in
the existing `log/errors.log` and can be viewed there under **שגיאות אוטומטים**;
older entries are loaded in pages. The log may contain provider diagnostics,
so restrict access to it and follow the deployment's log retention policy.
Image generation parameters are optional and depend on provider/model support.
