import { requireAuth, authErrorResponse } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 30;

type RawVoice = {
  voice_id: string;
  name: string;
  labels?: Record<string, string>;
  description?: string;
  preview_url?: string;
};

type RawVoicesResponse = { voices: RawVoice[] };

export async function GET(req: Request) {
  try {
    await requireAuth(req);
  } catch (e) {
    return authErrorResponse(e);
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    return Response.json({ error: "ELEVENLABS_API_KEY not set" }, { status: 500 });
  }

  const upstream = await fetch("https://api.elevenlabs.io/v2/voices?page_size=100", {
    headers: { "xi-api-key": apiKey },
  });

  if (!upstream.ok) {
    const errText = await upstream.text();
    return Response.json(
      { error: "elevenlabs error", status: upstream.status, detail: errText },
      { status: 502 },
    );
  }

  const data = (await upstream.json()) as RawVoicesResponse;

  const voices = data.voices.map((v) => ({
    id: v.voice_id,
    name: v.name,
    labels: v.labels ?? {},
    description: v.description ?? "",
    previewUrl: v.preview_url ?? null,
  }));

  return Response.json({ voices });
}

export async function OPTIONS() {
  return new Response(null, { status: 204 });
}
