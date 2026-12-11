# Armory

Each server has an Armory at `/server/<alias>/armory`. Visitors can search for and choose a piece, trim material, and trim pattern independently for each slot. A trim is shown once the preview has a piece with an exported texture for that combination. Pieces with a dyeable layer, including leather, use the same 16 Minecraft dye swatches as the site theme picker. Drag the 3D preview or focus it and use the arrow keys. **Copy link** saves the selected armor, dyes, trims, camera angles, and the name of the skin shown in the preview in the browser’s address bar and copies the link to the clipboard. When opened, that URL uses the shared skin before considering the visitor’s linked Minecraft account. Steve is used when a shared skin is unavailable or no linked skin applies. The selections never affect the visitor’s equipment in Minecraft.

The Armory pickers match the width of their fields and scroll when there are more than five results. Highlight an option to see its icon, full name, and available inventory tooltip alongside the list. When the item is in the instance’s Items catalog, select the icon or name to open its details and recipes. On touch screens, tap a linked option to show the panel and tap it again to select it.

Armor pieces use their exported item IDs. Trim choices can specify the ingredient or smithing template as `itemId`. Older exports use the standard item mappings where those items exist. WebCraft supplies additional inventory icons in `catalog-data/recipe-item-previews.json` for armor and trim items without a catalog preview. If an icon is unavailable, the picker displays the site’s [pixel-art capybara](../public/favicon.png).

## Publishing designs

Export the item catalog with **Items and previews** enabled in WebCraft, then import it through the normal [catalog publishing workflow](catalog-publishing.md). A compatible archive contains `designs/webcraft_designs/armor.json`, its `armor_geometry.json` companion, and referenced PNGs under `textures/`. The importer also recognizes the `webcraft_next_designs` namespace and accepts older manifests with no geometry for standard front views. Only referenced, content-verified armor textures are copied into the active catalog revision. The normal import publishes the designs for the selected instance.

Without imported designs, the API tries the target instance’s WebCraft Designs module. It sends the instance’s `tokenEnv` connection token when one is configured, because WebCraft 1.0 rejects every request without it once `WEBCRAFT_TOKEN` is set. For the configured loopback development equipment instance, it can also use the existing private `data/armor-preview/` export. The browser uses the Capycraft origin for all three asset types. Without usable geometry or WebGL, the preview uses the export’s front projection when available.

Capycraft accepts uncompressed armor manifests up to 16 MiB, geometry up to 2 MiB, and individual PNGs up to 512 KiB. Large modpacks may have many trim combinations even when they share the same textures.

## Modded armor

The WebCraft exporter supports standard humanoid armor in Minecraft 1.21.1 and 26.1.2. On 26.1.2 it also captures worn models supplied through NeoForge’s armor model extension, including the shaped Ice and Fire dragon helmets, with the piece’s texture layers and compatible trims. Separate adapters handle AdvancedAE Quantum Armor and FTB Armory’s Aurichalcum, Adamantite, and Aeternium sets (GeckoLib), and Mekanism MekaSuit (OBJ). Custom pieces appear in the 3D preview. Use a fresh catalog export and import to add captured models to a published instance.

The bundled Steve texture comes from the official Minecraft Java Edition 1.21.1 client at `assets/minecraft/textures/entity/player/wide/steve.png`. It is used as the default preview skin. The client download is listed in Mojang’s [version manifest](https://piston-meta.mojang.com/mc/game/version_manifest_v2.json).
