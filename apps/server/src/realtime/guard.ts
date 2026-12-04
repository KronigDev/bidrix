const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** True, wenn ein (aus JSON stammender) Wert irgendwo einen Prototyp-Schlüssel als eigenen Schlüssel trägt. */
export function hasPollutionKeys(value: unknown, depth = 0): boolean {
  if (depth > 20 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((v) => hasPollutionKeys(v, depth + 1));
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasPollutionKeys((value as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}
