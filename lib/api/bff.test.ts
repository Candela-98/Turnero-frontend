import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE, GET, POST, PATCH, PUT } from "@/app/api/backend/[...path]/route";

const originalFetch = global.fetch;
const localOrigin = "http://localhost:3000";

function routeContext(path: string[]) {
  return { params: Promise.resolve({ path }) };
}

beforeEach(() => {
  vi.stubEnv("TURNERO_FRONTEND_ORIGIN", localOrigin);
});

afterEach(() => {
  global.fetch = originalFetch;
  vi.unstubAllEnvs();
});

describe("BFF route handler", () => {
  it.each([204, 400, 401, 403, 404, 503])("forwards customer deactivation, cookie and backend status %i", async status => {
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const body = { code: "REJECTED", message: "Rejected" };
    const fetch = vi.fn().mockResolvedValue(status === 204 ? new Response(null, { status }) : Response.json(body, { status }));
    global.fetch = fetch;
    const response = await DELETE(new Request("http://localhost:3000/api/backend/api/v1/customers/4", {
      method: "DELETE", headers: { origin: localOrigin, cookie: "turnero_session=opaque" },
    }), routeContext(["api", "v1", "customers", "4"]));
    expect(response.status).toBe(status);
    if (status === 204) expect(await response.text()).toBe(""); else expect(await response.json()).toEqual(body);
    const [target, options] = fetch.mock.calls[0];
    expect(target.toString()).toBe("http://localhost:8080/api/v1/customers/4");
    expect(options.method).toBe("DELETE"); expect(options.body).toBeUndefined();
    expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
  });
  it.each([200, 400, 401, 403, 404, 503])("forwards customer reactivation with only status and preserves response %i", async status => {
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const body = status === 200 ? { id: 4, name: "Ana", status: "ACTIVE" } : { code: "REJECTED" };
    const fetch = vi.fn().mockResolvedValue(Response.json(body, { status })); global.fetch = fetch;
    const response = await PATCH(new Request("http://localhost:3000/api/backend/api/v1/customers/4", {
      method: "PATCH", headers: { origin: localOrigin, cookie: "turnero_session=opaque", "content-type": "application/json" }, body: '{"status":"ACTIVE"}',
    }), routeContext(["api", "v1", "customers", "4"]));
    expect(response.status).toBe(status); expect(await response.json()).toEqual(body);
    const [target, options] = fetch.mock.calls[0];
    expect(target.toString()).toBe("http://localhost:8080/api/v1/customers/4"); expect(options.method).toBe("PATCH");
    expect(new TextDecoder().decode(options.body)).toBe('{"status":"ACTIVE"}'); expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
  });
  it.each([
    ["POST", 201], ["POST", 400], ["POST", 401], ["POST", 403], ["PATCH", 200], ["PATCH", 404], ["PATCH", 503], ["GET", 200], ["GET", 404],
  ] as const)("forwards customer %s with its body, cookie and response %i", async (method, status) => {
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const path = method === "POST" ? ["api", "v1", "customers"] : ["api", "v1", "customers", "7"];
    const body = method === "POST" ? { name: "Ana", phone_number: "+54 (11) 123", email: "", internal_notes: "Nota privada" } : { internal_notes: "" };
    const upstream = { id: 7, name: "Ana", internal_notes: "Nota privada" };
    const fetchMock = vi.fn().mockResolvedValue(Response.json(upstream, { status }));
    global.fetch = fetchMock;
    const request = new Request("http://localhost:3000/api/backend/" + path.join("/"), {
      method, headers: { origin: localOrigin, cookie: "turnero_session=opaque", "content-type": "application/json" },
      ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
    });
    const response = await ({ POST, PATCH, GET }[method])(request, routeContext(path));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(upstream);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [target, options] = fetchMock.mock.calls[0];
    expect(target.toString()).toBe("http://localhost:8080/" + path.join("/"));
    expect(options.method).toBe(method);
    expect(options.cache).toBe("no-store");
    expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
    if (method !== "GET") expect(new TextDecoder().decode(options.body)).toBe(JSON.stringify(body));
  });
  it.each([204, 404, 409])("forwards catalog removal and preserves backend status %i", async status => {
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const fetchMock = vi.fn().mockResolvedValue(new Response(status === 204 ? null : JSON.stringify({ message: "Rejected" }), {
      status, headers: { "content-type": "application/json" },
    }));
    global.fetch = fetchMock;
    const response = await DELETE(new Request("http://localhost:3000/api/backend/api/v1/service-offerings/5/catalog", {
      method: "DELETE", headers: { origin: localOrigin, cookie: "turnero_session=opaque" },
    }), routeContext(["api", "v1", "service-offerings", "5", "catalog"]));
    expect(response.status).toBe(status);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [target, options] = fetchMock.mock.calls[0];
    expect(target.toString()).toBe("http://localhost:8080/api/v1/service-offerings/5/catalog");
    expect(options.method).toBe("DELETE");
    expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
    if (status === 204) expect(await response.text()).toBe("");
    else expect(await response.json()).toEqual({ message: "Rejected" });
  });

  it("rejects unsupported catalog methods and malformed IDs without calling upstream", async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock;
    const read = await GET(new Request("http://localhost:3000/api/backend/api/v1/service-offerings/5/catalog"), routeContext(["api", "v1", "service-offerings", "5", "catalog"]));
    expect(read.status).toBe(405);
    expect(read.headers.get("allow")).toBe("DELETE");
    const malformed = await DELETE(new Request("http://localhost:3000/api/backend/api/v1/service-offerings/invalid/catalog", { method: "DELETE" }), routeContext(["api", "v1", "service-offerings", "invalid", "catalog"]));
    expect(malformed.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards allowed requests, query params and required headers to the private backend", async () => {
    vi.stubEnv("TURNERO_FRONTEND_ORIGIN", undefined);
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ user: { id: 1 } }), {
        headers: { "content-type": "application/json", "x-request-id": "req-123" },
      }),
    );
    global.fetch = fetchMock;

    const response = await GET(
      new Request("http://localhost:3000/api/backend/api/v1/auth/me?include=business", {
        headers: {
          accept: "application/json",
          cookie: "turnero_session=opaque",
          "user-agent": "Vitest",
        },
      }),
      routeContext(["api", "v1", "auth", "me"]),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: { id: 1 } });
    expect(response.headers.get("x-request-id")).toBe("req-123");

    const [target, options] = fetchMock.mock.calls[0] ?? [];
    expect(target.toString()).toBe("http://localhost:8080/api/v1/auth/me?include=business");
    expect(options).toMatchObject({ method: "GET", cache: "no-store" });
    expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
    expect(options.headers.get("accept")).toBe("application/json");
  });

  it("preserves multiple session cookies from the upstream response", async () => {
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const upstreamHeaders = new Headers({ "content-type": "application/json" });
    upstreamHeaders.append("set-cookie", "turnero_session=one; HttpOnly; Path=/");
    upstreamHeaders.append("set-cookie", "csrf=two; Path=/");
    global.fetch = vi.fn().mockResolvedValue(new Response("{}", { headers: upstreamHeaders }));

    const response = await POST(
      new Request("http://localhost:3000/api/backend/api/v1/auth/google", {
        body: JSON.stringify({ id_token: "google-token" }),
        headers: { origin: localOrigin, "content-type": "application/json" },
        method: "POST",
      }),
      routeContext(["api", "v1", "auth", "google"]),
    );
    const cookies = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];

    expect(response.status).toBe(200);
    expect(cookies).toEqual([
      "turnero_session=one; HttpOnly; Path=/",
      "csrf=two; Path=/",
    ]);
  });

  it("rejects unknown routes and unsupported methods before calling the backend", async () => {
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    const unknownRoute = await POST(
      new Request("http://localhost:3000/api/backend/api/v1/private/secrets", { method: "POST" }),
      routeContext(["api", "v1", "private", "secrets"]),
    );
    const unsupportedMethod = await PATCH(
      new Request("http://localhost:3000/api/backend/api/v1/auth/logout", { method: "PATCH" }),
      routeContext(["api", "v1", "auth", "logout"]),
    );

    expect(unknownRoute.status).toBe(404);
    expect((await unknownRoute.json()).code).toBe("BFF_ROUTE_NOT_FOUND");
    expect(unsupportedMethod.status).toBe(405);
    expect(unsupportedMethod.headers.get("allow")).toBe("POST");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["POST", POST, ["api", "v1", "auth", "logout"]],
    ["PATCH", PATCH, ["api", "v1", "business"]],
    ["PUT", PUT, ["api", "v1", "business-hours"]],
    ["DELETE", DELETE, ["api", "v1", "customers", "4"]],
  ] as const)("rejects an unrelated, missing or null Origin for %s before calling Spring", async (method, handler, path) => {
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    for (const origin of ["http://127.0.0.1:3000", undefined, "null"]) {
      const response = await handler(new Request(`${localOrigin}/api/backend/${path.join("/")}`, {
        method,
        headers: origin === undefined ? undefined : { origin },
      }), routeContext([...path]));

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error: "Forbidden",
        code: "BFF_ORIGIN_FORBIDDEN",
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([undefined, "null", `${localOrigin}/admin`])("rejects mutations with invalid origin configuration %s", async configuredOrigin => {
    vi.stubEnv("TURNERO_FRONTEND_ORIGIN", configuredOrigin);
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    const response = await POST(new Request(`${localOrigin}/api/backend/api/v1/auth/logout`, {
      method: "POST",
      headers: { origin: configuredOrigin ?? localOrigin },
    }), routeContext(["api", "v1", "auth", "logout"]));

    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts the configured browser HTTPS origin behind an internal HTTP proxy", async () => {
    const publicOrigin = "https://turnero.example.com";
    vi.stubEnv("TURNERO_FRONTEND_ORIGIN", publicOrigin);
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, {
      status: 204,
      headers: { "set-cookie": "__Host-turnero_session=; Path=/; Secure; HttpOnly; Max-Age=0" },
    }));
    global.fetch = fetchMock;
    const incomingUrl = "http://next.internal:3000/api/backend/api/v1/auth/logout";
    const context = routeContext(["api", "v1", "auth", "logout"]);

    const rejected = await POST(new Request(incomingUrl, {
      method: "POST",
      headers: { origin: "http://next.internal:3000", "x-forwarded-host": "turnero.example.com", "x-forwarded-proto": "https" },
    }), context);
    expect(rejected.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();

    const response = await POST(new Request(incomingUrl, {
      method: "POST",
      headers: { origin: publicOrigin, cookie: "__Host-turnero_session=opaque" },
    }), context);

    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toBe("__Host-turnero_session=; Path=/; Secure; HttpOnly; Max-Age=0");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.get("cookie")).toBe("__Host-turnero_session=opaque");
  });

  it("preserves a 429 body and Retry-After from Spring", async () => {
    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    const body = { code: "RATE_LIMIT_EXCEEDED", message: "Try again later" };
    global.fetch = vi.fn().mockResolvedValue(Response.json(body, {
      status: 429,
      headers: { "retry-after": "30", "cache-control": "no-store", "x-request-id": "req-429" },
    }));
    const path = ["api", "v1", "public", "businesses", "studio", "appointments"];

    const response = await POST(new Request(`${localOrigin}/api/backend/${path.join("/")}`, {
      method: "POST",
      headers: { origin: localOrigin },
    }), routeContext(path));

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual(body);
    expect(response.headers.get("retry-after")).toBe("30");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe("req-429");
  });

  it("normalizes unavailable and timed-out upstreams without leaking backend configuration", async () => {
    vi.stubEnv("TURNERO_API_BASE_URL", "");
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    const unconfigured = await GET(
      new Request("http://localhost:3000/api/backend/api/v1/auth/me"),
      routeContext(["api", "v1", "auth", "me"]),
    );

    expect(unconfigured.status).toBe(502);
    expect((await unconfigured.json()).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
    global.fetch = vi.fn().mockRejectedValueOnce(new TypeError("connection refused"));

    const unavailable = await GET(
      new Request("http://localhost:3000/api/backend/api/v1/auth/me"),
      routeContext(["api", "v1", "auth", "me"]),
    );

    global.fetch = vi.fn().mockRejectedValueOnce(new DOMException("aborted", "AbortError"));
    const timedOut = await GET(
      new Request("http://localhost:3000/api/backend/api/v1/auth/me"),
      routeContext(["api", "v1", "auth", "me"]),
    );

    expect(unavailable.status).toBe(502);
    expect((await unavailable.json()).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(timedOut.status).toBe(504);
    expect((await timedOut.json()).code).toBe("UPSTREAM_TIMEOUT");
  });
});

it.each([200, 400, 401, 503])("forwards staff listing through the actual handler with filters, cookies and status %i", async status => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  const body = status === 200 ? { data: [], page: { number: 2, size: 20, total_elements: 0, total_pages: 0 } } : { message: "Rejected" };
  const fetchMock = vi.fn().mockResolvedValue(Response.json(body, { status }));
  global.fetch = fetchMock;
  const query = "q=Ana+%26+color&status=ACTIVE&page=2&size=20&sort=name%2Cdesc";
  const response = await GET(new Request(`http://localhost:3000/api/backend/api/v1/staff-members?${query}`, {
    headers: { cookie: "turnero_session=opaque" },
  }), routeContext(["api", "v1", "staff-members"]));
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual(body);
  const [target, options] = fetchMock.mock.calls[0];
  expect(target.toString()).toBe(`http://localhost:8080/api/v1/staff-members?${query}`);
  expect(options.method).toBe("GET");
  expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
});

it.each([
  ["GET", "/5", 200], ["GET", "/5", 404], ["POST", "", 201], ["POST", "", 409], ["PATCH", "/5", 200], ["PATCH", "/5", 400],
] as const)("forwards staff editor %s %s and preserves status %i", async (method, suffix, status) => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  const body = { name: "Ana", role_label: "", specialty: "Color", ...(method === "POST" ? { user_id: 1 } : {}) };
  const responseBody = status === 409 ? { code: "STAFF_USER_ALREADY_LINKED" } : { id: 5 };
  const fetch = vi.fn().mockResolvedValue(Response.json(responseBody, { status }));
  global.fetch = fetch;
  const handler = { GET, POST, PATCH }[method];
  const response = await handler(new Request(`http://localhost:3000/api/backend/api/v1/staff-members${suffix}`, {
    method, headers: { origin: localOrigin, cookie: "turnero_session=opaque", "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  }), routeContext(["api", "v1", "staff-members", ...(suffix ? ["5"] : [])]));
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual(responseBody);
  const [target, options] = fetch.mock.calls[0];
  expect(target.toString()).toBe(`http://localhost:8080/api/v1/staff-members${suffix}`);
  expect(options.method).toBe(method);
  expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
  if (method !== "GET") expect(new TextDecoder().decode(options.body)).toBe(JSON.stringify(body));
});

it("forwards the authenticated current staff lookup and permits only GET", async () => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  const fetch = vi.fn().mockResolvedValue(Response.json({ staff_member: null }));
  global.fetch = fetch;
  const context = routeContext(["api", "v1", "staff-members", "me"]);
  const response = await GET(new Request("http://localhost:3000/api/backend/api/v1/staff-members/me", { headers: { cookie: "turnero_session=opaque" } }), context);
  expect(await response.json()).toEqual({ staff_member: null });
  const [target, options] = fetch.mock.calls[0];
  expect(target.toString()).toBe("http://localhost:8080/api/v1/staff-members/me");
  expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
  const rejected = await PATCH(new Request("http://localhost:3000/api/backend/api/v1/staff-members/me", { method: "PATCH" }), context);
  expect(rejected.status).toBe(405);
  expect(fetch).toHaveBeenCalledTimes(1);
});


it.each([["GET", 200], ["GET", 404], ["PUT", 204], ["PUT", 400], ["PUT", 401], ["PUT", 404], ["PUT", 409], ["PUT", 503]] as const)("forwards staff services %s with status %i through the real proxy", async (method, status) => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  const requestBody = { service_offering_ids: [20, 30] };
  const responseBody = status === 200 ? [{ id: 20, duration_minutes: 30, price_cents: 1000, status: "INACTIVE" }] : { code: "REJECTED", message: "Rejected" };
  const fetch = vi.fn().mockResolvedValue(status === 204 ? new Response(null, { status }) : Response.json(responseBody, { status }));
  global.fetch = fetch;
  const response = await ({ GET, PUT }[method])(new Request("http://localhost:3000/api/backend/api/v1/staff-members/5/service-offerings", {
    method, headers: { origin: localOrigin, cookie: "turnero_session=opaque", "content-type": "application/json" },
    ...(method === "PUT" ? { body: JSON.stringify(requestBody) } : {}),
  }), routeContext(["api", "v1", "staff-members", "5", "service-offerings"]));
  expect(response.status).toBe(status);
  if (status === 204) expect(await response.text()).toBe("");
  else expect(await response.json()).toEqual(responseBody);
  const [target, options] = fetch.mock.calls[0];
  expect(target.toString()).toBe("http://localhost:8080/api/v1/staff-members/5/service-offerings");
  expect(options.method).toBe(method);
  expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
  if (method === "PUT") expect(new TextDecoder().decode(options.body)).toBe(JSON.stringify(requestBody));
});

it.each([["GET", 200], ["GET", 404], ["PUT", 200], ["PUT", 400], ["PUT", 401], ["PUT", 404], ["PUT", 503]] as const)("forwards staff working hours %s with status %i", async (method, status) => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  const body = [{ day_of_week: "MONDAY", is_available: false, starts_at: null, ends_at: null }];
  const responseBody = status === 200 ? body : { code: "REJECTED", message: "Rejected" };
  const fetch = vi.fn().mockResolvedValue(Response.json(responseBody, { status })); global.fetch = fetch;
  const response = await ({ GET, PUT }[method])(new Request("http://localhost:3000/api/backend/api/v1/staff-members/5/working-hours", {
    method, headers: { origin: localOrigin, cookie: "turnero_session=opaque", "content-type": "application/json" }, ...(method === "PUT" ? { body: JSON.stringify(body) } : {}),
  }), routeContext(["api", "v1", "staff-members", "5", "working-hours"]));
  expect(response.status).toBe(status); expect(await response.json()).toEqual(responseBody);
  const [target, options] = fetch.mock.calls[0];
  expect(target.toString()).toBe("http://localhost:8080/api/v1/staff-members/5/working-hours");
  expect(options.method).toBe(method); expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
  if (method === "PUT") expect(new TextDecoder().decode(options.body)).toBe(JSON.stringify(body));
});

it.each([["GET",200],["GET",404],["DELETE",204],["DELETE",409],["DELETE",404],["DELETE",503],["PATCH",200],["PATCH",401],["PATCH",409]] as const)("forwards professional state/detail %s status %i", async (method,status) => {
  vi.stubEnv("TURNERO_API_BASE_URL","http://localhost:8080");
  const body = {status:"ACTIVE"};
  const returned = status === 409 ? {code:"STAFF_HAS_FUTURE_APPOINTMENTS",message:"Conflict"} : {id:5,status:"ACTIVE"};
  const fetch = vi.fn().mockResolvedValue(status === 204 ? new Response(null,{status}) : Response.json(returned,{status})); global.fetch=fetch;
  const response = await ({GET,DELETE,PATCH}[method])(new Request("http://localhost:3000/api/backend/api/v1/staff-members/5",{
    method,headers:{origin:localOrigin,cookie:"turnero_session=opaque","content-type":"application/json"},...(method==="PATCH"?{body:JSON.stringify(body)}:{})
  }),routeContext(["api","v1","staff-members","5"]));
  expect(response.status).toBe(status);
  if(status !== 204) expect(await response.json()).toEqual(returned);
  const [target,options]=fetch.mock.calls[0];
  expect(target.toString()).toBe("http://localhost:8080/api/v1/staff-members/5");
  expect(options.method).toBe(method); expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
  if(method==="PATCH") expect(new TextDecoder().decode(options.body)).toBe(JSON.stringify(body));
});

it.each([204,404,409,503])("forwards professional removal with status %i through the real handler",async status=>{
  vi.stubEnv("TURNERO_API_BASE_URL","http://localhost:8080");
  const body={code:"INVALID_STATE_TRANSITION",message:"Deactivate first"};
  const fetch=vi.fn().mockResolvedValue(status===204?new Response(null,{status}):Response.json(body,{status})); global.fetch=fetch;
  const response=await DELETE(new Request("http://localhost:3000/api/backend/api/v1/staff-members/5/catalog",{method:"DELETE",headers:{origin:localOrigin,cookie:"turnero_session=opaque"}}),routeContext(["api","v1","staff-members","5","catalog"]));
  expect(response.status).toBe(status);
  if(status!==204) expect(await response.json()).toEqual(body);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [target,options]=fetch.mock.calls[0]; expect(target.toString()).toBe("http://localhost:8080/api/v1/staff-members/5/catalog");
  expect(options.method).toBe("DELETE"); expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
});
it("rejects invalid IDs and unsupported methods on professional removal",async()=>{
  const fetch=vi.fn();global.fetch=fetch;
  expect((await GET(new Request("http://localhost:3000/api/backend/api/v1/staff-members/5/catalog"),routeContext(["api","v1","staff-members","5","catalog"]))).status).toBe(405);
  expect((await DELETE(new Request("http://localhost:3000/api/backend/api/v1/staff-members/me/catalog",{method:"DELETE"}),routeContext(["api","v1","staff-members","me","catalog"]))).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([200, 400, 401, 403, 503])("forwards customer listing with contacts, query parameters, cookie and status %i", async status => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  const body = status === 200 ? { data: [{ id: 1, name: "Ana", phone_number: "+54 (11) 5555-1234", status: "ACTIVE" }],
    page: { number: 2, size: 20, total_elements: 41, total_pages: 3 } } : { code: "REJECTED", message: "Rejected" };
  const fetch = vi.fn().mockResolvedValue(Response.json(body, { status })); global.fetch = fetch;
  const query = "q=%2B54+%2811%29+5555-1234&status=ACTIVE&page=2&size=20&sort=name%2Cdesc";
  const response = await GET(new Request("http://localhost:3000/api/backend/api/v1/customers?" + query, {
    headers: { cookie: "turnero_session=opaque" },
  }), routeContext(["api", "v1", "customers"]));
  expect(response.status).toBe(status); expect(await response.json()).toEqual(body);
  const [target, options] = fetch.mock.calls[0];
  expect(target.toString()).toBe("http://localhost:8080/api/v1/customers?" + query);
  expect(options.method).toBe("GET"); expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
  expect(options.cache).toBe("no-store");
});

it.each([200, 400, 401, 403, 404, 503])("preserves both customer block commands and backend status %i", async status => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  for (const body of [{ public_booking_blocked: true, public_booking_block_reason: "Motivo interno" }, { public_booking_blocked: false }]) {
    const responseBody = status === 200 ? { id: 4, public_booking_blocked: body.public_booking_blocked } : { code: "REJECTED" };
    const fetch = vi.fn().mockResolvedValue(Response.json(responseBody, { status })); global.fetch = fetch;
    const response = await PATCH(new Request("http://localhost:3000/api/backend/api/v1/customers/4", {
      method: "PATCH", headers: { origin: localOrigin, cookie: "turnero_session=opaque", "content-type": "application/json" }, body: JSON.stringify(body),
    }), routeContext(["api", "v1", "customers", "4"]));
    expect(response.status).toBe(status); expect(await response.json()).toEqual(responseBody);
    const [target, options] = fetch.mock.calls[0];
    expect(target.toString()).toBe("http://localhost:8080/api/v1/customers/4");
    expect(options.headers.get("cookie")).toBe("turnero_session=opaque");
    expect(JSON.parse(new TextDecoder().decode(options.body))).toEqual(body);
  }
});
it.each([[403, "CUSTOMER_BOOKING_BLOCKED"], [409, "CUSTOMER_IDENTITY_AMBIGUOUS"]] as const)("preserves public booking rejection %s without private reason", async (status, code) => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  global.fetch = vi.fn().mockResolvedValue(Response.json({ code, message: "Contact the business to arrange your appointment." }, { status }));
  const response = await POST(new Request("http://localhost:3000/api/backend/api/v1/public/businesses/studio/appointments", {
    method: "POST", headers: { origin: localOrigin, "content-type": "application/json" }, body: JSON.stringify({ customer: { email: "a@example.com" } }),
  }), routeContext(["api", "v1", "public", "businesses", "studio", "appointments"]));
  expect(response.status).toBe(status); expect(await response.json()).toEqual({ code, message: "Contact the business to arrange your appointment." });
});
it("forwards combined archive and booking filters through the real BFF", async () => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  const fetch = vi.fn().mockResolvedValue(Response.json({ data: [], page: {} })); global.fetch = fetch;
  const query = "q=Ana&status=INACTIVE&public_booking_blocked=false&page=1&size=20&sort=name%2Casc";
  await GET(new Request("http://localhost:3000/api/backend/api/v1/customers?" + query, { headers: { cookie: "turnero_session=opaque" } }), routeContext(["api", "v1", "customers"]));
  expect(fetch.mock.calls[0][0].toString()).toBe("http://localhost:8080/api/v1/customers?" + query);
  expect(fetch.mock.calls[0][1].headers.get("cookie")).toBe("turnero_session=opaque");
});

 describe("agenda BFF reads", () => {
  it.each([200, 400, 401, 403, 503])("forwards filters, cookie and upstream response %i", async status => {
   vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
   const body = { data: [], page: { number: 1 } };
   const fetch = vi.fn().mockResolvedValue(Response.json(body, { status })); global.fetch = fetch;
   const response = await GET(new Request("http://localhost:3000/api/backend/api/v1/appointments?date=2026-10-20&page=1&status=PENDING%2CCONFIRMED", { headers: { cookie: "turnero_session=opaque" } }), routeContext(["api", "v1", "appointments"]));
   expect(response.status).toBe(status); expect(await response.json()).toEqual(body);
   expect(fetch.mock.calls[0][0].searchParams.get("status")).toBe("PENDING,CONFIRMED");
   expect(fetch.mock.calls[0][1].headers.get("cookie")).toBe("turnero_session=opaque");
  });
  it("cancels the upstream fetch when the incoming read is aborted", async () => {
   vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080"); const controller = new AbortController();
   global.fetch = vi.fn((_url, options) => new Promise<Response>((_resolve, reject) => {
    options!.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    controller.abort();
   }));
   const result = await GET(new Request("http://localhost:3000/api/backend/api/v1/appointments", { signal: controller.signal }), routeContext(["api", "v1", "appointments"]));
   expect(result.status).toBe(504);
  });
 });

describe("appointment detail BFF read", () => {
 it("cancels the detail upstream request when the client aborts", async () => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");const controller=new AbortController();
  global.fetch=vi.fn((_url,options)=>new Promise<Response>((_resolve,reject)=>{options!.signal!.addEventListener("abort",()=>reject(new DOMException("Aborted","AbortError")));controller.abort();}));
  const response=await GET(new Request("http://localhost:3000/api/backend/api/v1/appointments/123",{signal:controller.signal}),routeContext(["api","v1","appointments","123"]));expect(response.status).toBe(504);
 });
 it.each([200,401,403,404,503])("forwards detail and session with status %i", async status => {
  vi.stubEnv("TURNERO_API_BASE_URL", "http://localhost:8080");
  const body={id:123};const fetch=vi.fn().mockResolvedValue(Response.json(body,{status}));global.fetch=fetch;
  const response=await GET(new Request("http://localhost:3000/api/backend/api/v1/appointments/123",{headers:{cookie:"turnero_session=opaque"}}),routeContext(["api","v1","appointments","123"]));
  expect(response.status).toBe(status);expect(await response.json()).toEqual(body);
  expect(fetch.mock.calls[0][0].pathname).toBe("/api/v1/appointments/123");expect(fetch.mock.calls[0][1].headers.get("cookie")).toBe("turnero_session=opaque");
 });
});
