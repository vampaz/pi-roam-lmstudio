// The plugin's texts people read: its kind's title and tick, its make form and its Settings face.

import { lmstudioPlugin } from "./plugin.ts";

export const messages = lmstudioPlugin.messages({
  en: {
    providerName: "LM Studio",
    tickConfigure: "Configure",
    address: "Address",
    save: "Save",
    checkAddress: "Enter the server's address, e.g. http://localhost:1234/v1.",
    modelsNote: "Models are discovered from LM Studio and refreshed on their own.",
    unreachable: "LM Studio isn't answering at that address.",
    statusConnected: "Connected",
    statusUnreachable: "Can't reach LM Studio",
  },
  de: {
    providerName: "LM Studio",
    tickConfigure: "Konfigurieren",
    address: "Adresse",
    save: "Speichern",
    checkAddress: "Gib die Adresse des Servers ein, z. B. http://localhost:1234/v1.",
    modelsNote: "Modelle werden von LM Studio erkannt und selbstständig aktualisiert.",
    unreachable: "LM Studio antwortet unter dieser Adresse nicht.",
    statusConnected: "Verbunden",
    statusUnreachable: "LM Studio ist nicht erreichbar",
  },
});
