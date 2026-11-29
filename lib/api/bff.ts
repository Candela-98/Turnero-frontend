const API_PREFIX = "/api/v1";
export const UPSTREAM_TIMEOUT_MS = 10_000;

const mutationMethods = ["POST", "PATCH", "PUT", "DELETE"];
const errorNames = {
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  502: "Bad Gateway",
  504: "Gateway Timeout",
};

type AllowedRoute = {
  methods: readonly string[];
  pattern: RegExp;
};

const allowedRoutes: readonly AllowedRoute[] = [
  { pattern: /^\/api\/v1\/customer\/businesses\/[^/]+\/appointments$/, methods: ["GET"] },
  { pattern: /^\/api\/v1\/customer\/businesses\/[^/]+\/auth\/(google|logout)$/, methods: ["POST"] },
  { pattern: /^\/api\/v1\/customer\/businesses\/[^/]+\/auth\/me$/, methods: ["GET"] },
  { pattern: /^\/api\/v1\/auth\/google$/, methods: ["POST"] },
  { pattern: /^\/api\/v1\/auth\/me$/, methods: ["GET"] },
  { pattern: /^\/api\/v1\/auth\/logout$/, methods: ["POST"] },
  { pattern: /^\/api\/v1\/business$/, methods: ["GET", "PATCH"] },
  { pattern: /^\/api\/v1\/booking-settings$/, methods: ["GET", "PATCH"] },
  { pattern: /^\/api\/v1\/business-hours$/, methods: ["GET", "PUT"] },
  { pattern: /^\/api\/v1\/staff-members$/, methods: ["GET", "POST"] },
  { pattern: /^\/api\/v1\/staff-members\/me$/, methods: ["GET"] },
  { pattern: /^\/api\/v1\/staff-members\/\d+\/catalog$/, methods: ["DELETE"] },
  {
    pattern: /^\/api\/v1\/staff-members\/[^/]+$/,
    methods: ["GET", "PATCH", "DELETE"],
  },
  {
    pattern: /^\/api\/v1\/staff-members\/[^/]+\/working-hours$/,
    methods: ["GET", "PUT"],
  },
  {
    pattern: /^\/api\/v1\/staff-members\/[^/]+\/service-offerings$/,
    methods: ["GET", "PUT"],
  },
  { pattern: /^\/api\/v1\/service-offerings$/, methods: ["GET", "POST"] },
  { pattern: /^\/api\/v1\/service-offerings\/categories$/, methods: ["GET"] },
  { pattern: /^\/api\/v1\/service-offerings\/\d+\/catalog$/, methods: ["DELETE"] },
  {
    pattern: /^\/api\/v1\/service-offerings\/[^/]+$/,
    methods: ["GET", "PATCH", "DELETE"],
  },
  { pattern: /^\/api\/v1\/customers$/, methods: ["GET", "POST"] },
  {
    pattern: /^\/api\/v1\/customers\/[^/]+$/,
    methods: ["GET", "PATCH", "DELETE"],
  },
  { pattern: /^\/api\/v1\/appointments$/, methods: ["GET", "POST"] },
  {
    pattern: /^\/api\/v1\/appointments\/[^/]+$/,
    methods: ["GET", "PATCH"],
  },
  {
    pattern: /^\/api\/v1\/appointments\/[^/]+\/(confirm|cancel|complete|no-show)$/,
    methods: ["POST"],
  },
  { pattern: /^\/api\/v1\/availability\/slots$/, methods: ["GET"] },
  {
    pattern: /^\/api\/v1\/public\/businesses\/[^/]+\/(booking-profile|services|availability)$/,
    methods: ["GET"],
  },
  {
    pattern: /^\/api\/v1\/public\/businesses\/[^/]+\/appointments$/,
    methods: ["POST"],
  },
  {
    pattern: /^\/api\/v1\/public\/cancellations\/[^/]+$/,
    methods: ["GET", "POST"],
  },
];

type BffErrorCode =
  | "BFF_ROUTE_NOT_FOUND"
  | "BFF_METHOD_NOT_ALLOWED"
  | "BFF_ORIGIN_FORBIDDEN"
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_UNAVAILABLE";

function errorResponse(
  status: keyof typeof errorNames,
  code: BffErrorCode,
  message: string,
  path: string,
  headers?: HeadersInit,
) {
  const responseHeaders = new Headers(headers);
  if (isCustomerPrivate(path)) responseHeaders.set("cache-control", "no-store");
  return Response.json(
    {
      status,
      error: errorNames[status],
      code,
      message,
      path,
      timestamp: new Date().toISOString(),
    },
    { status, headers: responseHeaders },
  );
}

function isCustomerPrivate(pathname: string) {
  return /^\/api\/v1\/customer\/businesses\/[^/]+\/(?:auth\/|appointments$)/.test(pathname);
}

function getAllowedRoute(pathname: string) {
  return allowedRoutes.find((route) => route.pattern.test(pathname));
}

function isAllowedMutationOrigin(origin: string | null) {
  const configuredOrigin = process.env.TURNERO_FRONTEND_ORIGIN;
  if (!configuredOrigin || origin !== configuredOrigin || !URL.canParse(configuredOrigin)) {
    return false;
  }

  const publicUrl = new URL(configuredOrigin);
  return /^https?:$/.test(publicUrl.protocol) && publicUrl.origin === configuredOrigin;
}

function getUpstreamUrl(pathname: string, search: string) {
  const configuredBaseUrl = process.env.TURNERO_API_BASE_URL;

  if (!configuredBaseUrl) {
    return null;
  }

  try {
    const baseUrl = new URL(configuredBaseUrl);

    if (!/^https?:$/.test(baseUrl.protocol) || baseUrl.pathname !== "/") {
      return null;
    }

    return new URL(`${pathname}${search}`, baseUrl);
  } catch {
    return null;
  }
}

function getForwardedHeaders(request: Request) {
  const headers = new Headers();

  for (const headerName of ["accept", "content-type", "cookie", "user-agent"]) {
    const value = request.headers.get(headerName);

    if (value) {
      headers.set(headerName, value);
    }
  }

  return headers;
}

function getResponseHeaders(upstreamResponse: Response) {
  const headers = new Headers();

  for (const headerName of ["content-type", "cache-control", "x-request-id"]) {
    const value = upstreamResponse.headers.get(headerName);

    if (value) {
      headers.set(headerName, value);
    }
  }

  const retryAfter = upstreamResponse.headers.get("retry-after");
  if (upstreamResponse.status === 429 && retryAfter !== null) {
    headers.set("retry-after", retryAfter);
  }

  const setCookieHeaders = (upstreamResponse.headers as Headers & {
    getSetCookie?: () => string[];
  }).getSetCookie?.() ?? [];

  for (const setCookie of setCookieHeaders) {
    headers.append("set-cookie", setCookie);
  }

  return headers;
}

export async function proxyApiRequest(request: Request, pathname: string) {
  const requestUrl = new URL(request.url);
  const route = getAllowedRoute(pathname);

  if (!route) {
    return errorResponse(404, "BFF_ROUTE_NOT_FOUND", "Ruta de API no disponible.", pathname);
  }

  if (!route.methods.includes(request.method)) {
    return errorResponse(
      405,
      "BFF_METHOD_NOT_ALLOWED",
      "Metodo HTTP no permitido.",
      pathname,
      { Allow: route.methods.join(", ") },
    );
  }

  if (mutationMethods.includes(request.method) && !isAllowedMutationOrigin(request.headers.get("origin"))) {
    return errorResponse(403, "BFF_ORIGIN_FORBIDDEN", "Origen no permitido.", pathname);
  }

  const upstreamUrl = getUpstreamUrl(pathname, requestUrl.search);

  if (!upstreamUrl) {
    return errorResponse(
      502,
      "UPSTREAM_UNAVAILABLE",
      "El servicio no esta disponible. Intenta nuevamente.",
      pathname,
    );
  }

  const controller = new AbortController();
  const abortRequest = () => controller.abort(request.signal.reason);
  request.signal.addEventListener("abort", abortRequest, { once: true });
  if (request.signal.aborted) abortRequest();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const requestBody = ["GET", "HEAD"].includes(request.method)
      ? null
      : await request.arrayBuffer();
    const upstreamResponse = await fetch(upstreamUrl, {
      method: request.method,
      headers: getForwardedHeaders(request),
      body: !requestBody || requestBody.byteLength === 0 ? undefined : requestBody,
      cache: "no-store",
      signal: controller.signal,
    });
    const responseBody = upstreamResponse.status === 204 ? null : await upstreamResponse.arrayBuffer();

    const headers = getResponseHeaders(upstreamResponse);
    if (isCustomerPrivate(pathname)) headers.set("cache-control", "no-store");
    return new Response(responseBody, { status: upstreamResponse.status, headers });
  } catch (error) {
    const isTimeout = error instanceof DOMException && error.name === "AbortError";

    return errorResponse(
      isTimeout ? 504 : 502,
      isTimeout ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
      isTimeout
        ? "El servicio tardo demasiado en responder. Intenta nuevamente."
        : "El servicio no esta disponible. Intenta nuevamente.",
      pathname,
    );
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener("abort", abortRequest);
  }
}

export function toApiPath(pathSegments: string[]) {
  const pathname = `/${pathSegments.join("/")}`;

  return pathname.startsWith(API_PREFIX) ? pathname : "";
}
