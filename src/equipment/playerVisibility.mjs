export const playerParts = ['head', 'hat', 'body', 'jacket', 'rightArm', 'rightSleeve',
  'leftArm', 'leftSleeve', 'rightLeg', 'rightPants', 'leftLeg', 'leftPants'];
const slots = ['head', 'chest', 'legs', 'feet'];
const states = new Set(['visible', 'hidden', 'partial', 'unknown']);

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function equipmentKey(equipment) {
  return slots.map(slot => equipment[slot] ?? '').join('|');
}

export function readPlayerVisibility(value, validId) {
  if (!record(value) || value.version !== 1 || !Array.isArray(value.loadouts) || value.loadouts.length > 4096) return;
  const keys = new Set();
  for (const row of value.loadouts) {
    if (!record(row) || !record(row.equipment)) return;
    const equipment = Object.entries(row.equipment);
    if (!equipment.length || !equipment.every(([slot, item]) => slots.includes(slot) && validId(item))) return;
    if (![row.classic, row.slim].every(model => record(model) &&
      Object.entries(model).every(([part, state]) => playerParts.includes(part) && states.has(state)))) return;
    const key = equipmentKey(row.equipment);
    if (keys.has(key)) return;
    keys.add(key);
  }
  return value;
}

export function playerVisibilityMasks(visibility, equipment) {
  const key = equipmentKey(equipment);
  const match = visibility?.loadouts.find(row => equipmentKey(row.equipment) === key);
  if (!match) return [0, 0];
  return [match.classic, match.slim].map(model =>
    playerParts.reduce((mask, part, index) => model[part] === 'hidden' ? mask | (1 << index) : mask, 0));
}
