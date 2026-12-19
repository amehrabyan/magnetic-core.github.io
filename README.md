# Pixigo website

Pixigo's static public website. Cloudflare Pages deploys the root of `main`.

- [Play Magnetic Core](https://pixigo.ai/magneticcore/)
- [Play Grainshift](https://pixigo.ai/grainshift/)
- [Ember Falls experiments](https://pixigo.ai/guides/ember-falls/)
- [Magnetic Core practice board](https://pixigo.ai/guides/magnetic-core/)
- [Homepage](https://pixigo.ai/)
- [Magnetic Core privacy policy](https://pixigo.ai/privacy-policy/)
- [PixiGo Draw privacy policy](https://pixigo.ai/draw/privacy-policy/)
- [AdMob authorized sellers](https://pixigo.ai/app-ads.txt)
- [AdSense authorized sellers](https://pixigo.ai/ads.txt)

The homepage lives in `index.html`; original game information and troubleshooting are available at `about/` and `support/`. A real `404.html` keeps invalid URLs from falling back to the game, and `sitemap.xml` lists the public pages. Magnetic Core's policy is in
`privacy-policy/index.html`, and PixiGo Draw's policy in
`draw/privacy-policy/index.html`.

## Deployment

- Cloudflare Pages project: `pixigo-ai`
- Preview hostname: `https://pixigo-ai.pages.dev/`
- Production branch: `main`
- Framework preset: None
- Build command: `exit 0`
- Build output directory: `.`

Pushing to `main` automatically deploys the site on Cloudflare Pages. No package
installation or database is required. A small Pages Function adds a fresh CSP
nonce to Magnetic Core HTML for AdSense; other pages and assets remain static. The legacy `CNAME` and `.nojekyll`
files support the existing GitHub Pages fallback; Cloudflare custom domains are
configured in the Cloudflare dashboard.

## Domain and email

Domain registration remains at GoDaddy. The assigned Cloudflare nameservers are
`carlane.ns.cloudflare.com` and `matt.ns.cloudflare.com`. Google Workspace handles
email. Preserve the MX, SPF, DKIM, DMARC and domain-verification records when
changing website DNS records, including the SPF helper TXT record at
`dc-bdaca08905._spfm.pixigo.ai`.

## Arcade and Grainshift

The landing page shares its header and footer styling with the support pages
in `assets/site.css`. The game previews use `assets/arcade.css` and
`assets/arcade.js`. They load the Magnetic Core icon and a 240 × 160 frame
from Ember Falls without starting either game. The water, steam and embers
use the same coordinates as `assets/ember-falls.png`.

`grainshift/` is a static copy of the runtime from the `sandbox-game`
project. To update it, copy `js/`, `style.css` and `world.css` from the game.
Merge changes to `index.html` to retain the Pixigo home link, page metadata
and local Silkscreen font. Test both modes, the dam, discovery journal, saves
and navigation back to the arcade in the Pages preview.

## Interactive guides

The homepage links to original worked examples under `guides/`. Their HTML
includes the explanations even when scripting is disabled. The Magnetic Core
example uses the normal square, horizontal pair and four-cell bar. Verify the
opening, dead end and solution with `simulatePlacement` when changing the board.

The Grainshift figures are individual 240 × 160 frames from the game's
Ember Falls renderer. Start a new board for each material and radius, paint
once at (154, 110) with radius 3 or 10 and render at steps 36, 180 and 360.
For repeatability the recorded runs used a seeded random source starting at
42 with the renderer's LCG constants, reset for each drop. Update the counts
in `compare.js` along with any new recordings.

### Display placements

Each game and interactive guide has one manual display placement. In both games,
the same unit appears beside the game on wide screens and within the notes
below on smaller screens. Keep at least 150 CSS pixels between the game and ad.
The guide and Grainshift IDs are in `assets/guide-placement.js`. Magnetic Core
uses `native/config/web-ads.json` in its source project.

| Page | AdSense display slot |
| --- | --- |
| /guides/ember-falls/ | 3257824231 |
| /guides/magnetic-core/ | 5660305495 |
| /grainshift/ (World and Playground) | 2380633511 |
| /magneticcore/ (browser game) | 7954876512 |

Append `?ads-preview=1` to each page to see its placement without contacting
Google. For live-mode tests intercept the Google script in an isolated test
context before opening the page. Check that an ad is requested only once
when visible, an unfilled placement collapses, and privacy choices still
work without requesting an ad. Keep the homepage, support,
privacy and error pages free of ad units.

## Magnetic Core web game

`magneticcore/` contains the production Expo web export of the current native
Magnetic Core app. Source: `tipasere/Magnetic_Core`, `native/`, branch
`codex/web-release`. The root prototype in that source repository is not used.

To update, run `npm ci`, `npm run typecheck`, `npm test`, and `npm run test:web`
inside the source repository's `native/` folder. Replace only this repository's
`magneticcore/` directory with the resulting `native/dist/` files. Commit and push
`main`; verify the live game's `release.json` matches the local export.

The web release has one non-personalized AdSense display unit,
with Google privacy messages and a privacy-choices control. Purchases and
Firebase analytics remain off. Ads only run on `pixigo.ai`, online and outside
embeds; local/preview hosts and offline launches make no ad requests. Progress stays in
namespaced browser storage and is separate from iOS. The service worker controls
only `/magneticcore/`; users must close existing game tabs and reopen online to
activate a newly downloaded release. `_headers` sets game-only security rules and
revalidation for the shell/service worker, while hashed assets can be cached.

Keep `app-ads.txt` at the domain root for native apps and `ads.txt` for web ads.
AdSense publisher: `pub-7231836006413404`. Placements are manual. Deployment
does not imply site approval or ad fill.

`functions/magneticcore/index.js` sets Google's supported nonce CSP for game
HTML, overriding the conservative static fallback CSP in `_headers`.
`_routes.json` restricts function execution to `/magneticcore` and
`/magneticcore/`. Preserve both when updating the generated game directory.
Verify that each HTML response has a fresh CSP nonce matching every script tag.
Use `wrangler pages dev .` to test the full Pages setup, and `?ads-preview=1` to
inspect the placement without loading Google. The static GitHub Pages fallback
has no nonce function; production advertising is intended for Cloudflare.

The static game guide is sourced from `native/web/guide.html` in the game repository and packaged outside the React root. Always change the source and rebuild; editing only the generated export would be lost on deployment. Do not put ad units on the homepage, support, policy or error pages.
