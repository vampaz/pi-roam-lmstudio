// The LM Studio model provider on the server: one thing per LM Studio server (its address in a thing value), its
// models discovered from the server itself (LM Studio's own /api/v0/models: context length, vision, reasoning; else
// the OpenAI-compatible /v1/models when the native API isn't there), kept in memory by a local object (`offered`) that
// polls every 15 s and checks at once on Refresh models and on an address change. A failed poll keeps the last list;
// a server that never answered is `info.catalog` failed. `authorize` gives a fixed key (a local server takes one).

import {
  defineFacet,
  epochOf,
  type IdOf,
  invalid,
  type JsonValue,
  type MessageData,
  method,
  obj,
  PluginError,
  sleep,
  str,
  unknown,
} from "@earendil-works/pi-roam/v1";
import {
  DEFAULT_PROMPT_CACHE,
  ModelCatalog,
  ModelId,
  type ModelInfo,
  type ModelProviderInfo,
  ModelsRefreshedAt,
  PromptCache,
  ProviderId,
  messages as providersMessages,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
  type ModelDefinitionSource,
  ModelDefinitions,
  ModelRows,
  modelRows,
  setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { DEFAULT_BASE_URL, normalizeBaseUrl, rootOf } from "./address.ts";
import { LMSTUDIO_PROVIDER, LmStudioModels } from "./contract.ts";
import { messages } from "./messages.ts";
import { lmstudioPlugin } from "./plugin.ts";

/** The provider's name as people know it. */
const PROVIDER_NAME = "LM Studio";

/** The key its requests carry: LM Studio's OpenAI-compatible server takes any (and pi-ai wants one). */
const LOCAL_KEY = "lm-studio";

/** How often its models are looked up while the object lives. */
const POLL_MS = 15_000;

/** How long one lookup may take. */
const FETCH_MS = 10_000;

/** The context window assumed for a model whose server didn't say (the /v1/models fallback). */
const DEFAULT_CONTEXT_WINDOW = 32_768;

/** The most output tokens one request asks for. */
const DEFAULT_MAX_TOKENS = 16_384;

/** No models (nothing listed yet or the server never answered). Never changed. */
const NO_MODELS: ModelInfo[] = [];

/** No time yet (its models never listed, or no server answering). */
const NO_REFRESH: ModelsRefreshedAt = { kind: "never" };

/** What the provider's address is until its Configure changes it. */
const Address = lmstudioPlugin.thingValue(LmStudioModels, "address", {
  version: 1,
  schema: str({ min: 1, max: 2000 }),
  empty: DEFAULT_BASE_URL,
});

/** The provider's prompt cache settings: pi's defaults until its Manage changes them. */
const PromptCacheValue = lmstudioPlugin.thingValue(LmStudioModels, "prompt-cache", {
  version: 1,
  schema: PromptCache,
  empty: DEFAULT_PROMPT_CACHE,
});

/** What the local object shows of its server's models: nothing yet, the list found, or why it never answered. */
type Listing =
  | { readonly kind: "none" }
  | {
      readonly kind: "listed";
      readonly infos: ModelInfo[];
      readonly definitions: Record<string, JsonValue>;
      readonly signature: string;
      readonly refreshedAt: number;
    }
  | { readonly kind: "failed"; readonly details: string };

/** Nothing looked up yet. Never changed. */
const NO_LISTING: Listing = { kind: "none" };

/** What one lookup came to: the models found, or why the server didn't answer. */
type Discovery =
  | {
      readonly kind: "ok";
      readonly infos: ModelInfo[];
      readonly definitions: Record<string, JsonValue>;
      readonly signature: string;
    }
  | { readonly kind: "failed"; readonly details: string };

/** A server's model as the plugin reads it (from /api/v0/models or /v1/models). */
type FoundModel = {
  readonly id: string;
  readonly vision: boolean;
  readonly reasoning: boolean;
  readonly contextWindow: number;
};

/**
 * What the local object of one provider (`{ provider }`) offers: its rows (`ModelRows`, read by the kind's `models`
 * list), whether its models can be listed now, when they were last refreshed, one model's definition, and a lookup now.
 */
export const Offered = lmstudioPlugin.local("offered", {
  version: 1,
  params: { provider: ProviderId },
  members: {
    rows: ModelRows,
    catalog: ModelCatalog,
    refreshedAt: ModelsRefreshedAt,
    definition: method(obj({ model: ModelId }), unknown()),
    refresh: method(obj({})),
  },
});

export default defineFacet((host, self) => {
  host.serve(Offered, ({ provider }, object) => {
    const address = Address.at(object, provider as unknown as IdOf<typeof LmStudioModels>);
    const listing = object.writable<Listing>(NO_LISTING);
    let lookups = 0;

    /**
     * Looks the models up now; `bump` writes the list even when it is unchanged (a Refresh). A lookup a newer one
     * overtook (a new address, a later call) writes nothing: only the newest answer counts.
     */
    const look = async (bump: boolean): Promise<Discovery> => {
      const baseUrl = address.value.value;
      const mine = ++lookups;
      const found = await discover(baseUrl);
      // An address change or a newer lookup while this one ran: its answer belongs to another question.
      if (mine !== lookups || address.value.value !== baseUrl) return found;
      if (found.kind === "failed") {
        // A failed lookup keeps the last list shown; a server that never answered is told as failed.
        if (listing.value.kind !== "listed")
          listing.set({ kind: "failed", details: found.details });
      } else {
        const now = listing.value;
        if (bump || now.kind !== "listed" || now.signature !== found.signature) {
          listing.set({
            kind: "listed",
            infos: found.infos,
            definitions: found.definitions,
            signature: found.signature,
            refreshedAt: Date.now(),
          });
        }
      }
      return found;
    };

    // Look now, then every POLL_MS while the object lives: a model loaded in LM Studio appears on its own.
    object.onLive(async (ctx) => {
      for (;;) {
        await look(false);
        await sleep(POLL_MS, ctx);
      }
    });
    // A new address: the old list belongs to another server.
    object.on(address.value, async () => {
      listing.set(NO_LISTING);
      await look(false);
    });

    return {
      rows: modelRows(
        object,
        object.derive([listing], ([now]) => (now.kind === "listed" ? now.infos : NO_MODELS)),
      ),
      catalog: object.derive([listing], ([now]): ModelCatalog =>
        now.kind === "failed"
          ? { kind: "failed", message: messages.message("unreachable"), details: now.details }
          : { kind: "listed" },
      ),
      refreshedAt: object.derive([listing], ([now]): ModelsRefreshedAt =>
        now.kind === "listed" ? { kind: "refreshed", at: epochOf(now.refreshedAt) } : NO_REFRESH,
      ),
      definition: async ({ model }) => {
        const now = listing.value;
        return now.kind === "listed" ? (now.definitions[model] ?? null) : null;
      },
      refresh: async () => {
        const found = await look(true);
        if (found.kind === "failed") {
          throw lmstudioError(providersMessages.message("refreshFailed"), found.details);
        }
        return null;
      },
    };
  });

  thingServer(host, LmStudioModels, {
    values: [Address, PromptCacheValue],
    implement: ({ thing, self: object }) => {
      const offered = object.get(Offered, { provider: thing as unknown as ProviderId });
      const address = Address.at(object, thing);
      const promptCache = PromptCacheValue.at(object, thing);
      return {
        address: () => object.derive([address.value], ([url]) => url),
        info: object.derive([offered.catalog], ([catalog]): ModelProviderInfo => ({
          providerType: LMSTUDIO_PROVIDER,
          providerName: PROVIDER_NAME,
          method: "api_key",
          status: "signedIn",
          catalog,
        })),
        // Read whole: a model list shows every model of its provider.
        models: object.list("models", offered.rows).value,
        authorize: async () => ({ auth: { apiKey: LOCAL_KEY }, source: "Local" }),
        signInAgain: async () => {
          throw invalid("args", "lmstudio: LM Studio needs no sign-in");
        },
        modelsRefreshedAt: object.derive([offered.refreshedAt], ([at]) => at),
        refreshModels: (_args, ctx) => offered.refresh({}, ctx),
        promptCache: promptCache.value,
        setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
        setAddress: async ({ baseUrl }, ctx) => {
          const normalized = normalizeBaseUrl(baseUrl);
          if (normalized === undefined) {
            throw invalid("args", "lmstudio: an http(s) server address is needed");
          }
          return address.update(() => normalized, ctx);
        },
      };
    },
    making: async ({ thing, input }, ctx) => {
      const normalized = normalizeBaseUrl(input.baseUrl ?? DEFAULT_BASE_URL);
      if (normalized === undefined) {
        throw invalid("args", "lmstudio: an http(s) server address is needed");
      }
      await Address.start(thing, normalized, ctx);
    },
  });

  // Session workers fetch each model's definition through here, like any other kind's.
  const definitions: ModelDefinitionSource = {
    kind: LmStudioModels.name,
    definition: async (provider, model, ctx) => {
      const offered = await ctx.get(Offered, { provider });
      return ((await offered.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
    },
  };
  self.contribute(ModelDefinitions, [definitions]);
});

/** A plugin error carrying `message` with the server's own words as `details`. */
function lmstudioError(message: MessageData, details: string): PluginError {
  return new PluginError(
    lmstudioPlugin.id("problem"),
    details === "" ? `lmstudio: ${message.key}` : `lmstudio: ${message.key}: ${details}`,
    { message, details },
  );
}

/** The models `baseUrl` lists right now: LM Studio's native /api/v0/models, else the OpenAI-compatible /models. */
async function discover(baseUrl: string): Promise<Discovery> {
  const root = rootOf(baseUrl);
  const native = await getJson(`${root}/api/v0/models`);
  if (native.ok) {
    const found = fromNative(native.body, baseUrl);
    if (found !== undefined) return found;
  }
  const openai = await getJson(`${baseUrl}/models`);
  if (openai.ok) {
    const found = fromOpenAi(openai.body, baseUrl);
    return found ?? { kind: "failed", details: `${baseUrl}/models: unexpected answer` };
  }
  return { kind: "failed", details: native.ok ? openai.why : `${native.why}; ${openai.why}` };
}

/** GET `url` as JSON: its body, or why it wasn't answered. */
async function getJson(
  url: string,
): Promise<{ ok: true; body: unknown } | { ok: false; why: string }> {
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_MS),
    });
    if (!response.ok) return { ok: false, why: `${url}: HTTP ${response.status}` };
    return { ok: true, body: await response.json() };
  } catch (error) {
    return { ok: false, why: `${url}: ${errorText(error)}` };
  }
}

/** `error` in one line, with its cause (Node's fetch puts the network's reason there: ECONNREFUSED, say). */
function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as { cause?: unknown }).cause;
  if (cause instanceof Error && cause.message !== "") return `${error.message} (${cause.message})`;
  return error.message;
}

/** The models in LM Studio's /api/v0/models answer, or `undefined` when the answer isn't one. */
function fromNative(body: unknown, baseUrl: string): Discovery | undefined {
  const data = asRecord(body)?.data;
  if (!Array.isArray(data)) return undefined;
  const models: FoundModel[] = [];
  for (const item of data) {
    const entry = asRecord(item);
    const id = typeof entry?.id === "string" ? entry.id : undefined;
    if (id === undefined || id === "") continue;
    const type = typeof entry?.type === "string" ? entry.type : "llm";
    // Embedding models are no chat models; any other kind LM Studio adds isn't either.
    if (type !== "llm" && type !== "vlm") continue;
    const capabilities = Array.isArray(entry?.capabilities)
      ? entry.capabilities.filter((one): one is string => typeof one === "string")
      : [];
    models.push({
      id,
      vision: type === "vlm" || capabilities.includes("vision"),
      reasoning: capabilities.includes("reasoning") || capabilities.includes("thinking"),
      contextWindow: positiveInt(entry?.max_context_length) ?? DEFAULT_CONTEXT_WINDOW,
    });
  }
  return build(models, baseUrl);
}

/** The models in an OpenAI-compatible /models answer, or `undefined` when the answer isn't one. */
function fromOpenAi(body: unknown, baseUrl: string): Discovery | undefined {
  const data = asRecord(body)?.data;
  if (!Array.isArray(data)) return undefined;
  const models: FoundModel[] = [];
  for (const item of data) {
    const raw = asRecord(item);
    const id = typeof raw?.id === "string" ? raw.id : undefined;
    if (id === undefined || id === "" || id === "/") continue;
    // This answer says nothing of a model's kind: embedding models aren't chat models, and their ids say so.
    if (/embed/i.test(id)) continue;
    models.push({ id, vision: false, reasoning: false, contextWindow: DEFAULT_CONTEXT_WINDOW });
  }
  return build(models, baseUrl);
}

/** The summaries (`ModelInfo`) and pi-ai definitions (plain JSON) of `models`, by id. */
function build(models: readonly FoundModel[], baseUrl: string): Discovery {
  const infos: ModelInfo[] = [];
  const definitions: Record<string, JsonValue> = {};
  const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const model of [...models].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (Object.hasOwn(definitions, model.id)) continue;
    const maxTokens = Math.min(model.contextWindow, DEFAULT_MAX_TOKENS);
    const definition = {
      id: model.id,
      name: model.id,
      api: "openai-completions",
      provider: LMSTUDIO_PROVIDER,
      baseUrl,
      reasoning: model.reasoning,
      input: model.vision ? ["text", "image"] : ["text"],
      cost,
      contextWindow: model.contextWindow,
      maxTokens,
      // LM Studio takes max_tokens, not the OpenAI cloud's max_completion_tokens, and no store/reasoning_effort.
      compat: {
        maxTokensField: "max_tokens",
        supportsDeveloperRole: false,
        supportsStore: false,
        supportsReasoningEffort: false,
      },
    };
    definitions[model.id] = definition as unknown as JsonValue;
    infos.push({
      model: model.id as ModelId,
      name: model.id,
      reasoning: model.reasoning,
      contextWindow: model.contextWindow,
      cost,
    });
  }
  return { kind: "ok", infos, definitions, signature: JSON.stringify(definitions) };
}

/** `value` as a plain object, or `undefined`. */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** `value` when it is a positive whole number, else `undefined`. */
function positiveInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}
