import { streamText, convertToModelMessages, type UIMessage } from "ai";
import { z } from "zod";
import { requireAuth, authErrorResponse, AuthError } from "@/lib/auth";
import { isProviderId, resolveModel } from "@/lib/providers";

export const runtime = "nodejs";
export const maxDuration = 300;

const Body = z.object({
  provider: z.string(),
  model: z.string().min(1),
  messages: z.array(z.any()),
  system: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    await requireAuth(req);
  } catch (e) {
    return authErrorResponse(e);
  }

  let parsed;
  try {
    parsed = Body.parse(await req.json());
  } catch (e) {
    return Response.json({ error: "bad request", detail: String(e) }, { status: 400 });
  }

  if (!isProviderId(parsed.provider)) {
    return Response.json({ error: `unknown provider: ${parsed.provider}` }, { status: 400 });
  }

  const model = resolveModel(parsed.provider, parsed.model);
  const messages = parsed.messages as UIMessage[];

  const result = streamText({
    model,
    system: parsed.system,
    messages: await convertToModelMessages(messages),
  });

  return result.toUIMessageStreamResponse();
}

export async function OPTIONS() {
  return new Response(null, { status: 204 });
}
