import { generateObject } from "ai";
import { z } from "zod";
import { requireAuth, authErrorResponse } from "@/lib/auth";
import { isProviderId, resolveModel } from "@/lib/providers";

export const runtime = "nodejs";
export const maxDuration = 60;

const Body = z.object({
  sentences: z.array(z.string().min(1).max(500)).min(1).max(40),
  provider: z.string(),
  model: z.string().min(1),
});

const Schema = z.object({
  translations: z.array(z.string()).describe("English translations, one per input sentence, in order."),
});

export async function POST(req: Request) {
  try {
    await requireAuth(req);
  } catch (e) {
    return authErrorResponse(e);
  }

  let body;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return Response.json({ error: "bad request", detail: String(e) }, { status: 400 });
  }

  if (!isProviderId(body.provider)) {
    return Response.json({ error: `unknown provider: ${body.provider}` }, { status: 400 });
  }

  const model = resolveModel(body.provider, body.model);
  try {
    const { object } = await generateObject({
      model,
      schema: Schema,
      system:
        "You translate Chinese text into natural, conversational English. Return one translation per input sentence, in the same order. Keep them concise — they will be shown as subtitles.",
      prompt:
        "Translate each of these Chinese sentences into English:\n\n" +
        body.sentences.map((s, i) => `${i + 1}. ${s}`).join("\n"),
    });
    // Defensively pad/truncate to match input length.
    const out = body.sentences.map((_, i) => object.translations[i] ?? "");
    return Response.json({ translations: out });
  } catch (e) {
    return Response.json({ error: "translate failed", detail: String(e) }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204 });
}
