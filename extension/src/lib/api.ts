import { getAccessToken } from "./auth";
import { getSettings, type ProviderId } from "./storage";

export class AuthRequiredError extends Error {
  constructor() {
    super("auth required");
  }
}

async function fetchWithAuth(path: string, init: RequestInit): Promise<Response> {
  const settings = await getSettings();
  const url = `${settings.backendUrl.replace(/\/$/, "")}${path}`;

  // Shared-secret mode: if a backendSecret is set, skip Auth0 entirely.
  if (settings.backendSecret) {
    const res = await fetch(url, {
      ...init,
      headers: {
        ...(init.headers ?? {}),
        Authorization: `Bearer ${settings.backendSecret}`,
      },
    });
    if (res.status === 401 || res.status === 403) throw new AuthRequiredError();
    return res;
  }

  // Auth0 mode.
  const doFetch = async (force: boolean) => {
    const token = await getAccessToken({ force });
    if (!token) throw new AuthRequiredError();
    return fetch(url, {
      ...init,
      headers: {
        ...(init.headers ?? {}),
        Authorization: `Bearer ${token}`,
      },
    });
  };

  let res = await doFetch(false);
  if (res.status === 401) {
    res = await doFetch(true);
  }
  if (res.status === 401 || res.status === 403) {
    throw new AuthRequiredError();
  }
  return res;
}

export type LookupResult = {
  pinyin: string;
  definition: string;
  partOfSpeech: string;
  exampleSentence: string;
  exampleSentencePinyin: string;
  exampleTranslation: string;
  hskLevel?: number;
  notes?: string;
};

export async function lookup(text: string): Promise<LookupResult> {
  const settings = await getSettings();
  const res = await fetchWithAuth("/api/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, provider: settings.provider, model: settings.model }),
  });
  if (!res.ok) throw new Error(`lookup failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as LookupResult;
}

export type TtsResult = {
  audio: string; // base64 mp3
  alignment: {
    characters: string[];
    characterStartTimesSeconds: number[];
    characterEndTimesSeconds: number[];
  };
};

export async function tts(text: string, voiceId: string): Promise<TtsResult> {
  const res = await fetchWithAuth("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voiceId }),
  });
  if (!res.ok) throw new Error(`tts failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as TtsResult;
}

export type Voice = {
  id: string;
  name: string;
  labels: Record<string, string>;
  description: string;
  previewUrl: string | null;
};

export async function listVoices(): Promise<Voice[]> {
  const res = await fetchWithAuth("/api/voices", { method: "GET" });
  if (!res.ok) throw new Error(`voices failed: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { voices: Voice[] };
  return data.voices;
}

export async function translateSentences(sentences: string[]): Promise<string[]> {
  if (sentences.length === 0) return [];
  const settings = await getSettings();
  const res = await fetchWithAuth("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sentences, provider: settings.provider, model: settings.model }),
  });
  if (!res.ok) throw new Error(`translate failed: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { translations: string[] };
  return data.translations;
}

export async function chatStreamUrl(): Promise<{ url: string; headers: Record<string, string>; provider: ProviderId; model: string }> {
  const settings = await getSettings();
  const token = settings.backendSecret || (await getAccessToken());
  if (!token) throw new AuthRequiredError();
  return {
    url: `${settings.backendUrl.replace(/\/$/, "")}/api/chat`,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    provider: settings.provider,
    model: settings.model,
  };
}

/** Returns the current bearer token (either the shared secret or an Auth0 access token). */
export async function getBearerToken(): Promise<string | null> {
  const settings = await getSettings();
  if (settings.backendSecret) return settings.backendSecret;
  return await getAccessToken();
}

/** Play short text directly inside the sidepanel context — no content script,
 * no overlay, just an `<audio>` element. Used by vocab word ▶ buttons.
 * Returns the audio element so callers can chain `.pause()` / track state. */
let activeVocabAudio: HTMLAudioElement | null = null;
export async function playVocabAudio(text: string): Promise<HTMLAudioElement> {
  // Stop any currently-playing vocab audio.
  if (activeVocabAudio && !activeVocabAudio.paused) {
    activeVocabAudio.pause();
    activeVocabAudio.currentTime = 0;
  }
  const settings = await getSettings();
  if (!settings.voiceId) throw new Error("Pick a voice in Settings first.");
  const result = await tts(text, settings.voiceId);
  const audio = new Audio(`data:audio/mpeg;base64,${result.audio}`);
  audio.playbackRate = settings.defaultSpeed;
  activeVocabAudio = audio;
  await audio.play();
  return audio;
}
