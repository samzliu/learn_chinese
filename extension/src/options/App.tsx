import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_OVERLAY_SHORTCUTS,
  DEFAULT_SETTINGS,
  DEFAULT_SIDEBAR_SHORTCUTS,
  getSettings,
  saveSettings,
  type ProviderId,
  type Settings,
  type ShortcutMap,
} from "@/lib/storage";
import { listVoices, AuthRequiredError, tts as ttsApi, type Voice } from "@/lib/api";
import { getCurrentEmail, signIn, signOut } from "@/lib/auth";
import ShortcutEditor from "./ShortcutEditor";

const PROVIDER_MODELS: Record<ProviderId, string[]> = {
  anthropic: ["claude-sonnet-4-6", "claude-haiku-4-5", "claude-opus-4-7"],
  openai: ["gpt-4.1", "gpt-4.1-mini", "gpt-4o"],
  openrouter: [
    "anthropic/claude-sonnet-4-6",
    "openai/gpt-4.1",
    "google/gemini-2.5-flash",
    "deepseek/deepseek-chat",
  ],
};

export default function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [email, setEmail] = useState<string | null>(null);
  const [voices, setVoices] = useState<Voice[] | null>(null);
  const [voicesError, setVoicesError] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [globalCmds, setGlobalCmds] = useState<chrome.commands.Command[]>([]);

  useEffect(() => {
    void (async () => {
      setSettings(await getSettings());
      setEmail(await getCurrentEmail());
      setGlobalCmds(await chrome.commands.getAll());
    })();
  }, []);

  const update = async (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await saveSettings(patch);
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 800);
  };

  const refreshVoices = async () => {
    setVoicesError(null);
    try {
      setVoices(await listVoices());
    } catch (e) {
      if (e instanceof AuthRequiredError) {
        setVoicesError("Sign in first to load voices.");
      } else {
        setVoicesError(String(e));
      }
    }
  };

  const previewVoice = async () => {
    if (!settings.voiceId) return;
    try {
      const r = await ttsApi("你好，欢迎学习中文。", settings.voiceId);
      const audio = new Audio(`data:audio/mpeg;base64,${r.audio}`);
      audio.playbackRate = settings.defaultSpeed;
      void audio.play();
    } catch (e) {
      alert(`Preview failed: ${String(e)}`);
    }
  };

  const onSignIn = async () => {
    try {
      const t = await signIn();
      setEmail(t.email ?? null);
      // After sign-in, voices become loadable.
      void refreshVoices();
    } catch (e) {
      alert(`Sign-in failed: ${String(e)}`);
    }
  };
  const onSignOut = async () => {
    await signOut();
    setEmail(null);
    setVoices(null);
  };

  const callbackUrl = useMemo(() => {
    try {
      return chrome.identity?.getRedirectURL?.() ?? "";
    } catch {
      return "";
    }
  }, []);

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-8">
      <header>
        <h1 className="text-2xl font-semibold">Chinese Tutor — Settings</h1>
        {savedFlash && <span className="ml-3 text-xs text-emerald-600">saved</span>}
      </header>

      <Section title="Account">
        <Row label="Backend URL">
          <input
            type="text"
            className="border rounded px-2 py-1 text-sm w-full"
            value={settings.backendUrl}
            onChange={(e) => update({ backendUrl: e.target.value })}
          />
        </Row>
        <Row label="Backend secret">
          <input
            type="password"
            className="border rounded px-2 py-1 text-sm w-full font-mono"
            placeholder="(empty = use Auth0 instead)"
            value={settings.backendSecret}
            onChange={(e) => update({ backendSecret: e.target.value })}
          />
        </Row>
        <Row label="">
          <p className="text-xs text-slate-500">
            Paste the value of <code>BACKEND_SECRET</code> from <code>backend/.env.local</code> to skip Auth0 entirely. Personal-use mode.
          </p>
        </Row>
        {!settings.backendSecret && (
          <>
            <Row label="Sign in">
              {email ? (
                <span className="text-sm">
                  Signed in as <b>{email}</b>{" "}
                  <button className="ml-2 text-xs text-red-600 underline" onClick={onSignOut}>
                    Sign out
                  </button>
                </span>
              ) : (
                <button className="px-3 py-1.5 rounded bg-slate-900 text-white text-sm" onClick={onSignIn}>
                  Sign in with Google
                </button>
              )}
            </Row>
            <Row label="OAuth callback URL">
              <code className="text-xs break-all bg-slate-50 p-1.5 rounded border">{callbackUrl}</code>
            </Row>
          </>
        )}
      </Section>

      <Section title="AI">
        <Row label="Provider">
          <div className="flex gap-2">
            {(Object.keys(PROVIDER_MODELS) as ProviderId[]).map((p) => (
              <label key={p} className="text-sm flex items-center gap-1.5">
                <input
                  type="radio"
                  name="provider"
                  checked={settings.provider === p}
                  onChange={() =>
                    update({ provider: p, model: PROVIDER_MODELS[p][0] })
                  }
                />
                {p}
              </label>
            ))}
          </div>
        </Row>
        <Row label="Model">
          <select
            className="border rounded px-2 py-1 text-sm"
            value={settings.model}
            onChange={(e) => update({ model: e.target.value })}
          >
            {PROVIDER_MODELS[settings.provider].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="ml-2 border rounded px-2 py-1 text-sm flex-1"
            value={settings.model}
            onChange={(e) => update({ model: e.target.value })}
            placeholder="custom override"
          />
        </Row>
      </Section>

      <Section title="Read-aloud">
        <Row label="Voice">
          <div className="flex gap-2 flex-1">
            <select
              className="border rounded px-2 py-1 text-sm flex-1"
              value={settings.voiceId ?? ""}
              onChange={(e) => update({ voiceId: e.target.value || null })}
            >
              <option value="">—</option>
              {voices?.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} {v.labels.language ? `(${v.labels.language})` : ""}
                </option>
              ))}
            </select>
            <button
              className="text-xs px-2 py-1 border rounded hover:bg-slate-50"
              onClick={refreshVoices}
              disabled={!email && !settings.backendSecret}
            >
              Load voices
            </button>
            <button
              className="text-xs px-2 py-1 border rounded hover:bg-slate-50 disabled:opacity-50"
              onClick={previewVoice}
              disabled={!settings.voiceId}
            >
              Preview
            </button>
          </div>
        </Row>
        {voicesError && <Row label=""><span className="text-xs text-red-600">{voicesError}</span></Row>}
        <Row label="Default speed">
          <div className="flex gap-2 items-center w-full">
            <input
              type="range"
              min={0.5}
              max={2}
              step={0.05}
              value={settings.defaultSpeed}
              onChange={(e) => update({ defaultSpeed: +e.target.value })}
              className="flex-1"
            />
            <span className="font-mono text-sm w-12 text-right">{settings.defaultSpeed.toFixed(2)}×</span>
            {[0.75, 1.0, 1.25, 1.5].map((p) => (
              <button
                key={p}
                className={
                  "text-xs px-2 py-1 rounded border " +
                  (Math.abs(settings.defaultSpeed - p) < 0.001
                    ? "bg-slate-900 text-white border-slate-900"
                    : "hover:bg-slate-50")
                }
                onClick={() => update({ defaultSpeed: p })}
              >
                {p}×
              </button>
            ))}
          </div>
        </Row>
        <Row label="Highlight (char)">
          <input
            type="color"
            value={settings.highlightCharColor}
            onChange={(e) => update({ highlightCharColor: e.target.value })}
          />
        </Row>
        <Row label="Highlight (sentence)">
          <input
            type="color"
            value={settings.highlightSentenceColor}
            onChange={(e) => update({ highlightSentenceColor: e.target.value })}
          />
        </Row>
        <Row label="Auto-pause on tab blur">
          <input
            type="checkbox"
            checked={settings.autoPauseOnBlur}
            onChange={(e) => update({ autoPauseOnBlur: e.target.checked })}
          />
        </Row>
      </Section>

      <Section title="Shortcuts">
        <div className="text-sm">
          <h3 className="font-medium mt-2">Global</h3>
          <p className="text-xs text-slate-500">
            Set by Chrome — click below to customize at <code>chrome://extensions/shortcuts</code>.
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {globalCmds.map((c) => (
              <li key={c.name} className="flex items-center justify-between border rounded px-2 py-1">
                <span>{c.description ?? c.name}</span>
                <kbd className="text-xs bg-slate-100 px-1.5 py-0.5 rounded font-mono">
                  {c.shortcut || "—"}
                </kbd>
              </li>
            ))}
          </ul>
          <button
            className="mt-2 text-xs px-2 py-1 border rounded hover:bg-slate-50"
            onClick={() => chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}
          >
            Customize global shortcuts
          </button>
        </div>

        <div className="mt-6">
          <h3 className="font-medium">Overlay (mini-player)</h3>
          <ShortcutEditor
            map={settings.shortcutsOverlay}
            defaults={DEFAULT_OVERLAY_SHORTCUTS}
            labels={OVERLAY_LABELS}
            onChange={(map) => update({ shortcutsOverlay: map })}
          />
        </div>

        <div className="mt-6">
          <h3 className="font-medium">Sidebar</h3>
          <ShortcutEditor
            map={settings.shortcutsSidebar}
            defaults={DEFAULT_SIDEBAR_SHORTCUTS}
            labels={SIDEBAR_LABELS}
            onChange={(map) => update({ shortcutsSidebar: map })}
          />
        </div>

        <button
          className="mt-4 text-xs px-2 py-1 border rounded hover:bg-slate-50"
          onClick={() =>
            update({
              shortcutsOverlay: DEFAULT_OVERLAY_SHORTCUTS,
              shortcutsSidebar: DEFAULT_SIDEBAR_SHORTCUTS,
            })
          }
        >
          Reset overlay & sidebar shortcuts
        </button>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold border-b pb-1">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[180px_1fr] gap-3 items-center">
      <div className="text-sm text-slate-600">{label}</div>
      <div className="flex items-center gap-2 flex-wrap">{children}</div>
    </div>
  );
}

const OVERLAY_LABELS: Record<string, string> = {
  toggle: "Play / pause",
  stop: "Stop & close",
  prevSentence: "Previous sentence",
  nextSentence: "Next sentence",
  speedUp: "Speed up (+0.05×)",
  speedDown: "Speed down (−0.05×)",
  preset1: "Preset 0.75×",
  preset2: "Preset 1.0×",
  preset3: "Preset 1.25×",
  preset4: "Preset 1.5×",
  help: "Show help",
};
const SIDEBAR_LABELS: Record<string, string> = {
  focusInput: "Focus chat input (⌘K)",
  focusInputCtrl: "Focus chat input (Ctrl+K)",
  send: "Send message (⌘↩)",
  sendCtrl: "Send message (Ctrl+↩)",
};
