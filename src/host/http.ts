/** Route base for every host endpoint this bundle owns. */
export const ROUTE_BASE = "/dsh-vibe-learning";

/** No-store JSON reply. */
export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

/** HTML reply. */
export function html(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

/** 404 helper. */
export function notFound(message = "not found"): Response {
  return json(404, { error: message });
}

/** 405 helper. */
export function methodNotAllowed(allow: string): Response {
  return json(405, { error: "method" }, { allow });
}

/** Short human-readable message of a thrown value. */
export function messageOf(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

/** MIME table for the vendored browser libraries served from `assets/vendor`. */
export const VENDOR_TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};
