import { z } from "zod";
import { requireAuth, authErrorResponse } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 120;

const Body = z.object({
  text: z.string().min(1).max(5000),
  voiceId: z.string().min(1),
  modelId: z.string().optional(),
});

type ElevenLabsAlignment = {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
};

type ElevenLabsResponse = {
  audio_base64: string;
  alignment: ElevenLabsAlignment;
  normalized_alignment?: ElevenLabsAlignment;
};

export async function POST(req: Request) {
  try {
    await requireAuth(req);
  } catch (e) {
    return authErrorResponse(e);
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    return Response.json({ error: "ELEVENLABS_API_KEY not set" }, { status: 500 });
  }

  let body;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return Response.json({ error: "bad request", detail: String(e) }, { status: 400 });
  }

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
    body.voiceId,
  )}/with-timestamps`;

  const upstream = await fetch(url, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      text: body.text,
      model_id: body.modelId ?? "eleven_multilingual_v2",
      output_format: "mp3_44100_128",
    }),
  });

  if (!upstream.ok) {
    const errText = await upstream.text();
    return Response.json(
      { error: "elevenlabs error", status: upstream.status, detail: errText },
      { status: 502 },
    );
  }

  const data = (await upstream.json()) as ElevenLabsResponse;
  // Prefer the original alignment (matches the input characters — needed for
  // Chinese where normalized_alignment is the romanized form).
  const alignment = data.alignment ?? data.normalized_alignment;

  return Response.json({
    audio: data.audio_base64,
    alignment: {
      characters: alignment.characters,
      characterStartTimesSeconds: alignment.character_start_times_seconds,
      characterEndTimesSeconds: alignment.character_end_times_seconds,
    },
  });
}

export async function OPTIONS() {
  return new Response(null, { status: 204 });
}
