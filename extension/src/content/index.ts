// Content script. Selection-first reading with in-page CSS Highlights and a
// minimal floating control bar. Vocab-word play goes through a separate
// sidepanel-direct path (not this script), so we don't have a hidden-wrapper
// detour anymore.

// ----- Survive extension reloads -----
function isExtensionContextInvalidated(err: unknown): boolean {
  return /Extension context invalidated|Receiving end does not exist/i.test(String(err));
}
function isAlive(): boolean {
  try {
    return !!chrome.runtime?.id;
  } catch {
    return false;
  }
}
window.addEventListener("error", (e) => {
  if (isExtensionContextInvalidated(e.error ?? e.message)) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
});
window.addEventListener("unhandledrejection", (e) => {
  if (isExtensionContextInvalidated(e.reason)) {
    e.preventDefault();
  }
});

import { Readability, isProbablyReaderable } from "@mozilla/readability";
import {
  clearHighlights,
  extractFlatText,
  extractFlatTextFromRange,
  scrollOffsetIntoView,
  setActiveChar,
  setActiveSentence,
  setHighlightColors,
  type FlatText,
} from "./highlighter";
import { chunkText, type TextChunk } from "@/lib/segmentation";
import { mountOverlay, type OverlayApi } from "./overlay";
import { quickPinyin } from "@/lib/pinyin";
import { translateSentences } from "@/lib/api";
import type { Msg, TtsAlignment } from "@/lib/messages";
import { DEFAULT_SETTINGS, getSettings, watchSettings, type Settings } from "@/lib/storage";

// ----- Module state -----
let overlay: OverlayApi | null = null;
let flat: FlatText | null = null;
/** All chunks queued for this read session, in order. */
let chunks: TextChunk[] = [];
let chunkIdx = 0;
let chunkAlignment: TtsAlignment | null = null;
/** alignment-char index -> chunk text index (precomputed when alignment arrives). */
let alignmentToChunkTextIdx: number[] = [];
/** Last received audio playback time, in seconds within the current chunk. */
let currentTime = 0;
/** Used to abort an in-flight read when the user starts a new one or stops. */
let abortToken = 0;
let settings: Settings = DEFAULT_SETTINGS;
/** Per-sentence translation cache keyed by Chinese sentence text. */
const translationCache = new Map<string, string>();

// ----- Settings -----
(async () => {
  settings = await getSettings();
  setHighlightColors(settings.highlightCharColor, settings.highlightSentenceColor);
})();
watchSettings((s) => {
  settings = s;
  setHighlightColors(s.highlightCharColor, s.highlightSentenceColor);
});

// ----- Safe runtime helpers -----
function safeSend(msg: Msg): void {
  if (!isAlive()) return;
  try {
    void chrome.runtime.sendMessage(msg).catch(() => undefined);
  } catch {
    // context invalidated mid-call — ignore
  }
}

function ensureOverlay(): OverlayApi {
  if (!overlay) overlay = mountOverlay({ onUserCommand: handleOverlayCommand });
  return overlay;
}

// ----- Overlay command handling -----
function handleOverlayCommand(cmd: "toggle" | "stop" | "prev" | "next" | "setRate", arg?: number) {
  if (cmd === "stop") {
    abortToken++;
    safeSend({ kind: "tts.stop" });
    clearHighlights();
    overlay?.setSubtitle(null);
    overlay?.hide();
    return;
  }
  if (cmd === "toggle") {
    safeSend({ kind: "tts.toggle" });
    return;
  }
  if (cmd === "setRate" && typeof arg === "number") {
    safeSend({ kind: "tts.setRate", rate: arg });
    return;
  }
  if ((cmd === "prev" || cmd === "next") && chunkAlignment && chunks[chunkIdx]) {
    skipSentence(cmd === "next" ? 1 : -1);
  }
}

function skipSentence(delta: 1 | -1) {
  const chunk = chunks[chunkIdx];
  if (!chunkAlignment || !chunk) return;
  const activeSent = currentSentenceIndexInChunk();
  const target = Math.max(0, Math.min(chunk.sentences.length - 1, activeSent + delta));
  const sent = chunk.sentences[target];
  if (!sent) return;
  const sentChunkOffset = sent.start - chunk.start;
  let ai = 0;
  while (ai < alignmentToChunkTextIdx.length && alignmentToChunkTextIdx[ai] < sentChunkOffset) ai++;
  if (ai >= alignmentToChunkTextIdx.length) return;
  const t = chunkAlignment.characterStartTimesSeconds[ai] ?? 0;
  safeSend({ kind: "offscreen.seek", time: t });
}

function currentSentenceIndexInChunk(): number {
  const chunk = chunks[chunkIdx];
  if (!chunk || !chunkAlignment) return -1;
  const aiActive = activeAlignmentIndex();
  if (aiActive < 0) return 0;
  const ti = alignmentToChunkTextIdx[aiActive] ?? 0;
  const globalOffset = chunk.start + ti;
  for (let i = 0; i < chunk.sentences.length; i++) {
    const s = chunk.sentences[i];
    if (globalOffset >= s.start && globalOffset < s.end) return i;
  }
  return chunk.sentences.length - 1;
}

function activeAlignmentIndex(): number {
  if (!chunkAlignment) return -1;
  const starts = chunkAlignment.characterStartTimesSeconds;
  if (starts.length === 0) return -1;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= currentTime) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function buildAlignmentMap(alignment: TtsAlignment, chunkTextStr: string): number[] {
  const map: number[] = new Array(alignment.characters.length);
  let ti = 0;
  for (let i = 0; i < alignment.characters.length; i++) {
    const want = alignment.characters[i];
    while (ti < chunkTextStr.length && chunkTextStr[ti] !== want) ti++;
    map[i] = ti < chunkTextStr.length ? ti : chunkTextStr.length - 1;
    ti++;
  }
  return map;
}

function tick() {
  const chunk = chunks[chunkIdx];
  if (!chunk || !chunkAlignment) return;
  const ai = activeAlignmentIndex();
  if (ai < 0) return;
  const ti = alignmentToChunkTextIdx[ai] ?? 0;
  const globalOffset = chunk.start + ti;

  // In-page highlight (only when reading actual page DOM).
  let activeSent: { text: string; start: number; end: number } | null = null;
  for (let i = 0; i < chunk.sentences.length; i++) {
    const s = chunk.sentences[i];
    if (globalOffset >= s.start && globalOffset < s.end) {
      activeSent = s;
      break;
    }
  }
  if (flat) {
    setActiveChar(flat, globalOffset);
    if (activeSent) setActiveSentence(flat, activeSent.start, activeSent.end);
    scrollOffsetIntoView(flat, globalOffset);
  }

  // Subtitle — derived from the SAME activeSent so it can never disagree.
  if (activeSent) {
    overlay?.setSubtitle({
      chinese: activeSent.text,
      pinyin: quickPinyin(activeSent.text),
      translation: translationCache.get(activeSent.text) ?? "",
      activeCharIdx: globalOffset - activeSent.start,
    });
  }
  overlay?.setProgress({
    chunkIndex: chunkIdx,
    chunkCount: chunks.length,
  });
}

/** Translate every sentence in `chunk` we don't already have, then re-render
 * subtitle if the active sentence's translation just arrived. */
async function ensureTranslationsForChunk(chunk: TextChunk): Promise<void> {
  const need = chunk.sentences.map((s) => s.text).filter((t) => !translationCache.has(t));
  if (need.length === 0) return;
  try {
    const out = await translateSentences(need);
    need.forEach((t, i) => translationCache.set(t, out[i] ?? ""));
    // Force a re-render of the subtitle in case the active sentence just got translated.
    tick();
  } catch (e) {
    console.warn("[chinese-tutor] translate failed", e);
  }
}

// ----- Prefetch -----
/** Promises for chunks not yet played. Index N = result of synthesizing chunks[N]. */
const prefetch: Map<number, Promise<{ audio: string; alignment: TtsAlignment }>> = new Map();

async function synthChunk(idx: number): Promise<{ audio: string; alignment: TtsAlignment }> {
  const existing = prefetch.get(idx);
  if (existing) return existing;
  const chunk = chunks[idx];
  if (!chunk) throw new Error("no chunk");
  const p = new Promise<{ audio: string; alignment: TtsAlignment }>((resolve, reject) => {
    if (!isAlive()) return reject(new Error("extension reloaded"));
    chrome.runtime
      .sendMessage({ kind: "tts.synth", text: chunk.text } satisfies Msg)
      .then((res: { ok?: boolean; audio?: string; alignment?: TtsAlignment; error?: string } | undefined) => {
        if (res?.audio && res.alignment) resolve({ audio: res.audio, alignment: res.alignment });
        else reject(new Error(res?.error ?? "synth failed"));
      })
      .catch(reject);
  });
  prefetch.set(idx, p);
  return p;
}

// ----- Reading lifecycle -----
async function startReading(opts: {
  source: string;
  flatRoot: FlatText | null;
  /** Global offset of source[0] within flatRoot.text. */
  baseOffset?: number;
}) {
  const token = ++abortToken;
  prefetch.clear();
  const base = opts.baseOffset ?? 0;
  chunks = chunkText(opts.source, 1500).map((c) => ({
    ...c,
    start: c.start + base,
    sentences: c.sentences.map((s) => ({ ...s, start: s.start + base, end: s.end + base })),
  }));
  flat = opts.flatRoot;
  clearHighlights();
  if (chunks.length === 0) {
    ensureOverlay().show();
    overlay?.setError("No readable text found.");
    return;
  }
  chunkIdx = 0;
  chunkAlignment = null;
  alignmentToChunkTextIdx = [];
  currentTime = 0;
  ensureOverlay().show();
  overlay?.setError(null);
  overlay?.setProgress({ chunkIndex: 0, chunkCount: chunks.length });

  // Kick off chunk 0 (and start prefetching chunk 1 in parallel).
  playChunkAt(token, 0);
  if (chunks.length > 1) void synthChunk(1).catch(() => undefined);
}

async function playChunkAt(token: number, idx: number) {
  if (token !== abortToken) return;
  if (idx >= chunks.length) {
    overlay?.setEnded();
    clearHighlights();
    return;
  }
  chunkIdx = idx;
  chunkAlignment = null;
  alignmentToChunkTextIdx = [];
  currentTime = 0;
  const chunk = chunks[idx];
  overlay?.setProgress({ chunkIndex: idx, chunkCount: chunks.length });
  // Initial subtitle = first sentence of chunk, no active char yet.
  const first = chunk.sentences[0];
  if (first) {
    overlay?.setSubtitle({
      chinese: first.text,
      pinyin: quickPinyin(first.text),
      translation: translationCache.get(first.text) ?? "",
      activeCharIdx: -1,
    });
  }
  // Fire-and-forget per-sentence translations for this chunk (and the next, for prefetch parity).
  void ensureTranslationsForChunk(chunk);
  if (chunks[idx + 1]) void ensureTranslationsForChunk(chunks[idx + 1]);
  overlay?.setLoading(true);
  try {
    const { audio, alignment } = await synthChunk(idx);
    if (token !== abortToken) return;
    chunkAlignment = alignment;
    alignmentToChunkTextIdx = buildAlignmentMap(alignment, chunk.text);
    overlay?.setLoading(false);
    safeSend({ kind: "tts.playAudio", audio, rate: settings.defaultSpeed });
    // Prefetch next chunk while this one plays.
    if (idx + 1 < chunks.length) void synthChunk(idx + 1).catch(() => undefined);
  } catch (e) {
    if (token !== abortToken) return;
    overlay?.setLoading(false);
    if (!isExtensionContextInvalidated(e)) overlay?.setError(String(e));
  }
}

// ----- Inbound messages -----
chrome.runtime.onMessage.addListener((m: Msg, _sender, sendResponse) => {
  if (m.kind === "ping") {
    sendResponse({ ok: true });
    return true;
  }
  if (m.kind === "tts.timeupdate") {
    currentTime = m.currentTime;
    tick();
    return false;
  }
  if (m.kind === "tts.ended") {
    void playChunkAt(abortToken, chunkIdx + 1);
    return false;
  }
  if (m.kind === "tts.error") {
    overlay?.setError(m.message);
    overlay?.setLoading(false);
    return false;
  }
  if (m.kind === "tts.paused") {
    overlay?.setPaused(m.paused);
    return false;
  }
  if (m.kind === "tts.readPage") {
    const f = extractCurrentFlat();
    void startReading({ source: f.text, flatRoot: f });
    return false;
  }
  if (m.kind === "tts.readSelection") {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.toString().trim().length === 0) {
      ensureOverlay().show();
      overlay?.setError("Highlight some Chinese text first.");
      return false;
    }
    const range = sel.getRangeAt(0);
    const f = extractFlatTextFromRange(range);
    void startReading({ source: f.text, flatRoot: f });
    return false;
  }
  if (m.kind === "tts.readText") {
    // Sidepanel uses direct playback now, so this path is rarely hit. Kept
    // for backwards compat (e.g. older sidepanel still calling this); no
    // page highlighting since the text isn't actually on the page.
    void startReading({ source: m.text, flatRoot: null });
    return false;
  }
  return false;
});

function extractCurrentFlat(): FlatText {
  try {
    if (isProbablyReaderable(document)) {
      const clone = document.cloneNode(true) as Document;
      const article = new Readability(clone).parse();
      if (article?.content) {
        const narrow = findLiveArticleRoot();
        if (narrow) {
          const nf = extractFlatText(narrow);
          if (nf.text.trim().length > 0) return nf;
        }
      }
    }
  } catch (e) {
    console.warn("[chinese-tutor] readability failed", e);
  }
  const narrow = findLiveArticleRoot();
  if (narrow && narrow !== document.body) {
    const nf = extractFlatText(narrow);
    if (nf.text.trim().length > 0) return nf;
  }
  return extractFlatText(document.body);
}

function findLiveArticleRoot(): Element | null {
  return (
    document.querySelector("article") ??
    document.querySelector("main") ??
    document.querySelector("[role='main']") ??
    document.querySelector("#content, #main, .content, .main, .post, .article") ??
    null
  );
}

// Auto-pause on tab blur
let pausedByBlur = false;
window.addEventListener("blur", () => {
  if (!settings.autoPauseOnBlur) return;
  if (overlay?.isPlaying()) {
    pausedByBlur = true;
    safeSend({ kind: "tts.toggle" });
  }
});
window.addEventListener("focus", () => {
  if (pausedByBlur && overlay?.isPaused()) {
    pausedByBlur = false;
    safeSend({ kind: "tts.toggle" });
  }
});
