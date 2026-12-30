import type { ComposerFileAttachment, ComposerImageAttachment } from "~/composerDraftStore";

export interface MessengerComposerFileRef {
  readonly path: string;
  readonly name: string;
}

export interface MessengerComposerDraft {
  readonly text: string;
  readonly images: ReadonlyArray<ComposerImageAttachment>;
  readonly files: ReadonlyArray<ComposerFileAttachment>;
  readonly fileRefs: ReadonlyArray<MessengerComposerFileRef>;
}

interface PersistedDraftEntry {
  readonly text: string;
  readonly fileRefs: ReadonlyArray<MessengerComposerFileRef>;
}

const STORAGE_KEY = "t3code:messenger:composer-drafts:v1";

const EMPTY_DRAFT: MessengerComposerDraft = {
  text: "",
  images: [],
  files: [],
  fileRefs: [],
};

const memoryDrafts = new Map<string, MessengerComposerDraft>();
let storageLoaded = false;

function isEmptyDraft(draft: MessengerComposerDraft): boolean {
  return (
    draft.text === "" &&
    draft.images.length === 0 &&
    draft.files.length === 0 &&
    draft.fileRefs.length === 0
  );
}

function normalizeFileRefs(raw: unknown): ReadonlyArray<MessengerComposerFileRef> {
  if (!Array.isArray(raw)) return [];
  const refs: MessengerComposerFileRef[] = [];
  for (const item of raw) {
    if (
      item !== null &&
      typeof item === "object" &&
      typeof (item as { path?: unknown }).path === "string" &&
      typeof (item as { name?: unknown }).name === "string"
    ) {
      refs.push({
        path: (item as { path: string }).path,
        name: (item as { name: string }).name,
      });
    }
  }
  return refs;
}

function ensureLoaded(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return;
    for (const [key, value] of Object.entries(parsed)) {
      if (value === null || typeof value !== "object") continue;
      const entry = value as { text?: unknown; fileRefs?: unknown };
      const text = typeof entry.text === "string" ? entry.text : "";
      const fileRefs = normalizeFileRefs(entry.fileRefs);
      if (text !== "" || fileRefs.length > 0) {
        memoryDrafts.set(key, {
          text,
          images: [],
          files: [],
          fileRefs,
        });
      }
    }
  } catch {
    // Storage may be unavailable or corrupted.
  }
}

function persistDrafts(): void {
  if (typeof window === "undefined") return;
  try {
    const serialized: Record<string, PersistedDraftEntry> = {};
    for (const [key, draft] of memoryDrafts.entries()) {
      if (draft.text !== "" || draft.fileRefs.length > 0) {
        serialized[key] = {
          text: draft.text,
          fileRefs: draft.fileRefs,
        };
      }
    }
    if (Object.keys(serialized).length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(serialized));
    }
  } catch {
    // Storage may be unavailable or full.
  }
}

export function composerDraftKey(roomId: string, thread?: number): string {
  return `bot:${roomId}:${thread ?? "main"}`;
}

export function getMessengerComposerDraft(key: string): MessengerComposerDraft {
  ensureLoaded();
  return memoryDrafts.get(key) ?? EMPTY_DRAFT;
}

export function saveMessengerComposerDraft(key: string, draft: MessengerComposerDraft): void {
  ensureLoaded();
  const hadPersisted = (() => {
    const prev = memoryDrafts.get(key);
    return prev !== undefined && (prev.text !== "" || prev.fileRefs.length > 0);
  })();
  const hasPersisted = draft.text !== "" || draft.fileRefs.length > 0;
  if (isEmptyDraft(draft)) {
    memoryDrafts.delete(key);
  } else {
    memoryDrafts.set(key, draft);
  }
  if (hadPersisted || hasPersisted) {
    persistDrafts();
  }
}

export function patchMessengerComposerDraft(
  key: string,
  patch: Partial<MessengerComposerDraft>,
): MessengerComposerDraft {
  const current = getMessengerComposerDraft(key);
  const next: MessengerComposerDraft = {
    text: patch.text ?? current.text,
    images: patch.images ?? current.images,
    files: patch.files ?? current.files,
    fileRefs: patch.fileRefs ?? current.fileRefs,
  };
  saveMessengerComposerDraft(key, next);
  return next;
}

export function clearMessengerComposerDraft(key: string): void {
  saveMessengerComposerDraft(key, EMPTY_DRAFT);
}

/** Resets all in-memory and persisted drafts (used by tests). */
export function resetMessengerComposerDrafts(): void {
  memoryDrafts.clear();
  storageLoaded = true;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}
