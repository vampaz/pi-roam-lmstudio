// The LM Studio model provider on the server: it discovers LM Studio's chat and vision models on its own (leaving
// embedding models out), defines them as OpenAI-completions models at the server's address, falls back to the
// OpenAI-compatible /models when the native API isn't there, follows an address change and tells an unreachable server
// as a failed catalog.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type Context,
  BACKGROUND_CONTEXT as context,
  sleep,
  until,
} from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { LmStudioModels } from "../contract.ts";
import { lmstudioPlugin } from "../plugin.ts";
import lmstudioServer, { Offered } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const NATIVE = {
  object: "list",
  data: [
    {
      id: "qwen-test-llm",
      object: "model",
      type: "llm",
      max_context_length: 262144,
      capabilities: ["tool_use"],
    },
    {
      id: "muse-test-vlm",
      object: "model",
      type: "vlm",
      max_context_length: 1048576,
      capabilities: ["tool_use"],
    },
    { id: "text-embedding-nomic", object: "model", type: "embeddings", max_context_length: 2048 },
  ],
};

type Studio = { url: string; hits: () => number; close: () => Promise<void> };

/** A fake LM Studio server; `native` false answers /api/v0/models with 404 (the OpenAI-compatible API only). */
async function studio(options: { native?: boolean } = {}): Promise<Studio> {
  let hits = 0;
  const server: Server = createServer((req, res) => {
    const url = req.url ?? "";
    if (url === "/api/v0/models" && options.native !== false) {
      hits += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(NATIVE));
      return;
    }
    if (url === "/v1/models") {
      hits += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          object: "list",
          data: NATIVE.data.map(({ id }) => ({ id, object: "model" })),
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    hits: () => hits,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** Waits until `check` holds, for a condition no Watchable reports. */
async function waitFor(check: () => boolean, label: string, ctx: Context): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await sleep(10, ctx);
  }
}

let k: KindServer<typeof LmStudioModels>;

beforeEach(async () => {
  k = await kindServer(
    { name: lmstudioPlugin.name, root: ROOT, server: lmstudioServer },
    LmStudioModels,
    context,
  );
});
afterEach(() => k.close());

type Ctx = Parameters<Parameters<KindServer<typeof LmStudioModels>["holding"]>[3]>[1];
type Held = Parameters<Parameters<KindServer<typeof LmStudioModels>["holding"]>[3]>[0];

/** Makes a provider thing for `baseUrl` and runs `fn` holding it as Ann, its Admin. */
async function held(
  baseUrl: string,
  fn: (ref: Held, ctx: Ctx, thing: string) => Promise<void>,
): Promise<void> {
  const ann = await k.person("Ann");
  const thing = await k.thingIn(k.pi, "LM Studio", { baseUrl });
  await k.role(k.pi, thing, { kind: "person", person: ann.person }, "admin");
  await k.holding(ann, k.pi, thing, (ref, ctx) => fn(ref, ctx, thing));
}

it("discovers the chat and vision models LM Studio lists, leaving embedding models out", async () => {
  const fake = await studio();
  try {
    await held(`${fake.url}/v1`, async (ref, ctx, thing) => {
      await until(ref.info!, (info) => info.catalog.kind === "listed", within("the catalog", ctx));
      await until(ref.models!, (models) => models.rows.length === 2, within("the models", ctx));
      const rows = ref.models!.value.rows;
      // ModelRows orders by name, then id.
      assert.deepEqual(
        rows.map((one) => one.model),
        ["muse-test-vlm", "qwen-test-llm"],
      );
      assert.equal(rows[0]!.contextWindow, 1048576);
      assert.equal(rows[1]!.contextWindow, 262144);
      assert.equal(ref.address!.value, `${fake.url}/v1`);
      await until(
        ref.modelsRefreshedAt!,
        (at) => at.kind === "refreshed",
        within("the refresh time", ctx),
      );

      // Each model's definition is pi-ai's OpenAI-completions model at the server's address.
      const offered = await ctx.get(Offered, { provider: thing as never });
      const vlm = (await offered.definition({ model: "muse-test-vlm" as never }, ctx)) as Record<
        string,
        unknown
      >;
      assert.equal(vlm.id, "muse-test-vlm");
      assert.equal(vlm.api, "openai-completions");
      assert.equal(vlm.baseUrl, `${fake.url}/v1`);
      assert.equal(vlm.contextWindow, 1048576);
      assert.equal(vlm.maxTokens, 16_384);
      assert.deepEqual(vlm.input, ["text", "image"]);
      assert.equal((vlm.compat as Record<string, unknown>).maxTokensField, "max_tokens");
      const llm = (await offered.definition({ model: "qwen-test-llm" as never }, ctx)) as Record<
        string,
        unknown
      >;
      assert.deepEqual(llm.input, ["text"]);
      assert.equal(await offered.definition({ model: "text-embedding-nomic" as never }, ctx), null);
    });
  } finally {
    await fake.close();
  }
});

it("falls back to the OpenAI-compatible /models when the native API isn't there", async () => {
  const fake = await studio({ native: false });
  try {
    await held(`${fake.url}/v1`, async (ref, ctx) => {
      await until(ref.models!, (models) => models.rows.length === 2, within("the models", ctx));
      assert.deepEqual(
        ref.models!.value.rows.map((one) => one.model),
        ["muse-test-vlm", "qwen-test-llm"],
      );
      assert.equal(ref.models!.value.rows[0]!.contextWindow, 32_768);
    });
  } finally {
    await fake.close();
  }
});

it("follows an address change: looks the new server up at once and defines its models there", async () => {
  const first = await studio();
  const second = await studio();
  try {
    await held(`${first.url}/v1`, async (ref, ctx, thing) => {
      await until(
        ref.models!,
        (models) => models.rows.length === 2,
        within("the first server's models", ctx),
      );
      const before = second.hits();
      await ref.setAddress!({ baseUrl: `${second.url}/v1` }, ctx);
      await until(
        ref.address!,
        (address) => address === `${second.url}/v1`,
        within("the address", ctx),
      );
      await waitFor(() => second.hits() > before, "the second server's lookup", ctx);
      await waitFor(
        () =>
          ref.info!.value.catalog.kind === "listed" &&
          ref.modelsRefreshedAt!.value.kind === "refreshed" &&
          ref.models!.value.rows.length === 2,
        "the second server's catalog",
        ctx,
      );
      const offered = await ctx.get(Offered, { provider: thing as never });
      const defined = (await offered.definition(
        { model: "muse-test-vlm" as never },
        ctx,
      )) as Record<string, unknown>;
      assert.equal(defined.baseUrl, `${second.url}/v1`);
      await assert.rejects(ref.setAddress!({ baseUrl: "ftp://example.test" }, ctx));
    });
  } finally {
    await first.close();
    await second.close();
  }
});

it("refreshes on Refresh models and tells an unreachable server as a failed catalog", async () => {
  const fake = await studio();
  const baseUrl = `${fake.url}/v1`;
  try {
    await held(baseUrl, async (ref, ctx) => {
      await until(ref.models!, (models) => models.rows.length === 2, within("the models", ctx));
      const before = fake.hits();
      await ref.refreshModels!({}, ctx);
      assert.ok(fake.hits() > before, "Refresh models looked the server up");
    });
  } finally {
    await fake.close();
  }
  await held(baseUrl, async (ref, ctx) => {
    await until(
      ref.info!,
      (info) => info.catalog.kind === "failed",
      within("the failed catalog", ctx),
    );
    assert.equal(ref.models!.value.rows.length, 0);
    await assert.rejects(ref.setAddress!({ baseUrl: "not an address" }, ctx));
    await assert.rejects(ref.refreshModels!({}, ctx));
  });
});
