import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { accountRequest, minecraftProfileName, type Account } from '../auth/account.mts';
import { useAccountAuth } from '../auth/accountAuth';
import { dyeColors, minecraftDyes, type DyeColor } from '../dyeColors.mts';
import { InlineItemTooltip } from '../items/ItemTooltip';
import { InfoPanel } from '../layout/InfoPanel';
import { PageLayout } from '../layout/PageLayout';
import { itemUrl } from '../navigation';
import { useNotifications } from '../notifications/Notifications';
import { useProgressItems } from '../players/useProgressIcons';
import { decodePortraitSkin, loadPortraitSkin } from '../portrait/playPortrait';
import type { PortraitSkin } from '../portrait/skinGeometry';
import { usePreferences } from '../PreferencesProvider';
import { useServerDirectory } from '../ServerDirectoryProvider';
import { HeaderPicker } from '../scene/HeaderPicker';
import { createArmorScene } from './armor-geometry.mjs';
import { armorTextureLoader, drawArmorFront, loadArmorAtlases, skinAtlas } from './armorPreview';
import { armoryItemCandidates, armoryPath, armorySlots, readArmorDesign, type ArmorDesign } from './armory.mts';
import { armoryShareUrl, clampTilt, defaultArmorSelection, readArmoryLook, steveSkin,
  type ArmorAngles, type ArmorSelection, type ArmorySlot } from './armoryLook.mts';
import { armorChoiceLabel, armoryTitle } from './armoryText';
import type { EquipmentItem } from './contract.mts';
import steve from './steve.png';
import './armory.css';

const english = {
  head: 'Helmet', chest: 'Chestplate', legs: 'Leggings', feet: 'Boots', piece: 'Armor piece', none: 'None',
  material: 'Trim material', pattern: 'Trim pattern', preview: 'Armor preview', dye: 'Armor color', defaultDye: 'Default',
  search: 'Search by name', noMatches: 'No matches.',
  custom3d: 'A piece with a custom model needs the 3D preview.',
  cameraControls: 'Drag or use the arrow keys to rotate and tilt the model.',
  loading: 'Loading armor…', unavailable: 'Armor preview data is unavailable for this server.',
  front: 'Front view', failed: 'Some armor textures could not be loaded.',
  share: 'Copy link', copied: 'Link copied.', copyFailed: 'Clipboard unavailable. Copy the link from the address bar.',
  skinUnavailable: 'Shared skin unavailable. Showing Steve.',
};
const czech: typeof english = {
  head: 'Helma', chest: 'Hrudní plát', legs: 'Nohavice', feet: 'Boty', piece: 'Kus brnění', none: 'Žádný',
  material: 'Materiál zdobení', pattern: 'Vzor zdobení', preview: 'Náhled brnění', dye: 'Barva brnění', defaultDye: 'Výchozí',
  search: 'Hledat podle názvu', noMatches: 'Žádné výsledky.',
  custom3d: 'Kus s vlastním modelem vyžaduje 3D náhled.',
  cameraControls: 'Model otočíte nebo nakloníte tažením či šipkami na klávesnici.',
  loading: 'Načítám brnění…', unavailable: 'Pro tento server nejsou dostupná data pro náhled brnění.',
  front: 'Pohled zepředu', failed: 'Některé textury brnění se nepodařilo načíst.',
  share: 'Kopírovat odkaz', copied: 'Odkaz zkopírován.',
  copyFailed: 'Schránka je nedostupná. Odkaz zkopírujte z adresního řádku.',
  skinUnavailable: 'Sdílený skin je nedostupný. Zobrazuje se Steve.',
};

type Layers = Awaited<ReturnType<typeof loadArmorAtlases>>;

function asset(server: string, view: string, signal: AbortSignal, hash?: string) {
  const params = new URLSearchParams({ server, view });
  if (hash) params.set('hash', hash);
  return fetch(`${armoryPath}?${params}`, { signal });
}

function usePreviewSkin(server: string, sharedSkin?: string): { name: string; skin?: PortraitSkin; unavailable?: boolean } {
  const { signedIn, getToken, sessionId } = useAccountAuth();
  const [defaultSkin, setDefaultSkin] = useState<PortraitSkin>();
  const [personal, setPersonal] = useState<{ sessionId: string; server: string; name: string; skin: PortraitSkin }>();
  const [shared, setShared] = useState<{ name: string; skin?: PortraitSkin }>();
  useEffect(() => {
    let current = true;
    void decodePortraitSkin(steve).then(skin => { if (current) setDefaultSkin(skin); }).catch(() => {});
    return () => { current = false; };
  }, []);
  useEffect(() => {
    if (sharedSkin || !signedIn || !sessionId || !getToken) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const response = await accountRequest(getToken, signal);
      if (!response.ok) return;
      const account = await response.json() as Account;
      const preferred = account.identities?.find(identity => identity.uuid === account.profileUuid);
      const name = minecraftProfileName([
        ...(preferred ? [preferred] : []),
        ...account.links.filter(link => link.server === server),
        ...account.links,
      ]);
      if (!name || signal.aborted) return;
      const skin = await loadPortraitSkin(name, signal, true);
      if (!signal.aborted) setPersonal({ sessionId, server, name, skin });
    })().catch(() => {});
    return () => controller.abort();
  }, [getToken, sessionId, signedIn, server, sharedSkin]);
  useEffect(() => {
    if (!sharedSkin || sharedSkin === steveSkin) return;
    const controller = new AbortController();
    const { signal } = controller;
    void loadPortraitSkin(sharedSkin, signal, true).then(skin => {
      if (!signal.aborted) setShared({ name: sharedSkin, skin });
    }).catch(() => {
      if (!signal.aborted) setShared({ name: sharedSkin });
    });
    return () => controller.abort();
  }, [sharedSkin]);
  if (sharedSkin && sharedSkin !== steveSkin) {
    if (shared?.name !== sharedSkin) return { name: sharedSkin };
    if (shared.skin) return { name: shared.name, skin: shared.skin };
    return { name: steveSkin, skin: defaultSkin, unavailable: true };
  }
  if (!sharedSkin && signedIn && personal?.sessionId === sessionId && personal?.server === server) return personal;
  return { name: steveSkin, skin: defaultSkin };
}

function ArmorEditor({ server, design, geometry, copy, location, onReplaceLocation }: {
  server: string; design: ArmorDesign; geometry: unknown; copy: typeof english; location: string;
  onReplaceLocation: (next: string) => void;
}) {
  const [initial] = useState(() => readArmoryLook(new URL(location, window.location.origin).searchParams, design));
  const [selected, setSelected] = useState(initial.selected);
  const [layers, setLayers] = useState<Layers>([]);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<'3d' | 'front' | 'unavailable'>();
  const [angles, setAngles] = useState(initial.angles);
  const [sharedSkin, setSharedSkin] = useState(initial.skin);
  const [openedArmorSlots, setOpenedArmorSlots] = useState<ReadonlySet<ArmorySlot>>(() => new Set());
  const [openedTrims, setOpenedTrims] = useState<ReadonlySet<'material' | 'pattern'>>(() => new Set());
  const appliedLocation = useRef(location);
  const notify = useNotifications();
  const { text, displayLanguage } = usePreferences();
  const iconItems = useMemo(() => [
    ...design.pieces.filter(piece => openedArmorSlots.has(piece.slot) || selected[piece.slot]?.piece === piece.id)
      .flatMap(piece => armoryItemCandidates(piece, 'piece')),
    ...design.materials.filter(choice => openedTrims.has('material') || Object.values(selected).some(slot => slot.material === choice.id))
      .flatMap(choice => armoryItemCandidates(choice, 'material')),
    ...design.patterns.filter(choice => openedTrims.has('pattern') || Object.values(selected).some(slot => slot.pattern === choice.id))
      .flatMap(choice => armoryItemCandidates(choice, 'pattern')),
  ].map(itemId => ({ itemId })), [design, openedArmorSlots, openedTrims, selected]);
  const catalog = useProgressItems(server, iconItems);
  const pickers = useMemo(() => {
    const none = { value: '', label: copy.none };
    const option = (choice: ArmorDesign['patterns'][number], field: 'piece' | 'material' | 'pattern', label = choice.name) => {
      const candidates = armoryItemCandidates(choice, field);
      const itemId = candidates.find(id => catalog?.items?.has(id) || catalog?.icons.has(id));
      const item = itemId ? catalog?.items?.get(itemId) : undefined;
      return {
        value: choice.id, label, searchLabel: [choice.id, ...candidates].join(' '),
        iconSrc: itemId && catalog?.icons.get(itemId), fallbackIconSrc: '/favicon.png',
        detailHref: item && itemUrl(location, { id: item.id, view: 'recipes' }),
        detailContent: item && <InlineItemTooltip key={item.id} item={item} />,
      };
    };
    const materials = [none, ...design.materials.map(choice => option(choice, 'material'))];
    const patterns = [none, ...design.patterns.map(choice => option(choice, 'pattern'))];
    return armorySlots.map(slot => {
      const pieces = design.pieces.filter(piece => piece.slot === slot);
      return [
        { field: 'piece', options: [none, ...pieces.map(piece =>
          option(piece, 'piece', armorChoiceLabel(piece, pieces, displayLanguage, text.colors)))] },
        { field: 'material', options: materials },
        { field: 'pattern', options: patterns },
      ] as const;
    });
  }, [copy.none, design, displayLanguage, text.colors, catalog, location]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof createArmorScene>>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; angles: ArmorAngles }>(null);
  const { name: skinName, skin, unavailable: skinUnavailable } = usePreviewSkin(server, sharedSkin);
  const slots = useMemo(() => Object.fromEntries(armorySlots.map(slot => {
    const selection = selected[slot] ?? defaultArmorSelection;
    const piece = design.pieces.find(item => item.slot === slot && item.id === selection.piece);
    const item: EquipmentItem | null = piece ? { id: piece.id, name: piece.name, count: 1,
      ...(selection.dye && { dye: Number.parseInt(dyeColors[selection.dye].slice(1), 16) }),
      ...(selection.material && selection.pattern && { trim: { material: selection.material, pattern: selection.pattern } }) } : null;
    return [slot, item];
  })), [design, selected]);
  const textures = useRef<ReturnType<typeof armorTextureLoader>>(null);

  useEffect(() => {
    if (location === appliedLocation.current) return;
    const previous = appliedLocation.current;
    appliedLocation.current = location;
    if (itemUrl(location) === itemUrl(previous)) return;
    const look = readArmoryLook(new URL(location, window.location.origin).searchParams, design);
    setSelected(look.selected);
    setAngles(look.angles);
    setSharedSkin(look.skin);
  }, [design, location]);

  useEffect(() => {
    const controller = new AbortController();
    textures.current = armorTextureLoader(hash => asset(server, 'texture', controller.signal, hash));
    return () => controller.abort();
  }, [server]);

  useEffect(() => {
    let active = true;
    setReady(false);
    setFailed(false);
    void loadArmorAtlases(design, slots, textures.current!, true).then(result => {
      if (active) {
        setLayers(result);
        setReady(true);
      }
    }).catch(() => {
      if (active) {
        setLayers([]);
        setFailed(true);
        setReady(true);
      }
    });
    return () => { active = false; };
  }, [design, slots, server]);

  useEffect(() => {
    const target = canvas.current!;
    const fallBack = () => setMode(design.projection ? 'front' : 'unavailable');
    const onLoss = (event: Event) => { event.preventDefault(); fallBack(); };
    const init = () => {
      scene.current?.dispose();
      try { scene.current = geometry ? createArmorScene(target, geometry) : null; }
      catch { scene.current = null; }
      if (scene.current) setMode('3d');
      else fallBack();
    };
    init();
    target.addEventListener('webglcontextlost', onLoss);
    target.addEventListener('webglcontextrestored', init);
    return () => {
      target.removeEventListener('webglcontextlost', onLoss);
      target.removeEventListener('webglcontextrestored', init);
      scene.current?.dispose();
      scene.current = null;
    };
  }, [design, geometry]);

  useEffect(() => {
    if (!skin || !mode) return;
    if (mode === '3d') scene.current?.setSkin({ image: skinAtlas(skin), slim: skin.model === 'slim' });
  }, [skin, mode]);
  useEffect(() => {
    if (mode === '3d') scene.current?.equip(layers, design.playerVisibility);
    if (mode === 'front' && skin && design.projection && front.current) drawArmorFront(front.current, design.projection, layers, skin);
  }, [mode, layers, skin, design]);
  useEffect(() => {
    if (mode === '3d' && skin) scene.current?.draw(angles.turn, angles.tilt);
  }, [angles, mode, layers, skin]);

  function select(slot: ArmorySlot, change: Partial<ArmorSelection>) {
    setSelected(current => ({ ...current, [slot]: { ...defaultArmorSelection, ...current[slot], ...change } }));
  }

  function startDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, angles };
  }

  function moveDrag(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const x = start.angles.turn - Math.round((event.clientX - start.x) * 0.8);
    updateCamera(x, start.angles.tilt + Math.round((event.clientY - start.y) * 0.5));
  }

  function updateCamera(turn: number, tilt: number) {
    setAngles({ turn: ((turn + 180) % 360 + 360) % 360 - 180, tilt: clampTilt(tilt) });
  }

  function endDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }

  async function copyLook() {
    const url = new URL(armoryShareUrl(new URL(window.location.href), selected, angles, skinName));
    url.hash = '';
    const next = url.pathname + url.search;
    if (url.href !== window.location.href) {
      appliedLocation.current = next;
      onReplaceLocation(next);
    }
    try {
      await navigator.clipboard.writeText(url.href);
      notify(copy.copied, 'success');
    } catch {
      notify(copy.copyFailed, 'error');
    }
  }
  return <div className="armory-editor">
    <section className="armory-preview" aria-label={copy.preview} aria-busy={(!ready || !skin || !mode) || undefined}>
      <div className="armory-preview-header">
        <span>{skinName === steveSkin ? 'Steve' : skinName}</span>
        <button type="button" onClick={copyLook} disabled={!skin}>{copy.share}</button>
      </div>
      <canvas className="armory-turntable" ref={canvas} hidden={mode !== '3d' || !skin} width={480} height={540} role="img"
        aria-label={copy.preview} aria-description={copy.cameraControls} tabIndex={0} onPointerDown={startDrag}
        onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
        onKeyDown={event => {
          const direction = { ArrowLeft: [10, 0], ArrowRight: [-10, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
          if (!direction) return;
          event.preventDefault();
          updateCamera(angles.turn + direction[0], angles.tilt + direction[1]);
        }} />
      <canvas ref={front} hidden={mode !== 'front' || !skin} role="img" aria-label={copy.preview} />
      {mode === 'front' && <p>{layers.some(([, , custom]) => custom) ? copy.custom3d : copy.front}</p>}
      {mode === 'unavailable' && <p role="status">{copy.unavailable}</p>}
      {failed && <p role="status">{copy.failed}</p>}
      {skinUnavailable && <p role="status">{copy.skinUnavailable}</p>}
    </section>
    <div className="armory-options">{armorySlots.map((slot, index) => {
      const selection = selected[slot] ?? defaultArmorSelection;
      const piece = design.pieces.find(item => item.slot === slot && item.id === selection.piece);
      const dyeable = piece?.layers.some(layer => layer.tint !== undefined);
      return <fieldset key={slot}>
        <legend>{copy[slot]}</legend>
        {pickers[index].map(({ field, options }) => <div key={field} className="armory-field" data-field={field}>
          <span>{copy[field]}</span>
          <HeaderPicker label={copy[field]} value={selection[field]} options={options} disabled={options.length === 1}
            showDetails
            onOpen={field === 'piece' ? () => setOpenedArmorSlots(current =>
              current.has(slot) ? current : new Set([...current, slot])) : () => setOpenedTrims(current =>
              current.has(field) ? current : new Set([...current, field]))}
            search={{ label: copy.search, empty: copy.noMatches }} onChange={value => select(slot, { [field]: value })} />
        </div>)}
        <div className="armory-dye" inert={!dyeable}>
          <span>{copy.dye}</span>
          <HeaderPicker<DyeColor | ''> label={copy.dye} swatches value={selection.dye ?? ''}
            options={minecraftDyes.map(color => ({ value: color, label: text.colors[color], swatchColor: dyeColors[color] }))}
            onChange={dye => select(slot, { dye: dye || undefined })} />
          <button type="button" className="armory-reset-dye" disabled={!selection.dye}
            onClick={() => select(slot, { dye: undefined })}>{copy.defaultDye}</button>
        </div>
      </fieldset>;
    })}</div>
  </div>;
}

export default function ArmoryPage({ server, location, onReplaceLocation }: {
  server: string; location: string; onReplaceLocation: (next: string) => void;
}) {
  const { displayLanguage } = usePreferences();
  const copy = displayLanguage === 'cs' ? czech : english;
  const name = useServerDirectory().servers.find(instance => instance.alias === server)?.name ?? server;
  const [data, setData] = useState<{ design: ArmorDesign; geometry: unknown } | null>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const read = (view: string) => asset(server, view, signal).then(response => response.ok ? response.json() : undefined);
    void Promise.all([read('data'), read('geometry').catch(() => undefined)]).then(([manifest, geometry]) => {
      if (signal.aborted) return;
      const design = readArmorDesign(manifest);
      setData(design ? { design, geometry } : null);
    }).catch(() => { if (!signal.aborted) setData(null); });
    return () => controller.abort();
  }, [server]);
  return <PageLayout title={armoryTitle(displayLanguage)}><InfoPanel title={name}>
    {data ? <ArmorEditor server={server} location={location} copy={copy} onReplaceLocation={onReplaceLocation} {...data} />
      : <p role="status">{data === null ? copy.unavailable : copy.loading}</p>}
  </InfoPanel></PageLayout>;
}
