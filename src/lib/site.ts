/** A scheme is a `name:` prefix; `host:8080` is a host and port, not a scheme. */
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d+(\/|$))/i;

function parse(uri: string): URL | null {
  const trimmed = uri.trim();
  try {
    return new URL(HAS_SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
}

/** The address to open in a browser, or null if the URI is not a web address. */
export function webUrl(uri: string): string | null {
  const url = parse(uri);
  return url && (url.protocol === "http:" || url.protocol === "https:") ? url.href : null;
}

export function hostname(uri: string): string | null {
  return parse(uri)?.hostname || null;
}
