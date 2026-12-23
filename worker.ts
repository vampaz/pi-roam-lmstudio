// The LM Studio plugin on a session's worker: its kind, and pi-ai's OpenAI-completions request code for its models
// (each request's key and prompt cache retention come from the server through the providers plugin).

import { defineFacet, type Provider } from "@earendil-works/pi-roam/v1";
import { openAICompletionsApi, type ProviderStreams } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { LMSTUDIO_PROVIDER, LmStudioModels } from "./contract.ts";

export default defineFacet((_host, self) => {
  thingHarness(self, LmStudioModels);
  self.contribute(ModelProviderCode, [
    { kind: LmStudioModels.name, load: async () => lmstudioProvider() },
  ]);
});

/** pi-ai's provider shape over the OpenAI-completions request code; its models and auth come from the held provider. */
function lmstudioProvider(): Provider {
  let streams: ProviderStreams | undefined;
  const code = () => {
    streams ??= openAICompletionsApi();
    return streams;
  };
  return {
    id: LMSTUDIO_PROVIDER,
    name: "LM Studio",
    auth: { apiKey: { name: "API key", resolve: async () => undefined } },
    chatApis: ["openai-completions"],
    getModels: () => [],
    stream: (model, context, options) => code().stream(model, context, options),
    streamSimple: (model, context, options) => code().streamSimple(model, context, options),
  };
}
