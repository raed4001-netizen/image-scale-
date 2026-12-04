import type { CustomOrderAccessoryItem } from './hvacProcurementOrder';

const STORAGE_PREFIX = 'scalemeter:project-takeoff:v1:';

function isValidItem(raw: unknown): raw is CustomOrderAccessoryItem {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.name === 'string' &&
    typeof obj.unit === 'string' &&
    typeof obj.qty === 'number' &&
    Number.isFinite(obj.qty)
  );
}

export function loadProjectTakeoffItems(projectId: string): CustomOrderAccessoryItem[] {
  if (!projectId || typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${projectId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidItem);
  } catch {
    return [];
  }
}

export function saveProjectTakeoffItems(
  projectId: string,
  items: CustomOrderAccessoryItem[]
): void {
  if (!projectId || typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(`${STORAGE_PREFIX}${projectId}`);
    } else {
      window.localStorage.setItem(`${STORAGE_PREFIX}${projectId}`, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeTakeoffItemsBySpec(
  existing: CustomOrderAccessoryItem[],
  incoming: CustomOrderAccessoryItem[]
): CustomOrderAccessoryItem[] {
  const next = existing.map((item) => ({ ...item }));
  for (const inc of incoming) {
    const matchIdx = next.findIndex(
      (ex) =>
        ex.source === 'CALCULATOR' &&
        inc.source === 'CALCULATOR' &&
        ex.fittingType === inc.fittingType &&
        (ex.specText ?? '') === (inc.specText ?? '') &&
        (ex.gaugeLabel ?? '') === (inc.gaugeLabel ?? '')
    );
    if (matchIdx >= 0) {
      const prev = next[matchIdx];
      next[matchIdx] = {
        ...prev,
        qty: prev.qty + inc.qty,
        areaSqM: (prev.areaSqM ?? 0) + (inc.areaSqM ?? 0),
        netWeightKg: (prev.netWeightKg ?? 0) + (inc.netWeightKg ?? 0),
        jointingKg: (prev.jointingKg ?? 0) + (inc.jointingKg ?? 0),
        totalWeightKg: (prev.totalWeightKg ?? 0) + (inc.totalWeightKg ?? 0),
        sheetCount: (prev.sheetCount ?? 0) + (inc.sheetCount ?? 0),
      };
    } else {
      next.push({ ...inc });
    }
  }
  return next;
}
