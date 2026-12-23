// The LM Studio server's address, as the plugin reads it from a make or an edit: an http(s) URL whose path ends with
// /v1 (LM Studio's OpenAI-compatible API), and the root the server's own API (/api/v0/models) lives under.

/** Where LM Studio listens by default. */
export const DEFAULT_BASE_URL = "http://localhost:1234/v1";

/**
 * `input` as the base URL the plugin talks to, or `undefined` when it isn't an http(s) address: trimmed, no trailing
 * slash, and its path ending in /v1 (added when the person gave the server's root, e.g. http://localhost:1234).
 */
export function normalizeBaseUrl(input: string): string | undefined {
  const trimmed = input.trim();
  if (trimmed === "") return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (url.search !== "" || url.hash !== "") return undefined;
  let path = url.pathname.replace(/\/+$/, "");
  if (path !== "" && !path.startsWith("/")) return undefined;
  if (!path.endsWith("/v1")) path = path === "" ? "/v1" : `${path}/v1`;
  return `${url.origin}${path}`;
}

/** The server's root (the origin and any path before /v1) from a normalized base URL. */
export function rootOf(baseUrl: string): string {
  return baseUrl.endsWith("/v1") ? baseUrl.slice(0, -3) : baseUrl;
}
