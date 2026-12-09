export const privacyFields = ['lastSeen', 'equipment', 'inventory', 'quests', 'achievements'] as const;
export type PrivacyField = typeof privacyFields[number];

export function readPrivacyFields(value: unknown): PrivacyField[] | undefined {
  if (!Array.isArray(value) || value.length > privacyFields.length
    || value.some(field => !privacyFields.includes(field)) || new Set(value).size !== value.length) return;
  return privacyFields.filter(field => value.includes(field));
}
