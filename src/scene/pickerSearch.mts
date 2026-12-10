const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function matchesPickerSearch(query: string, ...labels: (string | undefined)[]) {
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  const searchable = normalize(labels.filter(Boolean).join(' '));
  return terms.every(term => searchable.includes(term));
}
