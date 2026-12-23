# LM Studio

A Pi Roam model provider kind (`lmstudio.models`) for a local [LM Studio](https://lmstudio.ai) server. It discovers
LM Studio's models from the server itself and refreshes them on its own, so no model is ever added by hand.

## What it does

- Asks LM Studio's own API (`/api/v0/models`) for the models it runs: each model's id, its context window
  (`max_context_length`), image input for `vlm` models, and reasoning where the server reports it. Embedding models are
  left out. If `/api/v0/models` isn't there, it falls back to the OpenAI-compatible `/v1/models`.
- Looks up the list when the provider opens, every 15 seconds after, and at once with **Refresh models**. Load or
  unload a model in LM Studio and it appears or disappears on its own.
- Defines each model for pi-ai over LM Studio's OpenAI-compatible API: `openai-completions` at the server's
  `/v1`, `max_tokens` (not `max_completion_tokens`), and no `store`, `reasoning_effort` or developer role — what
  LM Studio actually accepts.
- LM Studio needs no key: requests carry a fixed placeholder, as OpenAI-compatible clients do.
- When LM Studio isn't running, the provider's status says "Can't reach LM Studio" and its catalog failure carries
  the reason; the list fills in as soon as the server answers. A failed lookup keeps the last list shown.
- The server address (default `http://localhost:1234/v1`) can be changed later under **Configure** on the provider's
  Settings face; a new address is looked up at once and its definitions point there.

## Use it

1. Install the plugin into Pi Roam:

   ```sh
   pi-roam plugin install git:github.com/vampaz/pi-roam-lmstudio
   ```

   or on the Plugins page choose **Add plugin** with the same source.

2. Start LM Studio's server (Developer → Start server; it listens on `http://localhost:1234`).
3. In Pi Roam: **Global → Settings → + New → Model provider → LM Studio**.
4. Keep or change the address (prefilled with `http://localhost:1234/v1`) and choose **Make**.
5. Pick an LM Studio model in a session's composer model picker.

The provider is a person's to make: Pi Roam only lets a person create a model provider.

## What's in the plugin

| File                  | What it is                                                                                                                                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract.ts`         | the `lmstudio.models` kind, implementing `pi.providers.model-provider`: its address value, `setAddress`, the Configure tick and the make input                                                                                                          |
| `server.ts`           | the server facet: the per-provider `offered` object that polls and caches the discovery, the kind's `ModelProvider` implementation (info, models, Refresh, authorize, prompt cache), and the `ModelDefinitions` entry workers fetch definitions through |
| `worker.ts`           | the worker facet: pi-ai's OpenAI-completions request code for the kind                                                                                                                                                                                  |
| `web.tsx`             | the page facet: the make form, the Settings face (models, Refresh models, address, failures) and the status line                                                                                                                                        |
| `address.ts`          | the address as the plugin reads it (http/https, path ending in `/v1`) and the server root it derives                                                                                                                                                    |
| `test/server.test.ts` | tests with a fake LM Studio server: native discovery, definition shape, `/v1/models` fallback, address change, Refresh, unreachable server                                                                                                              |

## Review notes

- **Scope of authority:** the make is for people (Editor and above); changing the address or refreshing is a person's
  Manage/Configure. A kind implementing the model-provider interface is bound by device policy like the built-in kinds.
- **Polling:** one fetch every 15 s per provider while its object lives, each with a 10 s timeout; a lookup overtaken by
  a newer one (a new address, a Refresh) writes nothing, so the newest answer is the one shown.
- **Definitions are rebuilt when the list changes** (or a Refresh bumps its time); an unchanged list isn't rewritten,
  so session workers aren't made to re-fetch definitions every 15 s.
- **State lives in memory** on the server: after a restart the models are discovered again on the first lookup.
- **No key material:** LM Studio is local and needs no key; nothing secret is stored or sent anywhere but the address
  the person configured.
- The dev dependency on `@earendil-works/pi-roam` is pinned to the published `1.11.0` for type checks and tests; the
  peer range is `^1.10.0`, the API version the plugin was written and run against.
- Tooling: oxlint for linting, oxfmt for formatting, TypeScript for types. `pi-roam plugin check` needs Node 26.15.1
  or newer; oxlint's native binding doesn't load under some hardened Node builds (e.g. a desktop app's bundled Node), so
  `npm run check` keeps it out and `npm run plugin:check` runs it on its own.

## Develop

```sh
npm install --ignore-scripts
npm run check        # tsc, oxlint, oxfmt --check
npm run format       # oxfmt
npm test
npm run plugin:check # pi-roam plugin check (needs Node 26.15.1 or newer)
```

Linting is [oxlint](https://oxc.rs) (`.oxlintrc.json`) and formatting [oxfmt](https://oxc.rs) (`.editorconfig`).

## License

MIT — see [LICENSE](LICENSE).
