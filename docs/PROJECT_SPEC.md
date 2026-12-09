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
| Main app, customer actions, in-person board | 100 |
| Events and remote board | 120 |

The main login uses a username and password. Passwords are checked/stored with
bcrypt, and successful logins use an Express session stored in MariaDB. The
customer ordering screen is a separate flow: it selects a customer record and
does not ask that customer for a staff password.

## 3. Main user flows

### Staff login

1. `/` shows the login page, or redirects a valid session to `/app` or the remote board according to its access class.
2. `POST /login` checks the credentials and starts a staff session.
3. `/logout` removes the app's session record and ends the session.

Missing or invalid sessions are redirected to `/login`. A valid session without
access to a requested area returns to its permitted landing page. A valid
session has a username and an integer access class from 0 to 120.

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
create customer-table backups; generate CSV reports; and reset balances after
accounting. The reset process archives customer data, clears customer sums, and
marks currently unreported orders as reported.

The management, accounting and admin screens use responsive layouts and
collapsible sections. The management menu stays visible while scrolling, and
product and report tables can scroll independently. Staff can select an
existing image for a product from the image picker or add a new product using
the collapsible image pool.

### Pub message boards

The in-person board and remote board can show and post messages, upload images,
pin or delete posts, and refresh content. Board text can trigger chatbot,
image-generation, and one-time-link features where configured.
The composer grows as text is entered and scrolls when it reaches its height
limit. On desktop, Enter sends and Shift+Enter adds a line; on touch devices,
Enter adds a line and the send button posts the message.
On touch devices, the board fits the visible viewport while the composer is
focused, including when the on-screen keyboard changes its height. Tapping send
posts without dismissing the keyboard, so another message can be entered.
Forum text size can be set to small, medium or large for the current browser
session. The adjacent help button offers basic guidance on both boards; the
in-person board also lists configured commands when enabled. Tapping a forum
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
The composer placeholder cycles through anonymous typing counts (excluding the
viewer’s own tab) and the original animated bot messages.
When the composer contains text, its placeholder is hidden and the draft is
never replaced. Activity is also announced to screen readers. Typing status
expires after inactivity or disconnection; no draft text is sent for presence.
For each bot, managers can configure a busy notice to appear immediately,
after its current response, after a delay (five seconds by default), or not at
all, and edit its Hebrew and English text. Requests made while busy are not
queued or processed later. Pending delayed or after-response notices are
coalesced per bot and language. Presence, bot activity and pending notices are
in memory and shared by clients of one Node process; multiple processes or
hosts require a shared transport before they can exchange these updates.
Managers can create, edit, pin, enable or delete text posts in the messages
section. These posts are shared with the message board, so editing or deleting
one also changes the board. Only pinned, enabled, unexpired posts appear in the
shop display. Temporary posts expire after their configured number of minutes.
The messages section also controls visibility, position, speed, text styling,
and manual or priority-grouped random order.

The client loads display messages from the database, updates them when posts
change, and checks again every 10 seconds for missed updates and expiry.
Messages are displayed as text; reduced-motion settings stop the animation.

## 4. Route reference

The paths below are mounted by `app.js`; subpaths are relative to the shown
prefix. `:data` is a path parameter.

### Login and app

| Prefix | Methods and paths | Purpose |
| --- | --- | --- |
| `/` | `GET /`, `GET /login`, `POST /login`, `GET /logout` | Staff login/session |
| `/` | `GET /lang/:lang` | Set session language (`he` or `en`) |
| `/` | `GET /tempLogin`, `GET /tempLoginToApp` | One-time-token access flows |
| `/app` | `GET /`, `/messages`, `/theme`, `/ui-config` | App shell, language data and appearance config |
| `/app` | `GET /header`, `/topMenu`, `/sideMenu`, `/floatMenu`, `/content`, `/contentScript`, `/about`, `/footer` | App interface fragments |
| `/app` | `GET /getProducts/`, `/getProductsJson/` | Product list for the ordering UI |

### Customer ordering (`/client`)

| Method and path | Purpose |
| --- | --- |
| `POST /searchName/` | Search customer names/nicknames |
| `POST /userLogin/`, `POST /userLogout/`, `POST /userAutoLogout/` | Customer screen entry/exit |
| `POST /getUserPage/` | Customer details and purchase history |
| `POST /changeNick/` | Change customer nickname |
| `POST /requestOrderPage/` | Validate quantities and build order confirmation |
| `POST /placeOrder/` | Save purchase and update customer sum |
| `POST /deleteLastOrderConfirm/`, `POST /deleteLastOrder/` | Review and delete most recent purchase |
| `POST /getDisplayInfo/` | Fetch messages for the shop display |
| `GET /windowIsOpen/`, `GET /windowIsClose/` | Client window status hooks |

### Management (`/manage`)

| Methods and paths | Purpose |
| --- | --- |
| `GET /` | Management page |
| `GET /theme`, `POST /theme`, `GET /ui-config`, `POST /ui-config` | Read and save shop appearance settings |
| `GET /background-images`, `GET /background-folders` | List background assets |
| `GET /message-board/posts`, `POST /message-board/post`, `/message-board/custom`, `/message-board/delete`, `/message-board/remove-image` | Manage messages and remove conversation images without deleting their text; image files remain on disk |
| `GET /getItemImgs`, `GET /getProducts/` | Load product/image lists |
| `POST /searchNameManage/:data`, `/insertClient/:data`, `/deleteClient/:data`, `/editClientFields/:data`, `/getUserDetails/:data`, `/deleteLastOrder/:data`, `/updateNameList/` | Find, maintain and import customer data |
| `POST /getAllData/:data`, `/requestReportArchive/:data`, `/getUserOrders/:data`; `GET /getItemsBought/`, `/getListOfArchiveReport/` | Query current and archived records |
| `POST /insertProduct/:data`, `/editProduct/:data`, `/deleteProduct/:data`, `/uploadItemImg`, `/uploadItemImgOld` | Maintain products and images |
| `POST /product-image/:id` | Update a product's image from the existing image pool |
| `POST /backupTable/`; `GET /removeOldBackups/`, `/resetClientsDataAfterRead/` | Backup and accounting maintenance |
| `GET /infotables`, `/retable/` | Information tables and table recreation |

### Accounting (`/accountant`)

`GET /` opens the accounting page. Data and maintenance routes are:

- `POST /getAllData/:data`, `POST /requestReportArchive/:data`
- `GET /getListOfArchiveReport/`
- `GET /createFileReportOrders/`, `GET /createFileReportClients/`
- `POST /backupTable/`
- `GET /removeOldBackups/`, `GET /resetClientsDataAfterRead/`

`getAllData` accepts scope numbers: 1 = orders, 2 = customer accounts above 50,
3 = all customers, 4 = positive customer balances, 5 = grouped unreported orders.

### Message boards and live events

| Prefix | Methods and paths | Purpose |
| --- | --- | --- |
| `/mboard` | `GET /openBoard`, `/reloadPosts/`, `/windowIsOpen/`, `/windowIsClose/`; `POST /insertPost/`, `/pinPost/`, `/deletePost/`, `/insertImage` | In-person board |
| `/remoteMboard` | `GET /`, `/login`, `/reloadPosts/`, `/events/`, `/windowIsOpen/`, `/windowIsClose/`; `POST /insertPost/`, `/pinPost/`, `/deletePost/`, `/insertImage` | Remote board |
| `/events` | `GET /`, `/status`, `/refreshClients` | Server-sent events (SSE) |

Both board prefixes also provide `GET /presence` (SSE) and
`POST /presence/typing` for authenticated, per-connection forum activity.
The browser uses the existing `/events` stream for presence as well as other
live events, avoiding a second long-lived connection for each open forum tab.

### Admin (`/secretadminpanel`)

- `GET /` opens the admin page.
- `POST /createUser` creates a staff account.

## 5. Data stored

Table names come from environment variables (`DB_TABLE_*`). `app.js` creates
these tables at startup if they do not exist.

| Record | Main fields | What it represents |
| --- | --- | --- |
| Users | `userId`, `class`, `user`, `password` | Staff accounts and access class |
| Sessions | `sessionId`, `time`, `userClass`, `userName`, `session` | App session records |
| Tokens | `tokenId`, `time`, `tokenClass`, `tokenName`, `tokenExp`, `token` | Temporary access links |
| Customers | `id`, `last_action`, `sum`, `account`, `name`, `nick` | Customer identity and running balance |
| Orders | `orderid`, `sign`, `time`, `info`, `sum`, `clientid`, `client` | Purchases and report status |
| Products | `itemid`, `itemorder`, `stock`, `price`, `itemname`, `itemimgpath` | Shop products and image paths |
| Posts | `postid`, `date`, `user`, `post`, `img`, `pin`, display settings | Board posts and shop-display messages |
| Facts | `factid`, `date`, `level`, `fact` | Text facts used by the app |

Customer records are linked to orders by customer ID. Reports can be saved as
CSV files. Customer-table snapshots are created as additional MariaDB tables.
Board uploads are stored under `public/img/posts/`.

## 6. Appearance and language

- Language files are `ui/en.json` and `ui/he.json`; the session language can be
  switched with `/lang/en` or `/lang/he`.
- Shop themes are CSS files under `public/css/themes/`, with `style.css` as the
  base style. The repository includes Aurora, Dark Night, Earth Bound and Forest
  Mist themes.
- The shop appearance settings include background modes/images and a scrolling
  display bar (visibility, speed, text styling, position and order).
- Appearance settings are read and written through `module/tools/uiConfigStore.js`
  and `config/ui-config.json`; the messages themselves are stored in MariaDB.
- The login and ordering screens use responsive layouts. The ordering screen's
  default theme is light; manager-selected themes and background settings still
  apply. The customer grid, account search and order controls adapt to mobile.

## 7. Runtime and configuration

- Start command: `npm start` (runs `nodemon app.js`).
- Required runtime configuration is supplied through environment variables:
  app name/port/mode, MariaDB connection and table names, session name/secret,
  default staff credentials, temporary-login credentials, and external-service
  keys where those integrations are used.
- `express.json` and URL-encoded request bodies are limited to 1 MB. The app
  uses Helmet, a rate limiter, Express sessions, static assets and EJS views.
- The `config/index.js` module documents centralized defaults and validation,
  but the active `app.js` and database module read `process.env` directly.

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
