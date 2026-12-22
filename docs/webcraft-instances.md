# WebCraft instances

## Instance configuration

The Node API creates `data/instances/` on startup. Create a directory for each instance inside it and add a `server.json`. By default, its directory name serves as the alias. Set `alias` in `server.json` to use a stable alias with a different directory name. Use lowercase letters, digits, and hyphens in the alias. Keep it stable when the server moves so bookmarks, stored information, and imported catalogs continue using the same identifier. For example, `data/instances/Universum Server/server.json` can contain the following for a WebCraft listener on the same machine.

```json
{
  "alias": "universum",
  "webcraftUrl": "http://127.0.0.1:8765",
  "tokenEnv": "WEBCRAFT_UNIVERSUM_TOKEN"
}
```

`webcraftUrl` is the HTTP or HTTPS origin that Capycraft contacts. Set the public server name, Minecraft join address, and fields such as the server icon in WebCraft's **Server information** configuration. Enable WebCraft's HTTP listener and the server information and status feeds. The example reads public information and internal status. Set `infoExposure` or `statusExposure` to `public` or `internal` to match the WebCraft settings. Without `tokenEnv`, both feeds default to public. For an internal feed, set the named environment variable in the Node service or `.env.local` to the same value as `WEBCRAFT_TOKEN` on that Minecraft server. WebCraft 1.0.0-beta.1 uses this one token for every internal route, including account linking, and accepts 43 to 128 URL-safe characters. Once it is set, WebCraft also requires it on public feeds and the public socket, so Capycraft sends the `tokenEnv` token on every request to that instance. Give each instance its own token and variable, such as `WEBCRAFT_UNIVERSUM_TOKEN`; the API checks every `tokenEnv` at startup and warns, by variable name only, when one is missing, malformed or shared with another instance. Keep the instance directory and tokens outside the public web root. On one machine, the WebCraft listener can bind to the loopback address.

The optional `tabs` array controls the configured sections. It defaults to `items` and `players` in that order. Achievements and Quests use the player profile and require the matching instance settings. With those tabs enabled, the home leaderboard for each category is rebuilt from WebCraft at most every five minutes. If a rebuild fails, for example when WebCraft rate-limits the burst of progress reads, the API keeps serving that board's last complete result and retries after one second. Privacy settings still apply to that result. A board that has never loaded since the API started returns the error. Ponder opens from published items. See [the instance parser](../server/instances.mts) for accepted keys and legacy values. When there are no instance definitions, the default `universum` entry keeps the existing local catalog and player routes available. Set `CAPYCRAFT_INSTANCE_DIR` to use another private directory. The Node API reads instance definitions at startup.

Set `"directoryTransport": "websocket"` in an instance's `server.json` to subscribe to its WebCraft information and status feeds. Both feeds must allow WebSocket access. In WebCraft, use `BOTH` or `WEBSOCKET` as the effective transport for each feed. The Node API uses the configured exposure for each subscription, sends the machine token only to the internal WebCraft endpoint, and resubscribes for fresh snapshots after disconnects. The default `"http"` checks both feeds on startup and about once a minute. This setting applies to the server directory. Player history still uses its own HTTP requests.

For recognition on an authenticated roster-only instance, enable `playerRosterEnabled = true` in WebCraft's server configuration to publish the internal `/api/v1/internal/players/all` roster. Set `"playerRoster": true` and `"accountRoster": true` in its Capycraft instance configuration with that instance's `tokenEnv`. Enable `accountRoster` only when the instance authenticates Minecraft UUIDs. Pairing instances with `"accountLinks": true` already declare this trust. The Node API applies changes on startup. [Account linking and privacy](account-sign-in.md#link-minecraft)

## Mod licenses

Enable the WebCraft Essentials mod attribution feed with `modAttributionsEnabled = true` in `webcraft-server.toml`, and enable `publishUptime = true` in `webcraft-server-info.toml`. Capycraft reads the internal HTTP attribution feed over loopback using the instance's `tokenEnv`. It reuses the configured server directory observations to estimate the beginning of each game-server run from its uptime. Clock and sampling differences within five seconds are treated as the same run because the feed has no stable run ID.

The API logs each attribution outcome once per game-server run, as `Mod licenses for <alias>: …`. The line includes the HTTP status, the WebCraft error code when present, the reason and the retry plan, but never the token or raw response text. For example, a disabled feed logs `WebCraft returned HTTP 404 (not_found): the mod attribution feed was not found; enable modAttributionsEnabled in webcraft-server.toml or update WebCraft; not retrying until the server restarts.` Client errors (4xx), `mod_attributions_unavailable` and unsupported payloads wait for the next server restart. Other server errors, timeouts and connection failures retry every minute and log again only when the outcome changes. The last successful list stays published during a failure.

The Node API stores one successful snapshot per server run in its private SQLite database. It retries temporary failures while the server is ready and keeps the last successful snapshot during an outage. When a version leaves the reported inventory, the site archives its last observed evidence under that server and version. **Licences** shows metadata declarations with their sources and the JAR license, copying, notice, exception and restrictions documents returned by WebCraft. The text is retained verbatim. Asset-specific material and shared evidence have scope labels. Recognizable differences between a declared identifier and a document heading or SPDX identifier are flagged for review. A missing primary document is labeled explicitly. Capycraft keeps machine tokens, private metadata contacts, and local file paths out of the public response.

The browser revalidates the public snapshot in the background and keeps the current content on screen. The directory uses cached catalog availability updated at startup and when a manifest is published. Catalog imports and indexing run in a separate process. If an installed WebCraft version only scans conventional license and notice names, deploy the updated Essentials JAR to capture separately named exception, additional terms, and restriction files. [Licences page](site-ui.md#about-and-policies)

## Servers without WebCraft

Use the ping source for a server that cannot run WebCraft. Capycraft reads the standard Minecraft Server List Ping status and takes the public name and join address from `server.json`. This is the definition for FTB Evolution 2, saved as `data/instances/evo2/server.json`. Replace the example `ping` host and port with the game server's private listener:

```json
{
  "alias": "evo2",
  "source": "ping",
  "ping": { "host": "192.0.2.10", "port": 25565 },
  "name": "FTB Evolution 2",
  "joinAddress": "evo2.capycraft.net",
  "tabs": []
}
```

`ping` is the private address that the Node API contacts. The directory API omits it. Prefer the game server's own listener over a proxy, because a proxy can answer the ping while the server behind it is down. The host is also sent as the handshake address, so a ping through a Velocity forced host must use that host name, for example `{ "host": "evo2.capycraft.net", "port": 25565 }`. The ping uses the configured port and does not look up SRV records.

The API pings on startup and about once a minute, with a five-second limit for the whole exchange. It reads the MOTD, player count and limit, and server icon. The player name sample is discarded. A successful ping marks the server online. Any failed ping marks it offline and keeps the last known information as described below. The icon comes from the game server's `server-icon.png`. To show one when the ping has no usable icon, put a PNG beside `server.json` and add its file name, such as `"icon": "icon.png"`. Both sources use the 96,000-character limit.

The server appears in the overview and header picker, including before its first response. An optional `order` sorts it among the other instances. Its card omits the uptime, world playtime, and performance statistics. It has no section tabs or home leaderboard entry, and direct links to its sections show the 404 page. `tabs` must be empty or omitted, and the parser rejects WebCraft settings for this source. See the [ping client](../server/serverPing.mts) for the protocol and size limits. Add a ping definition after activating a release that supports it, and move its directory out of `data/instances/` before rolling back to an earlier release. Earlier releases require `webcraftUrl` and stop at startup.

## Server directory

The overview uses the configured `name` or alias while waiting for its first WebCraft response. Optional non-negative `order` values sort instances from lowest to highest, ahead of instances without an order. WebCraft can supply a new display name once connected. An instance becomes selectable after its first usable server information response. A published Items catalog or a configured live Players, Achievements, or Quests tab also makes the instance selectable while its information feed is unavailable. See [catalog publishing](catalog-publishing.md#live-publication) for import status.

Capycraft keeps the last successful server information and time of contact in the SQLite database used for player history. During a later outage the card shows the cached name, icon, join address, player limit, accumulated time online, and world playtime when available. The Players statistic shows the current count while online and the last known count during an outage when available. The status tooltip includes the last known connection time during the outage.

The card shows a colored status dot with a label on hover, focus, or tap. The address, message and modpack stay visible when the card is collapsed. Expanding it reveals the statistics and the available player details. Server icons reserve their dimensions and fall back to the site favicon when absent or unreadable. The full card arranges the player count, total time online, world age, TPS, MSPT, and p95 MSPT in a grid that adjusts to the card width. The overview, header picker, and account settings reuse the server's display name and icon. Capycraft requests `iconFormat=webp` when reading `server-info` and accepts a PNG or WebP base64 data URL in `serverIcon`, up to 96,000 characters. Click the card title to select that instance in the header. On Home, a chevron opens the roster and rankings inside each card. A section without a feed displays empty rows. The browser remembers the setting for each instance. The roster can display a rank-formatted name, while links and supporter recognition use the canonical Minecraft name.

## Directory transport to the browser

The browser requests an initial public directory from `GET /api/servers` and opens `/api/live` on the same Capycraft origin. Vite proxies both paths locally. Use the [Caddy routes](deployment.md#caddy-routes) in production.

Total time online uses WebCraft's `totalUptimeSeconds` to show accumulated time across sessions. It excludes downtime and displays the last reported total during an outage. Feeds that only provide session uptime show it under Uptime. World age uses WebCraft's `worldGameTimeTicks` with `publishWorldAge` enabled. It displays compact days, weeks, months, or years. Open the world age value to read the last reported age in Minecraft days at 24,000 ticks per game day. Unavailable statistics display a dash.

The server card also displays one-minute TPS, mean MSPT, and p95 MSPT when Spark measurements are available in WebCraft's server information feed. Enable `publishSparkMetrics` in the Minecraft instance's `webcraft-server-info.toml`. Capycraft displays the measurements only while the instance is ready and the information feed is available.

Each socket gets a fresh directory snapshot when it subscribes. The browser applies subsequent patches to that snapshot and reconnects if a patch is invalid. The [directory update contract](../src/directoryUpdates.mts) and [server patch producer](../server/directoryUpdates.mts) define the frames and comparison rules. Display-equivalent uptime and world playtime changes and a healthy server's last-contact timestamp alone do not trigger a frame. The HTTP directory includes exact values.

The browser sends roster requests with `concurrent: true` so multiple expanded cards share the same socket. Each request's subscription ID scopes updates and unsubscribe messages. Requests without that flag retain the original one-roster behavior.

Deploy the frontend and Node API from the same revision for this protocol. Node requests delta subscriptions upstream only when the WebCraft upgrade advertises `X-WebCraft-Subscription-Updates: delta`. It continues accepting full snapshots and updates from older WebCraft versions.

## Prepare an instance before connecting WebCraft

To prepare FTB Evolution 2 locally, create `data/instances/evo2/server.json` with the following content.

```json
{ "name": "FTB Evolution 2", "order": 0, "tabs": ["items"] }
```

Create `data/instances/evo2/imports/` next to it. The API reads this definition at startup and lists the instance without live stats. Items becomes selectable when the first catalog is published. Follow the [catalog publishing guide](catalog-publishing.md) to submit `previews.zip`. Add `webcraftUrl` and the applicable feed settings when the listener is available.

## First deployment without Minecraft instances

Home shows Capybara facts and the player dashboard preview even without the Node API. The Discord invite is available from [About Capycraft and Contact](site-ui.md#about-and-policies). With an empty server directory, the Server overview panel stays visible and reports that no servers are configured. The header shows the server picker when at least one instance can be selected. The API also lists the legacy default server on installations that already have its catalog or player feed.
