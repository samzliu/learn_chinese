import { pinyin } from "pinyin-pro";

/** Tone-marked pinyin with spaces between syllables. Fast offline guess —
 * the AI lookup later replaces this with the authoritative version. */
export function quickPinyin(text: string): string {
  return pinyin(text, { toneType: "symbol", type: "string" });
}
