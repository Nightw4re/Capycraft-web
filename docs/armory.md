# Armory

Each server has an Armory at `/server/<alias>/armory`. Visitors can search for and choose a piece, trim material, and trim pattern independently for each slot. A trim is shown once the preview has a piece with an exported texture for that combination. Pieces with a dyeable layer, including leather, use the same 16 Minecraft dye swatches as the site theme picker. Drag the 3D preview or focus it and use the arrow keys. **Copy link** saves the selected armor, dyes, trims, camera angles, and the name of the skin shown in the preview in the browser’s address bar and copies the link to the clipboard. When opened, that URL uses the shared skin before considering the visitor’s linked Minecraft account. Steve is used when a shared skin is unavailable or no linked skin applies. The selections never affect the visitor’s equipment in Minecraft.

The Armory pickers match the width of their fields and scroll when there are more than five results. Highlight an option to see its icon, full name, and available inventory tooltip alongside the list. When the item is in the instance’s Items catalog, select the icon or name to open its details and recipes. On touch screens, tap a linked option to show the panel and tap it again to select it.

Armor pieces use their exported item IDs. Trim choices can specify the ingredient or smithing template as `itemId`. Older exports use the standard item mappings where those items exist. WebCraft supplies additional inventory icons in `catalog-data/recipe-item-previews.json` for armor and trim items without a catalog preview. If an icon is unavailable, the picker displays the site’s [pixel-art capybara](../public/favicon.png).

The 3D preview uses the export’s optional `playerVisibility` section. It matches the rendered outfit and the classic or slim skin model, then hides only parts recorded as `hidden`. Skin overlays are matched independently. Partial, unknown, and untested outcomes leave the corresponding geometry visible. An equipped item’s explicit `hideSkin` array remains supported for resource packs and older archives. Archives with neither field leave the skin visible.

## Publishing designs

Export the item catalog with **Items and previews** enabled in WebCraft, then import it through the normal [catalog publishing workflow](catalog-publishing.md). A compatible archive contains `designs/webcraft_designs/armor.json`, its `armor_geometry.json` companion, and referenced PNGs under `textures/`. The importer also recognizes the `webcraft_next_designs` namespace and accepts older manifests with no geometry for standard front views. Only referenced, content-verified armor textures are copied into the active catalog revision. The normal import publishes the designs for the selected instance.

Without imported designs, the API tries the target instance’s WebCraft Designs module. It sends the instance’s `tokenEnv` connection token when one is configured, because WebCraft 1.0 rejects every request without it once `WEBCRAFT_TOKEN` is set. For the configured loopback development equipment instance, it can also use the existing private `data/armor-preview/` export. The browser uses the Capycraft origin for all three asset types. Without usable geometry or WebGL, the preview uses the export’s front projection when available.

Capycraft accepts uncompressed armor manifests up to 64 MiB by default, geometry up to 2 MiB, and individual PNGs up to 512 KiB. The catalog importer validates legacy `body` entries from WebCraft 1.21.1 exports and omits them from the player Armory. WebCraft can share a profile across armor pieces with identical trim rows.

### Manifest size limit

Set `CAPYCRAFT_ARMORY_MANIFEST_LIMIT_MIB` to change the manifest limit. Use a whole number of MiB from 1 to 1024; the default is 64. Put it in the server's ignored `.env.local` file (or the Node service environment). Git doesn't track that file and deployments leave it in place, so the value persists across updates. The API and catalog imports read it when they start, so restart the Node service after changing it. `npm run import:items` also reads `.env.local`.

```dotenv
CAPYCRAFT_ARMORY_MANIFEST_LIMIT_MIB=96
```

An empty or unset value uses 64 MiB. Any other invalid value, such as `0`, `1.5` or `64MB`, logs a warning naming the variable and uses 64 MiB, so a typo never stops the API.

The API logs the configured limit at startup (`Armory manifest limit: 64 MiB.`). For each server it logs the size of the manifest it loads, where the manifest came from, and the limit. It logs again only when that changes:

```text
Armory evo2: loaded 41.27 MiB (43274512 bytes) armor manifest from WebCraft Designs module (limit 64 MiB).
```

A manifest over the limit is skipped with a warning that gives its size when known. The next source is then tried, and the Armory stays empty if none fit. The importer logs `Armor manifest: <size>, limit <limit> MiB.` and rejects an oversized manifest with an error that names both.

## Modded armor

The WebCraft exporter supports standard humanoid armor in Minecraft 1.21.1 and 26.1.2. On 26.1.2 it also captures worn models supplied through NeoForge’s armor model extension, including the shaped Ice and Fire dragon helmets, with the piece’s texture layers and compatible trims. Separate adapters handle AdvancedAE Quantum Armor and FTB Armory’s Aurichalcum, Adamantite, and Aeternium sets (GeckoLib), and Mekanism MekaSuit (OBJ). Custom pieces appear in the 3D preview. Use a fresh catalog export and import to add captured models to a published instance.

The bundled Steve texture comes from the official Minecraft Java Edition 1.21.1 client at `assets/minecraft/textures/entity/player/wide/steve.png`. It is used as the default preview skin. The client download is listed in Mojang’s [version manifest](https://piston-meta.mojang.com/mc/game/version_manifest_v2.json).
