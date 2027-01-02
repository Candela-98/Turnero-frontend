import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectAdminNotice, expectAdminViewport } from "./helpers/admin-patterns";

const statuses = ["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"] as const;
const appointments = Array.from({ length: 106 }, (_, index) => ({
  id: index + 1, customer_id: index + 1, staff_member_id: index === 105 ? 999 : index % 3 + 1, service_offering_id: 1,
  starts_at: `2026-10-20T${index === 105 ? "23:30" : index < 2 ? "07:15" : "14:00"}:00-03:00`,
  ends_at: index === 105 ? "2026-10-21T00:30:00-03:00" : `2026-10-20T${index < 2 ? "08:15" : "15:00"}:00-03:00`,
  duration_minutes: 60, price_cents: 5000, status: statuses[index % 5], source: "ADMIN", customer_notes: null, internal_notes: null, cancellation_reason: null,
  customer: { id: index + 1, name: `Cliente ${index + 1}`, available: true, status: "ACTIVE" },
  staff_member: { id: index === 105 ? 999 : index % 3 + 1, name: index === 105 ? "Profesional histórico eliminado" : `Profesional ${index % 3 + 1}`, available: true, status: index === 105 ? "INACTIVE" : "ACTIVE", deleted_at: index === 105 ? "2026-10-19T10:00:00-03:00" : null },
  service_offering: { id: 1, name: "Corte y cuidado", available: true, status: "INACTIVE" },
}));
function filterTrigger(page: Page) { return page.getByRole("button",{name:page.viewportSize()!.width<768 ? /^Estado/ : /^Profesional:/}); }
function list(page: Page) { return page.getByTestId(page.viewportSize()!.width < 768 ? "mobile-agenda-list" : "desktop-agenda-board"); }
async function expectSavedCard(page: Page, id: number) {
  const card = list(page).locator(`[data-appointment-id="${id}"]`);
  await expect(list(page).locator(`[data-appointment-link="${id}"]`)).toBeFocused();
  await expect.poll(() => card.evaluate(el =>
    el.getAnimations().find(animation => animation.id === "saved-appointment")?.effect?.getTiming().duration,
  )).toBe(2000);
}

async function expectCardUncovered(page: Page, id: number) {
  const card = list(page).locator(`[data-appointment-id="${id}"]`);
  await expect(card).toBeInViewport({ ratio: 0.99 });
  await expect.poll(() => card.evaluate(el => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return [left + 12, right - 12].every(x => [top + 12, bottom - 12].every(y =>
      el.contains(document.elementFromPoint(x, y))));
  })).toBe(true);
}

async function session(page: Page, expired = false) {
  await page.route("**/api/backend/api/v1/auth/me", route => route.fulfill({ status: expired ? 401 : 200, json: expired ? { code: "UNAUTHORIZED" } : {
    business: { id: 10, name: "Barber Studio", onboarding_status: "READY", slug: "barber-studio" },
    user: { avatar_url: null, email: "owner@example.com", id: 1, name: "Owner", role: "OWNER" },
  } }));
}
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-10-21T01:00:00Z") });
  await session(page);
  await page.route("**/api/backend/api/v1/business-hours",route=>route.fulfill({json:{data:["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"].map((day,index)=>({id:index+1,day_of_week:day,is_closed:false,opens_at:"09:00",closes_at:"18:00"}))}}));
  await page.route("**/api/backend/api/v1/booking-settings", route => route.fulfill({ json: { slot_interval_minutes: 30 } }));
  await page.route("**/api/backend/api/v1/business", route => route.fulfill({ json: { id: 10, name: "Barber Studio", timezone: "America/Argentina/Buenos_Aires" } }));
  await page.route("**/api/backend/api/v1/staff-members?*", route => {
    const params = new URL(route.request().url()).searchParams; const number = Number(params.get("page"));
    const all = Array.from({ length: 102 }, (_, i) => ({ id: i + 1, name: `Profesional ${i + 1}`, status: i > 2 ? "INACTIVE" : "ACTIVE" }));
    return route.fulfill({ json: { data: all.slice(number * 100, (number + 1) * 100), page: { number, size: 100, total_elements: 102, total_pages: 2 } } });
  });
  await page.route("**/api/backend/api/v1/appointments?*", route => {
    const params = new URL(route.request().url()).searchParams; const number = Number(params.get("page"));
    const data = params.get("date") === "2026-10-20" ? appointments.filter(a => (!params.has("status") || a.status === params.get("status")) && (!params.has("staff_member_id") || String(a.staff_member_id) === params.get("staff_member_id"))) : [];
    return route.fulfill({ json: { data: data.slice(number * 100, (number + 1) * 100), page: { number, size: 100, total_elements: data.length, total_pages: Math.ceil(data.length / 100) } } });
  });
});
test("loads every page, all statuses, overlapping slots and historical professionals", async ({ page }, info) => {
  await page.goto("/agenda"); const results = list(page);
  await expect(results.getByTestId("agenda-appointment")).toHaveCount(106);
  for (const label of ["Pendiente", "Confirmado", "Cancelado", "Completado", "Ausente"]) await expect(results.getByText(label, { exact: true }).first()).toBeVisible();
  await expect(results.getByText("Cliente 1", { exact: true })).toBeVisible();
  await expect(results.getByText("Cliente 2", { exact: true })).toBeVisible();
  await expect(results.getByText("(+1 día)", { exact: false }).first()).toHaveText(/23:30.*00:30.*\(\+1 día\)/);
  await expect(page.getByRole("button", { name: "Nuevo turno" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Consultar disponibilidad" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Semana", exact: true })).toHaveCount(0);
  await expectAdminViewport(page);
  await page.screenshot({ path: info.outputPath("agenda-real.png"), fullPage: false });
});
test("applies desktop filters immediately, keeps mobile drafts and searches the full catalog", async ({ page }) => {
  if(page.viewportSize()!.width<768){
    await page.goto("/agenda?date=2026-10-20");await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
    await filterTrigger(page).click();const dialog=page.getByRole("dialog");
    await dialog.getByRole("radio",{name:"Pendiente",exact:true}).check();await dialog.getByRole("button",{name:"Cerrar filtros"}).click();
    await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
    await page.getByRole("button",{name:"Buscar profesional",exact:true}).click();
    await dialog.getByRole("searchbox",{name:"Buscar profesional"}).fill("102");
    await expect(dialog.getByRole("radio",{name:/Profesional 102/})).toBeVisible();
    await dialog.getByRole("searchbox",{name:"Buscar profesional"}).fill("histórico");
    await dialog.getByRole("radio",{name:/Profesional histórico eliminado/}).click();
    await expect(page).toHaveURL(/staff=999/);await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(1);
    await page.getByTestId("agenda-professionals").getByRole("radio",{name:"Todos",exact:true}).click();
    await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
    await filterTrigger(page).click();await dialog.getByRole("radio",{name:"Ausente",exact:true}).check();await dialog.getByRole("button",{name:"Aplicar filtros"}).click();
    await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(21);
    await page.getByRole("button",{name:"Día siguiente"}).click();await expect(page).toHaveURL(/date=2026-10-21.*status=NO_SHOW/);
    await expect(page.getByText("No hay coincidencias",{exact:true})).toBeVisible();
    await page.getByRole("button",{name:"Ir a hoy",exact:true}).click();
    await expect(page.getByLabel("Fecha",{exact:true})).toHaveValue("2026-10-20");
    await filterTrigger(page).click();await dialog.getByRole("button",{name:"Limpiar",exact:true}).click();await dialog.getByRole("button",{name:"Aplicar filtros"}).click();
    await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);return;
  }

  await page.goto("/agenda?date=2026-10-20"); await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
  await filterTrigger(page).click();const dialog=page.getByRole("dialog",{name:"Elegir profesional"});
  await dialog.getByRole("searchbox",{name:"Buscar profesional"}).fill("102");
  await expect(dialog.getByRole("radio",{name:"Profesional 102 · Inactivo",exact:true})).toBeVisible();
  await page.keyboard.press("Escape");await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
  await filterTrigger(page).click();await dialog.getByRole("searchbox",{name:"Buscar profesional"}).fill("histórico");
  await dialog.getByRole("radio",{name:"Profesional histórico eliminado · Eliminado",exact:true}).click();
  await expect(dialog).toHaveCount(0);await expect(page).toHaveURL(/staff=999/);await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(1);
  await page.getByRole("button",{name:"Quitar filtro de profesional"}).click();await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
  await page.getByRole("combobox",{name:"Estado",exact:true}).selectOption("NO_SHOW");
  await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(21);
  await page.getByRole("button",{name:"Día siguiente"}).click();await expect(page).toHaveURL(/date=2026-10-21.*status=NO_SHOW/);
  await expect(page.getByText("No hay coincidencias",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:/^(Ir a hoy|Hoy)$/}).click();await expect(page.getByLabel("Fecha",{exact:true})).toHaveValue("2026-10-20");
  await page.getByRole("button",{name:"Limpiar filtros",exact:true}).click();await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
});
test("navigates month/year boundaries, uses date picker and preserves empty state shell", async ({ page }, info) => {
  await page.goto("/agenda?date=2026-12-31");
  const today=page.getByRole("button",{name: /^(Ir a hoy|Hoy)$/});
  await expect(today).not.toHaveAttribute("aria-current");
  await expect(page.getByText("No hay turnos este día", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Día siguiente" }).click(); await expect(page.getByLabel("Fecha", { exact: true })).toHaveValue("2027-01-01");
  await page.getByRole("button", { name: "Día anterior" }).click(); await expect(page.getByLabel("Fecha", { exact: true })).toHaveValue("2026-12-31");
  await page.getByLabel("Fecha", { exact: true }).fill("2026-11-01"); await expect(page).toHaveURL(/date=2026-11-01/);
  await expect(page.getByRole("heading", { name: "Agenda", exact: true })).toBeVisible();
  await today.click();await expect(page.getByLabel("Fecha",{exact:true})).toHaveValue("2026-10-20");
  await expect(today).toHaveAttribute("aria-current","date");await expect(today).toBeEnabled();
  await expect(today).toHaveClass(/bg-primary-fixed/);await expect(today).toHaveClass(/text-primary/);
  await page.getByRole("button",{name:"Día siguiente"}).click();await expect(today).not.toHaveAttribute("aria-current");
  await expect(today).toHaveClass(/border-outline/);
  await page.getByLabel("Fecha",{exact:true}).fill("2026-10-20");await expect(today).toHaveAttribute("aria-current","date");
  await page.screenshot({path:info.outputPath("agenda-today-selected.png"),fullPage:false});
  await expectAdminViewport(page);
});
test("hides partial results on intermediate failure and retries the whole day", async ({ page }) => {
  let fail = true;
  await page.route("**/api/backend/api/v1/appointments?*", async route => {
    const number = Number(new URL(route.request().url()).searchParams.get("page"));
    if (number === 1 && fail) return route.fulfill({ status: 503, json: { message: "Unavailable" } });
    return route.fallback();
  });
  await page.goto("/agenda"); await expect(page.getByText("No pudimos cargar la agenda completa.", { exact: false })).toBeVisible();
  await expect(list(page)).toHaveCount(0); fail = false;
  await page.getByRole("button", { name: "Reintentar agenda" }).click(); await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
});
test("shows loading and ignores late responses from an older date", async ({ page }) => {
  let release!: () => void; const delayed = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/backend/api/v1/appointments?*", async route => {
    if (new URL(route.request().url()).searchParams.get("date") === "2026-10-19") await delayed;
    await route.fallback();
  });
  await page.goto("/agenda?date=2026-10-19"); await expect(page.getByRole("status", { name: "Cargando agenda completa" })).toBeVisible();
  await page.getByRole("button", { name: "Día siguiente" }).click();
  await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106); release();
  await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
});
test("retains agenda when the staff selector fails and offers retry", async ({ page }) => {
  let fail = true;
  await page.route("**/api/backend/api/v1/staff-members?*", route => fail ? route.fulfill({ status: 503, json: {} }) : route.fallback());
  await page.goto("/agenda"); await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
  await expect(page.getByRole("button", { name: "Reintentar selector" })).toBeVisible(); fail = false;
  await page.getByRole("button", { name: "Reintentar selector" }).click(); await expect(page.getByRole("button", { name: "Reintentar selector" })).toHaveCount(0);
});
test("403 preserves the valid session and shell", async ({ page }) => {
  await page.route("**/api/backend/api/v1/appointments?*", route => route.fulfill({ status: 403, json: { code: "FORBIDDEN" } }));
  await page.goto("/agenda"); await expect(page.getByText("No tenés acceso a la agenda.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Agenda", exact: true })).toBeVisible(); await expect(page).toHaveURL(/agenda/);
});
test("401 recovers the session through auth me and redirects when expired", async ({ page }) => {
  await page.route("**/api/backend/api/v1/appointments?*", async route => { await session(page, true); await route.fulfill({ status: 401, json: { code: "UNAUTHORIZED" } }); });
  await page.goto("/agenda"); await expect(page).toHaveURL(/login/);
});
test("keyboard filters and accessibility", async ({ page }) => {
  await page.goto("/agenda?date=2026-10-21"); await expect(page.getByText("No hay turnos este día", { exact: true })).toBeVisible();
  await filterTrigger(page).focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible(); await page.keyboard.press("Escape");
  await expect(filterTrigger(page)).toBeFocused();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze(); expect(results.violations).toEqual([]);
});

test("contains wide grids, wraps long names and keeps the last mobile card above navigation", async ({ page }, info) => {
  const longName = "Profesional con nombre y apellido muy extensos ".repeat(3);
  await page.route("**/api/backend/api/v1/appointments?*", route => {
    const data = appointments.slice(0, 8).map((a, i) => ({ ...a, staff_member_id: i + 1000, customer: { ...a.customer, name: "Cliente con un nombre muy extenso ".repeat(4) }, staff_member: { ...a.staff_member, id: i + 1000, name: `${longName} ${i}` } }));
    return route.fulfill({ json: { data, page: { number: 0, size: 100, total_elements: 8, total_pages: 1 } } });
  });
  await page.goto("/agenda"); const results = list(page);
  await expect(results.getByTestId("agenda-appointment")).toHaveCount(8);
  await expectAdminViewport(page);
  if (page.viewportSize()!.width >= 768) {
    expect(await results.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
    const axis=results.getByTestId("agenda-time-axis"); const axisX=(await axis.boundingBox())!.x;
    await results.evaluate(element=>{element.scrollLeft=300;});
    expect(await results.evaluate(element=>element.scrollLeft)).toBeGreaterThan(0);
    expect((await axis.boundingBox())!.x).toBeCloseTo(axisX,0);
  } else {
    const last = results.getByTestId("agenda-appointment").last(); await last.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const card = (await last.boundingBox())!;
    const nav = (await page.getByRole("navigation", { name: "Navegación principal" }).boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(nav.y);
  }
  await page.screenshot({ path: info.outputPath("agenda-long-names.png"), fullPage: false });
});

test("uses a proportional timeline, stable columns, historical badges and a live now marker", async ({ page }, info) => {
  const data = [
    { ...appointments[0], id: 800, starts_at:"2026-10-20T09:00:00-03:00",ends_at:"2026-10-20T10:00:00-03:00",staff_member_id:8,staff_member:{...appointments[0].staff_member,id:8,name:"Zoe",status:"INACTIVE",deleted_at:null}},
    { ...appointments[1], id: 801, starts_at:"2026-10-20T09:00:00-03:00",ends_at:"2026-10-20T09:30:00-03:00",staff_member_id:9,staff_member:{...appointments[1].staff_member,id:9,name:"Ana",status:"ACTIVE",deleted_at:null}},
    { ...appointments[2], id: 802, starts_at:"2026-10-20T09:30:00-03:00",ends_at:"2026-10-20T10:00:00-03:00",staff_member_id:9,staff_member:{...appointments[2].staff_member,id:9,name:"Ana",status:"ACTIVE",deleted_at:null}},
    { ...appointments[3], id: 803, starts_at:"2026-10-20T16:00:00-03:00",ends_at:"2026-10-20T16:30:00-03:00",staff_member_id:10,staff_member:{...appointments[3].staff_member,id:10,name:"Lucas",status:"INACTIVE",deleted_at:"2026-10-19T12:00:00-03:00"}},
  ];
  await page.clock.setFixedTime(new Date("2026-10-20T12:15:00Z"));
  await page.route("**/api/backend/api/v1/appointments?*", route => route.fulfill({ json: { data, page:{number:0,size:100,total_elements:4,total_pages:1} } }));
  await page.goto("/agenda"); await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(4);
  await expect(page.getByRole("heading", {name:/martes, 20 de octubre de 2026/i})).toBeVisible();
  await expect(list(page).getByText("Inactivo",{exact:true})).toBeVisible(); await expect(list(page).getByText("Eliminado",{exact:true})).toBeVisible();
  if(page.viewportSize()!.width>=768) {
    const board=list(page);
    await expect(board.getByTestId("agenda-professional-header")).toHaveText(["Ana","LucasEliminado","ZoeInactivo"]);
    const hour=board.locator('[data-testid="agenda-positioned-appointment"]').filter({has:page.locator('[data-appointment-id="800"]')});
    const half=board.locator('[data-testid="agenda-positioned-appointment"]').filter({has:page.locator('[data-appointment-id="801"]')});
    expect((await hour.boundingBox())!.height).toBeCloseTo((await half.boundingBox())!.height*2,0);
    expect((await hour.boundingBox())!.y).toBeCloseTo((await half.boundingBox())!.y,0);
    await expect(board.locator('[data-appointment-id="800"]').getByText("Zoe",{exact:true})).toHaveCount(0);
    const header=board.getByTestId("agenda-professional-headers"); const before=(await header.boundingBox())!.y;
    await board.evaluate(element => {element.scrollTop=120;element.scrollLeft=120;});
    expect(await board.evaluate(element=>element.scrollTop)).toBeGreaterThan(0);
    expect((await header.boundingBox())!.y).toBeCloseTo(before,0);
    expect(await board.getByTestId("agenda-time-axis").evaluate(element=>getComputedStyle(element).position)).toBe("sticky");
    await expect(board.getByTestId("agenda-now-line")).toHaveAttribute("aria-label","Hora actual 09:15");
  } else await expect(list(page).getByRole("note",{name:"Hora actual 09:15"})).toBeVisible();
  if(page.viewportSize()!.width>=768) await list(page).evaluate(element=>{element.scrollTop=0;element.scrollLeft=0;});
  await page.screenshot({path:info.outputPath("agenda-timeline.png"),fullPage:false});
  const results=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa"]).analyze();expect(results.violations).toEqual([]);
  await page.clock.setFixedTime(new Date("2026-10-20T12:16:00Z"));
  await page.clock.runFor(1000);
  await expect(list(page).getByRole("note",{name:"Hora actual 09:16"})).toHaveCount(1);
  await page.getByRole("button",{name:"Día siguiente"}).click();
  await expect(list(page).getByRole("note",{name:/Hora actual/})).toHaveCount(0);
});

for (const interval of [15,30,45,60]) {
  test(`renders the configured ${interval} minute interval without snapping appointments`, async ({page},info) => {
    await page.route("**/api/backend/api/v1/booking-settings",route=>route.fulfill({json:{slot_interval_minutes:interval}}));
    const data=[
      {...appointments[0],id:901,starts_at:"2026-10-20T09:10:00-03:00",ends_at:"2026-10-20T09:40:00-03:00"},
      {...appointments[0],id:902,starts_at:"2026-10-20T09:45:00-03:00",ends_at:"2026-10-20T10:45:00-03:00"},
    ];
    await page.route("**/api/backend/api/v1/appointments?*",route=>route.fulfill({json:{data,page:{number:0,size:100,total_elements:2,total_pages:1}}}));
    await page.goto("/agenda"); await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(2);
    const axis=page.getByTestId("agenda-time-axis"); await expect(axis).toHaveAttribute("data-slot-interval",String(interval));
    const ticks=axis.getByTestId("agenda-time-tick"); await expect(ticks.first()).toHaveText({15:"08:45",30:"08:30",45:"08:15",60:"08:00"}[interval]!);
    await expect(ticks.nth(1)).toHaveText({15:"09:00",30:"09:00",45:"09:00",60:"09:00"}[interval]!);
    await expect(list(page).getByText("09:10 – 09:40")).toBeVisible();
    if(page.viewportSize()!.width>=768) {
      const first=page.getByTestId("agenda-positioned-appointment").filter({has:page.locator('[data-appointment-id="901"]')});
      const second=page.getByTestId("agenda-positioned-appointment").filter({has:page.locator('[data-appointment-id="902"]')});
      const firstBox=(await first.boundingBox())!;const secondBox=(await second.boundingBox())!;
      expect(firstBox.height).toBeCloseTo(120,0);expect(secondBox.height).toBeCloseTo(240,0);
      expect(firstBox.y-(await ticks.first().boundingBox())!.y).toBeCloseTo((interval+10)*4,0);
      expect(secondBox.y-firstBox.y).toBeCloseTo(140,0);
    }
    await expectAdminViewport(page); await page.screenshot({path:info.outputPath(`agenda-slot-${interval}.png`),fullPage:false});
  });
}

test("waits for the configured interval instead of displaying a provisional grid",async ({page})=>{
  let release!:()=>void;const pending=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/api/backend/api/v1/booking-settings",async route=>{await pending;await route.fulfill({json:{slot_interval_minutes:45}});});
  await page.goto("/agenda");await expect(page.getByRole("status",{name:"Cargando agenda completa"})).toBeVisible();
  await expect(list(page)).toHaveCount(0);release();
  await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
  await expect(page.getByTestId("agenda-time-axis")).toHaveAttribute("data-slot-interval","45");
});

for(const invalid of [false,true]) {
  test(`retries ${invalid?"an invalid":"a failed"} interval read without falling back to 30`,async ({page})=>{
    let fail=true;
    await page.route("**/api/backend/api/v1/booking-settings",route=>fail?route.fulfill({status:invalid?200:503,json:invalid?{slot_interval_minutes:0}: {message:"Unavailable"}}):route.fulfill({json:{slot_interval_minutes:15}}));
    await page.goto("/agenda");await expect(page.getByText("No pudimos cargar el intervalo de agenda.",{exact:false})).toBeVisible();
    await expect(list(page)).toHaveCount(0);fail=false;
    await page.getByRole("button",{name:"Reintentar intervalo"}).click();
    await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
    await expect(page.getByTestId("agenda-time-axis")).toHaveAttribute("data-slot-interval","15");
  });
}

test("interval permission errors preserve the shell and valid session",async ({page})=>{
  await page.route("**/api/backend/api/v1/booking-settings",route=>route.fulfill({status:403,json:{code:"FORBIDDEN"}}));
  await page.goto("/agenda");await expect(page.getByText("No tenés acceso a la agenda.")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Agenda",exact:true})).toBeVisible();await expect(page).toHaveURL(/agenda/);
});

test("changing the admin interval updates the agenda on return without a full reload",async ({page})=>{
  let interval=30;let reads=0;
  const settings=()=>({slot_interval_minutes:interval,public_booking_enabled:true,requires_customer_login:false,
    booking_window_days:30,min_notice_hours:0,cancellation_notice_hours:0,manual_confirmation_enabled:true,
    whatsapp_reminders_enabled:false,created_at:"2026-10-20T12:00:00Z",updated_at:"2026-10-20T12:00:00Z"});
  await page.route("**/api/backend/api/v1/booking-settings",async route=>{
    if(route.request().method()==="PATCH") interval=route.request().postDataJSON().slot_interval_minutes;
    else reads++;
    await route.fulfill({json:settings()});
  });
  await page.goto("/agenda");await expect(page.getByTestId("agenda-time-axis")).toHaveAttribute("data-slot-interval","30");
  if(page.viewportSize()!.width<768) {
    await page.getByRole("link",{name:"Más",exact:true}).click();
    await page.getByRole("link",{name:"Configuración Ajustá los datos y reglas del negocio."}).click();
  } else await page.getByRole("link",{name:"Configuración",exact:true}).click();
  await page.getByRole("link",{name:"Configurar reglas de reserva"}).click();
  await page.getByLabel("Intervalo de agenda",{exact:true}).selectOption("45");
  await page.getByRole("button",{name:"Guardar cambios",exact:true}).click();
  await expect(page.getByRole("button",{name:"Guardar cambios",exact:true})).toBeDisabled();
  await expect(page.getByText("Las reglas de reserva están actualizadas.")).toBeVisible();
  await page.getByRole("link",{name:"Agenda",exact:true}).click();
  await expect(page.getByTestId("agenda-time-axis")).toHaveAttribute("data-slot-interval","45");
  await expect.poll(()=>reads).toBeGreaterThanOrEqual(3);
  await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
});

test("shows one configured slot of gray context on each side and uses the selected weekday schedule",async({page},info)=>{
  await page.clock.setFixedTime(new Date("2026-10-20T12:15:00Z"));
  await page.route("**/api/backend/api/v1/business-hours",route=>route.fulfill({json:{data:["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"].map((day,index)=>({id:index+1,day_of_week:day,is_closed:day==="WEDNESDAY",opens_at:day==="WEDNESDAY"?null:"09:00",closes_at:day==="WEDNESDAY"?null:"18:00"}))}}));
  await page.route("**/api/backend/api/v1/appointments?*",route=>{
    const date=new URL(route.request().url()).searchParams.get("date");
    const data=[{...appointments[0],starts_at:`${date}T09:00:00-03:00`,ends_at:`${date}T09:30:00-03:00`}];
    return route.fulfill({json:{data,page:{number:0,size:100,total_elements:1,total_pages:1}}});
  });
  await page.goto("/agenda");await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(1);
  await expect(page.getByTestId("agenda-business-hours")).toContainText("09:00–18:00");
  const ticks=page.getByTestId("agenda-time-tick");await expect(ticks.first()).toHaveText("08:30");await expect(ticks.last()).toHaveText("18:30");
  const bands=page.getByTestId("agenda-outside-hours");await expect(bands).toHaveCount(2);
  await expect(bands.first()).toHaveAttribute("data-start-minute","510");await expect(bands.first()).toHaveAttribute("data-end-minute","540");
  await expect(bands.last()).toHaveAttribute("data-start-minute","1080");await expect(bands.last()).toHaveAttribute("data-end-minute","1110");
  if(page.viewportSize()!.width>=768) {
    const board=list(page);const headers=board.getByTestId("agenda-professional-headers");
    await expect.poll(()=>board.evaluate(element=>element.scrollTop)).toBe(120);
    const opening=ticks.filter({hasText:"09:00"});
    expect((await opening.boundingBox())!.y).toBeCloseTo((await headers.boundingBox())!.y+(await headers.boundingBox())!.height,0);
    expect((await bands.first().boundingBox())!.y+(await bands.first().boundingBox())!.height).toBeLessThanOrEqual((await headers.boundingBox())!.y+(await headers.boundingBox())!.height);
    await page.screenshot({path:info.outputPath("agenda-opening.png"),fullPage:false});
    await board.evaluate(element=>{element.scrollTop=0;});
    await expect(bands.first()).toBeInViewport();
    // A clock update must not reset a user's scroll position.
    await page.clock.setFixedTime(new Date("2026-10-20T12:16:00Z"));await page.clock.runFor(1000);
    await expect.poll(()=>board.evaluate(element=>element.scrollTop)).toBe(0);
  }
  await expectAdminViewport(page);await page.screenshot({path:info.outputPath("agenda-hours-context.png"),fullPage:false});
  if(page.viewportSize()!.width>=768){
    const board=list(page);await board.scrollIntoViewIfNeeded();await board.evaluate(element=>{element.scrollTop=element.scrollHeight;});
    await expect(bands.last()).toBeInViewport();await expect(board.getByTestId("agenda-professional-headers")).toBeInViewport();
    // The label at the terminal boundary belongs to the gray context too.
    expect(await bands.last().evaluate(element => (element as HTMLElement).offsetTop + (element as HTMLElement).offsetHeight)).toBe(await board.getByTestId("agenda-professional-column").first().evaluate(element => element.clientHeight));
    const axis=board.getByTestId("agenda-time-axis");
    expect(await axis.locator('[aria-hidden="true"]').last().evaluate(element=>(element as HTMLElement).offsetTop+(element as HTMLElement).offsetHeight)).toBe(await axis.evaluate(element=>element.clientHeight));
    await page.screenshot({path:info.outputPath("agenda-hours-bottom.png"),fullPage:false});
  }
  await page.getByRole("button",{name:"Día siguiente"}).click();
  await expect(page.getByTestId("agenda-business-hours")).toContainText("Negocio cerrado en esta fecha");
  await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(1);
  await expect(page.getByTestId("agenda-outside-hours")).toHaveCount(1);
  if(page.viewportSize()!.width>=768) expect(await list(page).evaluate(element=>element.scrollTop)).toBe(0);
});

test("retries failed hours without rendering a guessed opening window",async({page})=>{
  let fail=true;
  await page.route("**/api/backend/api/v1/business-hours",route=>fail?route.fulfill({status:503,json:{}}):route.fallback());
  await page.goto("/agenda");await expect(page.getByText("No pudimos cargar los horarios del negocio.",{exact:false})).toBeVisible();
  await expect(list(page)).toHaveCount(0);fail=false;await page.getByRole("button",{name:"Reintentar horarios"}).click();
  await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
});

test("explains an empty closed date",async({page})=>{
  await page.route("**/api/backend/api/v1/business-hours",route=>route.fulfill({json:{data:["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"].map((day,index)=>({id:index+1,day_of_week:day,is_closed:true,opens_at:null,closes_at:null}))}}));
  await page.goto("/agenda?date=2026-10-21");await expect(page.getByText("El negocio está cerrado en esta fecha.")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Agenda",exact:true})).toBeVisible();
});

test("saved business hours update the agenda when returning from settings",async({page})=>{
  let opening="09:00";
  await page.clock.setFixedTime(new Date("2026-10-20T12:15:00Z"));
  await page.route("**/api/backend/api/v1/business-hours",async route=>{
    if(route.request().method()==="PUT") opening=route.request().postDataJSON().hours.find((day:{day_of_week:string})=>day.day_of_week==="TUESDAY").opens_at;
    await route.fulfill({json:{data:["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"].map((day,index)=>({id:index+1,day_of_week:day,is_closed:false,opens_at:day==="TUESDAY"?opening:"09:00",closes_at:"18:00"}))}});
  });
  await page.goto("/agenda");await expect(page.getByTestId("agenda-business-hours")).toContainText("09:00–18:00");
  if(page.viewportSize()!.width<768){
    await page.getByRole("link",{name:"Más",exact:true}).click();
    await page.getByRole("link",{name:"Configuración Ajustá los datos y reglas del negocio."}).click();
  }else await page.getByRole("link",{name:"Configuración",exact:true}).click();
  await page.locator('a[href="/configuracion/horarios"]').click();
  await page.getByLabel("Martes: apertura").fill("10:00");
  await page.getByRole("button",{name:"Guardar cambios",exact:true}).click();
  await expect(page.getByText("Los horarios del negocio están actualizados.")).toBeVisible();
  await page.getByRole("link",{name:"Agenda",exact:true}).click();
  await expect(page.getByTestId("agenda-business-hours")).toContainText("10:00–18:00");
});

test("mobile keeps compact date and filters in view and groups simultaneous appointments",async({page},info)=>{
  const data=[
    {...appointments[0],id:1001,starts_at:"2026-10-20T09:00:00-03:00",ends_at:"2026-10-20T09:30:00-03:00"},
    {...appointments[1],id:1002,starts_at:"2026-10-20T09:00:00-03:00",ends_at:"2026-10-20T10:00:00-03:00",customer:{...appointments[1].customer,name:"María de los Ángeles Fernández de la Torre"}},
    ...Array.from({length:12},(_,index)=>({...appointments[0],id:1100+index,starts_at:`2026-10-20T${String(10+index).padStart(2,"0")}:00:00-03:00`,ends_at:`2026-10-20T${String(10+index).padStart(2,"0")}:30:00-03:00`})),
  ];
  await page.route("**/api/backend/api/v1/appointments?*",route=>route.fulfill({json:{data,page:{number:0,size:100,total_elements:data.length,total_pages:1}}}));
  await page.goto("/agenda?date=2026-10-20");
  await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(14);
  if(page.viewportSize()!.width>=768){await expect(page.getByTestId("agenda-context-bar")).toHaveCSS("position","static");await expectAdminViewport(page);await page.screenshot({path:info.outputPath("agenda-desktop-regression.png"),fullPage:false});return;}
  await expect(page.getByText("Agenda del negocio",{exact:true})).toBeVisible();
  await expect(page.getByText("Agenda de hoy",{exact:true})).toHaveCount(0);
  const results=list(page),bar=page.getByTestId("agenda-context-bar");
  const groups=results.getByTestId("agenda-time-group");await expect(groups).toHaveCount(13);
  await expect(groups.first().getByTestId("agenda-appointment")).toHaveCount(2);
  expect((await results.getByTestId("agenda-appointment").first().boundingBox())!.y).toBeLessThan(370);
  await expect(results.getByText("María de los Ángeles Fernández de la Torre",{exact:true})).toBeVisible();
  await expectAdminViewport(page);await page.screenshot({path:info.outputPath("agenda-mobile-compact.png"),fullPage:false});
  await page.evaluate(()=>window.scrollTo(0,650));
  await expect(page.getByRole("button",{name: /^(Ir a hoy|Hoy)$/})).toBeInViewport();
  await expect(filterTrigger(page)).toBeInViewport();
  const header=page.locator('header').filter({hasText:"Agenda del negocio"});
  expect((await bar.boundingBox())!.y).toBeCloseTo((await header.boundingBox())!.y+(await header.boundingBox())!.height,0);
  await page.getByRole("button",{name:"Abrir menú de cuenta"}).click();
  await page.getByRole("menuitem",{name:"Cerrar sesión"}).click({trial:true});
  await page.getByRole("button",{name:"Abrir menú de cuenta"}).click();
  await filterTrigger(page).click();
  const dialog=page.getByRole("dialog");await dialog.getByRole("radio",{name:"Pendiente",exact:true}).check();
  await dialog.getByRole("button",{name:"Aplicar filtros"}).click();
  await expect(filterTrigger(page)).toBeInViewport();
  await expect(filterTrigger(page)).toHaveText(/Estado: Pendiente1/);
  expect((await bar.boundingBox())!.height).toBeLessThan(210);
  await page.screenshot({path:info.outputPath("agenda-mobile-sticky.png"),fullPage:false});
  await filterTrigger(page).click();await dialog.getByRole("button",{name:"Limpiar",exact:true}).click();await dialog.getByRole("button",{name:"Aplicar filtros"}).click();
  const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa"]).analyze();expect(axe.violations).toEqual([]);
  const last=results.getByTestId("agenda-appointment").last();await last.scrollIntoViewIfNeeded();
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  const card=(await last.boundingBox())!,nav=(await page.getByRole("navigation",{name:"Navegación principal"}).boundingBox())!;
  expect(card.y+card.height).toBeLessThanOrEqual(nav.y);
});


test("mobile professional selection is immediate, independent of state and preserved across dates",async({page},info)=>{
 if(page.viewportSize()!.width>=768)return;
 await page.goto("/agenda?date=2026-10-20");await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
 const strip=page.getByTestId("agenda-professionals");
 await strip.getByRole("radio",{name:"Profesional 1",exact:true}).click();
 await expect(page).toHaveURL(/staff=1/);await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(35);
 await expect(page.getByRole("dialog")).toHaveCount(0);
 await expect(list(page).getByText("Profesional 1",{exact:true}).first()).toBeVisible();
 await filterTrigger(page).click();const dialog=page.getByRole("dialog");
 await expect(dialog.getByRole("group",{name:"Profesional",exact:true})).toHaveCount(0);
 await dialog.getByRole("radio",{name:"Confirmado",exact:true}).check();await dialog.getByRole("button",{name:"Aplicar filtros"}).click();
 await expect(page).toHaveURL(/staff=1.*status=CONFIRMED/);await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(7);
 await strip.getByRole("radio",{name:"Todos",exact:true}).click();
 await expect(page).not.toHaveURL(/staff=/);await expect(page).toHaveURL(/status=CONFIRMED/);
 await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(21);
 await expect(list(page).getByText("Profesional 1",{exact:true}).first()).toBeVisible();
 await strip.getByRole("radio",{name:/^Profesional 4 · Inactivo$/}).click();
 await expect(page.getByText("No hay coincidencias",{exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Día siguiente"}).click();await expect(page).toHaveURL(/date=2026-10-21.*staff=4.*status=CONFIRMED/);
 await expect(strip.getByRole("radio",{name:/^Profesional 4 · Inactivo$/})).toBeChecked();
 await page.screenshot({path:info.outputPath("agenda-direct-empty.png"),fullPage:false});
});

test("mobile can return to the current marker without resetting professional or state",async({page},info)=>{
 if(page.viewportSize()!.width>=768)return;
 await page.emulateMedia({reducedMotion:"reduce"});
 await page.clock.setFixedTime(new Date("2026-10-20T12:15:00Z"));
 await page.goto("/agenda?date=2026-10-21&staff=1");await expect(page.getByRole("button",{name:"Ir a hoy",exact:true})).toBeVisible();
 await expect(page.getByRole("button",{name:"Ahora",exact:true})).toHaveCount(0);
 await page.getByRole("button",{name:"Ir a hoy",exact:true}).click();
 await expect(page.getByRole("button",{name:"Hoy",exact:true})).toHaveAttribute("aria-current","date");
 await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(35);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 await page.getByRole("button",{name:"Ahora",exact:true}).click();
 const marker=list(page).getByRole("note",{name:"Hora actual 09:15"});await expect(marker).toBeInViewport();await expect(marker).toBeFocused();
 expect((await marker.boundingBox())!.y).toBeGreaterThanOrEqual((await page.getByTestId("agenda-context-bar").boundingBox())!.y+(await page.getByTestId("agenda-context-bar").boundingBox())!.height);
 await expect(page).toHaveURL(/staff=1/);
 await page.screenshot({path:info.outputPath("agenda-now-shortcut.png"),fullPage:false});
});

test("professional edge fades follow overflow, scroll position and viewport changes",async({page},info)=>{
 if(page.viewportSize()!.width>=768){await page.goto("/agenda?date=2026-10-21");await expect(page.getByTestId("agenda-professionals")).toHaveCount(0);return;}
 await page.goto("/agenda?date=2026-10-20");await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
 const strip=page.getByTestId("agenda-professionals"),row=strip.locator("[data-filter-options]");
 const left=strip.locator('[data-filter-fade="start"]'),right=strip.locator('[data-filter-fade="end"]');
 await expect(left).toHaveCount(0);await expect(right).toBeVisible();await expect(right).toHaveCSS("pointer-events","none");
 const position=await page.evaluate(()=>({x:window.scrollX,y:window.scrollY}));
 await row.evaluate(element=>{element.scrollLeft=(element.scrollWidth-element.clientWidth)/2;});
 await expect(left).toBeVisible();await expect(right).toBeVisible();
 await page.screenshot({path:info.outputPath("agenda-fades-middle.png"),fullPage:false});
 await row.evaluate(element=>{element.scrollLeft=element.scrollWidth;});await expect(right).toHaveCount(0);await expect(left).toBeVisible();
 await page.screenshot({path:info.outputPath("agenda-fades-end.png"),fullPage:false});
 await row.evaluate(element=>{element.scrollLeft=0;});await expect(left).toHaveCount(0);await expect(right).toBeVisible();
 expect(await page.evaluate(()=>({x:window.scrollX,y:window.scrollY}))).toEqual(position);
 await expectAdminViewport(page);
 // No overflow initially; resizing the same mounted row must recalculate the fades.
 await page.route("**/api/backend/api/v1/staff-members?*",route=>route.fulfill({json:{data:[{id:1,name:"Mateo Ruiz",status:"ACTIVE"},{id:2,name:"Lucas Fernández",status:"ACTIVE"}],page:{number:0,size:100,total_elements:2,total_pages:1}}}));
 await page.goto("/agenda?date=2026-10-21");await expect(page.getByText("No hay turnos este día",{exact:true})).toBeVisible();
 await expect(strip.getByRole("radio")).toHaveCount(3);await expect(left).toHaveCount(0);await expect(right).toHaveCount(0);
 const size=page.viewportSize()!;await page.setViewportSize({width:300,height:size.height});await expect(right).toBeVisible();
 await page.setViewportSize(size);await expect(left).toHaveCount(0);await expect(right).toHaveCount(0);
 await page.screenshot({path:info.outputPath("agenda-fades-fit.png"),fullPage:false});
});

test("professional selection is revealed after delayed catalog, search, reload and keyboard navigation",async({page},info)=>{
 if(page.viewportSize()!.width>=768)return;
 let release!:()=>void;const pending=new Promise<void>(resolve=>{release=resolve;});
 await page.route("**/api/backend/api/v1/staff-members?*",async route=>{await pending;await route.fallback();});
 await page.goto("/agenda?date=2026-10-20&staff=102");
 try{await expect(page.getByTestId("agenda-professionals").getByRole("radio",{name:/Profesional #102/})).toBeChecked();}finally{release();}
 const strip=page.getByTestId("agenda-professionals"),row=strip.locator("[data-filter-options]");
 const selected=strip.getByRole("radio",{name:/^Profesional 102 · Inactivo$/});
 const assertRevealed=async()=>{
   await expect(selected).toBeChecked();
   await expect.poll(async()=>{
     const item=(await selected.boundingBox())!,box=(await row.boundingBox())!;
     const left=await strip.locator('[data-filter-fade="start"]').count()?16:0,right=await strip.locator('[data-filter-fade="end"]').count()?16:0;
     return item.x>=box.x+left-1&&item.x+item.width<=box.x+box.width-right+1;
   }).toBe(true);
   expect(await page.evaluate(()=>window.scrollX)).toBe(0);
 };
 await assertRevealed();const y=await page.evaluate(()=>window.scrollY);
 const checkedColor=await selected.locator('..').locator('span').evaluate(element=>getComputedStyle(element).backgroundColor);
 const otherColor=await strip.getByRole("radio",{name:"Todos",exact:true}).locator('..').locator('span').evaluate(element=>getComputedStyle(element).backgroundColor);
 expect(checkedColor).not.toBe(otherColor);
 await page.reload();await assertRevealed();
 await row.evaluate(element=>{element.scrollLeft=0;});
 await page.clock.setFixedTime(new Date("2026-10-21T01:01:00Z"));await page.clock.runFor(1000);
 expect(await row.evaluate(element=>element.scrollLeft)).toBe(0);
 await strip.getByRole("radio",{name:"Todos",exact:true}).click();await expect(page).not.toHaveURL(/staff=/);
 await page.getByRole("button",{name:"Buscar profesional",exact:true}).click();
 const dialog=page.getByRole("dialog");await dialog.getByRole("searchbox",{name:"Buscar profesional"}).fill("102");
 await dialog.getByRole("radio",{name:/^Profesional 102 · Inactivo$/}).click();await assertRevealed();
 expect(await page.evaluate(()=>window.scrollY)).toBe(y);
 await selected.focus();await page.keyboard.press("ArrowLeft");await expect(page).toHaveURL(/staff=101/);
 await page.keyboard.press("ArrowRight");await expect(page).toHaveURL(/staff=102/);await assertRevealed();
 await page.screenshot({path:info.outputPath("agenda-selection-revealed.png"),fullPage:false});
 await page.getByRole("button",{name:"Día siguiente"}).click();await expect(page).toHaveURL(/date=2026-10-21.*staff=102/);await assertRevealed();
 await expectAdminViewport(page);
 const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa"]).analyze();expect(axe.violations).toEqual([]);
});

test("mobile cards show professional then service in one wrapping row for all and filtered results",async({page},info)=>{
 const longProfessional="María de los Ángeles Fernández de la Torre";
 const longService="Corte clásico con cuidado de barba y tratamiento completo";
 const rows=[
  {name:"Mateo Ruiz",customer:"Karina Díaz",service:"Corte clásico",id:1,status:"ACTIVE",deleted_at:null},
  {name:"Xavi",customer:longProfessional,service:"Barbitaa",id:2,status:"ACTIVE",deleted_at:null},
  {name:longProfessional,customer:"Olivia Suárez",service:longService,id:3,status:"INACTIVE",deleted_at:null},
  {name:"Profesional histórico",customer:"Walter Sosa",service:"Barbitaa",id:999,status:"INACTIVE",deleted_at:"2026-10-19T10:00:00-03:00"},
 ].map((member,index)=>({...appointments[index],id:index+1,staff_member_id:member.id,
  starts_at:`2026-10-20T${index<2?"09:00":index===2?"09:30":"10:00"}:00-03:00`,ends_at:`2026-10-20T${index<2?"09:30":index===2?"10:00":"10:30"}:00-03:00`,duration_minutes:30,
  customer:{...appointments[index].customer,name:member.customer},staff_member:{id:member.id,name:member.name,available:true,status:member.status,deleted_at:member.deleted_at},service_offering:{...appointments[index].service_offering,name:member.service}}));
 await page.route("**/api/backend/api/v1/staff-members?*",route=>route.fulfill({json:{data:rows.slice(0,3).map(row=>row.staff_member),page:{number:0,size:100,total_elements:3,total_pages:1}}}));
 await page.route("**/api/backend/api/v1/appointments?*",route=>{
  const staff=new URL(route.request().url()).searchParams.get("staff_member_id"),data=rows.filter(row=>!staff||String(row.staff_member_id)===staff);
  return route.fulfill({json:{data,page:{number:0,size:100,total_elements:data.length,total_pages:1}}});
 });
 await page.goto("/agenda?date=2026-10-20");
 await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(4);
 if(page.viewportSize()!.width>=768){
  await expect(list(page).getByTestId("agenda-appointment-details")).toHaveCount(0);await expect(list(page).getByText("Corte clásico",{exact:true})).toBeVisible();
  await filterTrigger(page).click();
  await expect.poll(()=>page.getByRole("dialog").getByRole("group",{name:"Profesional",exact:true}).getByRole("radio").evaluateAll(inputs=>inputs.map(input=>(input as HTMLInputElement).value))).toEqual(["","1","2","3","999"]);
  await page.keyboard.press("Escape");
  await page.screenshot({path:info.outputPath("agenda-desktop-overview.png"),fullPage:false});
  return;
 }
 await expect.poll(()=>page.getByTestId("agenda-professionals").getByRole("radio").evaluateAll(inputs=>inputs.map(input=>(input as HTMLInputElement).value))).toEqual(["","1","2","3","999"]);
 const first=list(page).getByTestId("agenda-appointment").first(),details=first.getByTestId("agenda-appointment-details");
 await expect(details).toContainText(/Mateo Ruiz.*Corte clásico/);
 const staffBox=(await details.getByText("Mateo Ruiz",{exact:true}).boundingBox())!,serviceBox=(await details.getByText("Corte clásico",{exact:true}).boundingBox())!;
 expect(staffBox.x).toBeLessThan(serviceBox.x);expect(Math.abs(staffBox.y-serviceBox.y)).toBeLessThan(2);
 await expect(page.getByRole("button",{name:/^Mostrar .* en profesionales$/})).toHaveCount(0);
 await page.screenshot({path:info.outputPath("agenda-card-metadata-all.png"),fullPage:false});
 const strip=page.getByTestId("agenda-professionals"),row=strip.locator("[data-filter-options]");
 await strip.getByRole("radio",{name:"Xavi",exact:true}).click();await expect(page).toHaveURL(/staff=2/);
 await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(1);
 await expect(list(page).getByTestId("agenda-appointment-details")).toContainText(/Xavi.*Barbitaa/);
 await expect(page.getByText("Turnos de Xavi",{exact:true})).toHaveCount(0);
 await row.evaluate(element=>{element.scrollLeft=0;});
 await page.clock.runFor(1000);expect(await row.evaluate(element=>element.scrollLeft)).toBe(0);
 await expect(strip.getByRole("radio",{name:"Xavi",exact:true})).toBeChecked();
 await expect(strip.getByRole("radio",{name:"Todos",exact:true})).not.toBeChecked();
 await expect(list(page).getByTestId("agenda-appointment-details")).toContainText("Xavi");
 await page.screenshot({path:info.outputPath("agenda-card-metadata-filtered.png"),fullPage:false});
 await strip.getByRole("radio",{name:`${longProfessional} · Inactivo`,exact:true}).click();
 const longDetails=list(page).getByTestId("agenda-appointment-details");
 await expect(longDetails).toContainText(longProfessional);await expect(longDetails).toContainText(longService);await expect(longDetails.getByText("Inactivo",{exact:true})).toBeVisible();
 expect((await longDetails.boundingBox())!.height).toBeGreaterThan(40);
 await expectAdminViewport(page);
 await page.screenshot({path:info.outputPath("agenda-card-metadata-long.png"),fullPage:false});
 await strip.getByRole("radio",{name:"Profesional histórico · Eliminado",exact:true}).click();
 await expect(page).toHaveURL(/staff=999/);
 await expect(list(page).getByTestId("agenda-appointment-details").getByText("Eliminado",{exact:true})).toBeVisible();
 await expect(page).toHaveTitle(/Turnero/);
 const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa"]).analyze();expect(axe.violations).toEqual([]);
});

test("desktop compact controls leave room for the grid and preserve date and filters",async({page},info)=>{
 if(page.viewportSize()!.width<768)return;
 await page.goto("/agenda?date=2026-10-20");await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
 await expect(page.getByText("Administración",{exact:true})).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Filtros",exact:true})).toHaveCount(0);
 const board=page.getByTestId("desktop-agenda-board");expect((await board.boundingBox())!.y).toBeLessThan(420);
 const heading=page.getByRole("heading",{name:"Martes, 20 de octubre de 2026",exact:true}),date=page.getByLabel("Fecha",{exact:true});
 expect(Math.abs((await heading.boundingBox())!.y-(await date.boundingBox())!.y)).toBeLessThan(20);
 await expect(page.getByTestId("agenda-business-hours")).toHaveText(/Horario: 09:00–18:00.*Fuera de horario/);
 await page.getByRole("combobox",{name:"Estado",exact:true}).selectOption("CONFIRMED");
 await expect(page).toHaveURL(/status=CONFIRMED/);
 await filterTrigger(page).click();const chooser=page.getByRole("dialog",{name:"Elegir profesional"});
 await chooser.getByRole("searchbox",{name:"Buscar profesional"}).fill("Profesional 1");
 await chooser.getByRole("radio",{name:"Profesional 1",exact:true}).click();
 await expect(page).toHaveURL(/staff=1.*status=CONFIRMED/);await expect(chooser).toHaveCount(0);
 await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(7);
 await page.getByRole("button",{name:"Día siguiente"}).click();await expect(page).toHaveURL(/date=2026-10-21.*staff=1.*status=CONFIRMED/);
 await expect(filterTrigger(page)).toHaveAccessibleName("Profesional: Profesional 1");
 await expect(page.getByRole("combobox",{name:"Estado",exact:true})).toHaveValue("CONFIRMED");
 await page.getByRole("button",{name:"Día anterior"}).click();await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(7);
 await page.screenshot({path:info.outputPath("agenda-desktop-compact.png"),fullPage:false});
 await expectAdminViewport(page);
});

test("desktop short and regular appointments show their details without inner scroll",async({page},info)=>{
 if(page.viewportSize()!.width<768)return;
 const longName="María de los Ángeles Fernández de la Torre ".repeat(3),longService="Barba premium y tratamiento completo ".repeat(3);
 const rows=[15,20,30].map((duration,index)=>({...appointments[index],id:index+1,starts_at:"2026-10-20T09:00:00-03:00",ends_at:`2026-10-20T09:${String(duration).padStart(2,"0")}:00-03:00`,duration_minutes:duration,customer:{...appointments[index].customer,name:longName},service_offering:{...appointments[index].service_offering,name:longService}}));
 await page.route("**/api/backend/api/v1/appointments?*",route=>route.fulfill({json:{data:rows,page:{number:0,size:100,total_elements:3,total_pages:1}}}));
 await page.goto("/agenda?date=2026-10-20");const cards=list(page).getByTestId("agenda-appointment");await expect(cards).toHaveCount(3);
 const short=cards.nth(0),medium=cards.nth(1),regular=cards.nth(2);
 for(const card of [short,medium,regular]){
  await expect(card).toHaveCSS("overflow-y","hidden");
  await expect(card.getByText(longName,{exact:true})).toBeVisible();await expect(card.getByText(longService,{exact:true})).toBeVisible();
  await expect(card).toHaveAccessibleName(/María de los Ángeles.*Barba premium/);
  const bounds=(await card.boundingBox())!;
  for(const text of [card.getByText(longName,{exact:true}),card.getByText(longService,{exact:true}),card.getByTestId("agenda-card-time-status")]){
   const box=(await text.boundingBox())!;expect(box.y).toBeGreaterThanOrEqual(bounds.y-1);expect(box.y+box.height).toBeLessThanOrEqual(bounds.y+bounds.height+1);
  }
 }
 expect((await short.boundingBox())!.height).toBeLessThan((await regular.boundingBox())!.height);
 await short.locator("..").focus();await expect(page.getByRole("tooltip")).toContainText(/María de los Ángeles.*Barba premium/);
 await page.screenshot({path:info.outputPath("agenda-short-card-keyboard.png"),fullPage:false});
 await page.keyboard.press("Escape");await expect(page.getByRole("tooltip")).toHaveCount(0);
 await regular.hover();await expect(page.getByRole("tooltip")).toContainText(/María de los Ángeles.*Barba premium/,{timeout:5000});
 const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa"]).analyze();expect(axe.violations).toEqual([]);
});

test("appointment detail opens from agenda, reloads and preserves context",async({page},info)=>{
 await page.route("**/api/backend/api/v1/appointments/1",route=>route.fulfill({json:{...appointments[0],customer_notes:"Nota de prueba",internal_notes:"Nota interna"}}));
 await page.goto("/agenda?date=2026-10-20");await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(106);
 const link=list(page).getByRole("link",{name:/Ver detalle:.*Cliente 1/}).first();await link.click();
 const dialog=page.getByRole("dialog",{name:"Detalle del turno"});await expect(dialog).toBeVisible();await expect(page).toHaveURL(/appointment=1/);
 await expect(dialog.getByText("Cliente 1",{exact:true})).toBeVisible();await expect(dialog.getByText("Nota de prueba")).toBeVisible();
 await expect(dialog.getByRole("button", { name: "Consultar disponibilidad" })).toHaveCount(0);
 await expect(dialog.getByText("Nota interna")).toBeVisible();await expect(dialog.getByText("Administración",{exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath("turn73-detail.png"),fullPage:false});
 await dialog.getByRole("button",{name:"Cerrar detalle"}).click();await expect(dialog).toHaveCount(0);await expect(page).toHaveURL(/date=2026-10-20/);await expect(page).not.toHaveURL(/appointment=/);
 await page.goto("/agenda?date=2026-10-20&appointment=1");await expect(dialog.getByText("Cliente 1",{exact:true})).toBeVisible();await page.reload();await expect(dialog.getByText("Cliente 1",{exact:true})).toBeVisible();
 await dialog.getByRole("button",{name:"Cerrar detalle"}).click();await expect(page).not.toHaveURL(/appointment=/);
 await expect(dialog).toHaveCount(0);
 await expect(page).toHaveTitle(/Turnero/);
 const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa"]).analyze();expect(axe.violations).toEqual([]);
});

test("appointment detail distinguishes missing customer and internal notes", async ({ page }) => {
  const cases = [
    { customer: null, internal: "Nota interna", expected: ["Sin notas del cliente", "Nota interna"] },
    { customer: "Preferencia del cliente", internal: null, expected: ["Preferencia del cliente", "Sin notas internas"] },
    { customer: "  ", internal: null, expected: ["Sin notas del cliente ni internas", "Cancelado a pedido"] },
  ];

  for (const [index, { customer, internal, expected }] of cases.entries()) {
    const id = index + 1;
    await page.route(`**/api/backend/api/v1/appointments/${id}`, route => route.fulfill({ json: {
      ...appointments[0], id, customer_notes: customer, internal_notes: internal,
      cancellation_reason: index === 2 ? "Cancelado a pedido" : null,
    } }));
    await page.goto(`/agenda?date=2026-10-20&appointment=${id}`);
    const dialog = page.getByRole("dialog", { name: "Detalle del turno" });
    for (const text of expected) await expect(dialog.getByText(text, { exact: true })).toBeVisible();
  }
});

test("appointment detail handles invalid IDs, missing data and retries",async({page})=>{
 let fail=true;await page.route("**/api/backend/api/v1/appointments/9",route=>fail?route.fulfill({status:500,json:{message:"Error"}}):route.fulfill({json:{...appointments[0],id:9}}));
 await page.goto("/agenda?date=2026-10-20&appointment=invalid");let dialog=page.getByRole("dialog",{name:"Detalle del turno"});await expect(dialog.getByText("Turno no encontrado.")).toBeVisible();
 await dialog.getByRole("button",{name:"Cerrar detalle"}).click();await page.goto("/agenda?date=2026-10-20&appointment=9");dialog=page.getByRole("dialog",{name:"Detalle del turno"});
 await expect(dialog.getByText("No pudimos cargar el turno.")).toBeVisible();fail=false;await dialog.getByRole("button",{name:"Reintentar detalle"}).click();await expect(dialog.getByText("Cliente 1",{exact:true})).toBeVisible();
});

test("appointment detail distinguishes forbidden and missing records",async({page})=>{
 await page.route("**/api/backend/api/v1/appointments/404",route=>route.fulfill({status:404,json:{message:"Missing"}}));
 await page.route("**/api/backend/api/v1/appointments/403",route=>route.fulfill({status:403,json:{message:"Forbidden"}}));
 await page.goto("/agenda?date=2026-10-20&appointment=404");const dialog=page.getByRole("dialog",{name:"Detalle del turno"});
 await expect(dialog.getByText("Turno no encontrado.")).toBeVisible();await expect(page).toHaveURL(/appointment=404/);
 await page.goto("/agenda?date=2026-10-20&appointment=403");await expect(dialog.getByText("No tenés acceso a este turno.")).toBeVisible();await expect(page).toHaveURL(/appointment=403/);
});

test("appointment detail refreshes an expired session",async({page})=>{
 await page.route("**/api/backend/api/v1/appointments/1",async route=>{await session(page,true);await route.fulfill({status:401,json:{message:"Unauthorized"}});});
 await page.goto("/agenda?date=2026-10-20&appointment=1");await expect(page).toHaveURL(/login/);
});

test("appointment detail supports browser history and restores focus",async({page})=>{
 await page.route("**/api/backend/api/v1/appointments/1",route=>route.fulfill({json:appointments[0]}));
 await page.goto("/agenda?date=2026-10-20&status=PENDING");await expect(list(page).getByTestId("agenda-appointment").first()).toBeVisible();
 const link=list(page).getByRole("link",{name:/Ver detalle:.*Cliente 1/}).first();await link.click();const dialog=page.getByRole("dialog",{name:"Detalle del turno"});await expect(dialog).toBeVisible();
 await page.goBack();await expect(dialog).toHaveCount(0);await expect(page).toHaveURL(/status=PENDING/);await page.goForward();await expect(dialog).toBeVisible();
 await page.keyboard.press("Escape");await expect(dialog).toHaveCount(0);await expect(page).toHaveURL(/status=PENDING/);await expect(link).toBeFocused();
});

test("appointment detail shows historical references and overnight end",async({page})=>{
 await page.route("**/api/backend/api/v1/appointments/106",route=>route.fulfill({json:appointments[105]}));
 await page.goto("/agenda?date=2026-10-20&appointment=106");const dialog=page.getByRole("dialog",{name:"Detalle del turno"});
 await expect(dialog.getByText("Profesional histórico eliminado · Eliminado",{exact:true})).toBeVisible();
 await expect(dialog.getByText("23:30 – 00:30 (+1 día)",{exact:true})).toBeVisible();
 await expect(dialog.getByText("Corte y cuidado · Inactivo",{exact:true})).toBeVisible();
});

test.describe("TURN-71 y TURN-72", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/customers?*", route => route.fulfill({ json: {
      data: [{ id: 2, name: "Ana Pérez", status: "ACTIVE" }],
      page: { number: 0, size: 20, total_elements: 1, total_pages: 1 },
    } }));
    await page.route("**/staff-members/*/service-offerings", route => route.fulfill({ json: [
      { id: 1, name: "Corte", status: "ACTIVE", duration_minutes: 30, price_cents: 5000 },
    ] }));
  });

  test("busca clientes activos desde dos caracteres y solo tras 300 ms sin cambios", async ({ page }, info) => {
    const queries: string[] = [];
    await page.route("**/customers?*", route => {
      const params = new URL(route.request().url()).searchParams;
      queries.push(params.get("q") ?? "");
      expect(params.get("status")).toBe("ACTIVE");
      expect(params.get("size")).toBe("5");
      return route.fallback();
    });
    await page.goto("/agenda?date=2026-10-21");
    await page.getByRole("button", { name: "Nuevo turno", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Nuevo turno" });
    const search = dialog.getByRole("searchbox", { name: "Buscar cliente" });
    const results = dialog.getByRole("list", { name: "Resultados de clientes" });
    await expect(search).toHaveAttribute("placeholder", "Nombre, teléfono o email");
    await page.clock.pauseAt(new Date("2026-10-21T01:02:00Z"));
    await page.clock.runFor(350);
    await expect(results).toHaveCount(0);
    await expect(dialog.getByText("No encontramos clientes activos.")).toHaveCount(0);
    await expectAdminViewport(page);
    await page.screenshot({ path: info.outputPath("nuevo-turno-buscador.png") });

    await search.fill("  A ");
    await page.clock.runFor(350);
    await search.fill("Ana");
    await page.clock.runFor(200);
    await search.fill(" An ");
    await page.clock.runFor(299);
    expect(queries).toEqual([]);
    await page.clock.runFor(1);
    await expect.poll(() => queries).toEqual(["An"]);
    await page.clock.resume();
    await expect(results.getByText("Ana Pérez")).toBeVisible();
    await search.clear();
    await expect(results).toHaveCount(0);
    await page.clock.runFor(350);
    await expect(dialog.getByText("No encontramos clientes activos.")).toHaveCount(0);
    expect(queries).toEqual(["An"]);
  });

  test("oculta páginas anteriores al buscar y permite reintentar sin perder el texto", async ({ page }) => {
    let fail = true;
    await page.route("**/customers?*", route => {
      const params = new URL(route.request().url()).searchParams;
      const number = Number(params.get("page"));
      if (params.get("q") === "zz") {
        expect(number).toBe(0);
        if (fail) {
          fail = false;
          return route.fulfill({ status: 503, json: {} });
        }
        return route.fulfill({ json: { data: [], page: { number, size: 5, total_elements: 0, total_pages: 0 } } });
      }
      return route.fulfill({ json: {
        data: [{ id: number + 1, name: number ? "Ana Ruiz" : "Ana Pérez", status: "ACTIVE" }],
        page: { number, size: 5, total_elements: 6, total_pages: 2 },
      } });
    });
    await page.goto("/agenda?date=2026-10-21");
    await page.getByRole("button", { name: "Nuevo turno", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Nuevo turno" });
    const search = dialog.getByRole("searchbox", { name: "Buscar cliente" });
    const more = dialog.getByRole("button", { name: "Más clientes" });
    await search.fill("Ana");
    await more.click();
    await expect(dialog.getByText("Ana Ruiz")).toBeVisible();
    await search.fill("z");
    await expect(more).toHaveCount(0);
    await expect(dialog.getByText("Ana Ruiz")).toHaveCount(0);
    await search.fill("zz");
    await dialog.getByRole("button", { name: "Reintentar clientes" }).click();
    await expect(search).toHaveValue("zz");
    await expect(dialog.getByText("No encontramos clientes activos.")).toBeVisible();
    await search.clear();
    await expect(dialog.getByText("No encontramos clientes activos.")).toHaveCount(0);
  });

  for (const mode of ["existing", "quick"] as const) {
    test(`crea un turno con cliente ${mode} y conserva el formulario ante conflicto`, async ({ page }) => {
      const date = "2026-10-21";
      let conflict = mode === "quick";
      let saved = false;
      let posts = 0;
      await page.route("**/availability/slots?*", route => {
        const params = new URL(route.request().url()).searchParams;
        expect(params.get("date")).toBe(date);
        expect(params.get("staff_member_id")).toBe("1");
        expect(params.get("service_offering_id")).toBe("1");
        const times = conflict || mode === "existing" ? ["14:00", "15:00"] : ["15:00"];
        return route.fulfill({ json: {
          date, timezone: "America/Argentina/Buenos_Aires", staff_member_id: 1, service_offering_id: 1,
          slots: times.map(time => ({ starts_at: `${date}T${time}:00-03:00`,
            ends_at: `${date}T${time.slice(0, 2)}:30:00-03:00`, available: true })),
        } });
      });
      await page.route("**/appointments?*", route => route.fulfill({ json: {
        data: saved ? [{ ...appointments[0], id: 999, starts_at: `${date}T15:00:00-03:00`, ends_at: `${date}T15:30:00-03:00`,
          customer: { ...appointments[0].customer, name: "Cliente del alta" } }] : [],
        page: { number: 0, size: 100, total_elements: Number(saved), total_pages: Number(saved) },
      } }));
      await page.route("**/appointments", async route => {
        posts++;
        const body = route.request().postDataJSON();
        expect(body.starts_at).toMatch(/-03:00$/);
        expect(body).not.toHaveProperty("duration_minutes");
        expect(body).not.toHaveProperty("price_cents");
        expect(body).not.toHaveProperty("source");
        if (mode === "quick") {
          expect(body.customer).toMatchObject({ name: "Cliente rápido", phone_number: "1112345678" });
          expect(body).not.toHaveProperty("customer_id");
          expect(body.status).toBe("CONFIRMED");
        } else {
          expect(body.customer_id).toBe(2);
          expect(body).not.toHaveProperty("customer");
          expect(body.status).toBe("PENDING");
        }
        if (conflict) {
          conflict = false;
          await route.fulfill({ status: 409, json: { code: "SLOT_UNAVAILABLE" } });
          return;
        }
        saved = true;
        await route.fulfill({ status: 201, json: {
          id: 999, staffMemberId: 1, status: body.status, startsAt: body.starts_at.slice(0, 19),
          durationMinutes: 30, priceCents: 5000,
        } });
      });
      await page.goto(`/agenda?date=${date}&staff=1&status=COMPLETED`);
      await page.getByRole("button", { name: "Nuevo turno", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Nuevo turno" });
      const save = dialog.getByRole("button", { name: "Crear turno", exact: true });
      await save.click();
      await expect(dialog.getByText("Elegí un horario disponible.", { exact: true })).toBeVisible();
      if (mode === "quick") {
        await dialog.getByRole("button", { name: "Cliente rápido" }).click();
        await dialog.getByRole("textbox", { name: "Nombre", exact: true }).fill("Cliente rápido");
        await dialog.getByRole("textbox", { name: "Teléfono", exact: true }).fill("1112345678");
        await dialog.getByRole("combobox", { name: "Estado inicial" }).selectOption("CONFIRMED");
      } else {
        await dialog.getByRole("searchbox", { name: "Buscar cliente" }).fill("Ana");
        await dialog.getByRole("button", { name: "Ana Pérez", exact: true }).click();
        await expect(dialog.getByRole("searchbox", { name: "Buscar cliente" })).toHaveCount(0);
        await dialog.getByRole("button", { name: "Cambiar cliente" }).click();
        await expect(dialog.getByRole("searchbox", { name: "Buscar cliente" })).toBeFocused();
        await expect(dialog.getByRole("searchbox", { name: "Buscar cliente" })).toHaveValue("Ana");
        await dialog.getByRole("button", { name: "Ana Pérez", exact: true }).click();
      }
      await dialog.getByRole("combobox", { name: "Servicio", exact: true }).selectOption("1");
      await dialog.getByText("14:00 – 14:30", { exact: true }).click();
      await save.click();
      if (mode === "quick") {
        const conflictMessage = dialog.getByText("Ese horario ya no está disponible. Elegí otro.");
        await expect(conflictMessage).toBeFocused();
        await expect(conflictMessage).toBeInViewport();
        await expect(dialog.getByRole("combobox", { name: "Servicio", exact: true })).toHaveValue("1");
        await expect(dialog.getByRole("textbox", { name: "Nombre", exact: true })).toHaveValue("Cliente rápido");
        await expect(dialog.getByRole("radio", { name: "14:00 – 14:30" })).toHaveCount(0);
        await dialog.getByText("15:00 – 15:30", { exact: true }).click();
        await save.click();
      }
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText("Turno creado", { exact: true })).toBeVisible();
      await expect(list(page).getByText("Cliente del alta")).toBeVisible();
      await expect(page).not.toHaveURL(/status=COMPLETED/);
      await expectSavedCard(page, 999);
      await expectCardUncovered(page, 999);
      expect(posts).toBe(mode === "quick" ? 2 : 1);
      await expectAdminViewport(page);
    });
  }
  test("refresca una asignación inválida y evita el doble envío al reintentar", async ({ page }) => {
    const date = "2026-10-21";
    let posts = 0;
    let release!: () => void;
    const responseGate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/availability/slots?*", route => route.fulfill({ json: {
      date, timezone: "America/Argentina/Buenos_Aires", staff_member_id: 1, service_offering_id: 1,
      slots: [{ starts_at: `${date}T14:00:00-03:00`, ends_at: `${date}T14:30:00-03:00`, available: true }],
    } }));
    let servicesReads = 0;
    await page.route("**/staff-members/*/service-offerings", route => {
      servicesReads++;
      return route.fulfill({ json: [{ id: 1, name: "Corte", status: "ACTIVE", duration_minutes: 30, price_cents: 5000 }] });
    });
    await page.route("**/appointments", async route => {
      posts++;
      if (posts === 1) {
        await route.fulfill({ status: 409, json: { code: "STAFF_SERVICE_MISMATCH" } });
      } else if (posts === 2) {
        await route.abort("failed");
      } else {
        await responseGate;
        await route.fulfill({ status: 201, json: { id: 999, staffMemberId: 1, status: "PENDING", startsAt: `${date}T14:00:00` } });
      }
    });
    await page.goto(`/agenda?date=${date}&staff=1`);
    const trigger = page.getByRole("button", { name: "Nuevo turno", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Nuevo turno" });
    await dialog.getByRole("searchbox", { name: "Buscar cliente" }).fill("Ana");
    await dialog.getByRole("button", { name: "Ana Pérez", exact: true }).click();
    await dialog.getByRole("combobox", { name: "Servicio", exact: true }).selectOption("1");
    const slot = dialog.getByText("14:00 – 14:30", { exact: true });
    const save = dialog.getByRole("button", { name: "Crear turno", exact: true });
    await slot.click();
    await save.click();
    await expect(dialog.getByText("El profesional ya no ofrece ese servicio.")).toBeVisible();
    await expect.poll(() => servicesReads).toBeGreaterThan(1);
    await expect(dialog.getByRole("radio", { name: "14:00 – 14:30" })).not.toBeChecked();
    await slot.click();
    await save.click();
    await expect(dialog.getByText(/No pudimos confirmar el alta/)).toBeVisible();
    await expect(dialog.getByText("Ana Pérez", { exact: true })).toBeVisible();
    try {
      await save.dblclick();
      await expect(dialog.getByRole("button", { name: "Guardando…" })).toBeDisabled();
      expect(posts).toBe(3);
    } finally {
      release();
    }
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test("TURN-133 permite llenar el hueco de las 09:15 según el servicio y mantiene la grilla de 30 min", async ({ page }, info) => {
    const date = "2026-10-21";
    const at = (time: string) => `${date}T${time}:00-03:00`;
    const short = { id: 2, name: "Barba premium", duration_minutes: 15, price_cents: 3000, status: "ACTIVE" };
    const rows = ["09:00", "09:30"].map((time, i) => ({
      ...appointments[0], id: i + 1, service_offering_id: short.id,
      starts_at: at(time), ends_at: at(i ? "09:45" : "09:15"), duration_minutes: 15,
      service_offering: { id: short.id, name: short.name, available: true, status: short.status },
    }));
    await page.route("**/appointments?*", route => route.fulfill({ json: {
      data: rows, page: { number: 0, size: 100, total_elements: rows.length, total_pages: 1 },
    } }));
    await page.route("**/staff-members/*/service-offerings", route => route.fulfill({ json: [
      { id: 1, name: "Corte clásico", duration_minutes: 30, price_cents: 5000, status: "ACTIVE" }, short,
    ] }));
    await page.route("**/availability/slots?*", route => {
      const params = new URL(route.request().url()).searchParams;
      const id = Number(params.get("service_offering_id"));
      const slots = id === short.id ? [["09:15", "09:30"], ["09:45", "10:00"]] : [["09:45", "10:15"]];
      return route.fulfill({ json: {
        date, timezone: "America/Argentina/Buenos_Aires", staff_member_id: 1, service_offering_id: id,
        slots: slots.map(([start, end]) => ({ starts_at: at(start), ends_at: at(end), available: true })),
      } });
    });
    await page.route("**/appointments", route => {
      const body = route.request().postDataJSON();
      expect(body).toMatchObject({ staff_member_id: 1, service_offering_id: short.id,
        customer_id: 2, starts_at: at("09:15"), internal_notes: "Prueba de hueco" });
      expect(body).not.toHaveProperty("ends_at");
      rows.splice(1, 0, { ...rows[0], id: 3, customer_id: 2, customer: { ...rows[0].customer, id: 2, name: "Ana Pérez" },
        starts_at: body.starts_at, ends_at: at("09:30") });
      return route.fulfill({ status: 201, json: {
        id: 3, staffMemberId: 1, status: "PENDING", startsAt: body.starts_at.slice(0, 19),
        endsAt: at("09:30").slice(0, 19), durationMinutes: 15, priceCents: 3000,
      } });
    });

    await page.goto(`/agenda?date=${date}&staff=1`);
    await expect(list(page).getByTestId("agenda-appointment")).toHaveCount(2);
    await page.getByRole("button", { name: "Nuevo turno", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Nuevo turno" });
    await dialog.getByRole("searchbox", { name: "Buscar cliente" }).fill("Ana");
    await dialog.getByRole("button", { name: "Ana Pérez", exact: true }).click();
    const service = dialog.getByRole("combobox", { name: "Servicio", exact: true });
    await service.selectOption({ label: "Corte clásico · 30 min" });
    await expect(dialog.getByRole("radio", { name: "09:45 – 10:15" })).toHaveCount(1);
    await expect(dialog.getByRole("radio", { name: /^09:15/ })).toHaveCount(0);
    await service.selectOption({ label: "Barba premium · 15 min" });
    await expect(dialog.getByRole("radio")).toHaveCount(2);
    await dialog.getByText("09:15 – 09:30", { exact: true }).click();
    await expect(dialog.getByRole("radio", { name: "09:15 – 09:30" })).toBeChecked();
    await expectAdminViewport(page);
    await page.screenshot({ path: info.outputPath("turn-133-disponibilidad.png") });
    await dialog.getByRole("textbox", { name: "Notas internas" }).fill("Prueba de hueco");
    await dialog.getByRole("button", { name: "Crear turno", exact: true }).click();
    await expect(page.getByText("Turno creado", { exact: true })).toBeVisible();
    await expectAdminNotice(page);
    await expect(list(page).getByRole("link", { name: /09:15 – 09:30 · Ana Pérez · Barba premium/ })).toBeVisible();
    if (info.project.name === "desktop") {
      await expect(list(page).getByTestId("agenda-time-axis")).toHaveAttribute("data-slot-interval", "30");
      // Measure the slot and ticks in one frame, even during the scroll to the new booking.
      const geometry = await list(page).evaluate(board => {
        const top = (minute: number) => board.querySelector(`[data-minute="${minute}"]`)!.getBoundingClientRect().top;
        const slot = board.querySelector('[data-appointment-id="3"]')!.closest('[data-testid="agenda-positioned-appointment"]')!;
        const box = slot.getBoundingClientRect();
        return { offset: box.top - top(540), height: box.height, half: (top(570) - top(540)) / 2 };
      });
      expect(geometry.offset).toBeCloseTo(geometry.half, 0);
      expect(geometry.height).toBeCloseTo(geometry.half, 0);
    } else {
      await expect(list(page).getByRole("heading", { name: "09:15" })).toBeVisible();
    }
    await page.screenshot({ path: info.outputPath("turn-133-agenda.png") });
  });

});

test.describe("TURN-74 · edición administrativa", () => {
  const day = "2026-10-22";
  const at = (time: string, date = day) => `${date}T${time}:00-03:00`;
  const original = {
    ...appointments[0], starts_at: at("09:00"), ends_at: at("09:30"), duration_minutes: 30,
    customer_notes: "Nota original", internal_notes: "Nota interna",
    service_offering: { ...appointments[0].service_offering, status: "ACTIVE", name: "Corte" },
  };
  const endpoint = "**/api/v1/appointments/1";
  const edit = (page: Page) => page.getByRole("dialog", { name: "Editar turno" });
  const save = (page: Page) => edit(page).getByRole("button", { name: "Guardar cambios" });
  async function editAction(page: Page) {
    if (page.viewportSize()!.width >= 768) return page.getByRole("button", { name: "Editar turno", exact: true });
    await page.getByRole("dialog", { name: "Detalle del turno" }).getByRole("button", { name: "Más acciones" }).click();
    return page.getByRole("menuitem", { name: "Editar turno", exact: true });
  }
  async function open(page: Page, notesOnly = false) {
    await page.goto(`/agenda?date=${day}&staff=1&status=PENDING&appointment=1`);
    const trigger = notesOnly ? page.getByRole("button", { name: "Editar notas" }) : await editAction(page);
    await trigger.click();
    await expect(edit(page)).toBeVisible();
  }

  test.beforeEach(async ({ page }) => {
    await page.route(endpoint, route => route.fulfill({ json: original }));
    await page.route("**/api/v1/appointments?*", route => route.fulfill({ json: {
      data: [original], page: { number: 0, size: 100, total_elements: 1, total_pages: 1 },
    } }));
    await page.route("**/customers?*", route => route.fulfill({ json: {
      data: [{ id: 2, name: "Ana Pérez", status: "ACTIVE" }],
      page: { number: 0, size: 5, total_elements: 1, total_pages: 1 },
    } }));
    await page.route("**/staff-members/*/service-offerings", route => route.fulfill({ json: [
      { id: 1, name: "Corte", status: "ACTIVE", duration_minutes: 30, price_cents: 5000 },
      { id: 2, name: "Barba", status: "ACTIVE", duration_minutes: 15, price_cents: 2500 },
    ] }));
    await page.route("**/availability/slots?*", route => {
      const params = new URL(route.request().url()).searchParams;
      expect(params.get("exclude_appointment_id")).toBe("1");
      const date = params.get("date")!;
      const service = Number(params.get("service_offering_id"));
      return route.fulfill({ json: {
        date, timezone: "America/Argentina/Buenos_Aires", staff_member_id: Number(params.get("staff_member_id")),
        service_offering_id: service,
        slots: [["09:00", service === 1 ? "09:30" : "09:15"], ["09:15", service === 1 ? "09:45" : "09:30"]]
          .map(([start, end]) => ({ starts_at: at(start, date), ends_at: at(end, date), available: true })),
      } });
    });
  });

  test("Seguir editando cierra solo la confirmación y conserva el borrador", async ({ page }) => {
    const press = async (name: string) => {
      const button = page.getByRole("button", { name, exact: true });
      if (page.viewportSize()!.width < 768) await button.tap();
      else await button.click();
    };
    await open(page);
    const notes = edit(page).getByLabel("Notas internas");
    await notes.fill("Conservar borrador");
    for (const trigger of ["Cancelar", "Cerrar edición"]) {
      await press(trigger);
      await press("Seguir editando");
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect(notes).toHaveValue("Conservar borrador");
      await expect(save(page)).toBeEnabled();
    }
    await press("Cancelar");
    await press("Descartar");
    await expect(page.getByRole("dialog", { name: "Detalle del turno" })).toContainText("Nota interna");
  });

  for (const action of ["hora", "notas", "cliente"] as const) {
    test(`mantiene el contexto al guardar cambios de ${action} con la agenda desplazada`, async ({ page }) => {
      const moving = action === "hora";
      if (moving) await page.emulateMedia({ reducedMotion: "reduce" });
      // Put the appointment in the last column and below the fold in the mobile list.
      const selected = { ...original, starts_at: at(moving ? "14:00" : "16:30"), ends_at: at(moving ? "14:30" : "17:00"),
        staff_member: { ...original.staff_member, name: "Zoe" } };
      const others = Array.from({ length: 12 }, (_, index) => ({
        ...original, id: index + 2, staff_member_id: index + 2,
        staff_member: { ...original.staff_member, id: index + 2, name: `Profesional ${index + 2}` },
        customer: { ...original.customer, id: index + 2, name: `Otro ${index}` },
        starts_at: at(`${9 + Math.floor(index / 2)}`.padStart(2, "0") + (index % 2 ? ":30" : ":00")),
        ends_at: at(`${9 + Math.floor((index + 1) / 2)}`.padStart(2, "0") + (index % 2 ? ":00" : ":30")),
      }));
      let saved = false;
      let release!: () => void;
      const refresh = new Promise<void>(resolve => { release = resolve; });
      await page.route(endpoint, route => {
        if (route.request().method() === "GET") return route.fulfill({ json: selected });
        const patch = route.request().postDataJSON();
        saved = true;
        Object.assign(selected, patch);
        if (moving) selected.ends_at = at("16:45");
        if (action === "cliente") selected.customer = { ...selected.customer, id: 2, name: "Ana Pérez" };
        return route.fulfill({ json: { id: 1, staffMemberId: 1, startsAt: selected.starts_at.slice(0, 19), status: "PENDING" } });
      });
      await page.route("**/api/v1/appointments?*", async route => {
        if (saved) await refresh;
        return route.fulfill({ json: { data: [...others, selected],
          page: { number: 0, size: 100, total_elements: 13, total_pages: 1 } } });
      });
      await page.route("**/availability/slots?*", route => route.fulfill({ json: {
        date: day, timezone: "America/Argentina/Buenos_Aires", staff_member_id: 1, service_offering_id: 1,
        slots: [{ starts_at: selected.starts_at, ends_at: selected.ends_at, available: true },
          { starts_at: at("16:15"), ends_at: at("16:45"), available: true }],
      } }));
      await page.goto(`/agenda?date=${day}`);
      const board = list(page);
      const card = board.locator('[data-appointment-id="1"]');
      const position = () => board.evaluate(el => ({ page: scrollY, top: el.scrollTop, left: el.scrollLeft }));
      await card.evaluate(el => el.scrollIntoView({ block: "center", inline: "center" }));
      const before = await position();
      expect(before.page).toBeGreaterThan(0);
      if (page.viewportSize()!.width >= 768) {
        expect(before.top).toBeGreaterThan(120);
        expect(before.left).toBeGreaterThan(0);
      }
      await card.click();
      await (await editAction(page)).click();
      if (moving) await edit(page).getByText("16:15 – 16:45", { exact: true }).click();
      if (action === "notas") await edit(page).getByLabel("Notas internas").fill("Otra nota");
      if (action === "cliente") {
        await edit(page).getByRole("button", { name: "Cambiar cliente" }).click();
        await edit(page).getByRole("searchbox").fill("Ana");
        await edit(page).getByRole("button", { name: "Ana Pérez" }).click();
      }
      await save(page).click();
      await expect(edit(page)).toHaveCount(0);
      await expect(page.getByText("Turno actualizado", { exact: true })).toBeVisible();
      await expect(board).toBeVisible();
      if (moving) await board.evaluate(el => { el.scrollLeft = 0; });
      release();
      await expectSavedCard(page, 1);
      if (moving) {
        await expect(card).toContainText("16:15");
        await expectCardUncovered(page, 1);
        await expect.poll(() => card.evaluate(el => el.getAnimations().length)).toBe(0);
        await board.evaluate(el => { el.scrollTop = 0; window.scrollTo(0, 0); });
        await page.clock.fastForward(65_000);
        await expect.poll(position).toMatchObject({ page: 0, top: 0 });
      } else {
        if (action === "cliente") await expect(card).toContainText("Ana Pérez");
        expect(await position()).toEqual(before);
        await expectCardUncovered(page, 1);
        await expect(page.getByTestId("floating-alert")).toBeInViewport();
        await page.getByRole("button", { name: "Cerrar aviso" }).click();
        expect(await position()).toEqual(before);
      }
    });
  }

  test("precarga, compara, confirma el descarte y permite borrar una sola nota", async ({ page }, info) => {
    let writes = 0;
    await page.route(endpoint, async route => {
      if (route.request().method() !== "PATCH") return route.fallback();
      writes++;
      expect(route.request().postDataJSON()).toEqual({ internal_notes: null });
      return route.fulfill({ json: { id: 1, staffMemberId: 1, startsAt: original.starts_at, status: "PENDING" } });
    });
    await open(page);
    const dialog = edit(page);
    await expect(dialog.getByRole("radio", { name: "09:00 – 09:30" })).toBeChecked();
    await expect(dialog.getByText("Cliente 1", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Cliente rápido")).toHaveCount(0);
    await expect(dialog.getByText("Estado inicial")).toHaveCount(0);
    await expect(save(page)).toBeDisabled();
    await expectAdminViewport(page);
    await page.screenshot({ path: info.outputPath("editar-turno.png") });
    await expect(page).toHaveTitle(/Turnero/);
    expect((await new AxeBuilder({ page }).withTags(["wcag2a","wcag2aa"]).analyze()).violations).toEqual([]);
    const notes = dialog.getByLabel("Notas internas");
    await expect(notes).toHaveValue("Nota interna");
    await notes.fill("Cambio");
    await expect(save(page)).toBeEnabled();
    await notes.fill("Nota interna");
    await expect(save(page)).toBeDisabled();
    await notes.clear();
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await page.getByRole("button", { name: "Seguir editando" }).click();
    await expect(notes).toHaveValue("");
    await save(page).click();
    await expectAdminNotice(page);
    await expect(page.getByText("Turno actualizado")).toBeVisible();
    await expect(page).toHaveURL(/date=2026-10-22&staff=1&status=PENDING$/);
    expect(writes).toBe(1);
  });

  test("reprograma con nuevo cliente y profesional, conserva el borrador ante 409 y refresca agenda y detalle", async ({ page }) => {
    let writes = 0;
    let availableReads = 0;
    const nextDay = "2026-10-23";
    const updated = { ...original, staff_member_id: 2, service_offering_id: 2, customer_id: 2,
      customer: { ...original.customer, id: 2, name: "Ana Pérez" },
      staff_member: { ...original.staff_member, id: 2, name: "Profesional 2" },
      service_offering: { ...original.service_offering, id: 2, name: "Barba" },
      starts_at: at("09:15", nextDay), ends_at: at("09:30", nextDay), duration_minutes: 15, internal_notes: "Nueva nota" };
    await page.route("**/availability/slots?*", route => {
      if (route.request().url().includes(nextDay)) availableReads++;
      return route.fallback();
    });
    await page.route("**/api/v1/appointments?*", route => route.fulfill({ json: {
      data: [writes === 2 ? updated : original], page: { number: 0, size: 100, total_elements: 1, total_pages: 1 },
    } }));
    // A detail refetch can start as soon as PATCH succeeds, before the drawer closes.
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route(endpoint, async route => {
      if (route.request().method() !== "PATCH") {
        if (writes < 2) return route.fulfill({ json: original });
        await pending;
        return route.fulfill({ json: updated });
      }
      writes++;
      if (writes === 1) return route.fulfill({ status: 409, json: { code: "SLOT_UNAVAILABLE" } });
      expect(route.request().postDataJSON()).toEqual({ customer_id: 2, staff_member_id: 2, service_offering_id: 2,
        starts_at: updated.starts_at, internal_notes: "Nueva nota" });
      return route.fulfill({ json: { id: 1, staffMemberId: 2, startsAt: updated.starts_at.slice(0, 19), status: "PENDING" } });
    });
    await open(page);
    const dialog = edit(page);
    await dialog.getByRole("button", { name: "Cambiar cliente" }).click();
    await dialog.getByRole("searchbox").fill("Ana");
    await dialog.getByRole("button", { name: "Ana Pérez" }).click();
    await dialog.getByLabel("Notas internas").fill("Nueva nota");
    await dialog.getByRole("combobox", { name: "Profesional", exact: true }).selectOption("2");
    await expect(save(page)).toBeDisabled();
    await dialog.getByRole("combobox", { name: "Servicio", exact: true }).selectOption("2");
    await dialog.getByLabel("Fecha del turno").fill(nextDay);
    await expect(save(page)).toBeDisabled();
    await dialog.getByText("09:00 – 09:15", { exact: true }).click();
    await save(page).click();
    await expect(dialog.getByText(/Ese horario ya no está disponible/)).toBeFocused();
    await expect(dialog.getByLabel("Notas internas")).toHaveValue("Nueva nota");
    await expect(save(page)).toBeDisabled();
    expect(availableReads).toBeGreaterThanOrEqual(2);
    await dialog.getByText("09:15 – 09:30", { exact: true }).click();
    try {
      await save(page).click();
      await expect(page).toHaveURL(/date=2026-10-23&status=PENDING$/);
      await expectSavedCard(page, 1);
      await expectCardUncovered(page, 1);
      const link = list(page).getByRole("link", { name: /Ana Pérez.*Barba/ });
      await expect(link).toBeVisible();
      await link.click();
      const detail = page.getByRole("dialog", { name: "Detalle del turno" });
      await expect(detail.getByRole("status", { name: "Cargando detalle" })).toBeVisible();
      await expect(detail).not.toContainText("Cliente 1");
      await expect(detail.getByRole("button", { name: /Editar turno|Editar notas|Más acciones|Confirmar turno|Completar turno/ })).toHaveCount(0);
    } finally {
      release();
    }
    await expect(page.getByRole("dialog").getByText("Nueva nota")).toBeVisible();
    await expect(await editAction(page)).toBeEnabled();
    expect(writes).toBe(2);
  });

  test("mantiene las notas ante error de red, validación y asignación inválida y cierra ante 404", async ({ page }) => {
    let writes = 0;
    await page.route(endpoint, route => {
      if (route.request().method() !== "PATCH") return route.fallback();
      writes++;
      if (writes === 1) return route.abort();
      if (writes === 2) return route.fulfill({ status: 400, json: { details: [{ field: "startsAt" }] } });
      if (writes === 3) return route.fulfill({ status: 409, json: { code: "STAFF_SERVICE_MISMATCH" } });
      return route.fulfill({ status: 404, json: { code: "NOT_FOUND" } });
    });
    await open(page);
    const dialog = edit(page);
    await dialog.getByLabel("Notas internas").fill("Mi nota");
    await dialog.getByText("09:15 – 09:45", { exact: true }).click();
    await save(page).click();
    await expect(dialog.getByText(/No pudimos confirmar los cambios/)).toBeVisible();
    await save(page).click();
    await expect(dialog.getByText("Revisá este dato.")).toBeVisible();
    await save(page).click();
    await expect(dialog.getByText(/Revisá el servicio asignado/)).toBeVisible();
    await expect(dialog.getByLabel("Notas internas")).toHaveValue("Mi nota");
    await expect(save(page)).toBeDisabled();
    await dialog.getByLabel("Servicio").selectOption("2");
    await dialog.getByText("09:15 – 09:30", { exact: true }).click();
    await save(page).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/El turno o uno de sus datos ya no está disponible/)).toBeVisible();
  });

  test("los turnos cerrados conservan el historial y permiten editar notas", async ({ page }) => {
    await page.route(endpoint, route => route.fulfill({ json: { ...original, status: "COMPLETED" } }));
    await open(page, true);
    await expect(edit(page).getByLabel("Fecha del turno")).toHaveCount(0);
    await expect(edit(page).getByText("Cambiar cliente")).toHaveCount(0);
    await edit(page).getByLabel("Notas internas").fill("Corrección");
    await edit(page).getByRole("button", { name: "Cancelar" }).click();
    await page.getByRole("button", { name: "Descartar", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Detalle del turno" })).toBeVisible();
  });
});

test.describe("TURN-75 · cambios de estado desde el detalle", () => {
  const endpoint = "**/api/backend/api/v1/appointments/1";
  const day = "2026-10-22";
  const at = (time: string) => `${day}T${time}:00-03:00`;
  const detail = (page: Page) => page.getByRole("dialog", { name: "Detalle del turno" });
  const more = (page: Page) => detail(page).getByRole("button", { name: "Más acciones" });
  const confirm = (page: Page) => detail(page).getByRole("button", { name: "Confirmar turno" });
  const card = (page: Page) => list(page).locator('[data-appointment-id="1"]');

  async function mockDay(page: Page, status: typeof statuses[number], withEarlier = false) {
    const row = {
      ...appointments[0], status, starts_at: at("16:30"), ends_at: at("17:00"),
      duration_minutes: 30, cancellation_reason: null as string | null,
    };
    const earlier = withEarlier ? Array.from({ length: 12 }, (_, index) => {
      const time = (slot: number) => at(String(9 + Math.floor(slot / 2)).padStart(2, "0") + (slot % 2 ? ":30" : ":00"));
      return { ...row, id: index + 2, customer: appointments[index + 1].customer, customer_id: index + 2,
        starts_at: time(index), ends_at: time(index + 1) };
    }) : [];
    await page.route(endpoint, route => route.fulfill({ json: row }));
    await page.route("**/api/backend/api/v1/appointments?*", route => {
      const filter = new URL(route.request().url()).searchParams.get("status");
      const data = [...earlier, row].filter(item => !filter || filter === item.status);
      return route.fulfill({ json: { data, page: { number: 0, size: 100, total_elements: data.length, total_pages: data.length ? 1 : 0 } } });
    });
    return row;
  }

  for (const [initial, action, label, target, badge, title] of [
    ["PENDING", "confirm", "Confirmar turno", "CONFIRMED", "Confirmado", "Turno confirmado"],
    ["PENDING", "cancel", "Cancelar turno", "CANCELLED", "Cancelado", "Turno cancelado"],
    ["CONFIRMED", "cancel", "Cancelar turno", "CANCELLED", "Cancelado", "Turno cancelado"],
    ["CONFIRMED", "complete", "Completar turno", "COMPLETED", "Completado", "Turno completado"],
    ["CONFIRMED", "no-show", "Marcar ausente", "NO_SHOW", "Ausente", "Turno marcado como ausente"],
  ] as const) {
    test(`${initial} → ${target} · un solo envío, detalle y agenda sincronizados`, async ({ page }) => {
      const row = await mockDay(page, initial, true);
      const reason = action === "cancel" && initial === "PENDING" ? "El cliente avisó" : null;
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      let writes = 0;
      await page.route(`${endpoint}/*`, async route => {
        writes++;
        const request = route.request();
        expect(request.method()).toBe("POST");
        expect(request.url().endsWith(`/appointments/1/${action}`)).toBe(true);
        if (action === "cancel") expect(request.postDataJSON()).toEqual(reason ? { cancellation_reason: reason } : {});
        else expect(request.postData()).toBeNull();
        await pending;
        row.status = target;
        row.cancellation_reason = reason;
        return route.fulfill({ json: { id: 1, status: target, cancellationReason: reason } });
      });

      await page.goto(`/agenda?date=${day}&staff=1`);
      const position = () => list(page).evaluate(el => ({ page: scrollY, top: el.scrollTop }));
      await card(page).evaluate(el => el.scrollIntoView({ block: "center" }));
      const before = await position();
      expect(before.page + before.top).toBeGreaterThan(0);
      await card(page).click();
      const drawer = detail(page);
      await expect(drawer.getByRole("button", { name: initial === "PENDING" ? "Completar turno" : "Confirmar turno" })).toHaveCount(0);
      const alert = page.getByRole("alertdialog");
      const back = alert.getByRole("button", { name: "Volver" });
      if (action === "cancel" || action === "no-show") {
        await more(page).click();
        await expect(page.getByRole("menuitem", { name: "Marcar ausente" })).toHaveCount(initial === "PENDING" ? 0 : 1);
        await page.getByRole("menuitem", { name: label }).click();
      } else if (action === "complete") {
        await drawer.getByRole("button", { name: label }).click();
      }
      if (action !== "confirm") {
        await expect(back).toBeFocused();
        await expect(alert).toContainText("Cliente 1");
        await expect(alert).toContainText("16:30");
        if (action === "cancel") await alert.getByLabel("Motivo de cancelación (opcional)").fill(reason ? `  ${reason}  ` : "   ");
        expect(writes).toBe(0);
      }
      try {
        const submit = action === "confirm" ? confirm(page) : alert.getByRole("button", { name: label, exact: true });
        await submit.dblclick();
        await expect.poll(() => writes).toBe(1);
        if (action === "confirm") await expect(more(page)).toBeDisabled();
        else await expect(back).toBeDisabled();
        await page.keyboard.press("Escape");
        await expect(action === "confirm" ? drawer : alert).toBeVisible();
      } finally {
        release();
      }

      await expect(alert).toHaveCount(0);
      await expect(drawer.getByTestId("floating-alert").getByRole("status")).toContainText(title);
      await expectAdminNotice(page, { placement: "dialog" });
      await expect(drawer.getByText(badge, { exact: true })).toBeVisible();
      await expect(drawer.getByText("Cliente 1", { exact: true })).toBeVisible();
      if (target === "CONFIRMED") {
        await expect(drawer.getByRole("button", { name: "Completar turno" })).toBeFocused();
      } else {
        await expect(drawer.getByRole("button", { name: /Más acciones|Confirmar turno|Completar turno|Editar turno/ })).toHaveCount(0);
        await expect(drawer.getByRole("button", { name: "Editar notas" })).toBeFocused();
      }
      await drawer.getByRole("button", { name: "Cerrar detalle" }).click();
      await expect(page).toHaveURL(/date=2026-10-22&staff=1$/);
      await expect(card(page)).toContainText(badge);
      await expect.poll(position).toEqual(before);
      await expectCardUncovered(page, 1);
      if (action === "cancel") {
        await card(page).click();
        await expect(drawer.getByText("Cancelado", { exact: true })).toBeVisible();
        if (reason) await expect(drawer.getByText(reason, { exact: true })).toBeVisible();
        else await expect(drawer.getByText("Motivo de cancelación")).toHaveCount(0);
      }
      expect(writes).toBe(1);
    });
  }

  test("permite volver de una cancelación con teclado, conserva el foco y descarta el motivo", async ({ page }) => {
    await mockDay(page, "CONFIRMED");
    let writes = 0;
    await page.route(`${endpoint}/*`, route => { writes++; return route.abort(); });
    await page.goto(`/agenda?date=${day}&appointment=1`);
    const alert = page.getByRole("alertdialog");
    const openCancel = async () => {
      await more(page).press("Enter");
      await page.getByRole("menuitem", { name: "Cancelar turno" }).press("Enter");
      await expect(alert.getByRole("button", { name: "Volver" })).toBeFocused();
    };
    await openCancel();
    const input = alert.getByLabel("Motivo de cancelación (opcional)");
    await input.fill("Descartar este motivo");
    const axe = await new AxeBuilder({ page }).include('[role="alertdialog"]').withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
    await alert.getByRole("button", { name: "Volver" }).press("Enter");
    await expect(more(page)).toBeFocused();
    await openCancel();
    await expect(input).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(more(page)).toBeFocused();
    const complete = detail(page).getByRole("button", { name: "Completar turno" });
    await complete.press("Enter");
    await expect(alert.getByRole("button", { name: "Volver" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(complete).toBeFocused();
    await more(page).press("Enter");
    await page.getByRole("menuitem", { name: "Marcar ausente" }).press("Enter");
    await alert.getByRole("button", { name: "Volver" }).press("Enter");
    await expect(more(page)).toBeFocused();
    await expect(detail(page).getByText("Confirmado", { exact: true })).toBeVisible();
    expect(writes).toBe(0);
  });

  test("al escribir el motivo mantiene los botones por encima del teclado virtual", async ({ page }) => {
    await mockDay(page, "PENDING");
    await page.goto(`/agenda?date=${day}&appointment=1`);
    await more(page).click();
    await page.getByRole("menuitem", { name: "Cancelar turno" }).click();
    const alert = page.getByRole("alertdialog");
    await alert.getByLabel("Motivo de cancelación (opcional)").fill("Cambio de planes");
    // Simulate Chrome's keyboard, which shrinks and pans only the visual viewport.
    const keyboard = { top: 20, height: 402 };
    await page.evaluate(({ top, height }) => {
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, {
        height: { value: height, configurable: true },
        offsetTop: { value: top, configurable: true },
      });
      viewport.dispatchEvent(new Event("resize"));
    }, keyboard);
    const box = (await alert.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(keyboard.top);
    expect(box.y + box.height).toBeLessThanOrEqual(keyboard.top + keyboard.height);
    for (const name of ["Volver", "Cancelar turno"]) {
      const button = alert.getByRole("button", { name });
      const rect = (await button.boundingBox())!;
      expect(rect.y + rect.height).toBeLessThanOrEqual(box.y + box.height);
      await button.click({ trial: true });
    }
    await alert.getByRole("button", { name: "Volver" }).click();
    await expect(more(page)).toBeFocused();
  });

  test("un nombre largo permite leer el diálogo y volver sin desplazamiento horizontal", async ({ page }) => {
    const row = await mockDay(page, "CONFIRMED");
    row.customer = { ...row.customer, name: "Fernández".repeat(10) };
    await page.goto(`/agenda?date=${day}&appointment=1`);
    await more(page).click();
    await page.getByRole("menuitem", { name: "Cancelar turno" }).click();
    const alert = page.getByRole("alertdialog");
    await expect(alert).toContainText(row.customer.name);
    expect(await alert.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await alert.getByRole("button", { name: "Volver" }).click();
    await expect(more(page)).toBeFocused();
  });

  test("avisa cuando el turno deja de coincidir con los filtros y mantiene fecha y filtros al cerrar", async ({ page }) => {
    const row = await mockDay(page, "PENDING");
    await page.route(`${endpoint}/confirm`, route => {
      row.status = "CONFIRMED";
      return route.fulfill({ json: { id: 1, status: row.status } });
    });
    await page.goto(`/agenda?date=${day}&staff=1&status=PENDING`);
    await card(page).click();
    await confirm(page).click();
    await expect(detail(page).getByTestId("floating-alert")).toContainText(/filtro/);
    await expect(detail(page).getByText("Confirmado", { exact: true })).toBeVisible();
    await detail(page).getByRole("button", { name: "Cerrar detalle" }).click();
    await expect(page).toHaveURL(/date=2026-10-22&staff=1&status=PENDING$/);
    await expect(page.getByText("No hay coincidencias", { exact: true })).toBeVisible();
  });

  test("si falla el GET tras confirmar, informa el éxito y permite reintentar sólo la lectura", async ({ page }) => {
    const row = await mockDay(page, "PENDING");
    let writes = 0;
    await page.route(`${endpoint}/confirm`, async route => {
      writes++;
      row.status = "CONFIRMED";
      await page.route(endpoint, get => get.fulfill({ status: 503, json: {} }), { times: 1 });
      await route.fulfill({ json: { id: row.id, status: row.status } });
    });
    await page.goto(`/agenda?date=${day}&appointment=1`);
    await confirm(page).click();
    const drawer = detail(page);
    await expect(drawer.getByTestId("floating-alert")).toContainText("Turno confirmado");
    await expect(confirm(page)).toHaveCount(0);
    await drawer.getByRole("button", { name: "Reintentar detalle" }).click();
    await expect(drawer.getByText("Confirmado", { exact: true })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Completar turno" })).toBeEnabled();
    expect(writes).toBe(1);
  });

  test("espera la reconexión antes de habilitar nuevas acciones tras perder la respuesta", async ({ page, context }) => {
    const row = await mockDay(page, "PENDING");
    let writes = 0;
    await page.route(`${endpoint}/confirm`, async route => {
      writes++;
      row.status = "CONFIRMED";
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      await route.abort();
    });
    await page.goto(`/agenda?date=${day}&appointment=1`);
    await confirm(page).click();
    try {
      await expect(detail(page).getByText(/Sin conexión/)).toBeVisible();
      await expect(confirm(page)).toBeDisabled();
      await expect(more(page)).toBeDisabled();
    } finally {
      await context.setOffline(false);
    }
    await expect(detail(page).getByText("Confirmado", { exact: true })).toBeVisible();
    await expect(detail(page).getByRole("button", { name: "Completar turno" })).toBeEnabled();
    expect(writes).toBe(1);
  });

  test("un 404 tardío después de volver atrás mantiene abierto el nuevo detalle", async ({ page }) => {
    const row = await mockDay(page, "PENDING", true);
    await page.route("**/api/backend/api/v1/appointments/2", route => route.fulfill({
      json: { ...row, id: 2, customer: appointments[1].customer, customer_id: 2 },
    }));
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route(`${endpoint}/confirm`, async route => {
      await pending;
      await route.fulfill({ status: 404, json: { code: "NOT_FOUND" } });
    });
    await page.goto(`/agenda?date=${day}&staff=1`);
    await card(page).click();
    await confirm(page).click();
    await expect(more(page)).toBeDisabled();
    await page.goBack();
    await list(page).locator('[data-appointment-id="2"]').click();
    await expect(detail(page).getByText("Cliente 2", { exact: true })).toBeVisible();
    const refreshed = page.waitForResponse("**/api/backend/api/v1/appointments?*");
    release();
    await refreshed;
    await expect(page).toHaveURL(/appointment=2$/);
    await expect(detail(page).getByText("Cliente 2", { exact: true })).toBeVisible();
    await expect(page.getByTestId("floating-alert")).toHaveCount(0);
  });

  for (const error of [401, 403, 404, 409, "red"] as const) {
    test(`confirmar ante ${error} · sin reintento ni éxito falso`, async ({ page }) => {
      const row = await mockDay(page, "PENDING");
      let writes = 0;
      await page.route(`${endpoint}/confirm`, async route => {
        writes++;
        if (error === "red") {
          // La respuesta se perdió después de que el servidor aplicó el cambio.
          row.status = "CONFIRMED";
          return route.abort();
        }
        if (error === 401) await session(page, true);
        if (error === 409) row.status = "CANCELLED";
        const codes = { 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND", 409: "INVALID_STATE_TRANSITION" };
        return route.fulfill({ status: error, json: { code: codes[error] } });
      });
      await page.goto(`/agenda?date=${day}&staff=1&appointment=1`);
      await confirm(page).click();
      const drawer = detail(page);
      if (error === 401) {
        await expect(page).toHaveURL(/login/);
      } else if (error === 404) {
        await expect(drawer).toHaveCount(0);
        await expect(page).toHaveURL(/date=2026-10-22&staff=1$/);
        await expect(page.getByTestId("floating-alert")).toContainText(/ya no está disponible/);
      } else {
        const message = error === 403 ? /No tenés permiso/ : error === 409 ? /estado.*cambió/i : /No recibimos confirmación del servidor/;
        await expect(drawer.getByTestId("floating-alert").getByRole("alert")).toContainText(message);
        const badge = error === 403 ? "Pendiente" : error === 409 ? "Cancelado" : "Confirmado";
        await expect(drawer.getByText(badge, { exact: true })).toBeVisible();
        if (error !== 403) await expect(confirm(page)).toHaveCount(0);
        await drawer.getByRole("button", { name: "Cerrar detalle" }).click();
        await expect(card(page)).toContainText(badge);
      }
      expect(writes).toBe(1);
    });
  }
});
