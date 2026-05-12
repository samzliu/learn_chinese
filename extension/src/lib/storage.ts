import type { ChatMessage } from "./messages";

export type ProviderId = "openai" | "anthropic" | "openrouter";

export type ReviewItem = {
  id: string;
  text: string;
  pinyin: string;
  definition: string;
  partOfSpeech: string;
  example?: string;
  examplePinyin?: string;
  exampleTranslation?: string;
  hskLevel?: number;
  notes?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  capturedAt: number;
  chat: ChatMessage[];
};

export type KeyChord = {
  key: string;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
};

export type ShortcutMap = Record<string, KeyChord>;

export const DEFAULT_OVERLAY_SHORTCUTS: ShortcutMap = {
  toggle: { key: " " },
  stop: { key: "Escape" },
  prevSentence: { key: "ArrowLeft" },
  nextSentence: { key: "ArrowRight" },
  speedUp: { key: "ArrowUp" },
  speedDown: { key: "ArrowDown" },
  preset1: { key: "1" },
  preset2: { key: "2" },
  preset3: { key: "3" },
  preset4: { key: "4" },
  help: { key: "?", shift: true },
};

export const DEFAULT_SIDEBAR_SHORTCUTS: ShortcutMap = {
  focusInput: { key: "k", meta: true },
  focusInputCtrl: { key: "k", ctrl: true },
  send: { key: "Enter", meta: true },
  sendCtrl: { key: "Enter", ctrl: true },
};

export type Settings = {
  backendUrl: string;
  /** If set, skip Auth0 and send this as a bearer token. Must match
   * `BACKEND_SECRET` env var on the backend. */
  backendSecret: string;
  provider: ProviderId;
  model: string;
  voiceId: string | null;
  defaultSpeed: number;
  highlightCharColor: string;
  highlightSentenceColor: string;
  autoPauseOnBlur: boolean;
  shortcutsOverlay: ShortcutMap;
  shortcutsSidebar: ShortcutMap;
};

export const DEFAULT_SETTINGS: Settings = {
  backendUrl: "http://localhost:3000",
  backendSecret: "",
  provider: "anthropic",
  model: "claude-sonnet-4-6",
  voiceId: null,
  defaultSpeed: 1.0,
  highlightCharColor: "#fde68a",
  highlightSentenceColor: "#fef9c3",
  autoPauseOnBlur: true,
  shortcutsOverlay: DEFAULT_OVERLAY_SHORTCUTS,
  shortcutsSidebar: DEFAULT_SIDEBAR_SHORTCUTS,
};

export type AuthTokens = {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  expiresAt: number; // epoch ms
  email?: string;
};

const KEYS = {
  settings: "settings",
  tokens: "auth.tokens",
  reviewItems: "reviewItems",
  pendingSelection: "pendingSelection",
} as const;

export async function getSettings(): Promise<Settings> {
  const got = await chrome.storage.local.get(KEYS.settings);
  return { ...DEFAULT_SETTINGS, ...(got[KEYS.settings] as Partial<Settings> | undefined) };
}

export async function saveSettings(s: Partial<Settings>) {
  const cur = await getSettings();
  await chrome.storage.local.set({ [KEYS.settings]: { ...cur, ...s } });
}

export function watchSettings(cb: (s: Settings) => void): () => void {
  const handler = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
    if (area === "local" && changes[KEYS.settings]) {
      cb({ ...DEFAULT_SETTINGS, ...(changes[KEYS.settings].newValue as Partial<Settings>) });
    }
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

export async function getTokens(): Promise<AuthTokens | null> {
  const got = await chrome.storage.local.get(KEYS.tokens);
  return (got[KEYS.tokens] as AuthTokens | undefined) ?? null;
}
export async function setTokens(t: AuthTokens | null) {
  if (t == null) await chrome.storage.local.remove(KEYS.tokens);
  else await chrome.storage.local.set({ [KEYS.tokens]: t });
}

export async function getReviewItems(): Promise<ReviewItem[]> {
  const got = await chrome.storage.local.get(KEYS.reviewItems);
  return (got[KEYS.reviewItems] as ReviewItem[] | undefined) ?? [];
}
export async function saveReviewItems(items: ReviewItem[]) {
  await chrome.storage.local.set({ [KEYS.reviewItems]: items });
}
export async function upsertReviewItem(item: ReviewItem) {
  const items = await getReviewItems();
  const idx = items.findIndex((x) => x.id === item.id);
  if (idx === -1) items.unshift(item);
  else items[idx] = item;
  await saveReviewItems(items);
}
export async function deleteReviewItem(id: string) {
  const items = await getReviewItems();
  await saveReviewItems(items.filter((x) => x.id !== id));
}

export async function setPendingSelection(payload: {
  text: string;
  sourceUrl?: string;
  sourceTitle?: string;
} | null) {
  if (payload == null) await chrome.storage.local.remove(KEYS.pendingSelection);
  else await chrome.storage.local.set({ [KEYS.pendingSelection]: payload });
}
export async function consumePendingSelection() {
  const got = await chrome.storage.local.get(KEYS.pendingSelection);
  const v = got[KEYS.pendingSelection] as
    | { text: string; sourceUrl?: string; sourceTitle?: string }
    | undefined;
  if (v) await chrome.storage.local.remove(KEYS.pendingSelection);
  return v ?? null;
}
