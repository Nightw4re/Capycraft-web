import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AboutPage } from './about/AboutPage';
import { copyrightPolicy } from './about/copyrightPolicy';
import { privacyPolicyTitle } from './about/interimPrivacyNotice';
import { CatalogImportNotice } from './items/CatalogImportNotice';
import { CatalogLanguageNotice } from './items/CatalogLanguageNotice';
import { ServerItems } from './items/ItemCatalog';
import { HomeHighlight } from './layout/HomeHighlight';
import { DonationPanel } from './layout/DonationPanel';
import { PageError } from './layout/PageError';
import { PageLayout } from './layout/PageLayout';
import { ServerOverview } from './layout/ServerOverview';
import { YuzuClubPanel } from './layout/YuzuClubPanel';
import { isServerAlias } from './minecraftServers.mjs';
import { catalogPageUrl, itemUrl, pageUrl, routeFromUrl, serverPath,
  type ItemRecipeView, type PlayerProfileTab, type RecipeIngredientRoute, type Route } from './navigation';
import { PlayerList, PlayerServerSelection } from './players/PlayerList';
import { PlayerProfile } from './players/PlayerProfile';
import { ItemPonderLinks } from './ponder/ItemPonderLinks';
import { usePreferences } from './PreferencesProvider';
import { useLiveCatalog, useServerDirectory } from './ServerDirectoryProvider';
import { WinterScene } from './scene/WinterScene';
import { usePageLocation } from './usePageLocation';
import { pageMetadata, pageTitle, profileName } from './pageMetadata.mts';

const serverSelectionKey = 'capycraft.selectedServer';
const ArmoryPage = lazy(() => import('./equipment/ArmoryPage'));

function readServerSelection() {
  try {
    const server = window.sessionStorage.getItem(serverSelectionKey);
    if (isServerAlias(server)) return server;
  } catch {
    // The selection can still be kept in memory when storage is unavailable.
  }
}

function storeServerSelection(server?: string) {
  try {
    if (server) window.sessionStorage.setItem(serverSelectionKey, server);
    else window.sessionStorage.removeItem(serverSelectionKey);
  } catch {
    // The selection can still be kept in memory when storage is unavailable.
  }
}

export function App({ animate = true }: { animate?: boolean }) {
  const { text, aboutText } = usePreferences();
  const { servers, loaded } = useServerDirectory();
  const isKnownServer = (alias: string) => !loaded || servers.some(server => server.alias === alias);
  const panels = useRef<HTMLDivElement>(null);
  const [url, setUrl] = usePageLocation(panels, isKnownServer);
  const [rememberedServer, setRememberedServer] = useState(readServerSelection);
  const requestedRoute = routeFromUrl(url, isKnownServer);
  // Ping-only servers can show the Players fallback without exposing WebCraft sections.
  const isPingServer = (alias?: string) => servers.some(server => server.alias === alias && server.source === 'ping');
  const route: Route = requestedRoute.page !== 'home' && requestedRoute.page !== 'players' && requestedRoute.page !== 'armory'
    && 'server' in requestedRoute && isPingServer(requestedRoute.server)
    ? { page: 'notFound' } : requestedRoute;
  const { page } = route;
  const routeServer = 'server' in route ? route.server : undefined;
  const activeServer = routeServer ?? rememberedServer;
  // A ping-only server has no catalog, Ponder or other WebCraft sections
  const contentServer = page === 'about' || page === 'notFound' || isPingServer(activeServer) ? undefined : activeServer;
  const catalogUpdate = useLiveCatalog(contentServer);
  const params = new URL(url, window.location.origin).searchParams;
  const playerName = routeServer && !isPingServer(routeServer) ? profileName(page, params) : undefined;
  const requestedTab = page === 'players' ? params.get('tab') : 'achievements';
  const serverTabs = servers.find(server => server.alias === routeServer)?.tabs;
  const profileTabs: PlayerProfileTab[] = ['inventory'];
  if (serverTabs?.includes('achievements')) profileTabs.push('achievements');
  if (serverTabs?.includes('quests')) profileTabs.push('quests');
  const profileTab = profileTabs.find(tab => tab === requestedTab) ?? profileTabs[0];
  const profile: { name: string; tab: PlayerProfileTab } | undefined =
    playerName ? { name: playerName, tab: serverTabs ? profileTab
      : requestedTab === 'achievements' || requestedTab === 'quests' ? requestedTab : 'inventory' } : undefined;
  const previousProfile = useRef({ server: routeServer, name: playerName });
  useLayoutEffect(() => {
    const previous = previousProfile.current;
    previousProfile.current = { server: routeServer, name: playerName };
    const container = panels.current;
    if (!container || (playerName === previous.name && routeServer === previous.server)) return;

    const heading = container.querySelector<HTMLElement>('h1[tabindex="-1"]');
    if (playerName) {
      heading?.focus({ preventScroll: true });
      return;
    }
    if (page !== 'players' || !previous.name || previous.server !== routeServer) return;

    const player = previous.name.toLowerCase();
    const selector = `.online-players-grid a[data-player="${CSS.escape(player)}"]`;
    heading?.focus({ preventScroll: true });
    const restorePlayerFocus = () => {
      if (document.activeElement !== heading && document.activeElement !== document.body) return true;
      const link = container.querySelector<HTMLAnchorElement>(selector);
      link?.focus();
      return !!link;
    };
    if (restorePlayerFocus()) return;
    const observer = new MutationObserver(() => {
      if (restorePlayerFocus()) observer.disconnect();
    });
    observer.observe(container, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [page, playerName, routeServer]);
  const item = 'item' in route ? route.item : undefined;
  const aboutTitles = { ...aboutText.titles, copyright: copyrightPolicy.title, privacy: privacyPolicyTitle };
  const title = pageTitle(route.page === 'about'
    ? aboutTitles[route.section]
    : item?.id ?? pageMetadata(route.page, routeServer, playerName).name);
  useLayoutEffect(() => {
    document.title = title;
  }, [title]);
  const catalogPage = 'catalogPage' in route ? route.catalogPage ?? 0 : 0;
  const catalogQuery = 'catalogQuery' in route ? route.catalogQuery ?? '' : '';

  const changeCatalogPage = useCallback((number: number, query?: string) => {
    const currentUrl = pageUrl(window.location);
    const current = routeFromUrl(currentUrl);
    if (current.page !== 'items' || current.server !== routeServer) return;
    if ((current.catalogPage ?? 0) === number && (query === undefined || (current.catalogQuery ?? '') === query)) return;
    const next = catalogPageUrl(currentUrl, number, query);
    window.history.replaceState(window.history.state, '', next);
    setUrl(next);
  }, [routeServer, setUrl]);

  useEffect(() => {
    if (!routeServer) return;
    setRememberedServer(routeServer);
    storeServerSelection(routeServer);
  }, [routeServer]);

  function clearServer() {
    setRememberedServer(undefined);
    storeServerSelection();
  }

  const itemBaseUrl = !routeServer && rememberedServer && page === 'home' ? serverPath(rememberedServer) : url;

  function itemHref(id: string, view: ItemRecipeView = 'recipes') {
    return itemUrl(itemBaseUrl, { id, view });
  }

  function openItem(id: string, view: ItemRecipeView = 'recipes') {
    const next = itemHref(id, view);
    const state = window.history.state;
    if (item) {
      // Replacing an ingredient entry leaves its parent recipe in the history.
      const recipeBack = state?.recipeBack ? state.recipeBack + (state.ingredientBack ? 1 : 0) : undefined;
      window.history.replaceState({ ...state, recipeBack, ingredientBack: false }, '', next);
    } else {
      window.history.pushState({ ...state, recipeBack: 1, ingredientBack: false,
        catalogPageAtOpen: catalogPage, catalogQueryAtOpen: catalogQuery }, '', next);
    }
    setUrl(next);
  }

  const questItems = { itemHref, itemOpen: !!item, onOpenItem: openItem };

  function closeItem() {
    const state = window.history.state;
    if (state?.recipeBack && (state.catalogPageAtOpen ?? 0) === catalogPage && (state.catalogQueryAtOpen ?? '') === catalogQuery) {
      window.history.go(-state.recipeBack);
    } else {
      const next = itemUrl(url);
      window.history.replaceState({ ...state, recipeBack: undefined, ingredientBack: false,
        catalogPageAtOpen: undefined, catalogQueryAtOpen: undefined }, '', next);
      setUrl(next);
    }
  }

  function openIngredient(ingredient: RecipeIngredientRoute) {
    if (!item) return;
    const next = itemUrl(url, { ...item, ingredient });
    window.history.pushState({ ...window.history.state, ingredientBack: true }, '', next);
    setUrl(next);
  }

  function changeRecipePosition(station: string, recipePage?: number) {
    const currentUrl = pageUrl(window.location);
    const current = routeFromUrl(currentUrl);
    const currentItem = 'item' in current ? current.item : undefined;
    if (!currentItem || currentItem.id !== item?.id || currentItem.view !== item.view || currentItem.ingredient
      || (currentItem.station === station && currentItem.recipePage === recipePage)) return;
    const next = itemUrl(currentUrl, { ...currentItem, station, recipePage });
    window.history.replaceState(window.history.state, '', next);
    setUrl(next);
  }

  function closeIngredient() {
    if (!item?.ingredient) return;
    const state = window.history.state;
    if (state?.ingredientBack) {
      window.history.back();
    } else {
      const next = itemUrl(url, { ...item, ingredient: undefined });
      window.history.replaceState(state, '', next);
      setUrl(next);
    }
  }

  return <WinterScene animate={animate} page={page} server={page === 'notFound' ? undefined : routeServer ?? rememberedServer}
    onClearServer={clearServer} panelsRef={panels} playerProfile={profile}>
    <ItemPonderLinks server={contentServer} catalogVersion={catalogUpdate?.version ?? undefined}
      importRevision={catalogUpdate?.status?.state === 'succeeded' ? catalogUpdate.status.revision : undefined} location={url}>
      {page !== 'items' && contentServer &&
        <CatalogImportNotice status={catalogUpdate?.status} updating={!!catalogUpdate?.version} />}
      {page === 'notFound' && <PageError code={404} />}
      {route.page === 'about' && <AboutPage section={route.section} />}
      {page === 'players' && !routeServer && <PlayerServerSelection />}
      {page === 'armory' && routeServer && <Suspense>
        <ArmoryPage key={routeServer} server={routeServer} location={url} onReplaceLocation={next => {
          window.history.replaceState(window.history.state, '', next);
          setUrl(next);
        }} />
      </Suspense>}
      {(route.page === 'players' || route.page === 'achievements') && route.server && (profile
        ? <PlayerProfile key={`${route.server}/${profile.name.toLowerCase()}`} server={route.server} {...profile}
          tabs={profileTabs}
          progressUrl={url} questItems={questItems} itemHref={itemHref} onOpenItem={openItem} />
        : <PlayerList key={route.server} server={route.server} />)}
      <CatalogLanguageNotice active={page === 'items'} />
      {routeServer && (page === 'items' || item) && <ServerItems key={routeServer} server={routeServer} catalogUpdate={catalogUpdate}
        showCatalog={page === 'items'} page={catalogPage} query={catalogQuery} onPageChange={changeCatalogPage}
        item={item} itemHref={itemHref} onCloseItem={closeItem} onOpenItem={openItem}
        onRecipePositionChange={changeRecipePosition} onOpenIngredient={openIngredient} onCloseIngredient={closeIngredient} />}
      {page === 'home' && <PageLayout layout="home">
        <div className="home-main">
          <ServerOverview activeServer={activeServer} compact />
          <div className="home-feature-row">
            <YuzuClubPanel activeServer={activeServer} />
            <HomeHighlight />
          </div>
          <DonationPanel />
        </div>
        <ServerOverview activeServer={activeServer} />
      </PageLayout>}
    </ItemPonderLinks>
  </WinterScene>;
}
