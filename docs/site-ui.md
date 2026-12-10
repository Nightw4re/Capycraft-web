# Site UI and artwork

## Home and navigation

The home page (`/`) shows a full-screen winter scene, an illustrated highlight, and square-cornered information panels. The server overview shows a card for each server in the header picker. It displays the information and status reported by WebCraft and keeps the last known server information during outages. The landscape and header stay in place when the information panels scroll. The Home panels appear above the corner illustrations so they can be read throughout the viewport. Below 550 px, the corner illustrations take up a larger share of the width until they reach a limit that leaves a gap between them.

A pixelated square fills as the browser decodes the landscape, island, and logo images. Once the images are ready, the large logo drops into the center over the blurred landscape. The dark header slides in, and the logo shrinks and moves to its left edge. After the logo settles, the navigation entries appear one at a time from left to right. The header controls slide in from right to left as the landscape comes into focus. Page content slides in and fades into view when the intro ends, or as soon as the images are ready with the intro turned off. With reduced motion enabled, the finished scene appears as soon as the images are ready. The loading screen offers a retry if an image fails to load.

The [support panel](../src/layout/DonationPanel.tsx) sits below the home highlight. It shows how much of the monthly server cost donations have covered, with PayPal and Revolut links and a note that donors get the Yuzu Club Discord role and no in-game perks. It reads `GET /api/donations` from [server/donations.mts](../server/donations.mts). That endpoint summarizes `data/donations.json` (override the path with `CAPYCRAFT_DONATIONS_FILE`). The file stores the monthly cost, currency, cost label, donate link and one total per month (`"YYYY-MM": amount`), with no donor names. A surplus carries over to the next month; a shortfall does not. The tracker accepts HTTPS payment links on `paypal.me` or `paypal.com`. The panel offers the Revolut link alongside the configured PayPal link. If the tracker is unavailable, the panel keeps its donation instructions, shows dashes in place of totals and percentage, and disables the PayPal button. The thank-you section stays visible and lists the public opt-in names from the supporter feed. For local development, an optional Git-ignored `data/supporter-thanks-preview.json` array of public display names can preview the list when the local feed is empty. In production the file lives in Capybot's shared folder (`CAPYCRAFT_DONATIONS_FILE=/var/lib/capy-shared/donations.json`), and admins record a donation in the bot's admin channel with `capy donate 10 @member`, which adds to the month's total and gives the Yuzu Club role.

[index.html](../index.html) loads [src/main.tsx](../src/main.tsx), which mounts [App](../src/App.tsx) in the shared [WinterScene](../src/scene/WinterScene.tsx). The logo in [SceneHeader](../src/scene/SceneHeader.tsx) links home. Old links to the information page also open the home page. [SceneBackground and SceneIslands](../src/scene/SceneBackground.tsx) render the landscape and the two island cutouts. [SceneEntrance](../src/scene/SceneEntrance.tsx) waits for the images and runs the entrance animation.

See [navigation](../src/navigation.ts) for current paths and legacy hash shortcuts such as `#/items` and `#/players`. The `/404` route shows an illustrated [404 page](../src/layout/PageError.tsx). The page offers a link home. The Players view uses the same layout to show sign-in and permission messages if its API responds with 401 or 403.

[PageLayout](../src/layout/PageLayout.tsx) provides a single column or a responsive grid for content such as [InfoPanel](../src/layout/InfoPanel.tsx).

On wide screens, the server overview takes about a third of the content width on the right. The Yuzu Club panel and [Capybara Facts](../src/layout/HomeHighlight.tsx) share a row above the full-width support panel, with Yuzu Club on the left. The Yuzu Club panel sets the row height. The highlight keeps its illustration beside the heading and navigation controls. The fact uses the full width of the card below the header, and long text scrolls within that area. The highlight and Yuzu Club panel stack when their column is too narrow. On narrow screens, a compact card above the highlight shows the selected or available server, its occupancy, and its copyable address. The full overview follows the main panels.

The home highlight rotates through eight localized facts every 20 seconds. The text and artwork slide horizontally when the active fact changes. Original inline vector icons mark the previous and next buttons on the left and the play or pause button on the right. All three buttons keep the same size while rotation is toggled. With reduced motion enabled, rotation starts paused and manual changes are immediate. Each [fact](../src/layout/homeHighlightFacts.ts) includes its own artwork setting. All eight currently use the winter capybara crop. The wildlife facts draw on [research on capybara digestion](https://link.springer.com/article/10.1007/BF00264639), [observations of cecotrophy](https://www.sciencedirect.com/science/article/abs/pii/S0168159199000805), [research on wombat droppings](https://doi.org/10.1039/D0SM01230K), and the [San Diego Zoo’s capybara profile](https://animals.sandiegozoo.org/animals/capybara).

An expanded server card shows a compact player roster and both [leaderboards](../src/layout/HomeLeaderboard.tsx). Advancements and completed FTB team quests are stacked beside the roster when the card is wide enough, and below it on narrow layouts. Each ranking has three places marked by the original diamond, gold, and iron icons. The online roster uses alternating row colors and reserves eight rows. Empty places use dashes in the roster and rankings. Sections with no feed stay visible with empty rows. The rankings keep the empty rows during loading and after a failed request. The roster scrolls when more than eight players are online. Every instance has a chevron that opens or closes the details in place. The browser remembers the choice for each server. By default, the selected online server opens when it has details, otherwise the first online server with details opens. If no eligible server is online, the first card with details opens.

Home reads one same-origin leaderboard response per enabled category for each expanded instance. The Node API shares the calculation for five minutes and applies player visibility preferences to every response, including cache hits.

The full player dashboard is planned.

The outline inside the play or pause button fills as the current fact's 20-second interval elapses. Pause holds the current progress until playback resumes. Selecting another fact manually resets the outline and pauses playback.

The header places About after Home, followed by the server picker. Selecting a server reveals its tabs one at a time, or immediately with reduced motion. The browser tab remembers the selected server when you return to Home. Choose **Select server** in the picker to clear the selection. Players stays in the navigation, and clearing the server from Players opens the server selection page. Shared server links use the server alias in the URL to set the selection. When you switch servers from a section the new server omits, the picker opens the new server's home page. The header shows the current language as a flag. The language menu offers English, Czech, Japanese, Ukrainian, German, French, and Spanish. Server-provided content uses the language supplied by the server. English is the default for new visitors. A swatch grid offers all 16 Minecraft dye colors and defaults to green. The selected color accents the highlight, controls, and panel borders, with a subtler tint on panel backgrounds and text. The Intro switch controls whether the entrance plays on the next load. The browser remembers these preferences. [Account sign-in](account-sign-in.md) is optional.

## About and policies

The [About routes](../src/about/aboutRoutes.ts) are public and remain available while the server directory or game servers are unavailable. About preserves the remembered instance for the main navigation. Clearing the picker while in About keeps the current page open. Configure the [Caddy routes](deployment.md#caddy-routes) to serve the SPA shell for direct About links in production.

| Page | Path |
| --- | --- |
| About Capycraft | `/about` |
| Terms of Service | `/about/terms` |
| Privacy Policy | `/about/privacy` |
| Copyright & Fair Use | `/about/copyright` |
| Licences | `/about/licenses` |
| WYRD Games | `/about/wyrd-games` |
| Contact | `/about/contact` |

Licences groups declared mod licenses by game instance. The list is empty until Capycraft has [a license snapshot](webcraft-instances.md#mod-licenses).

The [WYRD Games page](../src/about/WyrdGames.tsx) explains that WYRD Corporation operates Capycraft and WYRD Games as a not-for-profit division, that all proceeds go back into hosting, development, and the community, and that donations are not tax-deductible because WYRD Corporation is not a 501(c)(3) organization. Its body appears in English; the navigation title is the same in every locale.

The Licences page also shows the [Klingon localization credits](localization-credits.md), independently of the mod license feed.

About Capycraft includes the community introduction, the Minecraft account requirement for playing on the servers, and the [official Discord invitation](../src/layout/DiscordInvite.tsx) shared with Contact. The About pages use the site's localized navigation and dye-color theme. The [Terms of Service](../src/about/TermsOfService.tsx) and [supplied copyright policy](../src/about/copyrightPolicy.ts) appear in English. The terms link to the official platform terms and refer to individual server rules where available. The Privacy Policy page shows an [English interim notice](../src/about/interimPrivacyNotice.ts) while the [maintainer draft](privacy-policy-draft.md) and [administrator checklist](privacy-audit.md#administrator-checklist-before-publication) are pending approval. The interim notice and any future approved policy use English headings and body text in every site locale. The About navigation remains localized.

Confirm the private support channel and removal request process described in section 5 before directing rights holders to a specific private channel. The Copyright and Contact pages flag this outstanding verification. The catalog also serves some item previews as individual image files for in-site display. Review that practice and the catalog's available creator, source, and license attribution against sections 3 and 4 of the policy. [Catalog publishing](catalog-publishing.md)

The About and Contact pages share the community Discord link from the [legal configuration](../legal.config.mts). The interim privacy notice reads the separately authorized operator name, correspondence address, operating countries and email from that file. Full-policy publication uses its own approval steps. [Privacy publication workflow](privacy-audit.md#legal-configuration-and-publication)

`/about/privacy` remains publicly accessible. The [sitemap and robots handlers](../server/itemPages.mts) omit the privacy route from sitemaps and leave crawling available. The operator reports a Cloudflare `X-Robots-Tag: noindex, nosnippet` response header rule for this route. Its live response is unverified. Keep the directive scoped to the privacy route and allow crawlers to fetch the page so they can read it.

## Offline and render-error pages

After a successful visit over HTTPS or on loopback, the service worker saves the offline page in the browser. If a page navigation fails to connect or returns HTTP 502, 503, or 504, it shows **Server offline**. If the site crashes while rendering, it shows **Something went wrong** using the same layout. **Try again** reloads the original address.

Both pages embed the existing [dragon battle backdrop](../assets/dragon-battle-background.png), the [supplied electric capybara illustration](../assets/capycraft-capybara-electric-transparent.webp), the [winter logo](../assets/capycraft-winter-logo.png) for the header and entrance animation, and the site's [tab icon](../public/favicon.png). The header keeps the home logo link and the site's language and color pickers. Both pages use the saved theme and intro settings and respect reduced motion. If an in-site navigation leads to a render error, the fallback appears without replaying the intro. Changing the language also sets the `lang` parameter on the current address.

Select **Play mine maze** to guide a capybara through a mine with the arrow keys or by swiping on the game board. Collect every diamond and dodge the minecarts to unlock the exit. The game and its original canvas pixel art are bundled into the offline page and need no additional network requests.

To verify it, open the site and wait for the service worker to activate in the browser's developer tools. Take the site offline and reload normally. Check the offline panel at desktop and narrow mobile widths and open the maze at both sizes. Check arrow-key and swipe controls, then restore the connection and select **Try again**.

## Artwork

- The [dragon battle](../assets/dragon-battle-background.png) comes from `Válka draků nad korálovým golemem.png` and serves as the opaque full-screen background.
- The [snow islands](../assets/capybara-snow-islands.png) come from `Sněhové ostrovy s kapybarou a magickou zahradou.png`. The scene displays the transparent PNG twice with different CSS crops, placing the garden behind the capybara. CSS draws the capybara's eyelid to match the position and colors of the original artwork. The capybara blinks at irregular intervals and keeps its eye open when reduced motion is enabled. The home highlight and 404 page crop the same artwork to show the capybara and lantern.
- The [winter logo](../assets/capycraft-winter-logo.png) comes from `Zimní logo CAPYCRAFT s kapybarou (1).png`. It starts large in the center of the scene and finishes at the left of the header.

The repository preserves all three supplied images in their original form. The Discord invite uses a [white Discord symbol](../assets/discord-symbol-white.svg) based on the [official vector](https://discord.com/branding). Its outline uses rounded curves at the corners and is displayed at 36 × 27 CSS pixels.

The [browser tab favicon](../public/favicon.png) is the supplied transparent pixel-art capybara.

The [paper copy icon](../assets/pixel-copy-papers.png) and [example server keep](../assets/example-server-keep.webp) are original pixel art for the server cards. Both use a transparent background.

The dashboard preview uses [Nugwa's local 64 × 64 classic Java skin](../assets/nugwa-a7cd3a2452c6.png), obtained from the [Minecraft texture service](https://textures.minecraft.net/texture/a7cd3a2452c60522337b72e157429e2ff6ec4a90287a8d685a4bf5aada0177a5) through the [Nugwa profile](https://sessionserver.mojang.com/session/minecraft/profile/a0ea91265d8e40218f45c610125e2f75). In the [solo scene](../src/portrait/nugwaAnimation.ts), Nugwa looks both ways, stands, and turns to wave before leaving on the left. He peeks in from the right and returns to the [seated pose](../src/portrait/nugwaPose.ts).

In the [grass block scene](../src/portrait/blockScene.ts), the block rolls to the left after bumping the seated player. The other player claims the seat while the first investigates, then the first carries the block away. This scene requires two distinct usernames. [The loop](../src/portrait/portraitAnimation.ts) can also pair the departure and arrival clips with different players. It follows the cast order and wraps back to the first player. The bundled cast includes [nightware6's local 64 × 64 classic Java skin](../assets/nightware6-56ec53e9f367.png) from the [Minecraft texture service](https://textures.minecraft.net/texture/56ec53e9f3674c0f7aa8e99d2233002529968a1aa1428dafab94f399e0fa1463). The grass block uses an [original pixel texture](../src/portrait/grassBlock.ts).

The [renderer](../src/portrait/renderPortrait.ts) adapts WebCraft Armor Preview's expanded outer skin, depth testing, nearest-neighbor texture sampling, and two-light shading. It supersamples the outlines to smooth the edges in motion.

[NugwaPortrait](../src/portrait/NugwaPortrait.tsx) cycles through all distinct known names for the selected server, or across enabled rosters and historical names when no server is selected. It loads the first two skins, prefetches one future skin at a time, and keeps up to six in the portrait cache. The name changes when a new character comes into view. A player with an unavailable skin appears as a labeled placeholder. If the roster has no names, the canvas uses the bundled cast. The API looks up recorded usernames through Minecraft's profile and texture services.

The [Yuzu Club panel](../src/layout/YuzuClubPanel.tsx) shows Nugwa alongside the linked Minecraft usernames from the public supporter feed. Nugwa appears alone when the feed has no linked members or is unavailable on initial load. The panel shuffles the list when it loads, displays one player at a time, and moves to the next player after each six-second rightward turn. Each player stands with hands on hips and chin raised. The portrait fills the panel behind the title in the top left. The figures crossfade, while the outgoing name slides out and the incoming name slides in. Reduced motion keeps the first pose still. An empty `showcasePlayers` list shows Nugwa alone. Omitting the list restores the original portrait scenes.

An explicit `players` list keeps its supplied playback order and skips unavailable skins. Set `arrival` to `same` to open with the same player returning, or `next` to alternate the departure-and-arrival scene with the grass block scene. A cast of one always plays the departure and return.

The portrait uses WebGL2 when available and switches to Canvas 2D if initialization fails or the WebGL context is lost. Playback runs while the card and browser window are active and resumes from the same point after switching windows or scrolling away. If Canvas 2D also fails, the card loads the transparent [animated PNG](../assets/nugwa-animated.png). The transparent [seated PNG](../assets/nugwa-seated.png) appears while the canvas loads and provides the reduced-motion view for the original portrait scenes. The PNG exports use the bundled cast, shared animation, and Canvas 2D renderer.

### Portrait development

To compare renderer costs on the same device, open Home with `?portraitPerf` and then with `?portraitPerf&portraitRenderer=2d`. Keep the portrait visible and the window focused. Every 120 drawn frames, the console reports the active renderer and the median and 95th percentile CPU draw times in milliseconds. WebGL2 timing measures CPU submission time. Use a browser performance trace for GPU work and overall frame pacing.

Edit [portrait-players.json](../portrait-players.json) to add or reorder distinct Minecraft Java usernames with public custom skins. A list with one name plays only the solo scene. Run `npm run export:nugwa` after editing the cast, poses, scenes, or renderer. It downloads skins for new names from Minecraft's profile and texture services, reuses saved skins for existing names, and regenerates the cast and both PNGs. Run `npm run export:nugwa -- --refresh-skins` to fetch updated skins for names already in the cast. The site reads the generated assets locally.

## Localization

The language picker lists Czech, German, English, Spanish, French, Latvian, Klingon, Ukrainian, and Japanese alphabetically by their displayed names. English is the default. Klingon uses the original Klingon-inspired flag supplied with the localization pack. The supplied pack covers the main UI and Capybara facts. Account error messages and secondary surfaces without supplied translations use English. Formatting uses English for Klingon and Latvian for Latvian. Clerk uses English for both with the installed localization package.

The main site, Storybook previews, and the standalone offline and error pages use the same language options. The site honors a valid `?lang=` override and persists the selection for reloads. Server-supplied catalog, player, and mod data retain their existing content and language rules. The Privacy Policy remains in English. See the [credits](localization-credits.md) and [third-party notice](../public/licenses/localization-credits.txt).

## Fonts

Headings and recipe quantities use [Chakra Petch](https://github.com/google/fonts/tree/main/ofl/chakrapetch). Body text uses [Barlow](https://github.com/google/fonts/tree/main/ofl/barlow), and server statistics use [Barlow Condensed](https://github.com/google/fonts/tree/main/ofl/barlowcondensed). The build serves Latin and Latin Extended WOFF2 files locally, with system fonts available as fallbacks for other scripts. See the licenses for [Chakra Petch](../public/licenses/chakra-petch-ofl.txt) and [Barlow](../public/licenses/barlow-ofl.txt).
