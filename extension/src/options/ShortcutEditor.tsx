import { useState } from "react";
import { captureNextChord, chordToString } from "@/lib/shortcuts";
import type { KeyChord, ShortcutMap } from "@/lib/storage";

export default function ShortcutEditor({
  map,
  defaults,
  labels,
  onChange,
}: {
  map: ShortcutMap;
  defaults: ShortcutMap;
  labels: Record<string, string>;
  onChange: (next: ShortcutMap) => void;
}) {
  const [capturing, setCapturing] = useState<string | null>(null);

  const beginCapture = async (action: string) => {
    setCapturing(action);
    const chord = await captureNextChord(window);
    setCapturing(null);
    if (chord == null) return;
    const next = { ...map, [action]: chord };
    onChange(next);
  };

  const reset = (action: string) => {
    if (!defaults[action]) return;
    onChange({ ...map, [action]: defaults[action] });
  };

  const conflict = (action: string, chord?: KeyChord) =>
    !!chord && Object.entries(map).some(([k, v]) => k !== action && sameChord(v, chord));

  const actions = Object.keys(defaults);
  return (
    <ul className="mt-2 space-y-1">
      {actions.map((action) => {
        const chord = map[action] ?? defaults[action];
        const isCapturing = capturing === action;
        const c = conflict(action, chord);
        return (
          <li
            key={action}
            className="flex items-center justify-between border rounded px-2 py-1.5 text-sm"
          >
            <span className="text-slate-700">{labels[action] ?? action}</span>
            <span className="flex items-center gap-2">
              {c && <span className="text-xs text-amber-600">conflict</span>}
              <kbd className="text-xs bg-slate-100 px-1.5 py-0.5 rounded font-mono min-w-[64px] text-center">
                {isCapturing ? "press a key…" : chordToString(chord)}
              </kbd>
              <button
                className="text-xs px-2 py-0.5 border rounded hover:bg-slate-50"
                onClick={() => beginCapture(action)}
              >
                Edit
              </button>
              <button
                className="text-xs px-2 py-0.5 border rounded hover:bg-slate-50"
                onClick={() => reset(action)}
              >
                Reset
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function sameChord(a: KeyChord, b: KeyChord): boolean {
  return (
    a.key.toLowerCase() === b.key.toLowerCase() &&
    !!a.ctrl === !!b.ctrl &&
    !!a.meta === !!b.meta &&
    !!a.shift === !!b.shift &&
    !!a.alt === !!b.alt
  );
}
