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

## Management status

The **ניהול** tab (user class 50 or lower) contains collapsible store, finance,
terminal, system-information and console sections. Store and system snapshots
have separate refresh controls; event connections refresh every 20 seconds
while the tab is open and visible. Today's orders use the database server's
calendar. Order values refer to saved orders, not payments; unreported orders
are those not yet marked by the accounting reset. Event connections are not
necessarily unique terminals. Disk space is for the
filesystem containing the application. No credentials or environment variables
are exposed. These values describe the current server process and host, not
other instances in a multi-server deployment.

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

Administrators (user class 0) can change bot settings, commands, and API keys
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
