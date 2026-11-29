import { expect, test, type Page } from "@playwright/test";
import { expectAdminViewport } from "./helpers/admin-patterns";

test.use({ timezoneId: "Asia/Tokyo" });

const api = "**/api/backend/api/v1";
const path = "/reservar/barber-studio";
const session = (id: number, slug = "barber-studio") => ({ business: { id: 10, name: "Studio", slug }, customer: { id, name: `Cliente ${id}`, email: null, phone_number: null, status: "ACTIVE", public_booking_blocked: false } });
const item = (name: string | null = "Corte", status = "CONFIRMED") => ({ id: 1, service_offering: { id: name ? 1 : null, name }, staff_member: { id: null, name: null }, starts_at: "2026-11-25T23:45:00-03:00", ends_at: "2026-11-26T00:15:00-03:00", status });
const response = (data = [item()], number = 0, total = 1, pages = 1) => ({ data, page: { number, size: 50, total_elements: total, total_pages: pages } });
const list = (page: Page) => page.getByRole("region", { name: "Mis turnos", exact: true });
const gate = () => { let release!: () => void; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; };
async function setup(page: Page, authenticated = true) {
  const state = { authenticated, id: 7 };
  await page.route("https://accounts.google.com/gsi/client", route => route.fulfill({ contentType: "application/javascript", body: `window.google={accounts:{id:{initialize:o=>window.login=o.callback,renderButton:p=>{let b=document.createElement('button');b.textContent='Continuar con Google';b.onclick=()=>window.login({credential:'mock'});p.appendChild(b)}}}};` }));
  await page.route(`${api}/**`, route => {
    const url = new URL(route.request().url()), endpoint = url.pathname;
    const slug = endpoint.split("/businesses/")[1]?.split("/")[0];
    if (endpoint.endsWith("/booking-profile")) return route.fulfill({ json: { business: { name: "Studio", timezone: "America/Argentina/Buenos_Aires" }, booking_settings: { public_booking_enabled: true, booking_window_days: 7 } } });
    if (endpoint.endsWith("/services")) return route.fulfill({ json: { services: [] } });
    if (endpoint.endsWith("/auth/me")) return route.fulfill(state.authenticated ? { json: session(state.id, slug) } : { status: 401, json: {} });
    if (endpoint.endsWith("/auth/google")) { state.authenticated = true; return route.fulfill({ json: session(state.id, slug) }); }
    if (endpoint.endsWith("/auth/logout")) { state.authenticated = false; return route.fulfill({ status: 204 }); }
    if (endpoint.endsWith("/appointments")) return route.fulfill({ json: response([item(`Turno cuenta ${state.id} ${slug}`)]) });
    return route.fulfill({ status: 404 });
  });
  return state;
}

test("shows only after login, restores on reload and preserves guest booking", async ({ page }) => {
  await setup(page, false); await page.goto(path); await expect(list(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Continuar con Google" }).click();
  await expect(list(page).getByText("Turno cuenta 7 barber-studio")).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" }); await expect(list(page).getByText("Turno cuenta 7 barber-studio")).toBeVisible();
  await expect(page.getByText("La reserva de abajo continúa como invitado.")).toBeVisible();
  await expect(page.getByText("No hay servicios para reservar online")).toBeVisible();
  await expectAdminViewport(page);
});
test("card: null names, every status, business timezone and midnight crossing", async ({ page }, info) => {
  await setup(page);
  const statuses = ["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"];
  await page.route(`${api}/customer/businesses/*/appointments?*`, route => route.fulfill({ json: response(statuses.map((status, index) => ({ ...item(null, status), id: index + 1 }))) }));
  await page.goto(path);
  const cards = list(page).getByRole("article"); await expect(cards).toHaveCount(5);
  await expect(cards.first().getByText("Servicio no disponible")).toBeVisible();
  await expect(cards.first().getByText("Profesional no disponible")).toBeVisible();
  await expect(cards.first().getByText("Miércoles, 25 de noviembre de 2026")).toBeVisible();
  await expect(cards.first().locator("time").first()).toHaveText("23:45");
  await expect(cards.first().locator("time").last()).toHaveText("00:15");
  await expect(cards.first().getByText("(Jueves, 26 de noviembre de 2026)")).toBeVisible();
  for (const label of ["Pendiente", "Confirmado", "Cancelado", "Completado", "No asistió"]) await expect(list(page).getByText(label, { exact: true })).toBeVisible();
  await expectAdminViewport(page);
  await page.screenshot({ path: info.outputPath("customer-appointments.png"), fullPage: true });
});
test("loading, error, retry, pagination and out-of-range page", async ({ page }) => {
  await setup(page); let failing = true; const pending = gate();
  await page.route(`${api}/customer/businesses/*/appointments?*`, async route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get("size")).toBe("50"); expect(url.searchParams.get("sort")).toBe("starts_at,desc");
    if (failing) { await pending.promise; return route.fulfill({ status: 503, json: {} }); }
    return route.fulfill({ json: url.searchParams.get("page") === "0" ? response([item()], 0, 51, 2) : response([], 1, 51, 2) });
  });
  await page.goto(path); await expect(list(page).getByText("Cargando tus turnos…")).toBeVisible(); pending.release();
  await expect(list(page).getByText("No pudimos cargar tus turnos")).toBeVisible();
  failing = false;
  await list(page).getByRole("button", { name: "Reintentar turnos" }).click();
  await expect(list(page).getByText("Corte", { exact: true })).toBeVisible();
  await list(page).getByRole("button", { name: "Siguiente" }).click();
  await expect(list(page).getByText("No hay turnos en esta página")).toBeVisible();
  await expect(list(page).getByText("Corte", { exact: true })).toHaveCount(0);
  await list(page).getByRole("button", { name: "Volver a la primera página" }).click();
  await expect(list(page).getByText("Corte", { exact: true })).toBeVisible();
});
test("empty ownership is distinct from failure", async ({ page }) => {
  await setup(page); await page.route(`${api}/customer/businesses/*/appointments?*`, route => route.fulfill({ json: response([], 0, 0, 0) }));
  await page.goto(path); await expect(list(page).getByText("Todavía no tenés turnos propios en este negocio")).toBeVisible();
  await expect(list(page).getByText("Las reservas realizadas como invitado no aparecen aquí.")).toBeVisible();
  await expect(list(page).getByRole("navigation")).toHaveCount(0);
});
test("appointments 401 expires shared session; 403 remains a recoverable access error", async ({ page }) => {
  await setup(page); let status = 403;
  await page.route(`${api}/customer/businesses/*/appointments?*`, route => route.fulfill({ status, json: {} }));
  await page.goto(path); await expect(list(page).getByText("No tenés acceso a los turnos de este negocio")).toBeVisible();
  await expect(page.getByText("Cliente 7", { exact: true })).toBeVisible(); status = 401;
  await list(page).getByRole("button", { name: "Reintentar turnos" }).click();
  await expect(list(page)).toHaveCount(0); await expect(page.getByText("Tu sesión venció. Volvé a ingresar para continuar.")).toBeVisible();
});
test("logout and another account discard a delayed appointments response", async ({ page }) => {
  const state = await setup(page); const pending = gate(); let started!: () => void;
  const requested = new Promise<void>(resolve => { started = resolve; }); let first = true;
  await page.route(`${api}/customer/businesses/*/appointments?*`, async route => {
    if (!first) return route.fallback(); first = false; started(); await pending.promise;
    await route.fulfill({ json: response([item("Turno anterior secreto")]) }).catch(() => {});
  });
  await page.goto(path); await requested;
  await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
  await expect(list(page)).toHaveCount(0); state.id = 8;
  await page.getByRole("button", { name: "Continuar con Google" }).click();
  await expect(list(page).getByText("Turno cuenta 8 barber-studio")).toBeVisible(); pending.release();
  await expect(page.getByText("Turno anterior secreto")).toHaveCount(0);
  await expect(list(page).getByText("Turno cuenta 8 barber-studio")).toBeVisible();
});
test("business switch discards a delayed response", async ({ page }) => {
  await setup(page); const pending = gate(); let started!: () => void;
  const requested = new Promise<void>(resolve => { started = resolve; });
  await page.route(`${api}/customer/businesses/barber-studio/appointments?*`, async route => { started(); await pending.promise; await route.fulfill({ json: response([item("Negocio anterior secreto")]) }).catch(() => {}); });
  await page.goto(path); await requested; await page.goto("/reservar/otro-negocio");
  await expect(list(page).getByText("Turno cuenta 7 otro-negocio")).toBeVisible(); pending.release();
  await expect(page.getByText("Negocio anterior secreto")).toHaveCount(0);
});
test("account refresh removes previous appointments before another login", async ({ page }) => {
  const state = await setup(page); await page.goto(path);
  await expect(list(page).getByText("Turno cuenta 7 barber-studio")).toBeVisible();
  state.id = 8;
  await page.getByRole("button", { name: "Actualizar cuenta" }).click();
  await expect(list(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Continuar con Google" }).click();
  await expect(list(page).getByText("Turno cuenta 8 barber-studio")).toBeVisible();
  await expect(page.getByText("Turno cuenta 7 barber-studio")).toHaveCount(0);
});
test("appointments remain available with business-local dates when public booking is disabled", async ({ page }) => {
  await setup(page);
  await page.route(`${api}/public/businesses/*/booking-profile`, route => route.fulfill({ status: 403, json: { code: "FORBIDDEN" } }));
  await page.goto(path);
  const card = list(page).getByRole("article");
  await expect(card.getByRole("heading", { name: "Turno cuenta 7 barber-studio" })).toBeVisible();
  await expect(card.getByText("Miércoles, 25 de noviembre de 2026")).toBeVisible();
  await expect(card.locator("time").first()).toHaveText("23:45");
  await expect(card.locator("time").last()).toHaveText("00:15");
  await expect(card.getByText("(Jueves, 26 de noviembre de 2026)")).toBeVisible();
});
