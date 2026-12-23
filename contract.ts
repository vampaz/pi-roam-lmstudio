// The LM Studio model provider kind (`lmstudio.models`): one LM Studio server spoken to at its OpenAI-compatible
// address, its models discovered from the server itself (no hand-kept list). A person makes one with the server's
// address; its Configure tick changes the address later. Data only: every facet imports it.

import { editor, type IdOf, method, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { lmstudioPlugin } from "./plugin.ts";

/** The pi-ai provider id of its models (the plugin's own; no pi-ai built-in provider has it). */
export const LMSTUDIO_PROVIDER = "lmstudio" as ProviderTypeId;

/**
 * LM Studio's models in Pi (`lmstudio.models`, a model provider): `address` is the server's OpenAI-compatible base URL
 * (http://localhost:1234/v1 by default); its models are the chat and vision models LM Studio lists right now, fetched
 * from the server and refreshed on their own and by Refresh models; `authorize` gives any key (a local server takes
 * one); `signInAgain` is refused (there is nothing to sign in to).
 */
export const LmStudioModels = lmstudioPlugin.thing("models", {
  implements: ModelProvider,
  version: 1,
  make: { atLeast: editor, for: "people" },
  state: { address: str() },
  methods: {
    /** Changes the server's address (an http(s) URL; /v1 is added when its path has it not). */
    setAddress: method(obj({ baseUrl: str({ min: 1, max: 2000 }) })),
  },
  ticks: {
    configure: {
      label: messages.message("tickConfigure"),
      for: "people",
      gives: ["address", "setAddress"],
    },
  },
  input: obj({ baseUrl: opt(str({ min: 1, max: 2000 })) }),
});

/** The id of the one thing of `LmStudioModels` made for a server. */
export type LmStudioModelsId = IdOf<typeof LmStudioModels>;
