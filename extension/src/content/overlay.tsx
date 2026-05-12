import { useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  DEFAULT_SETTINGS,
  watchSettings,
  type ShortcutMap,
  type Settings,
} from "@/lib/storage";
import { chordMatches } from "@/lib/shortcuts";

export type Subtitle = {
  /** Active sentence Chinese text. */
  chinese: string;
  /** Pinyin for the active sentence. */
  pinyin: string;
  /** English translation for the active sentence (empty while pending). */
  translation: string;
  /** Index of the active character within `chinese` (-1 if none). */
  activeCharIdx: number;
};

export type Progress = {
  chunkIndex: number;
  chunkCount: number;
};

export type OverlayCommand = "toggle" | "stop" | "prev" | "next" | "setRate";

export type OverlayApi = {
  show(): void;
  hide(): void;
  setSubtitle(s: Subtitle | null): void;
  setProgress(p: Progress): void;
  setLoading(b: boolean): void;
  setError(msg: string | null): void;
  setEnded(): void;
  setPaused(b: boolean): void;
  isPlaying(): boolean;
  isPaused(): boolean;
};

type ApiBus = {
  setVisible: (b: boolean) => void;
  setSubtitle: (s: Subtitle | null) => void;
  setProgress: (p: Progress) => void;
  setLoading: (b: boolean) => void;
  setError: (s: string | null) => void;
  setEnded: () => void;
  setPaused: (b: boolean) => void;
  getState: () => { paused: boolean; ended: boolean; visible: boolean };
};

const STYLE = `
:host { all: initial; }
.host {
  position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%);
  width: min(740px, calc(100vw - 32px));
  background: rgba(15, 23, 42, 0.96); color: white;
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
  border-radius: 14px;
  box-shadow: 0 12px 40px rgba(0,0,0,0.35);
  padding: 10px 14px; z-index: 2147483647;
  backdrop-filter: blur(10px);
  display: flex; flex-direction: column; gap: 6px;
  font-size: 13px;
}
.sub { padding: 2px 2px 6px; }
.cn { font-size: 20px; line-height: 1.4; min-height: 28px; }
.cn .ch { padding: 0 1px; border-radius: 3px; transition: background-color 80ms; }
.cn .placeholder { color: #64748b; font-size: 13px; }
.py { font-size: 13px; color: #cbd5e1; line-height: 1.45; min-height: 18px; }
.tr { font-size: 12px; color: #94a3b8; font-style: italic; line-height: 1.45; min-height: 16px; }
.tr.pending { opacity: 0.55; }
.controls { display: flex; align-items: center; gap: 6px; }
.btn {
  background: rgba(255,255,255,0.1); color: white; border: none;
  width: 30px; height: 30px; border-radius: 8px; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 13px;
}
.btn:hover { background: rgba(255,255,255,0.18); }
.btn.primary { width: 34px; height: 34px; background: #ef4444; }
.btn.primary:hover { background: #dc2626; }
.progress { font-size: 11px; color: #94a3b8; font-variant-numeric: tabular-nums; padding: 0 4px; }
.spacer { flex: 1; }
.speed { display: inline-flex; gap: 2px; align-items: center; padding: 0 4px;
  background: rgba(255,255,255,0.06); border-radius: 999px; height: 28px; }
.speed input { width: 70px; }
.speed-label { font-variant-numeric: tabular-nums; min-width: 36px; text-align: right; font-size: 11px; }
.preset { font-size: 11px; padding: 2px 6px; border-radius: 999px; background: rgba(255,255,255,0.08); border: none; color: white; cursor: pointer; }
.preset.active { background: rgba(239,68,68,0.7); }
.status { font-size: 11px; color: #cbd5e1; padding: 0 4px; }
.status.err { color: #fca5a5; }
.help {
  position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); margin-bottom: 8px;
  background: rgba(15,23,42,0.98); border-radius: 12px; padding: 10px 14px;
  font-size: 11px; line-height: 1.6;
  box-shadow: 0 8px 24px rgba(0,0,0,0.4);
  white-space: nowrap;
}
kbd { background: rgba(255,255,255,0.1); padding: 1px 5px; border-radius: 4px; font-family: ui-monospace, monospace; }
`;

const PRESETS = [0.75, 1.0, 1.25, 1.5];

function Overlay({
  api,
  onCommand,
}: {
  api: { register: (a: ApiBus) => void };
  onCommand: (cmd: OverlayCommand, arg?: number) => void;
}) {
  const [visible, setVisible] = useState(true);
  const [subtitle, setSubtitle] = useState<Subtitle | null>(null);
  const [progress, setProgress] = useState<Progress>({ chunkIndex: 0, chunkCount: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [ended, setEnded] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [rate, setRate] = useState(DEFAULT_SETTINGS.defaultSpeed);
  const stateRef = useRef({ paused: false, ended: false, visible: true });
  stateRef.current = { paused, ended, visible };

  useEffect(() => {
    api.register({
      setVisible,
      setSubtitle,
      setProgress: (p) => {
        setProgress(p);
        setEnded(false);
        setError(null);
      },
      setLoading,
      setError,
      setEnded: () => setEnded(true),
      setPaused,
      getState: () => stateRef.current,
    });
  }, [api]);

  useEffect(() => {
    let stop: () => void = () => undefined;
    (async () => {
      const got = await chrome.storage.local.get("settings");
      const s = { ...DEFAULT_SETTINGS, ...(got.settings as Partial<Settings>) };
      setSettings(s);
      setRate(s.defaultSpeed);
    })();
    stop = watchSettings(setSettings);
    return () => stop();
  }, []);

  const setRateAndSend = (r: number) => {
    const nv = Math.max(0.5, Math.min(2.0, +r.toFixed(2)));
    setRate(nv);
    onCommand("setRate", nv);
  };

  useEffect(() => {
    if (!visible) return;
    const map: ShortcutMap = settings.shortcutsOverlay;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const handlers: Record<string, () => void> = {
        toggle: () => onCommand("toggle"),
        stop: () => onCommand("stop"),
        prevSentence: () => onCommand("prev"),
        nextSentence: () => onCommand("next"),
        speedUp: () => setRateAndSend(rate + 0.05),
        speedDown: () => setRateAndSend(rate - 0.05),
        preset1: () => setRateAndSend(0.75),
        preset2: () => setRateAndSend(1.0),
        preset3: () => setRateAndSend(1.25),
        preset4: () => setRateAndSend(1.5),
        help: () => setShowHelp((x) => !x),
      };
      for (const [action, handler] of Object.entries(handlers)) {
        const chord = map[action];
        if (!chord) continue;
        if (chordMatches(e, chord)) {
          e.preventDefault();
          e.stopPropagation();
          handler();
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (!visible) return null;

  return (
    <div className="host">
      {showHelp && (
        <div className="help">
          <kbd>Space</kbd> play/pause &nbsp; <kbd>Esc</kbd> stop &nbsp; <kbd>←</kbd>/<kbd>→</kbd> sentence skip &nbsp;
          <kbd>↑</kbd>/<kbd>↓</kbd> speed &nbsp; <kbd>1</kbd>–<kbd>4</kbd> presets
        </div>
      )}
      <div className="sub">
        <div className="cn">
          {subtitle ? (
            Array.from(subtitle.chinese).map((ch, i) => (
              <span
                key={i}
                className="ch"
                style={i === subtitle.activeCharIdx ? { backgroundColor: settings.highlightCharColor, color: "#0f172a" } : undefined}
              >
                {ch}
              </span>
            ))
          ) : (
            <span className="placeholder">{loading ? "Synthesizing…" : "Ready"}</span>
          )}
        </div>
        <div className="py">{subtitle?.pinyin ?? ""}</div>
        <div className={"tr " + (subtitle && !subtitle.translation ? "pending" : "")}>
          {subtitle ? subtitle.translation || "Translating…" : ""}
        </div>
      </div>
      <div className="controls">
        <button className="btn" title="Previous sentence (←)" onClick={() => onCommand("prev")}>⏮</button>
        <button className="btn primary" title="Play / pause (Space)" onClick={() => onCommand("toggle")}>
          {paused || ended ? "▶" : "⏸"}
        </button>
        <button className="btn" title="Next sentence (→)" onClick={() => onCommand("next")}>⏭</button>
        <div className="progress">
          {progress.chunkCount > 1 ? `${progress.chunkIndex + 1}/${progress.chunkCount}` : ""}
        </div>
        {ended && !error && <div className="status">Done.</div>}
        {error && <div className="status err">{error}</div>}
        <div className="spacer" />
        <div className="speed">
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.05}
            value={rate}
            onChange={(e) => setRateAndSend(+e.target.value)}
          />
          <span className="speed-label">{rate.toFixed(2)}×</span>
        </div>
        {PRESETS.map((p) => (
          <button
            key={p}
            className={`preset ${Math.abs(p - rate) < 0.001 ? "active" : ""}`}
            onClick={() => setRateAndSend(p)}
          >
            {p}×
          </button>
        ))}
        <button className="btn" title="Help (?)" onClick={() => setShowHelp((x) => !x)}>?</button>
        <button className="btn" title="Stop & close (Esc)" onClick={() => onCommand("stop")}>✕</button>
      </div>
    </div>
  );
}

export function mountOverlay(opts: {
  onUserCommand: (cmd: OverlayCommand, arg?: number) => void;
}): OverlayApi {
  let host = document.querySelector("#chinese-tutor-overlay-host") as HTMLDivElement | null;
  if (!host) {
    host = document.createElement("div");
    host.id = "chinese-tutor-overlay-host";
    document.documentElement.appendChild(host);
  }
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  if (!shadow.querySelector("style")) {
    const style = document.createElement("style");
    style.textContent = STYLE;
    shadow.appendChild(style);
  }
  let mountPoint = shadow.querySelector("#mount") as HTMLDivElement | null;
  if (!mountPoint) {
    mountPoint = document.createElement("div");
    mountPoint.id = "mount";
    shadow.appendChild(mountPoint);
  }
  const root: Root = createRoot(mountPoint);

  let bus: ApiBus | null = null;
  root.render(
    <Overlay
      api={{
        register: (a) => {
          bus = a;
        },
      }}
      onCommand={opts.onUserCommand}
    />,
  );

  return {
    show() {
      bus?.setVisible(true);
    },
    hide() {
      bus?.setVisible(false);
    },
    setSubtitle(s) {
      bus?.setSubtitle(s);
    },
    setProgress(p) {
      bus?.setProgress(p);
    },
    setLoading(b) {
      bus?.setLoading(b);
    },
    setError(msg) {
      bus?.setError(msg);
    },
    setEnded() {
      bus?.setEnded();
    },
    setPaused(b) {
      bus?.setPaused(b);
    },
    isPlaying() {
      const s = bus?.getState();
      return !!s && !s.paused && !s.ended && s.visible;
    },
    isPaused() {
      return !!bus?.getState().paused;
    },
  };
}
