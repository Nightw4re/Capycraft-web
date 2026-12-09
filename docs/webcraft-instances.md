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

`webcraftUrl` is the HTTP or HTTPS origin that Capycraft contacts. Set the public server name, Minecraft join address, and fields such as the server icon in WebCraft's **Server information** configuration. Enable WebCraft's HTTP listener and the server information and status feeds. The example reads public information and internal status. Set `infoExposure` or `statusExposure` to `public` or `internal` to match the WebCraft settings. Without `tokenEnv`, both feeds default to public. For an internal feed, set the named environment variable in the Node service or `.env.local` to the same value as `WEBCRAFT_TOKEN` on that Minecraft server. WebCraft 1.0.0-beta.1 uses this one token for every internal route, including account linking, and accepts 43 to 128 URL-safe characters. Give each instance its own token and variable, such as `WEBCRAFT_UNIVERSUM_TOKEN`; the API checks every `tokenEnv` at startup and warns, by variable name only, when one is missing, malformed or shared with another instance. Keep the instance directory and tokens outside the public web root. On one machine, the WebCraft listener can bind to the loopback address.

The optional `tabs` array controls the configured sections. It defaults to `items` and `players` in that order. Achievements and Quests use the player profile and require the matching instance settings. Ponder opens from published items. See [the instance parser](../server/instances.mts) for accepted keys and legacy values. When there are no instance definitions, the default `universum` entry keeps the existing local catalog and player routes available. Set `CAPYCRAFT_INSTANCE_DIR` to use another private directory. The Node API reads instance definitions at startup.

Set `"directoryTransport": "websocket"` in an instance's `server.json` to subscribe to its WebCraft information and status feeds. Both feeds must allow WebSocket access. In WebCraft, use `BOTH` or `WEBSOCKET` as the effective transport for each feed. The Node API uses the configured exposure for each subscription, sends the machine token only to the internal WebCraft endpoint, and resubscribes for fresh snapshots after disconnects. The default `"http"` checks both feeds on startup and about once a minute. This setting applies to the server directory. Player history still uses its own HTTP requests.

## Mod licenses

Enable the WebCraft Essentials mod attribution feed with `modAttributionsEnabled = true` in `webcraft-server.toml`, and enable `publishUptime = true` in `webcraft-server-info.toml`. Capycraft reads the internal HTTP attribution feed over loopback using the instance's `tokenEnv`. It reuses the configured server directory observations to estimate the beginning of each game-server run from its uptime. Clock and sampling differences within five seconds are treated as the same run because the feed has no stable run ID.

The Node API stores one successful snapshot per observed run and instance origin in its private SQLite database. It retries transient failures at most once per minute while the instance reports ready. A rejected request or a reported capture failure stops retries for the observed run. A previously saved snapshot remains available during outages and across Node restarts. A fresh install with no saved snapshots returns an empty list. `GET /api/mod-licenses` reads the local snapshot only and exposes mod identifiers, names, versions and license declarations to [Licences](site-ui.md#about-and-policies). It leaves contact details, notice documents, archive paths and the machine token private.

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

The server appears in the overview and header picker, including before its first response. An optional `order` sorts it among the other instances. Its card omits the uptime, world playtime, and performance statistics. It has no section tabs or home leaderboard entries unless it has a [progress snapshot](#leaderboards-without-webcraft), and direct links to its sections show the 404 page. `tabs` must be empty or omitted, and the parser rejects WebCraft settings for this source. See the [ping client](../server/serverPing.mts) for the protocol and size limits. Add a ping definition after activating a release that supports it, and move its directory out of `data/instances/` before rolling back to an earlier release. Earlier releases require `webcraftUrl` and stop at startup.

### Leaderboards without WebCraft

A ping source can still show the home Advancements and Quests leaderboards. [scripts/export-ftb-progress.py](../scripts/export-ftb-progress.py) reads the game server's save files and writes a progress snapshot. Set `progressSnapshot` to the snapshot's absolute path in `server.json`:

```json
"progressSnapshot": "/var/lib/capycraft-progress/evo2.json"
```

The exporter counts what WebCraft counts:

- **Advancements:** completed advancements that have a display, are not hidden and are not `recipes/`. Definitions come from the NeoForge server jar named in `run.sh`, the mods, the datapacks and KubeJS data.
- **Quests:** completed FTB Quests quests in chapters that are not always invisible, read from the player's FTB Teams party or their own team.

Run the exporter as a user that can read the server directory, for example root from a systemd timer every five minutes. Pass `--group capycraft-web` so the API's user can read only the snapshot, not the game files. If a save file is caught mid-write, the run fails and the previous snapshot stays in place.

```sh
export-ftb-progress.py --server-dir /var/lib/pterodactyl/volumes/<uuid> \
  --output /var/lib/capycraft-progress/evo2.json --cache-dir /var/cache/capycraft-progress/evo2 --group capycraft-web
```

The API rereads the snapshot when the file changes and serves the same leaderboard API and privacy settings as WebCraft servers. Leaderboard names are not links, because the server has no player pages. An unreadable or invalid snapshot makes the leaderboard API answer `503 leaderboard_unavailable`.

## Server directory

The overview uses the configured `name` or alias while waiting for its first WebCraft response. Optional non-negative `order` values sort instances from lowest to highest, ahead of instances without an order. WebCraft can supply a new display name once connected. An instance becomes selectable after its first usable server information response. A published Items catalog or a configured live Players, Achievements, or Quests tab also makes the instance selectable while its information feed is unavailable. See [catalog publishing](catalog-publishing.md#live-publication) for import status.

Capycraft keeps the last successful server information and time of contact in the SQLite database used for player history. During a later outage the card shows the cached name, icon, join address, player limit, accumulated time online, and world playtime when available. The Players statistic shows the current count while online and the last known count during an outage when available. The status tooltip includes the last known connection time during the outage.

The card shows the server message under its name and a colored status dot with a label on hover, focus, or tap. When WebCraft reports the instance ready, the card displays the available player count and limit, accumulated time online and world playtime as inline statistics that wrap on narrow screens. The card and header picker show the server icon when WebCraft supplies one. Capycraft requests `iconFormat=webp` when reading `server-info` and accepts a PNG or WebP base64 data URL in `serverIcon`, up to 96,000 characters. The card enables copying when an address is available. Click the card title to select that instance in the header. On Home, a chevron opens the player roster and both rankings inside every instance card. A section without a feed displays empty rows. The browser remembers the setting for each instance. The roster has one compact column with online names, Minecraft avatars, and connection indicators. Click a name to open that player's details in Players.

## Directory transport to the browser

The browser requests an initial public directory from `GET /api/servers` and opens `/api/live` on the same Capycraft origin. Vite proxies both paths locally. Use the [Caddy routes](deployment.md#caddy-routes) in production.

Total time online uses WebCraft's `totalUptimeSeconds` to show accumulated time across sessions. It excludes downtime and displays the last reported total during an outage. Feeds that only provide session uptime show it under Uptime while the instance is ready. Uptime uses hours and minutes below one day and days and hours from one day onward. World playtime uses WebCraft's `worldGameTimeTicks` with `publishWorldAge` enabled. The card displays completed tenths of a Minecraft day at 24,000 ticks per game day and retains the last reported value during an outage. Feeds without the tick counter omit the card's world playtime statistic.

The server card also displays one-minute TPS, mean MSPT, and p95 MSPT when Spark measurements are available in WebCraft's server information feed. Enable `publishSparkMetrics` in the Minecraft instance's `webcraft-server-info.toml`. Capycraft displays the measurements only while the instance is ready and the information feed is available.

Each socket gets a fresh directory snapshot when it subscribes. The browser applies subsequent patches to that snapshot and reconnects if a patch is invalid. The [directory update contract](../src/directoryUpdates.mts) and [server patch producer](../server/directoryUpdates.mts) define the frames and comparison rules. Display-equivalent uptime and world playtime changes and a healthy server's last-contact timestamp alone do not trigger a frame. The HTTP directory includes exact values.

Deploy the frontend and Node API from the same revision for this protocol. Node requests delta subscriptions upstream only when the WebCraft upgrade advertises `X-WebCraft-Subscription-Updates: delta`. It continues accepting full snapshots and updates from older WebCraft versions.

## Prepare an instance before connecting WebCraft

To prepare FTB Evolution 2 locally, create `data/instances/evo2/server.json` with the following content.

```json
{ "name": "FTB Evolution 2", "order": 0, "tabs": ["items"] }
```

Create `data/instances/evo2/imports/` next to it. The API reads this definition at startup and lists the instance without live stats. Items becomes selectable when the first catalog is published. Follow the [catalog publishing guide](catalog-publishing.md) to submit `previews.zip`. Add `webcraftUrl` and the applicable feed settings when the listener is available.

## First deployment without Minecraft instances

Home shows Capybara facts and the player dashboard preview even without the Node API. The Discord invite is available from [About Capycraft and Contact](site-ui.md#about-and-policies). With an empty server directory, the Server overview panel stays visible and reports that no servers are configured. The header shows the server picker when at least one instance can be selected. The API also lists the legacy default server on installations that already have its catalog or player feed.
