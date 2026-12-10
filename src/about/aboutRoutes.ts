export const aboutPath = '/about';
export const aboutSections = ['overview', 'terms', 'privacy', 'copyright', 'licenses', 'wyrd-games', 'contact'] as const;
export type AboutSection = typeof aboutSections[number];

export function aboutSectionPath(section: AboutSection) {
  return section === 'overview' ? aboutPath : `${aboutPath}/${section}`;
}

export function readAboutSection(path: string) {
  const normalized = path.replace(/\/$/, '');
  return aboutSections.find(section => aboutSectionPath(section) === normalized);
}
