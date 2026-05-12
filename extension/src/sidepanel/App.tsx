import { useEffect, useState } from "react";
import {
  consumePendingSelection,
  getReviewItems,
  upsertReviewItem,
  watchSettings,
  DEFAULT_SETTINGS,
  type ReviewItem,
  type Settings,
} from "@/lib/storage";
import { quickPinyin } from "@/lib/pinyin";
import { lookup, AuthRequiredError } from "@/lib/api";
import { getCurrentEmail } from "@/lib/auth";
import ChatPanel from "./ChatPanel";
import ReviewList from "./ReviewList";

type Tab = "current" | "list";

export default function App() {
  const [tab, setTab] = useState<Tab>("current");
  const [current, setCurrent] = useState<ReviewItem | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [authed, setAuthed] = useState<boolean>(true);

  useEffect(() => {
    let stop: () => void = () => undefined;
    (async () => {
      const got = await chrome.storage.local.get("settings");
      const s = { ...DEFAULT_SETTINGS, ...(got.settings as Partial<Settings>) };
      setSettings(s);
      setItems(await getReviewItems());
      // Treat shared-secret as "authed". Else fall back to Auth0 email check.
      setAuthed(!!s.backendSecret || !!(await getCurrentEmail()));
    })();
    stop = watchSettings((next) => {
      setSettings(next);
      // Re-evaluate authed state when secret changes.
      void (async () => setAuthed(!!next.backendSecret || !!(await getCurrentEmail())))();
    });
    return () => stop();
  }, []);

  // Drain any pending selection on mount, AND react to writes while the panel
  // stays open. consumePendingSelection both reads + removes the key.
  useEffect(() => {
    void (async () => {
      const pending = await consumePendingSelection();
      if (pending?.text) await handleNewSelection(pending);
    })();
    const onChanged = async (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area !== "local" || !changes.pendingSelection?.newValue) return;
      const pending = await consumePendingSelection();
      if (pending?.text) await handleNewSelection(pending);
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  async function handleNewSelection(payload: {
    text: string;
    sourceUrl?: string;
    sourceTitle?: string;
  }) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const placeholder: ReviewItem = {
      id,
      text: payload.text,
      pinyin: quickPinyin(payload.text),
      definition: "Looking up…",
      partOfSpeech: "",
      sourceUrl: payload.sourceUrl,
      sourceTitle: payload.sourceTitle,
      capturedAt: Date.now(),
      chat: [],
    };
    setCurrent(placeholder);
    setTab("current");
    await upsertReviewItem(placeholder);
    setItems(await getReviewItems());

    try {
      const res = await lookup(payload.text);
      const enriched: ReviewItem = {
        ...placeholder,
        pinyin: res.pinyin,
        definition: res.definition,
        partOfSpeech: res.partOfSpeech,
        example: res.exampleSentence,
        examplePinyin: res.exampleSentencePinyin,
        exampleTranslation: res.exampleTranslation,
        hskLevel: res.hskLevel,
        notes: res.notes,
      };
      setCurrent(enriched);
      await upsertReviewItem(enriched);
      setItems(await getReviewItems());
    } catch (e) {
      if (e instanceof AuthRequiredError) {
        setAuthed(false);
        return;
      }
      const failed: ReviewItem = { ...placeholder, definition: `Lookup failed: ${String(e)}` };
      setCurrent(failed);
      await upsertReviewItem(failed);
    }
  }

  if (!authed) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-lg font-semibold">Sign in to use the tutor</h1>
        <p className="text-sm text-slate-500">Open Settings to sign in with Google.</p>
        <button
          className="px-3 py-2 rounded bg-slate-900 text-white text-sm"
          onClick={() => chrome.runtime.openOptionsPage()}
        >
          Open Settings
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-white">
      <header className="flex items-center justify-between px-3 py-2 border-b">
        <div className="flex gap-1">
          <TabBtn active={tab === "current"} onClick={() => setTab("current")} label="Current" />
          <TabBtn active={tab === "list"} onClick={() => setTab("list")} label={`Review (${items.length})`} />
        </div>
        <button
          className="text-xs text-slate-500 hover:text-slate-900"
          onClick={() => chrome.runtime.openOptionsPage()}
        >
          Settings
        </button>
      </header>
      <main className="flex-1 overflow-hidden">
        {tab === "current" ? (
          current ? (
            <ChatPanel
              key={current.id}
              item={current}
              settings={settings}
              onChatUpdate={async (chat) => {
                const next: ReviewItem = { ...current, chat };
                setCurrent(next);
                await upsertReviewItem(next);
                setItems(await getReviewItems());
              }}
            />
          ) : (
            <Empty />
          )
        ) : (
          <ReviewList
            items={items}
            settings={settings}
            onOpen={(item) => {
              setCurrent(item);
              setTab("current");
            }}
            onChange={async () => setItems(await getReviewItems())}
          />
        )}
      </main>
    </div>
  );
}

function TabBtn({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={
        "px-3 py-1.5 text-sm rounded " +
        (active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")
      }
    >
      {label}
    </button>
  );
}

function Empty() {
  return (
    <div className="h-full grid place-items-center text-slate-400 text-sm p-6 text-center">
      Highlight Chinese text on a page and right-click → <span className="font-medium">Send to Chinese Tutor</span>, or
      press <span className="font-mono">Ctrl/Cmd+Shift+T</span>.
    </div>
  );
}
