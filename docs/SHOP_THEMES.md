# Shop themes

The shop and personal app share the appearance configured in the Manage panel.
The existing themes are Default, Aurora, Dark Night Disco, Earth Bound and Forest
Mist. Midnight, Sunshine, Ocean, Candy Pop and Cosmic Circus add darker, brighter
and playful palettes.

## Editing themes

In **Shop Design**, select a theme and open the theme editor. Change the
background, card, text, accent, button and border colors, font, text scale, card
corners, spacing and motion. The sample previews these settings and warns about
low contrast in its text and button colors; check the actual shop and personal
app as well. Disabling motion suppresses CSS animations and transitions on those
screens. Device reduced-motion preferences are still honored. Fonts use local system
fallbacks and availability depends on the device.

The header title of the shop and personal app is a push button; releasing it
plays one of the enabled animations (23 of them: plants, small creatures, a bear,
weather, fireworks and more). A quick tap gives a small, brisk one and holding longer makes it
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
from the first, or a mix. Press and drag the **ניסיון** button to try unsaved settings.
**Background → Header animation** in Shop Design sets which ones, how far they
spread (up to the whole page) and the fade-in, duration and fade-out times. These
settings are saved with a theme's linked background. The animation is on by
default and can be turned off per theme; disabled or reduced motion also turns it
off.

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

The scrolling-message design section also sets the bar's border: style
(including a two-colour gradient), sides, colours, width, corner radius, glow,
side margin and an animation (pulsing glow, blink, colour swap or running
light). It is saved with a theme's linked scrolling messages; the default style
keeps the theme's own border.

The loading screen defaults to an animated growing tree. The other nature and
tavern scenes are drawn in `views/partials/loader-art.ejs` and listed in
`module/tools/loaderConfig.js`. The **אקראי** option picks a new scene on every
load.

The loading screen's image mode offers ready-made drawings from
`public/img/loaders/` (listed in `public/js/manage-loader.js`), as well as
uploaded images.

## Visitor text size

The kiosk and personal side menus offer four text sizes (`public/js/view-prefs.js`).
The choice is stored on the device and multiplies theme text sizes through
`--user-text-scale`; new pixel font sizes must include that variable, while `rem`
sizes follow it automatically. Pinch zoom is disabled on both pages.

## Adding a preset

Add its definition to `public/js/theme-presets.js` and an option to
`views/manage.ejs`. Palette-based presets supply a font and are rendered from
their color values; older presets also have stylesheets in `public/css/themes/`.
