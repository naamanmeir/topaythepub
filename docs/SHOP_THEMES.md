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

Save before switching themes. Edits are saved separately for each preset and
shared with connected clients. Reset restores the selected preset after saving.
Background images, overlays and scrolling messages remain separate settings.

Settings are stored in `config/ui-config.json`. The manager writes through
`POST /manage/ui-config`; updates are broadcast to clients, which reload
`/app/ui-config` or the personal configuration. Existing installations without
theme edits retain their original appearance.

The theme editor also controls search-field height and font, autocomplete name
size, product width,
minimum height, image and text sizes, bottom buttons, header typography, and
scrolling-message font, size and color. The user page button and the
logged-in badge have optional background and text/icon colors; by default they
follow the theme's surface and text colors. The name field has its own optional
colors for typed text and for the default (placeholder) text. Zero sizes use the existing layout;
full-width products remain responsive and show the image on the left with the
name and price on the right. Product images can instead fill the whole card as a
background, and can show the entire picture or fill and crop it. Search prompt and empty-order text are
edited separately in Hebrew and English and apply to all themes.

## Visitor text size

The kiosk and personal side menus offer four text sizes (`public/js/view-prefs.js`).
The choice is stored on the device and multiplies theme text sizes through
`--user-text-scale`; new pixel font sizes must include that variable, while `rem`
sizes follow it automatically. Pinch zoom is disabled on both pages.

## Adding a preset

Add its definition to `public/js/theme-presets.js` and an option to
`views/manage.ejs`. Palette-based presets supply a font and are rendered from
their color values; older presets also have stylesheets in `public/css/themes/`.
