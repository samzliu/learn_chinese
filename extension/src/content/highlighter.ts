// Page-DOM highlighter using the CSS Custom Highlights API (Chrome 105+).
// We don't mutate the page DOM — instead we keep a `Range` and feed it to
// CSS.highlights, which paints highlight backgrounds without disturbing layout.

export type FlatSegment = {
  node: Text;
  /** Offset in flat text where this segment begins. */
  start: number;
  /** Offset in flat text where this segment ends. */
  end: number;
  /** Offset within the source text node where this segment begins (for clipping
   * by selection ranges). For full-node segments this is 0. */
  nodeStart: number;
};
export type FlatText = { text: string; segments: FlatSegment[]; root: Element };

// CSS Custom Highlights API is available in Chrome 105+; types are in modern lib.dom.d.ts.
const charHighlight: Highlight = typeof Highlight === "function" ? new Highlight() : (null as unknown as Highlight);
const sentHighlight: Highlight = typeof Highlight === "function" ? new Highlight() : (null as unknown as Highlight);
let styleEl: HTMLStyleElement | null = null;
let installed = false;

function install() {
  if (installed) return;
  installed = true;
  try {
    CSS.highlights?.set?.("tts-char", charHighlight);
    CSS.highlights?.set?.("tts-sent", sentHighlight);
  } catch (e) {
    console.warn("[chinese-tutor] CSS Highlights API not supported:", e);
  }
  styleEl = document.createElement("style");
  styleEl.id = "chinese-tutor-highlight-style";
  styleEl.textContent = `
    ::highlight(tts-sent) {
      background-color: var(--tts-sent-color, rgba(254, 249, 195, 0.55));
    }
    ::highlight(tts-char) {
      background-color: var(--tts-char-color, #fde68a);
      color: #0f172a;
    }
  `;
  document.head.appendChild(styleEl);
}

export function setHighlightColors(charColor: string, sentColor: string) {
  install();
  document.documentElement.style.setProperty("--tts-char-color", charColor);
  // Soften the sentence color with ~35% alpha.
  document.documentElement.style.setProperty(
    "--tts-sent-color",
    hexToRgba(sentColor, 0.35),
  );
}

function hexToRgba(hex: string, alpha: number): string {
  const m = hex.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 0xff}, ${(n >> 8) & 0xff}, ${n & 0xff}, ${alpha})`;
}

export function clearHighlights() {
  charHighlight?.clear?.();
  sentHighlight?.clear?.();
}

const SKIP_TAGS = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "IFRAME", "NOFRAMES",
  "TEXTAREA", "INPUT", "BUTTON", "SVG", "CANVAS", "VIDEO", "AUDIO",
]);

const OVERLAY_HOST_ID = "chinese-tutor-overlay-host";

/** Walk text nodes in reading order under `root`, producing a flat text
 * string plus a list of segments mapping back to the original text nodes. */
export function extractFlatText(root: Element = document.body): FlatText {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = (node as Text).parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (parent.closest(`#${OVERLAY_HOST_ID}`)) return NodeFilter.FILTER_REJECT;
      if (parent.closest("#chinese-tutor-highlight-style")) return NodeFilter.FILTER_REJECT;
      // Hidden ancestors — display:none and visibility:hidden only. Don't
      // check opacity:0 (too aggressive — page-load transitions trip it).
      let el: Element | null = parent;
      while (el) {
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") {
          return NodeFilter.FILTER_REJECT;
        }
        el = el.parentElement;
      }
      const v = (node as Text).nodeValue;
      if (!v || !v.trim()) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const segments: FlatSegment[] = [];
  let text = "";
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const v = node.nodeValue ?? "";
    // Insert a newline between text nodes from different block contexts so
    // sentences don't run together. Detect via parent display.
    if (text.length > 0) {
      const parent = node.parentElement;
      const isBlock = parent ? !["inline", "inline-block"].includes(window.getComputedStyle(parent).display) : true;
      const lastChar = text[text.length - 1];
      if (isBlock && lastChar !== "\n") text += "\n";
      else if (!isBlock && !/\s/.test(lastChar)) text += " ";
    }
    const start = text.length;
    text += v;
    segments.push({ node, start, end: start + v.length, nodeStart: 0 });
  }
  return { text, segments, root };
}

/** Build a FlatText restricted to the contents of `range`. Clips partial text
 * nodes at the range boundaries. Used for "play this selection". */
export function extractFlatTextFromRange(range: Range): FlatText {
  const commonAncestor = range.commonAncestorContainer;
  const rootEl: Element =
    commonAncestor.nodeType === Node.ELEMENT_NODE
      ? (commonAncestor as Element)
      : commonAncestor.parentElement ?? document.body;

  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = (node as Text).parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (parent.closest(`#${OVERLAY_HOST_ID}`)) return NodeFilter.FILTER_REJECT;
      // Intersection check
      const nr = document.createRange();
      nr.selectNodeContents(node);
      const before = range.compareBoundaryPoints(Range.START_TO_END, nr) < 0;
      const after = range.compareBoundaryPoints(Range.END_TO_START, nr) > 0;
      if (before || after) return NodeFilter.FILTER_REJECT;
      const v = (node as Text).nodeValue;
      if (!v) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const segments: FlatSegment[] = [];
  let text = "";
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const raw = node.nodeValue ?? "";
    let nodeStart = 0;
    let nodeEnd = raw.length;
    if (node === range.startContainer) nodeStart = range.startOffset;
    if (node === range.endContainer) nodeEnd = range.endOffset;
    if (nodeStart >= nodeEnd) continue;
    const v = raw.slice(nodeStart, nodeEnd);
    if (!v.trim() && segments.length === 0) continue;
    if (text.length > 0) {
      const parent = node.parentElement;
      const isBlock = parent ? !["inline", "inline-block"].includes(window.getComputedStyle(parent).display) : true;
      const lastChar = text[text.length - 1];
      if (isBlock && lastChar !== "\n") text += "\n";
      else if (!isBlock && !/\s/.test(lastChar)) text += " ";
    }
    const start = text.length;
    text += v;
    segments.push({ node, start, end: start + v.length, nodeStart });
  }
  return { text, segments, root: rootEl };
}

/** Build a Range covering [start, end) in the flat text. Honors per-segment
 * nodeStart so selection-clipped FlatTexts map back to the right DOM offsets. */
export function textRangeFromOffsets(flat: FlatText, start: number, end: number): Range | null {
  if (start >= end || start < 0 || end > flat.text.length) return null;
  const range = document.createRange();
  let startSet = false;
  for (const seg of flat.segments) {
    if (!startSet && start >= seg.start && start < seg.end) {
      range.setStart(seg.node, seg.nodeStart + (start - seg.start));
      startSet = true;
    }
    if (startSet && end > seg.start && end <= seg.end) {
      range.setEnd(seg.node, seg.nodeStart + (end - seg.start));
      return range;
    }
  }
  if (startSet) {
    const last = flat.segments[flat.segments.length - 1];
    try {
      range.setEnd(last.node, last.nodeStart + (last.end - last.start));
      return range;
    } catch {
      return null;
    }
  }
  return null;
}

export function setActiveChar(flat: FlatText, offset: number) {
  install();
  charHighlight?.clear?.();
  if (offset < 0 || offset >= flat.text.length) return;
  const r = textRangeFromOffsets(flat, offset, offset + 1);
  if (r) charHighlight.add(r);
}

export function setActiveSentence(flat: FlatText, start: number, end: number) {
  install();
  sentHighlight?.clear?.();
  if (start >= end) return;
  const r = textRangeFromOffsets(flat, start, end);
  if (r) sentHighlight.add(r);
}

const SCROLL_PADDING = 120;
export function scrollOffsetIntoView(flat: FlatText, offset: number) {
  const r = textRangeFromOffsets(flat, offset, offset + 1);
  if (!r) return;
  const rect = r.getBoundingClientRect();
  if (rect.height === 0 && rect.width === 0) return;
  if (rect.top < SCROLL_PADDING || rect.bottom > window.innerHeight - SCROLL_PADDING) {
    const parent = r.startContainer.parentElement;
    parent?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}

/** Find the text offset of the first character at or after the user's current
 * selection. Returns 0 if there's no selection or it isn't inside `flat.root`. */
export function offsetOfSelectionStart(flat: FlatText): number {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return 0;
  const range = sel.getRangeAt(0);
  const container = range.startContainer;
  if (!flat.root.contains(container)) return 0;
  for (const seg of flat.segments) {
    if (seg.node === container) {
      return seg.start + Math.min(range.startOffset, seg.end - seg.start);
    }
  }
  // If selection isn't in a captured text node, find the segment whose node
  // is the first descendant of (or following) container.
  for (const seg of flat.segments) {
    if (container.compareDocumentPosition?.(seg.node) & Node.DOCUMENT_POSITION_FOLLOWING) {
      return seg.start;
    }
  }
  return 0;
}
