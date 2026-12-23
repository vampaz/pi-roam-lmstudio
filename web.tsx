// The LM Studio model provider on the page: its make form (the server's address, prefilled with LM Studio's default),
// its Settings face (the models it discovered, when they were last refreshed with Refresh models, its address when
// Configure may change it, and the error when the server can't be reached) and its one-line status.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, type InputOf, Translations } from "@earendil-works/pi-roam/v1";
import {
  ErrorLine,
  InputRow,
  type MakeProps,
  NeurologyIcon,
  RowList,
  RowNote,
  type ThingSettingsProps,
  thingPage,
  useAction,
  useMakeState,
  useMessages,
  useMessageText,
  ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import {
  ModelsRefreshedRow,
  ModelsRow,
  PromptCacheSettings,
} from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import { DEFAULT_BASE_URL, normalizeBaseUrl } from "./address.ts";
import { LmStudioModels } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the status line reads: the provider's `info`, plain (never drawn again for a model). */
export const STATUS_READ = ["info"] as const;

/** What the Settings part reads: also its models, when they were refreshed, its prompt cache settings and its address. */
export const SETTINGS_READ = [
  "info",
  "models",
  "modelsRefreshedAt",
  "promptCache",
  "address",
] as const;

export default defineFacet((_host, self) => {
  thingPage(self, LmStudioModels, {
    title: messages.message("providerName"),
    icon: NeurologyIcon,
    views: [],
    configuration: true,
    make: { component: LmStudioMake },
    status: { component: LmStudioStatus, read: STATUS_READ },
    settings: { component: LmStudioSettings, read: SETTINGS_READ },
  });
  self.contribute(Translations, messages.translations);
});

/** The make form: the LM Studio server's address, its host proposed as the name. */
function LmStudioMake({ onState, blocked, prefill }: MakeProps<InputOf<typeof LmStudioModels>>) {
  const { t } = useMessages(messages);
  const [address, setAddress] = useState(prefill?.baseUrl ?? DEFAULT_BASE_URL);
  const normalized = normalizeBaseUrl(address);
  const host = normalized === undefined ? undefined : new URL(normalized).host;
  useMakeState(onState, () => {
    if (normalized === undefined || host === undefined) {
      return { kind: "missing" as const, line: t("checkAddress") };
    }
    return { kind: "ready" as const, input: { baseUrl: normalized }, name: host };
  }, [normalized, host, t]);
  return (
    <div data-lmstudio-make={blocked ? "blocked" : ""} inert={blocked}>
      <RowList>
        <InputRow
          data={{ "data-lmstudio-make-address": "" }}
          label={t("address")}
          onChange={setAddress}
          placeholder={DEFAULT_BASE_URL}
          value={address}
        />
      </RowList>
      <RowNote>{t("modelsNote")}</RowNote>
    </div>
  );
}

/** The one-line status under the provider's name: connected, or that LM Studio isn't answering. */
function LmStudioStatus({ held }: ThingSettingsProps<typeof LmStudioModels, typeof STATUS_READ>) {
  const { t } = useMessages(messages);
  const failed = held.data.info.catalog.kind === "failed";
  return (
    <Text data-lmstudio-status={failed ? "failed" : "ok"}>
      {t(failed ? "statusUnreachable" : "statusConnected")}
    </Text>
  );
}

/** The Settings part: its models, Refresh models, its address (editable with Configure) and any failure. */
function LmStudioSettings({
  thing,
  held,
  readOnly,
}: ThingSettingsProps<typeof LmStudioModels, typeof SETTINGS_READ>) {
  const { t } = useMessages(messages);
  const text = useMessageText();
  const { info, models, modelsRefreshedAt: refreshed, promptCache, address } = held.data;
  const refresh = readOnly ? undefined : held.can.manage?.refreshModels;
  const refreshing = useAction(held.can.manage);
  const setAddress = readOnly ? undefined : held.can.configure?.setAddress;
  const saving = useAction(held.can.configure);
  const [draft, setDraft] = useState<string>();
  const shown = draft ?? address;
  const normalized = normalizeBaseUrl(shown);
  const dirty = draft !== undefined && shown.trim() !== address;
  const commit = async () => {
    if (setAddress === undefined || normalized === undefined) return;
    const done = await saving.run((ctx) => setAddress({ baseUrl: normalized }, ctx));
    if (done.kind === "done") setDraft(undefined);
  };
  return (
    <Stack align="stretch" gap="small">
      <RowList data={{ "data-lmstudio-settings": "" }}>
        <ModelsRow models={models.rows} providerName={info.providerName} />
        <ModelsRefreshedRow
          refresh={
            refresh === undefined
              ? undefined
              : {
                  run: () => void refreshing.run((ctx) => refresh({}, ctx)),
                  pending: refreshing.pending,
                }
          }
          refreshedAt={refreshed}
        />
        {setAddress === undefined ? (
          <ValueRow data={{ "data-lmstudio-address": "" }} label={t("address")} value={address} />
        ) : (
          <InputRow
            data={{ "data-lmstudio-address": "" }}
            description={t("checkAddress")}
            end={
              dirty ? (
                <Button
                  data-lmstudio-address-save=""
                  disabled={normalized === undefined}
                  pending={saving.pending}
                  onClick={() => void commit()}
                >
                  {t("save")}
                </Button>
              ) : undefined
            }
            label={t("address")}
            onChange={setDraft}
            onSubmit={() => void commit()}
            value={shown}
          />
        )}
      </RowList>
      <ErrorLine text={saving.error ?? refreshing.error} />
      {info.catalog.kind === "failed" ? (
        <RowNote data-lmstudio-catalog-failed="">
          {text(info.catalog.message)} {info.catalog.details}
        </RowNote>
      ) : null}
      <PromptCacheSettings
        promptCache={promptCache}
        provider={thing}
        set={readOnly ? undefined : held.can.manage?.setPromptCache}
      />
    </Stack>
  );
}
