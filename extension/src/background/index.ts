import type { Msg } from "@/lib/messages";
import { tts } from "@/lib/api";
import {
  consumePendingSelection,
  getSettings,
  setPendingSelection,
} from "@/lib/storage";

const OFFSCREEN_PATH = "offscreen.html";
const MENU_SEND_TO_TUTOR = "send-to-tutor";
const MENU_READ_SELECTION = "read-selection";
const MENU_READ_PAGE = "read-page";

let activeTtsTabId: number | null = null;
let lastRate = 1.0;

// ---------- side panel ----------
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((e) => console.warn("sidePanel.setPanelBehavior", e));

// ---------- context menu ----------
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_READ_SELECTION,
      title: "Read aloud",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: MENU_SEND_TO_TUTOR,
      title: "Send to Chinese Tutor",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: MENU_READ_PAGE,
      title: "Read this page aloud",
      contexts: ["page"],
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === MENU_SEND_TO_TUTOR && info.selectionText) {
    await sendToTutor({
      text: info.selectionText,
      sourceUrl: tab?.url,
      sourceTitle: tab?.title,
      tabId: tab?.id,
    });
  } else if (info.menuItemId === MENU_READ_SELECTION && tab?.id !== undefined) {
    chrome.tabs
      .sendMessage(tab.id, { kind: "tts.readSelection" } as never)
      .catch(() => undefined);
  } else if (info.menuItemId === MENU_READ_PAGE && tab?.id !== undefined) {
    chrome.tabs
      .sendMessage(tab.id, { kind: "tts.readPage" } as never)
      .catch(() => undefined);
  }
});

// ---------- commands (keyboard shortcuts) ----------
chrome.commands.onCommand.addListener(async (command, tab) => {
  switch (command) {
    case "read-page":
      if (tab?.id !== undefined) {
        chrome.tabs.sendMessage(tab.id, { kind: "tts.readPage" } as never).catch(() => undefined);
      }
      break;
    case "read-selection":
      if (tab?.id !== undefined) {
        chrome.tabs
          .sendMessage(tab.id, { kind: "tts.readSelection" } as never)
          .catch(() => undefined);
      }
      break;
    case "send-to-tutor":
      if (tab?.id !== undefined) {
        const [{ result }] = await chrome.scripting
          .executeScript({
            target: { tabId: tab.id },
            func: () => window.getSelection()?.toString() ?? "",
          })
          .catch(() => [{ result: "" }] as { result: string }[]);
        const text = (result ?? "").trim();
        if (text)
          await sendToTutor({
            text,
            sourceUrl: tab.url,
            sourceTitle: tab.title,
            tabId: tab.id,
          });
      }
      break;
    case "open-sidebar":
      if (tab?.windowId !== undefined) {
        chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
      }
      break;
    case "toggle-play":
      await sendToOffscreen({ kind: "offscreen.pause" });
      // The offscreen page tracks paused state and responds with a `paused` toggle below.
      break;
  }
});

// ---------- send to tutor helper ----------
// Single delivery channel: write `pendingSelection` to storage, then open the
// sidepanel. The sidepanel reads the key (consume = read+remove) on mount and
// also watches chrome.storage.onChanged so already-open panels react too.
async function sendToTutor(payload: {
  text: string;
  sourceUrl?: string;
  sourceTitle?: string;
  tabId?: number;
}) {
  await setPendingSelection({
    text: payload.text,
    sourceUrl: payload.sourceUrl,
    sourceTitle: payload.sourceTitle,
  });
  if (payload.tabId !== undefined) {
    try {
      await chrome.sidePanel.open({ tabId: payload.tabId });
    } catch {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.windowId !== undefined)
        await chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
    }
  }
}

// ---------- offscreen ----------
async function ensureOffscreen() {
  const has = await chrome.offscreen
    .hasDocument?.()
    .catch(() => false);
  if (has) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
    justification: "Play TTS audio from a service worker",
  });
}

async function sendToOffscreen(msg: Msg) {
  await ensureOffscreen();
  return chrome.runtime.sendMessage(msg);
}

// ---------- TTS message bus ----------
chrome.runtime.onMessage.addListener((m: Msg, sender, sendResponse) => {
  (async () => {
    if (m.kind === "tts.synth") {
      activeTtsTabId = sender.tab?.id ?? activeTtsTabId;
      try {
        const settings = await getSettings();
        if (!settings.voiceId) {
          sendResponse({ ok: false, error: "Pick a voice in Settings first." });
          return;
        }
        const result = await tts(m.text, settings.voiceId);
        sendResponse({ ok: true, audio: result.audio, alignment: result.alignment });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
      return;
    }

    if (m.kind === "tts.playAudio") {
      activeTtsTabId = sender.tab?.id ?? activeTtsTabId;
      lastRate = m.rate;
      await sendToOffscreen({ kind: "offscreen.play", audioBase64: m.audio, rate: m.rate });
      sendResponse({ ok: true });
      return;
    }

    if (m.kind === "tts.requestPlay") {
      // Legacy combined path (sidepanel/older callers).
      activeTtsTabId = sender.tab?.id ?? null;
      try {
        const settings = await getSettings();
        if (!settings.voiceId) {
          await sendToActiveTab({ kind: "tts.error", message: "Pick a voice in Settings first." });
          return;
        }
        lastRate = settings.defaultSpeed;
        const result = await tts(m.text, settings.voiceId);
        await sendToActiveTab({ kind: "tts.ready", alignment: result.alignment });
        await sendToOffscreen({
          kind: "offscreen.play",
          audioBase64: result.audio,
          rate: lastRate,
        });
      } catch (e) {
        await sendToActiveTab({ kind: "tts.error", message: String(e) });
      }
    } else if (m.kind === "tts.toggle") {
      await sendToOffscreen({ kind: "offscreen.pause" });
    } else if (m.kind === "tts.stop") {
      await sendToOffscreen({ kind: "offscreen.stop" });
    } else if (m.kind === "tts.setRate") {
      lastRate = m.rate;
      await sendToOffscreen({ kind: "offscreen.setRate", rate: m.rate });
    } else if ((m as { kind: string }).kind === "offscreen.seek") {
      await sendToOffscreen(m as Msg);
    } else if (m.kind === "offscreen.timeupdate") {
      await sendToActiveTab({ kind: "tts.timeupdate", currentTime: m.currentTime });
    } else if (m.kind === "offscreen.ended") {
      await sendToActiveTab({ kind: "tts.ended" });
    } else if (m.kind === "offscreen.paused") {
      await sendToActiveTab({ kind: "tts.paused", paused: m.paused });
    } else if (m.kind === "offscreen.error") {
      await sendToActiveTab({ kind: "tts.error", message: m.message });
    }
    sendResponse({ ok: true });
  })();
  return true;
});

async function sendToActiveTab(msg: Msg) {
  const tabId = activeTtsTabId;
  if (tabId == null) return;
  chrome.tabs.sendMessage(tabId, msg).catch(() => undefined);
}
