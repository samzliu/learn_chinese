import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";

export type ProviderId = "openai" | "anthropic" | "openrouter";

const openrouter = process.env.OPENROUTER_API_KEY
  ? createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY })
  : null;

export function resolveModel(provider: ProviderId, model: string): LanguageModel {
  switch (provider) {
    case "openai":
      return openai(model);
    case "anthropic":
      return anthropic(model);
    case "openrouter": {
      if (!openrouter) {
        throw new Error("OPENROUTER_API_KEY not configured");
      }
      return openrouter(model);
    }
    default: {
      const _: never = provider;
      throw new Error(`unknown provider: ${String(_)}`);
    }
  }
}

export function isProviderId(x: unknown): x is ProviderId {
  return x === "openai" || x === "anthropic" || x === "openrouter";
}
