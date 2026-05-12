import { generateObject } from "ai";
import { z } from "zod";
import { requireAuth, authErrorResponse } from "@/lib/auth";
import { isProviderId, resolveModel } from "@/lib/providers";

export const runtime = "nodejs";
export const maxDuration = 60;

const Body = z.object({
  text: z.string().min(1).max(500),
  provider: z.string(),
  model: z.string().min(1),
});

const LookupSchema = z.object({
  pinyin: z.string().describe("Tone-marked pinyin of the input text. Use spaces between syllables and Chinese punctuation as needed."),
  definition: z.string().describe("Concise English definition or translation."),
  partOfSpeech: z.string().describe("Part of speech: noun, verb, adjective, particle, idiom, phrase, sentence, etc."),
  exampleSentence: z.string().describe("A natural Chinese example sentence using the input."),
  exampleSentencePinyin: z.string().describe("Pinyin for the example sentence."),
  exampleTranslation: z.string().describe("English translation of the example sentence."),
  hskLevel: z.number().int().min(1).max(9).optional().describe("HSK 3.0 level if it's a single word and you know it."),
  notes: z.string().optional().describe("Any short usage note worth knowing — only include if non-obvious."),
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
      schema: LookupSchema,
      system:
        "You are a precise Chinese-language tutor. Given a Chinese word, phrase, or sentence, return structured info. Always return correct tone-marked pinyin (mā má mǎ mà). Keep examples natural and short.",
      prompt: `Look up: 「${body.text}」`,
    });
    return Response.json(object);
  } catch (e) {
    return Response.json({ error: "lookup failed", detail: String(e) }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204 });
}
