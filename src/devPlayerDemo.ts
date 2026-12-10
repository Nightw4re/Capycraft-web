declare const __CAPYCRAFT_DEV_MOCK_PLAYERS__: boolean;

export const mockPlayers = import.meta.env.DEV
  && typeof __CAPYCRAFT_DEV_MOCK_PLAYERS__ !== 'undefined'
  && __CAPYCRAFT_DEV_MOCK_PLAYERS__;
