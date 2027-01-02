# Shop themes

The shop and personal app share the appearance configured in the Manage panel.
There are three themes: "ראשי" (`main`) and two copies of it, "עותק 1" (`copy1`)
and "עותק 2" (`copy2`). Each keeps its own colors and linked parts, so editing
one leaves the others alone. Parts are saved to the active theme: activate a copy
before changing its design. A config that still names one of the removed presets
is read as `main`, with that theme's look (except sounds, unless they were linked
to it) copied to all three.

## Editing themes

In **Shop Design**, select a theme and open the theme editor. Change the
background, card, text, accent, button and border colors, font, text scale, card
corners, spacing and motion. The sample previews these settings and warns about
low contrast in its text and button colors; check the actual shop and personal
app as well. Disabling motion suppresses CSS animations and transitions on those
screens. Device reduced-motion preferences are still honored. Fonts use local system
fallbacks and availability depends on the device.

The header title of the shop and personal app is a push button; releasing it
plays one of the enabled animations (47 of them: plants, trees, mountains and
sea, small creatures, love and togetherness, smiles and parties, a disco ball,
lasers and dancers, space and magic, weather, fireworks, beer mugs, a campfire
and more). A quick tap gives a small, brisk one and holding longer makes it
bigger, slower and longer, with extra echoes and a springier launch that
overshoots and bounces to a stop. The hold needed for full strength, the spring
strength and its settling time are set with the other animation settings. Speed and start rhythm vary on each
release. Every press plays one animation on the button when released. Dragging
from the button adds a second, separate one of a different kind: by default it
leaves small copies along the finger's path, and on release flies off in the
direction the finger first moved. The reaction to movement can instead be a
chain that follows the finger, or nothing (no second animation). Its size,
scatter, animation mix and flight distance are configurable, as are the trail's
spacing, lifetime, growth with speed and motion, the number and lag of
followers, and whether the release flight starts at the finger, at the header or
not at all. The second animation can be a chosen one, a random one that differs
from the first, or a mix. While anything is on the move (a trail, followers or a
release flight), every standing animation leans, stretches and drifts after it
like on a loose spring; its strength is configurable and zero turns it off. Press and drag the **ניסיון** button to try unsaved settings.
While the button is held, more fingers can touch anywhere. Each gets its own
press-release animation, trail or followers, and release flight. The number of
fingers (up to five; one turns this off), whether they play different
animations, and how much each extra finger enlarges them are configurable.
Holding several fingers down for a long time shows a message on that device
(by default, a wild comic burst asking whether it needs a phone cover). It can
be turned off. The number of fingers, hold time, text (one line per variant),
display time and pause are configurable, as are its place, shape, font, size,
tilt, entrance, movement, exit, colors, border, glow, emoji shower, surrounding
header animations, screen effect, sound and vibration. **ניסיון להודעה** shows it
at once and **שיגעון אקראי** shuffles its look. Reduced motion shows it still.
Its default sound and game-win sound are a short, synthesized brittle
crack/shatter, not the order chime. Existing themes keep their saved sound
setting; the old default maps to the breaking effect only for this game.
The sound toggle, silent setting and priority audio still take precedence.
Shapes include heart, star, flower, cloud and leaf; colors include nature,
love, happy, sea, night and candy palettes. **ערכת אימוג׳ים** swaps in a ready
set of emoji (nature, trees, love, together, happy, disco and more).

The message is also a toy: it can be dragged, thrown, pinched and twisted with
any number of fingers, and stays while it is being played with. Pinching it (or
the spinning object) with two fingers one above the other moves it forward or
back in depth, up to three steps each way, instead of resizing it; this can be
turned off. Every message text shrinks and fades after a few seconds, or as soon
as it is grabbed; the delay, size and opacity are configurable (a delay of 0
keeps it full size). Once the
original fingers are released it starts fading and leaves after
**זמן לתפוס אחרי עזיבה** (1.5 seconds by default). Touching it before it is
gone, even on its way out, brings it back. While the
original finger stays on the header, a meter fills and spinning levels start:
an object appears and must be turned with the other hand the asked number of
turns. Lifting the original finger during a level loses; finishing all levels
wins. Each gesture and the touch effect can be switched off, as can the levels.
Hold requirement, hold time, level count, turns and their increase, direction,
unwinding, objects, object size and the instruction, win and loss texts are
configurable. In the preview no finger has to be held, and ✕ closes it.

Most of the message's lists offer **אקראי**. **הפתעה בכל הופעה** goes further
and re-rolls the whole style, sliders included, on every appearance;
**הכול אקראי** also re-rolls the touch effects and the levels. Texts, timing,
sound, vibration and anything switched off stay as set. Win and loss texts take
one version per line.
**Header animation** is its own section in Shop Design (under effects). It sets
which ones play, how far they spread (up to the whole page) and the fade-in,
duration and fade-out times. One-tap presets (garden, forest, tavern, party,
magic night, winter, autumn, love, nature, trees, together, happy, disco, space
and magic, calm, everything) fill the form; save to apply
them. These settings are a theme part of their own: **שמירה עם הערכה הפעילה**, or
the **אנימציית כותרת** checkbox on a theme card, makes a theme bring them when it
is switched on. The animation is on by default and can be turned off per theme;
disabled or reduced motion also turns it off.

**Forum look** (**מראה הפורום** in Shop Design) styles the message board with a
palette (meadow by default, honey and wood, clay, evening forest, sea, love,
happy, disco night, or the active theme's colors), decoration (some are slowly
drifting emoji wallpapers), bubble placement, text direction,
corner rounding and spacing. It is its own theme part, like the header
animation.

The forum header shows icons only: the decoration badge, a blossom button that
showers the decoration's emojis on that device alone, text size, help and close.

Save before switching themes. Edits are saved separately for each preset and
shared with connected clients. Reset restores the selected preset after saving.
Background images, overlays and scrolling messages remain separate settings.
The **רקע** page groups image rotation, background mode, opacity, color and
pattern controls. Its preview is approximate; check the actual shop appearance.
The page's save button applies the current theme and background settings.

Settings are stored in `config/ui-config.json`. The manager writes through
`POST /manage/ui-config`; updates are broadcast to clients, which reload
`/app/ui-config` or the personal configuration. Existing installations without
theme edits retain their original appearance.

The theme editor also controls search-field height and font, autocomplete name
size, product width,
minimum height, image and text sizes, bottom buttons, header typography, and
scrolling-message font, size and color. The user page button and the
logged-in badge have optional background and text colors; by default they
follow the theme's surface and text colors. The name field has its own optional
colors for typed text and for the default (placeholder) text. Zero sizes use the existing layout;
full-width products remain responsive and show the image on the left with the
name and price on the right. Product images can instead fill the whole card as a
background, and can show the entire picture or fill and crop it.

The scrolling-message design section also sets the bar's look: our rounded
style (the default), leaves, chalkboard, candy, sticky note or plain, with an
icon badge that stays put while messages pass under it, and an optional
background color. A border can replace the look's own: style (including a
two-colour gradient), sides, colours, width, corner radius, glow, side margin
and an animation (pulsing or heartbeat glow, blink, colour swap, running light,
or a turning rainbow, disco, nature, love, happy or sea ring). It is all saved
with a theme's linked scrolling messages. Besides the entrance and exit, the breeze,
heartbeat, dance, hop and disco message effects keep moving while a message is
shown.

On the client kiosk, the side badge is a keyboard-accessible message-visibility
toggle on the physical left in both Hebrew and English. Hiding messages stops
their text animations and the bar's border
animations, shrinking the bar to a 32px button on the physical left with a
solid theme-accent color (or the signed-in customer's existing `--user-color`).
At the top it docks inside the sign-in/greeting row, which reserves space for
the button instead of keeping a separate message row. Account and logout/exit
controls use compact icons while retaining their accessible names; long
greetings are ellipsized in the shared row. A bottom-positioned bar stays near
the footer.
Tap again to expand it and restore the current messages and configured styling.
The short transition is disabled for reduced motion, motion-off settings,
hidden/resting pages and maximum power saving; eco mode uses a shorter transition. The
`shopMessagesMuted` browser preference survives reloads on that device; storage
failures are reported in the console and the button's accessible label/title.
Audio settings are unchanged, muted interaction announcements are not replayed,
and empty or manager-disabled bars remain hidden. Personal displays and design
previews keep their existing behavior.
The separate audio mute button stays anchored to the page's top row beside the
menu button, outside the message/greeting row, even when messages are toggled
or the greeting is refreshed.

The loading screen defaults to an animated growing tree. The other nature,
tavern, love, happy and disco scenes are drawn in `views/partials/loader-art.ejs` and listed in
`module/tools/loaderConfig.js`. The **אקראי** option picks a new scene on every
load.

The loading screen's image mode offers ready-made drawings from
`public/img/loaders/` (listed in `public/js/manage-loader.js`), as well as
uploaded images.

## Power saving

[power-saver.js](../public/js/power-saver.js) loads first on the kiosk, design
and personal pages and limits what animations cost the visitor's device.

| Level | Animation canvas | Endless CSS effects |
| --- | --- | --- |
| `full` | 60 fps, 2x, 80 items | all |
| `eco` | 30 fps, 1.5x, 40 items | no colour cycling, background drift or blur |
| `saver` | 24 fps, 1x, 20 items | each animation runs once |

`auto` (default) is `eco`, and `saver` on a low battery, data saver or reduced
motion. Browsers expose the battery only on some devices and secure origins.
Endless animations freeze in a hidden tab and, except in `full`, after 30
seconds without input. Hidden pages stop polling. Configure it in the design
page under אפקטים → "חיסכון בסוללה ובמעבד"; it is not part of a theme.

A new animation or timer should respect `window.powerSaver` (`level`,
`resting`, `limits()`) and `document.hidden`.

## Design menu

The shop design menu groups settings under theme, background, shop components,
animations (אנימציות), touch/games, sound/loading and power saving. Selecting a category
shows only its section buttons and remembers the last section visited within
that category. Name-field controls are foldable by topic. Header effects have
separate folds for presses, dragging, multiple fingers and the touch-message
game; its controls are further grouped by timing, appearance, movement, emoji,
sound, shrinking, touch play and spinning levels. All existing settings and save
buttons are unchanged.

## User name animation

The kiosk's name field has a themed frame (nature, flowers, wooden pub, party,
love, night, sea, or the shop theme's own look) and a Hebrew font and text
size. While it is empty it invites the visitor: a field effect, decorations
around it (peeking, orbiting, a wave or rising emoji) and sparks. It reacts to
touch: focusing bursts emoji, each typed letter can bounce the field and throw
an emoji, and touching elsewhere makes the waiting field hop. Motion stops with
reduced motion, shop motion off or the `saver` power level.

The field has no placeholder text. While it is empty and nobody is logged in, a
still sign above it invites people to write their name ("הזמנה לכתוב שם" in the
design page, empty = built-in). Nothing is typed out or repeated while it waits.

Configure it in the design page under אנימציות → "אנימציית שם המשתמש"; it can be
saved with the theme.

The panel offers full, subtle or no field animation, adjustable movement
strength and speed, and a floating field effect alongside the existing effects.
Focus and typing reactions are selected separately (bounce, emoji, both or
none), and the interval between idle sparks is configurable. Speed applies to
the field effects, decorations and interaction bursts. Turning field animation
off keeps its frame and font but stops its effects, decorations, sparks and
welcome/error reactions. Hidden pages and resting power-saving mode also stop
these animations and the spark timer.

The other messages around the field (choose from the list, welcome, name not
found, order without a name or products) share its frame, font and an emoji per
kind, and fade in and out. They can instead unroll as if written or appear at
once; the duration is adjustable and fading out can be turned off (it is also
skipped with motion off, reduced motion or full power saving). Their texts
(except the personal welcome), size and the field's welcome burst or error shake
are set in the same panel;
**עיצוב ההודעות** can switch back to the classic tree signs.

Once a customer is signed in, the same panel's **הדרכה להזמנה** group guides
them: first to pick products, then to press the order button. It offers a
nature, glow or bounce style (or none), a delay, moving products and custom
texts. The order button always shows how many products were picked. The "pick"
tip is a small, still label.

The usage coach's reserved slot uses a compact 2.5rem height (minimum 36px),
two-line text and a 2px bottom gap, while retaining its configured scale
and room for a 32px rope handle. The name field defaults to 48px with a 6px
bottom gap and a 40px backspace button; explicit theme height and text-size
settings remain effective. The product list keeps just 8px of bottom padding,
leaving more vertical space for products without shrinking their images.

The signed-in badge is also a little game (`public/js/badge-pick.js`): dragging
from it pulls a basket on a vine, which picks the fruit that pops up. The
**משחק על תג המחובר** group chooses fruit, flowers, pub or party pieces (or no
game), how many, how many hearts the vine has against worms, and the message for
picking them all. Nothing is sent to the server.

Fruit scores 10, more when picked in quick succession, and from level 2 one
golden fruit scores 50 and restores a heart. A worm costs 20 points, a heart and
one picked fruit; without hearts the vine snaps and the level is not cleared.
Remaining hearts and seconds add a bonus. Each customer's best score stays on
the device.

## Animated borders

The **מסגרות** panel under **אנימציות** adds an optional glow around shop
controls, product cards and windows in the shop and personal app. Ten ready
looks include orbiting light, breathing, heartbeat, rainbow and flicker;
their effect, color, width, speed and direction can be adjusted and previewed.
The setting is off by default and is saved with the elements theme part.
Reduced motion and maximum power saving keep the border still; eco mode uses
fewer animation steps. Rainbow uses its own cycling colors.

## Product cards

The design page's "כרטיסי המוצרים בחנות" section (`public/js/product-cards.js`)
sets how products look and answer a tap: border style, color, width and corners,
cards per row, spacing, text size, price and picture shape, the "add" mark, the
count badge, the highlight of chosen products, the tap effect and an idle
attention animation. Tapping the count takes one item back.

Ready looks can be loaded, and up to 20 of your own can be saved by name
(`productCardSets`). "שמירה" stores the live settings (`productCards`);
"שמירה עם הערכה הפעילה" also links them to the theme. The look "המקורי" returns
to the plain theme cards. Choosing 2–4 cards per row replaces a theme's
picture-beside-text layout. Looping animations stop in the power saving modes.

Product pictures use a taller frame without inner padding and fill it by
default; round pictures occupy 92% of the content width. Full-width cards give
the image a larger column. Existing image width/height settings and the
"show whole image" (`contain`) option still apply.

Foldable card controls also provide independent picture width, height, padding,
corners, fit, crop focus and placement; card padding, minimum height, content
spacing and alignment; independent name/price sizes, price placement and optional
colors; and add-button/count sizes, fonts, colors and corner placement.
Automatic values retain existing themes and compact layouts. Explicit card
picture settings override theme picture settings; background pictures still fill
the card vertically. Corner positioning and count size apply without the −/+
controls; those controls keep their bottom row, with the count above it when a
custom button size is selected. Plain prices retain a transparent background.
The live card and scrollbar previews, saved looks and linked themes share all
these settings.

Image-only pinch zoom is enabled by default. Both fingers must start on the same
loaded product image, and an outward pinch must exceed the configured threshold.
The default maximum is 3x, the threshold is 12px, and release returns to normal
over 180ms. These controls live in the card editor's image group and travel with
saved looks and themes. A clipped image overlay leaves the original image's
layout, card, text and product-list scroll position unchanged. Single-finger
swipes still scroll; a pinch does not interrupt a swipe already in progress or
add/remove products. Cancellation, hidden pages, removed images and
configuration changes clear the zoom; reduced
motion and maximum power saving skip the return animation.

The main list scrolls inside the available device viewport instead of stretching
the page. Card/image padding is capped on narrow columns, images stay within
their cards, and long prices wrap. A small localized “scroll for more items”
button floats near the bottom while items remain below; a matching “scroll back”
button appears near the top while items remain above. Swipe normally or tap
either button to move three quarters of a viewport in that direction.
They never scroll automatically and hide at their respective ends, when
filtering makes the list fit, or when too little space remains to show them
without overlapping. Both work with the native scrollbar. No looping animation or
polling is added; resizing, image loads and item changes update its position.

The main product list's scrollbar has a dedicated design section under
**רכיבי החנות → פס הגלילה ברשימת המוצרים**. Choose the icon-pack style, soft,
vine, rope, pill, glow or the native browser scrollbar; set its thickness
(10–48px) and whether it stays fully visible or brightens while scrolling.
A scrollable, draggable preview uses the same rail as the shop. These controls
still belong to `productCards`, share its save/preset settings, and can be saved
with the active theme. No separate scrollbar configuration is introduced.
Advanced folds control the overall rail width (0 = thumb width plus 8px),
track width (0 = style default), thumb minimum length, left/right placement,
track-end spacing, shape, border and shadow. The rail cannot be narrower than
the thumb or its borders, and track width is capped at the rail width.
Custom thumb/track/border/decoration colors are opt-in so old themes retain
their original palette and textures. Active, idle, thumb and track opacity
are independent. Decorations can follow the style, be removed, or use grip
lines, dots, a leaf or a short emoji/symbol with adjustable size. These advanced
controls apply to custom rails; native scrollbar appearance remains controlled
by the browser.

## User window

The signed-in customer's window has its own panel on the design page: button size
(small by default), how the details look (card, tags or plain), history as two-line
rows or a full table, table text size, and whether the customer ID and the order
number are shown. The server applies the settings each time the window opens, and
they can be saved with a theme.

## Visitor text size

The kiosk and personal side menus offer four text sizes (`public/js/view-prefs.js`).
The choice is stored on the device and multiplies theme text sizes through
`--user-text-scale`; new pixel font sizes must include that variable, while `rem`
sizes follow it automatically. Pinch zoom is disabled on both pages.

## Adding a preset

Add its definition to `public/js/theme-presets.js` and an option to
`views/manage.ejs`. Presets are rendered from their color values and font.
Add its name to `themeNames` in `ui/he.json` and `ui/en.json`.

## Visitor style choice

"סגנון" in the kiosk side menu (`public/js/style-picker.js`) stores the chosen
preset in the `shopStyle` cookie, so it is per device and survives logout. The
server applies that preset, its saved colors and its linked parts (except
sounds) to that device only. "משתמשים יכולים לבחור" on a theme card in the
management page hides a preset from visitors (`userThemesHidden`).
