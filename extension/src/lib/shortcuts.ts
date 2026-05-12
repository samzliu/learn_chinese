import { useEffect } from "react";
import type { KeyChord, ShortcutMap } from "./storage";

export function chordMatches(e: KeyboardEvent, chord: KeyChord): boolean {
  if (chord.key.length === 1) {
    if (e.key.toLowerCase() !== chord.key.toLowerCase()) return false;
  } else if (e.key !== chord.key) {
    return false;
  }
  if (!!chord.ctrl !== e.ctrlKey) return false;
  if (!!chord.meta !== e.metaKey) return false;
  if (!!chord.shift !== e.shiftKey) return false;
  if (!!chord.alt !== e.altKey) return false;
  return true;
}

export function chordToString(chord: KeyChord): string {
  const parts: string[] = [];
  if (chord.meta) parts.push("⌘");
  if (chord.ctrl) parts.push("Ctrl");
  if (chord.alt) parts.push("Alt");
  if (chord.shift) parts.push("Shift");
  parts.push(chord.key === " " ? "Space" : chord.key);
  return parts.join("+");
}

/** Capture the next pressed chord. Returns null if user pressed Escape alone. */
export function captureNextChord(target: HTMLElement | Window = window): Promise<KeyChord | null> {
  return new Promise((resolve) => {
    const handler = (ev: Event) => {
      const e = ev as KeyboardEvent;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
        cleanup();
        resolve(null);
        return;
      }
      // Ignore pure modifier presses
      if (["Control", "Meta", "Shift", "Alt"].includes(e.key)) return;
      const chord: KeyChord = {
        key: e.key,
        ctrl: e.ctrlKey || undefined,
        meta: e.metaKey || undefined,
        shift: e.shiftKey || undefined,
        alt: e.altKey || undefined,
      };
      cleanup();
      resolve(chord);
    };
    const cleanup = () => target.removeEventListener("keydown", handler as EventListener, true);
    target.addEventListener("keydown", handler as EventListener, true);
  });
}

export function useShortcuts(map: ShortcutMap, handlers: Record<string, () => void>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const editing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      for (const action of Object.keys(handlers)) {
        const chord = map[action];
        if (!chord) continue;
        // Allow Cmd/Ctrl shortcuts even in inputs (so Cmd+Enter can submit);
        // bare-key shortcuts (e.g. Space) are suppressed in inputs.
        const hasModifier = !!(chord.ctrl || chord.meta || chord.alt);
        if (editing && !hasModifier) continue;
        if (chordMatches(e, chord)) {
          e.preventDefault();
          e.stopPropagation();
          handlers[action]();
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [map, handlers]);
}
