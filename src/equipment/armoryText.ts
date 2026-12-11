import type { SiteMessages, StandardLanguage } from '../preferences';

const titles: Record<StandardLanguage, string> = {
  en: 'Armory', cs: 'Zbrojnice', de: 'Rüstkammer', es: 'Armería', fr: 'Armurerie',
  ja: '防具工房', lv: 'Bruņotava', uk: 'Зброярня',
};

export function armoryTitle(language: StandardLanguage) {
  return titles[language];
}

const scaleColors: Record<StandardLanguage, { bronze: string; deepblue: string; teal: string }> = {
  en: { bronze: 'Bronze', deepblue: 'Deep blue', teal: 'Teal' },
  cs: { bronze: 'Bronzová', deepblue: 'Tmavě modrá', teal: 'Tyrkysová' },
  de: { bronze: 'Bronze', deepblue: 'Dunkelblau', teal: 'Blaugrün' },
  es: { bronze: 'Bronce', deepblue: 'Azul oscuro', teal: 'Verde azulado' },
  fr: { bronze: 'Bronze', deepblue: 'Bleu foncé', teal: 'Bleu canard' },
  ja: { bronze: '青銅色', deepblue: '濃い青', teal: '青緑' },
  lv: { bronze: 'Bronzas krāsa', deepblue: 'Tumši zila', teal: 'Zilganzaļa' },
  uk: { bronze: 'Бронзова', deepblue: 'Темно-синя', teal: 'Синьо-зелена' },
};

type ArmorChoice = { id: string; name: string };

export function armorChoiceLabel(piece: ArmorChoice, choices: readonly ArmorChoice[], language: StandardLanguage,
  colors: SiteMessages['colors']) {
  const color = /^iceandfire:tide_(blue|bronze|deepblue|green|purple|red|teal)_(?:helmet|chestplate|leggings|boots)$/.exec(piece.id)?.[1];
  if (!color || !choices.some(choice => choice.id !== piece.id && choice.name === piece.name)) return piece.name;
  const label = color === 'bronze' || color === 'deepblue' || color === 'teal' ? scaleColors[language][color]
    : colors[color as 'blue' | 'green' | 'purple' | 'red'];
  return `${piece.name} (${label})`;
}
