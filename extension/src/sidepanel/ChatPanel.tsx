import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { getBearerToken, playVocabAudio } from "@/lib/api";
import { getSettings } from "@/lib/storage";
import { useShortcuts } from "@/lib/shortcuts";
import type { ChatMessage } from "@/lib/messages";
import type { ReviewItem, Settings } from "@/lib/storage";

function toUiMessage(m: ChatMessage): UIMessage {
  return {
    id: m.id,
    role: m.role,
    parts: [{ type: "text", text: m.content }],
  } as UIMessage;
}

function fromUiMessage(m: UIMessage): ChatMessage {
  const text = m.parts
    ?.map((p) => (p.type === "text" ? p.text : ""))
    .join("") ?? "";
  return { id: m.id, role: m.role as ChatMessage["role"], content: text };
}

export default function ChatPanel({
  item,
  settings,
  onChatUpdate,
}: {
  item: ReviewItem;
  settings: Settings;
  onChatUpdate: (chat: ChatMessage[]) => void | Promise<void>;
}) {
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [authError, setAuthError] = useState(false);

  const systemPrompt = useMemo(
    () =>
      `You are a Chinese tutor. The user is studying: 「${item.text}」(pinyin: ${item.pinyin}, meaning: ${item.definition}). Be concise and helpful. When you introduce new Chinese, always include pinyin in parentheses immediately after.`,
    [item.text, item.pinyin, item.definition],
  );

  const transport = useMemo(() => {
    return new DefaultChatTransport({
      api: `${settings.backendUrl.replace(/\/$/, "")}/api/chat`,
      fetch: async (input, init) => {
        const token = await getBearerToken();
        if (!token) {
          setAuthError(true);
          throw new Error("auth required");
        }
        const headers = new Headers(init?.headers);
        headers.set("Authorization", `Bearer ${token}`);
        const res = await fetch(input, { ...init, headers });
        if (res.status === 401 || res.status === 403) {
          setAuthError(true);
        }
        return res;
      },
      prepareSendMessagesRequest: async ({ messages }) => {
        const s = await getSettings();
        return {
          body: {
            provider: s.provider,
            model: s.model,
            system: systemPrompt,
            messages,
          },
        };
      },
    });
  }, [settings.backendUrl, systemPrompt]);

  const { messages, sendMessage, status, setMessages } = useChat({
    transport,
    id: item.id,
    messages: item.chat.map(toUiMessage),
  });

  // Reset on item change
  useEffect(() => {
    setMessages(item.chat.map(toUiMessage));
  }, [item.id]);

  // Persist whenever assistant finishes
  useEffect(() => {
    if (status === "ready") {
      void onChatUpdate(messages.map(fromUiMessage));
    }
  }, [status]);

  // Scroll on new content
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  const send = async () => {
    const text = input.trim();
    if (!text || status === "streaming" || status === "submitted") return;
    setInput("");
    setAuthError(false);
    await sendMessage({ text });
  };

  useShortcuts(settings.shortcutsSidebar, {
    focusInput: () => inputRef.current?.focus(),
    focusInputCtrl: () => inputRef.current?.focus(),
    send: () => void send(),
    sendCtrl: () => void send(),
  });

  const streaming = status === "streaming" || status === "submitted";

  return (
    <div className="h-full flex flex-col">
      <section className="p-3 border-b bg-slate-50">
        <div className="flex items-start gap-2">
          <div className="text-2xl leading-snug font-medium flex-1">{item.text}</div>
          <button
            title="Read aloud"
            className="shrink-0 w-9 h-9 rounded-full bg-slate-900 text-white text-sm flex items-center justify-center hover:bg-slate-800 active:scale-95"
            onClick={async () => {
              try {
                await playVocabAudio(item.text);
              } catch (e) {
                alert(`Play failed: ${String(e)}`);
              }
            }}
          >
            ▶
          </button>
        </div>
        <div className="text-sm text-slate-500 mt-1">{item.pinyin}</div>
        <div className="text-sm mt-2">
          <span className="text-slate-400">{item.partOfSpeech}</span>
          {item.partOfSpeech && <span className="mx-1.5 text-slate-300">·</span>}
          {item.definition}
        </div>
        {item.example && (
          <div className="mt-3 p-2 rounded bg-white border text-sm">
            <div className="flex items-start gap-2">
              <div className="flex-1">{item.example}</div>
              <button
                title="Read example aloud"
                className="shrink-0 w-7 h-7 rounded-full border text-xs flex items-center justify-center hover:bg-slate-100"
                onClick={async () => {
                  if (!item.example) return;
                  try {
                    await playVocabAudio(item.example);
                  } catch (e) {
                    alert(`Play failed: ${String(e)}`);
                  }
                }}
              >
                ▶
              </button>
            </div>
            <div className="text-xs text-slate-500 mt-1">{item.examplePinyin}</div>
            <div className="text-xs text-slate-500">{item.exampleTranslation}</div>
          </div>
        )}
        {item.hskLevel != null && (
          <div className="mt-2 inline-block text-[10px] uppercase tracking-wide bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded">
            HSK {item.hskLevel}
          </div>
        )}
      </section>
      <div ref={scrollRef} className="flex-1 overflow-auto p-3 space-y-3">
        {messages.length === 0 && (
          <div className="text-xs text-slate-400">
            Ask a question about this — usage, grammar, related words…
          </div>
        )}
        {messages.map((m) => {
          const text = m.parts
            ?.map((p) => (p.type === "text" ? p.text : ""))
            .join("") ?? "";
          return (
            <div key={m.id} className={m.role === "user" ? "text-right" : ""}>
              <div
                className={
                  "inline-block px-3 py-2 rounded-lg text-sm max-w-[90%] whitespace-pre-wrap text-left " +
                  (m.role === "user"
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-900")
                }
              >
                {text || (streaming && m === messages[messages.length - 1] ? "…" : "")}
              </div>
            </div>
          );
        })}
      </div>
      {authError && (
        <div className="px-3 py-2 bg-red-50 border-t border-red-200 text-xs text-red-700">
          Sign-in expired.{" "}
          <button className="underline" onClick={() => chrome.runtime.openOptionsPage()}>
            Sign in again
          </button>
        </div>
      )}
      <footer className="p-2 border-t flex gap-2 items-end">
        <textarea
          ref={inputRef}
          rows={1}
          className="flex-1 resize-none border rounded px-2 py-1.5 text-sm focus:outline-none focus:ring focus:ring-slate-300"
          placeholder="Ask about this text…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button
          className="px-3 py-1.5 rounded bg-slate-900 text-white text-sm disabled:opacity-50"
          onClick={() => void send()}
          disabled={streaming || !input.trim()}
        >
          Send
        </button>
      </footer>
    </div>
  );
}
