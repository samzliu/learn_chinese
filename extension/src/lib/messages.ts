// Typed message bus shared between content / background / sidepanel / offscreen.

export type ChatMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
};

export type TtsAlignment = {
  characters: string[];
  characterStartTimesSeconds: number[];
  characterEndTimesSeconds: number[];
};

export type Msg =
  // Liveness check (content script responds with { ok: true })
  | { kind: "ping" }
  // Background/sidepanel -> content
  | { kind: "tts.readPage" }
  | { kind: "tts.readSelection" }
  // Sidepanel -> content (via active tab) — read this exact text now
  | { kind: "tts.readText"; text: string }
  // Content -> background: synth-only (returns { audio, alignment } via sendMessage response)
  | { kind: "tts.synth"; text: string }
  // Content -> background: play a previously-synthesized audio blob
  | { kind: "tts.playAudio"; audio: string; rate: number }
  // Content -> background (legacy combined synth+play; still supported)
  | { kind: "tts.requestPlay"; tabId?: number; text: string; sourceTitle?: string }
  // Background -> content
  | { kind: "tts.ready"; alignment: TtsAlignment }
  | { kind: "tts.timeupdate"; currentTime: number }
  | { kind: "tts.ended" }
  | { kind: "tts.error"; message: string }
  | { kind: "tts.paused"; paused: boolean }
  // Content -> background (overlay controls)
  | { kind: "tts.toggle" }
  | { kind: "tts.stop" }
  | { kind: "tts.seekToChar"; charIndex: number }
  | { kind: "tts.setRate"; rate: number }
  // Background -> offscreen
  | { kind: "offscreen.play"; audioBase64: string; rate: number }
  | { kind: "offscreen.pause" }
  | { kind: "offscreen.resume" }
  | { kind: "offscreen.stop" }
  | { kind: "offscreen.seek"; time: number }
  | { kind: "offscreen.setRate"; rate: number }
  // Offscreen -> background
  | { kind: "offscreen.timeupdate"; currentTime: number }
  | { kind: "offscreen.ended" }
  | { kind: "offscreen.error"; message: string }
  | { kind: "offscreen.paused"; paused: boolean }
  // Sidepanel <-> background
  | { kind: "sidepanel.selection"; text: string; sourceUrl?: string; sourceTitle?: string }
  // Auth
  | { kind: "auth.signedIn"; email?: string }
  | { kind: "auth.signedOut" };

export function send(msg: Msg) {
  return chrome.runtime.sendMessage(msg);
}

export function sendToTab(tabId: number, msg: Msg) {
  return chrome.tabs.sendMessage(tabId, msg);
}

export function onMessage(handler: (m: Msg, sender: chrome.runtime.MessageSender) => void | boolean) {
  chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
    const result = handler(m as Msg, sender);
    if (result === true) {
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });
}
