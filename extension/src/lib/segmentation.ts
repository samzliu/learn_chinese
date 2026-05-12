// Helpers around Intl.Segmenter for Chinese text.
// We mainly need:
// 1) split a string into sentences for highlighting/skipping
// 2) build a char-index → sentence-index map so we can know which sentence
//    contains the currently-spoken character.

export type Sentence = {
  index: number;
  text: string;
  /** Inclusive char start in the original string. */
  start: number;
  /** Exclusive char end in the original string. */
  end: number;
};

const SENTENCE_TERMINATORS = /[。！？!?；;\n]/;

export function splitSentences(text: string): Sentence[] {
  // Intl.Segmenter('zh', {granularity:'sentence'}) works but doesn't always
  // honor zh punctuation; we post-process by collapsing consecutive segments
  // that don't end on a terminator into one sentence.
  const segmenter = new Intl.Segmenter("zh", { granularity: "sentence" });
  const out: Sentence[] = [];
  let buf = "";
  let bufStart = 0;
  let cursor = 0;
  for (const seg of segmenter.segment(text)) {
    if (buf === "") bufStart = cursor;
    buf += seg.segment;
    cursor += seg.segment.length;
    const last = buf.trimEnd().slice(-1);
    if (SENTENCE_TERMINATORS.test(last)) {
      out.push({ index: out.length, text: buf, start: bufStart, end: bufStart + buf.length });
      buf = "";
    }
  }
  if (buf.length > 0) {
    out.push({ index: out.length, text: buf, start: bufStart, end: bufStart + buf.length });
  }
  // Strip empty leading whitespace-only sentences.
  return out.filter((s) => s.text.trim().length > 0);
}

export function buildCharToSentenceMap(sentences: Sentence[], totalLen: number): Int32Array {
  const map = new Int32Array(totalLen);
  for (const s of sentences) {
    for (let i = s.start; i < s.end; i++) map[i] = s.index;
  }
  return map;
}

export type TextChunk = {
  index: number;
  /** Chunk text (concatenation of sentences). */
  text: string;
  /** Global offset of this chunk's start in the source text. */
  start: number;
  /** Sentences contained in this chunk (global offsets). */
  sentences: Sentence[];
};

/** Group sentences into chunks of at most `maxChars` characters, never splitting a sentence. */
export function chunkText(source: string, maxChars = 1500): TextChunk[] {
  const sentences = splitSentences(source);
  const chunks: TextChunk[] = [];
  let curText = "";
  let curStart = 0;
  let curSentences: Sentence[] = [];
  for (const s of sentences) {
    if (curText.length === 0) curStart = s.start;
    if (curText.length + s.text.length > maxChars && curText.length > 0) {
      chunks.push({
        index: chunks.length,
        text: curText,
        start: curStart,
        sentences: curSentences,
      });
      curText = s.text;
      curStart = s.start;
      curSentences = [s];
    } else {
      curText += s.text;
      curSentences.push(s);
    }
  }
  if (curText.length > 0) {
    chunks.push({
      index: chunks.length,
      text: curText,
      start: curStart,
      sentences: curSentences,
    });
  }
  return chunks;
}
