# ESP32 hardware

This sketch connects one ESP32 to the application over WSS. It supports timed
digital outputs, RGB lighting and relay control; Spotify actions run on the
server, not on the ESP32. Every
unit needs its own username and password created on the manager hardware page. A technician must
flash the firmware once before the unit is delivered; managers do not need
to flash it to configure it for a store.
The PlatformIO project pins Espressif32 6.9.0 (Arduino ESP32 core 2.0.17) and
WebSockets 2.7.2.

## Install from the manager page

On the Windows computer connected to the ESP32, use Chrome or Edge to open the
site over HTTPS. In Management > התקנים חיצוניים > בקרים (ESP32), open **התקנת תוכנה ביחידת ESP32**,
select the exact board, optionally enter Wi-Fi and device settings for the
first setup, and choose **התקנה או עדכון**. The page suggests its HTTPS
hostname and port; verify these are reachable from the store network.
The device username and password must already be created on the hardware page. Confirm the warning,
select the USB serial port, and wait for completion. Close VS Code's serial
monitor first; if connection fails, hold BOOT while trying again.

In **יחידות חומרה**, create an account before installing. The
page copies the username and password into the installer fields after the
account is saved. The device password is separate from the Wi-Fi password and
may be a four-digit PIN or a longer password. See the
[main README](../README.md#esp32-hardware-foundation) for account rules.
The same list shows saved connection details and activity, and lets managers
edit or delete units and temporarily reveal recoverable passwords. Older
hash-only passwords must be reset before they can be displayed. Changing the
username or password disconnects the unit and requires updating its setup.

Only the generic ESP32 Dev Module (at least 4 MB) and ESP32-S3-DevKitC-1 N8
are supported. Do not use this installer on units with Secure Boot, flash
encryption, or custom flash/partition layouts. It replaces the bootloader,
partition table, boot selection data and application. It does not erase the
whole flash and preserves settings in the default project NVS partition. It
also writes one reserved sector at the end of the first application partition
for first-setup defaults; do not use that sector for other data. Existing
saved settings take precedence and are not overwritten by these defaults, but
other firmware or partition layouts may lose access to their data. Backup
important device data before flashing. Physical USB access and browser
permission are required; the server cannot access a remote computer's port.

Installer defaults are written directly from the browser to the connected
device. Account creation separately sends the device password to the server
over the management connection, where a bcrypt hash is stored. **Passwords are stored
unencrypted and remain in flash after setup.** Before the first successful
setup, they are also prefilled in the unencrypted local setup page and can be
read by anyone connected to the shared setup network. Only use this option in
a trusted environment. To clear the defaults sector, reinstall with all
default fields empty, including the suggested hostname and port. This does
not erase the separately saved NVS settings.

The firmware images are prebuilt without device credentials or private CA
settings. After changing firmware source or PlatformIO configuration, a
developer with PlatformIO installed must run `npm run build:hardware` and
deploy the generated `hardware/firmware` directory together with the matching
source and npm dependencies. If `platformio` is not on PATH, set the
`PLATFORMIO` environment variable to its executable. The installer refuses
missing, corrupt or outdated images. Rebuilding is a development/deployment
step, not something managers need to do.

## One-time preparation by a technician

1. Install the **PlatformIO IDE** extension in VS Code. Open `hardware/esp32`
   as the PlatformIO project folder. PlatformIO installs the board framework
   and WebSockets library automatically on the first build.
2. The default firmware needs no device-specific configuration. It uses the
   public CA bundle, `pool.ntp.org`, BOOT on GPIO 0 and the shared setup
   password below. For different firmware-wide settings or a private CA,
   copy `esp32/config.example.h` to `esp32/config.h`, edit it, and add
   `build_flags = -DCUSTOM_HARDWARE_CONFIG` to the `[env]` section of
   `platformio.ini`. This opt-in also works with older `config.h` files;
   their device ID, token and server settings are no longer used.
3. Connect the ESP32 via USB to the machine running PlatformIO, select the
   correct board environment, then use **PlatformIO: Build** and
   **PlatformIO: Upload**. The default `esp32dev` environment targets a
   generic ESP32 Dev Module; `esp32s3` targets an ESP32-S3-DevKitC-1 N8
   (8 MB flash). Check your actual board before uploading; use its matching
   PlatformIO board definition if different. Select the USB port if it is
   not detected automatically. If upload stalls at “Connecting”, hold BOOT
   until it starts. In a remote VS Code session, USB must be accessible to
   the machine running PlatformIO.
4. Use **PlatformIO: Serial Monitor** at 115200 baud to see connection status
   without printing credentials. Do not enable WebSockets library debug
   logging: it can print HTTP headers.
5. Before setup, a manager must create a username and password for the unit
   on the hardware page. Use those credentials and the public HTTPS hostname
   when setting up the device.

Old long-token authentication is disabled. To migrate an existing unit, set a
new password for its username on the hardware page, install the new firmware,
hold BOOT and enter all server fields and the new password in the setup portal.
Flashing defaults does not overwrite previously saved settings.

## Configure or change the device

1. On first boot, when no device settings are saved, the unit starts a setup access
   point. To change networks later, hold the board's **BOOT** button for at
   least five seconds while it is running. GPIO 0 is the default; check your
   board's wiring and change `SETUP_BUTTON_PIN` if necessary. A reset or power
   cycle alone does not erase saved settings.
2. On a phone or computer near the unit, join **ToPay-XXXXXXXXXXXX** (the
   suffix identifies the unit). The shared setup password is **`topaythepub`**, unless
   it was changed in the firmware configuration. The serial monitor shows the
   access-point name, but never the Wi-Fi password.
3. If the setup page does not open automatically, visit
   **http://192.168.4.1/**. Select a network from the automatic scan, or enter
   its exact name manually for a hidden or unlisted network. Selecting a network
   updates the name field, which can then be edited. Use **Scan again** to refresh the
   list. Scanning may briefly disconnect the phone from the setup network;
   reconnect and retry if needed. If scanning or JavaScript is unavailable,
   manual entry still works. Enter the Wi-Fi password, server
   hostname or HTTPS address (without a path or port), port separately (leave
   blank for 443), device username and password created on the manager page.
   Any defaults entered during browser installation appear here and can be
   edited before connecting. Use the show-password checkboxes to check the
   entered Wi-Fi or device password.
   Select **Connect and save**. The device supports 2.4 GHz networks; enter
   an empty password for an open network, an 8–63 character ASCII WPA
   passphrase, or a 64-digit hexadecimal key. Enterprise Wi-Fi is not
   supported.
4. The unit tests Wi-Fi before saving all settings. This does **not** test the
   server address or device credentials. On failure it shows an error and
   keeps previously saved settings; retry on the setup page. On success it
   saves the settings, turns off its setup network and restarts after about
   five seconds. The phone
   may need to reconnect to the setup access point and reload the page while
   the ESP32 tests the network, because its Wi-Fi channel can change. If it
   has already restarted, the setup access point disappears.
5. Reconnect the phone to its usual network. In Management > התקנים חיצוניים > בקרים (ESP32), the unit
   list refreshes every five seconds while the page is open and confirms when
   a configured unit connects. A successful Wi-Fi connection
   does not itself guarantee that the server, NTP or TLS certificate is
   reachable; check the manager page and serial monitor. If the setup network
   remains visible, check the setup page for an error and retry; it stays
   open if Wi-Fi cannot connect or settings cannot be saved.

To change Wi-Fi without changing the saved server identity, leave all server
fields blank. To change the server identity, enter all of its fields again.
Previously saved passwords are never displayed back on the setup page; a password
provided as an installer default is displayed before the first successful setup.

The setup access point has **no automatic timeout**. With no saved settings it
reappears after a restart; after button-triggered setup a restart without
saving returns to the previous network. A store network using the
`192.168.4.0/24` subnet may conflict with the setup access point.

**Security limitation:** the setup password is shared and published here.
Anyone in range who knows it can join the setup network, submit changes and
potentially observe the Wi-Fi and device passwords submitted
over the local HTTP page, or change the settings. Only use setup in a trusted
environment. Credentials are stored in the
ESP32's nonvolatile storage and are not encrypted unless flash encryption is
configured separately.

Do not share serial/debug logs without reviewing them. Physical
access to an ESP32 may expose its stored credentials. Change the unit's password
on the manager page if it is lost or compromised. Hold BOOT and enter the
updated settings on the unit. No device or Wi-Fi
credential should be placed in an issue, commit, log or browser URL.

The reverse proxy must pass WebSocket upgrades, preserve `Authorization` and
`X-Device-Id`, set `X-Forwarded-Proto: https` itself and avoid logging those
headers. During the TLS handshake the server sends its certificate chain;
the device verifies it against the embedded trusted roots (or the configured
private CA), checks the hostname, and needs a valid clock. The proxy must
send any necessary intermediate certificates. The device must be able to
reach its NTP server to synchronize its clock. The bundle does not trust
every possible CA and cannot validate a private or self-signed certificate
unless its CA is explicitly configured.
If the store Wi-Fi and server are on different networks, ensure the ESP32 can
reach the proxy. The controller automatically retries Wi-Fi and the server;
the manager list refreshes while the hardware page is open.

## Customer RGB lighting

Install firmware 1.4.0 using the hardware installer. Under Management >
external devices > ESP32 > RGB strips, add a named strip, choose its controller,
wiring and default color (blue initially). WS2812 uses one data pin and 1–120
pixels; analog RGB uses three distinct PWM pins and an active level. Use the
drivers, supply, common ground and signal-level conversion described below.
Never drive a strip directly from GPIO. The controller must be connected to
release the old pins before changing wiring or deleting a strip.

Customers can open the color panel in either account window, choose a palette
color or adjust RGB sliders, and save it or return to the strip default. The
most recently logged-in valid customer takes precedence across kiosk and
personal sessions. Logout, expiry or revocation restores the next most recent
valid customer, or the configured default. Personal sessions persist until
logout or expiry; kiosk selections do not survive a server restart. Older
personal sessions without a recorded login time use their last activity when
first observed. State is checked every five seconds and on relevant changes.

A customer-color interaction targets a configured strip and requires an event
with a customer; its color is replaced by the current login color at the next
reconciliation. If the strip was changed or removed while an interaction was
queued, the action fails instead of using stale wiring. Configured strips hold
their pins, so unrelated output actions must not use them. A disconnected
controller keeps its last persistent color; after reconnection the server
reapplies current state. The stop command turns persistent lights off as well
as other outputs. Later state changes or reconnection can turn them on again.
Power loss, firmware reset and explicit stop are not covered by disconnect
persistence. Do not use this feature as a safety or emergency control.

## Digital output interactions

New or changed duration, pause and fade values use 0.1-second increments.
Older saved values retain their original millisecond precision until changed.

Install firmware 1.2.0 before using RGB or latched relay actions. In Management >
אינטראקציות > אינטראקציות לבקרים ולספוטיפיי, create a rule, select its
hardware, Spotify and/or message destinations, and select a trigger. Customer and
product filters are available when the trigger supplies those values. Other
events include kiosk selection/logout, registration, manager messages, stock
changes, order thresholds and scheduled times; see the main README for timing
and limitations. Add controller, Spotify or message actions and enable
the rule. Choose a default controller and optionally a different controller
for each output. A Spotify-only rule requires no controller. Actions normally run in order; choose "in parallel with the
previous action" to add one to the preceding group. The next group starts
only after all actions in the current group finish. A group can contain at most
one action for each controller, one Spotify action and one per message
destination. The rule has a maximum
of 10 actions. Set GPIOs, active level, ON duration, number of activations and
pause between activations as applicable. For example, four 3-second
activations with 1-second pauses take 15 seconds total; zero pause does not
produce a visible blink.

Spotify controls use the existing connected account, playback lock and
configured maximum-volume setting. Most commands target the active
Spotify device unless a device ID is specified; transfer requires one.
Playlist actions accept an ID, URI or Spotify playlist URL; queue accepts a
track URI. An action completes when Spotify accepts the request, not when a
song finishes. A busy or unavailable Spotify account fails the macro rather
than retrying it. In-flight Spotify effects cannot be undone by a controller stop.

The customer-playlist action queues a random song for events identifying a
customer and completes before playback or restoration. It requires a saved
customer playlist and an available Spotify device. Depending on the action and
customer's choice, the worker may switch immediately or attempt to resume prior
playback; Spotify's queue cannot be restored exactly. Manual tests select a
customer without creating an order. Multiple matching rules share one request
per order.
The interaction job can be lost on restart before the request is queued; once
queued, later rule changes do not cancel the request. Playback results appear
in the Spotify request list.

Digital and timed relay actions pulse one pin. A relay can also be explicitly
latched ON or turned OFF; a latched relay stays on until an OFF action, a stop,
or detected disconnection. It has no automatic ON timeout while connected.
Commands can fail or expire in the queue, so a later OFF action is not
guaranteed to run. Use non-hazardous loads only. A light connected to mains requires appropriate
certified, enclosed equipment installed by a qualified electrician. Neither
the relay board nor software replaces a physical power disconnect.

Three-channel RGB uses three distinct GPIOs, one per color, via three suitable
PWM output drivers; the main GPIO is red. Both active-HIGH and active-LOW
drivers are supported. Addressable RGB supports 1–120 WS2812-compatible,
800 kHz GRB pixels, all set to the same color. Use an appropriately sized
power supply, common ground and signal-level conversion where required.
Fades are linear fade-in and fade-out on each activation, included in the ON
duration. Each fade must be no more than half that duration. Sound playback is
not implemented; the speaker entry in the editor is disabled.

Use only a suitable low-voltage output driver with the correct supply and
common ground. Never connect a light strip or other load directly to an ESP32
GPIO. Provide a hardware pull resistor that holds the driver off during boot,
reset, loss of power and faults; software cannot guarantee a safe output
before the pin is configured or after a hardware failure. Addressable LEDs can
retain their last color after controller failure; a pull resistor on the data
pin does not turn them off. Use independent power isolation where needed. Do not use this
best-effort system for safety-critical equipment. Verify GPIO polarity and
wiring before enabling a rule. Do not reuse a GPIO for different loads or
polarities; the firmware rejects other actions on a currently latched relay pin.

Allowed pins are 18, 19, 21, 22, 23, 25, 26, 27, 32 and 33 on ESP32 Dev
Module; 4, 5, 6, 7, 15, 16, 17 and 18 on ESP32-S3-DevKitC-1 N8. The setup
button pin is always excluded. Check that the selected pin is actually free
on the specific board. Each timed activation lasts 0.1–60 seconds; a step can
repeat 1–50 times with a pause of 0–60 seconds, up to 5 minutes per step and
10 minutes of configured controller time along the longest path through a
sequence. Network requests and command overhead can extend the actual time.
A local timer turns timed outputs off after each
activation or at sequence end; disconnection detection requests output shutoff.

Each macro reserves all of its output pins and Spotify for its entire run.
Separate rules on different pins or Spotify can run concurrently with firmware
1.3.0. Older or unidentified firmware reserves the entire controller. Each
analog RGB action reserves all three pins, and at most two analog RGB actions
can run simultaneously per controller. Overlapping macros wait in arrival
order. There is no fixed limit on saved rules; at most 20 jobs can wait for any one resource, and waiting jobs
expire after two minutes. The Spotify worker and interaction controls share
its separate database lock and may cause a macro action to report busy. Offline units, expired or full queues and device or
audit failures are reported; orders are not rolled back. Pending work is held
in memory and is lost on server restart. Changes or disabling prevent queued
jobs and subsequent steps from running, but an already-started step completes
unless the unit disconnects. Updating firmware may interrupt an active output.

Firmware 1.3.0 reports its version, board and parallel-output capabilities while
connected. Firmware 1.1.0 reports its version and board and supports stop, but
not RGB or latched relays. The rule list
offers a test action, including for disabled rules, and a controller stop
button. The hardware unit list also has a stop button even if no rules remain.
Stop cancels all active and waiting macros that use that controller, and
requests a stop on every capable controller already touched by the active
macros. A failure that triggers a safety stop also interrupts other active
outputs and latched relays on the same controller. The UI reports failure unless the requested controller acknowledges the
stop. In-flight Spotify requests may still complete and their effects are not
reversed. If a sequence fails after starting, the
server also requests a stop on capable connected controllers; this can turn off
latched relays set by other rules. Acknowledgement confirms command handling,
not the actual electrical state. Older firmware must be updated before it can
acknowledge stop. Neither disconnect detection nor a software stop is an
emergency stop.

Rules are stored in the application user's private
`~/.config/topaythepub/<installation-id>/interactions.json`. Set
`HARDWARE_INTERACTIONS_FILE` to use a different file; existing files must be
owned by the application user and private (no group or other permissions).
Back up this file to preserve rules. Interactions are disabled on the agent port.

The included bundle in `esp32/publicCaBundle.h` is a snapshot of curl's
[Mozilla CA extract](https://curl.se/docs/caextract.html), dated 2026-12-03.
Its source PEM SHA-256 is
`e356a5219f234da64b8589947e3a6f1ed9fc0906358c8d354d804bf3c0ff2f12`.
It was converted with Espressif's
[`gen_crt_bundle.py` from ESP-IDF v4.4.7](https://github.com/espressif/esp-idf/blob/v4.4.7/components/mbedtls/esp_crt_bundle/gen_crt_bundle.py);
the resulting binary SHA-256 is
`5269d4b9ff533ff0f63533bde2f0bbcfc66fd0dfd57c7719cce61a7f5ebd2fdf`.
Refresh the bundle from a trusted source and reflash devices when CA trust
changes. Certificate renewal works without reflashing as long as the new
chain remains trusted. The device does not download or automatically update
trust roots from the server.

Older device configurations may still contain `spotifyActions` or
`SPOTIFY_*_PIN` settings; these have no effect and can be removed. After the
server update, older firmware attempting Spotify control is disconnected;
reflash it to stop those requests. Automatic Spotify playback is controlled through
custom interactions.

For example, inside an existing nginx HTTPS server block (replace port 3000
with the configured main application port):

```nginx
location = /hardware/connect {
    access_log off;
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Device-Id $http_x_device_id;
    proxy_set_header Authorization $http_authorization;
    proxy_read_timeout 75s;
}
```

Only add this to a correctly configured TLS virtual host. Protect the backend
from untrusted local processes and ensure other proxy locations do not forward
spoofed `X-Forwarded-Proto` headers to this endpoint.
