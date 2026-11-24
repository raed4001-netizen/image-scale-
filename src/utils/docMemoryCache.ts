import type { LoadedDocument } from './pdfEngine';

const MAX_CACHED_DOCS = 3;
const docCache = new Map<string, LoadedDocument>();

/**
 * Stores a parsed LoadedDocument in memory so importing a file or reopening a recent
 * project enters the workspace immediately without double-parsing DWG/DXF or PDFs.
 */
export function setCachedLoadedDocument(projectId: string, doc: LoadedDocument): void {
  if (docCache.has(projectId)) {
    docCache.delete(projectId);
  } else if (docCache.size >= MAX_CACHED_DOCS) {
    const oldestKey = docCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = docCache.get(oldestKey);
      docCache.delete(oldestKey);
      try {
        oldest?.cleanup();
      } catch {
        // ignore cleanup errors on eviction
      }
    }
  }
  docCache.set(projectId, doc);
}

export function getCachedLoadedDocument(projectId: string): LoadedDocument | undefined {
  const existing = docCache.get(projectId);
  if (!existing) return undefined;
  // Refresh LRU recency
  docCache.delete(projectId);
  docCache.set(projectId, existing);
  return existing;
}

export function isDocumentCached(doc: LoadedDocument): boolean {
  for (const cached of docCache.values()) {
    if (cached === doc) return true;
  }
  return false;
}

export function evictCachedLoadedDocument(projectId: string): void {
  const existing = docCache.get(projectId);
  if (!existing) return;
  docCache.delete(projectId);
  try {
    existing.cleanup();
  } catch {
    // ignore cleanup errors
  }
}

export function clearCachedLoadedDocuments(): void {
  for (const doc of docCache.values()) {
    try {
      doc.cleanup();
    } catch {
      // ignore
    }
  }
  docCache.clear();
}
