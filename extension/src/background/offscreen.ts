import type { Msg } from "@/lib/messages";

const audio = new Audio();
audio.preload = "auto";

let currentUrl: string | null = null;
let isPaused = false;

function broadcast(m: Msg) {
  chrome.runtime.sendMessage(m).catch(() => undefined);
}

audio.addEventListener("timeupdate", () => {
  broadcast({ kind: "offscreen.timeupdate", currentTime: audio.currentTime });
});
audio.addEventListener("ended", () => {
  broadcast({ kind: "offscreen.ended" });
});
audio.addEventListener("pause", () => {
  if (audio.ended) return;
  isPaused = true;
  broadcast({ kind: "offscreen.paused", paused: true });
});
audio.addEventListener("play", () => {
  isPaused = false;
  broadcast({ kind: "offscreen.paused", paused: false });
});
audio.addEventListener("error", () => {
  broadcast({ kind: "offscreen.error", message: audio.error?.message ?? "audio error" });
});

function base64ToBlob(b64: string, mime: string): Blob {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

chrome.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
  switch (msg.kind) {
    case "offscreen.play": {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      const blob = base64ToBlob(msg.audioBase64, "audio/mpeg");
      currentUrl = URL.createObjectURL(blob);
      audio.src = currentUrl;
      audio.playbackRate = msg.rate ?? 1.0;
      isPaused = false;
      audio.play().catch((err) => broadcast({ kind: "offscreen.error", message: String(err) }));
      sendResponse({ ok: true });
      break;
    }
    case "offscreen.pause": {
      if (audio.paused) audio.play().catch(() => undefined);
      else audio.pause();
      sendResponse({ ok: true, paused: !isPaused });
      break;
    }
    case "offscreen.resume": {
      audio.play().catch(() => undefined);
      sendResponse({ ok: true });
      break;
    }
    case "offscreen.stop": {
      audio.pause();
      audio.currentTime = 0;
      sendResponse({ ok: true });
      break;
    }
    case "offscreen.seek": {
      audio.currentTime = msg.time;
      sendResponse({ ok: true });
      break;
    }
    case "offscreen.setRate": {
      audio.playbackRate = msg.rate;
      sendResponse({ ok: true });
      break;
    }
  }
  return false;
});
