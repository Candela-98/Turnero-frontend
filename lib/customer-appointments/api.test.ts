import { afterEach, expect, it, vi } from "vitest";
import { CustomerSessionStore } from "@/lib/auth/customer-session";
import { adaptCustomerAppointments, customerAppointmentsKey, getCustomerAppointments, type CustomerAppointmentPageDto } from "./api";
const dto: CustomerAppointmentPageDto = { data: [{ id: 1, service_offering: { id: null, name: null }, staff_member: { id: 2, name: "Ana" }, starts_at: "2026-11-25T23:45:00-03:00", ends_at: "2026-11-26T00:15:00-03:00", status: "CONFIRMED" }], page: { number: 2, size: 50, total_elements: 101, total_pages: 3 } };
afterEach(() => vi.unstubAllGlobals());
it("adapts the actual DTO, nullable names and zero-based pagination", () => {
  expect(adaptCustomerAppointments(dto)).toEqual({ appointments: [{ id: 1, serviceName: null, staffName: "Ana", startsAt: dto.data[0].starts_at, endsAt: dto.data[0].ends_at, status: "CONFIRMED" }], page: 2, size: 50, totalElements: 101, totalPages: 3 });
  expect(adaptCustomerAppointments({ ...dto, data: [] }).totalElements).toBe(101);
});
it("separates business, account and page keys", () => {
  const keys = [customerAppointmentsKey("a", 1, 0), customerAppointmentsKey("b", 1, 0), customerAppointmentsKey("a", 2, 0), customerAppointmentsKey("a", 1, 1)];
  expect(new Set(keys.map(key => JSON.stringify(key))).size).toBe(4);
});
it("uses the private request boundary, query signal and canonical parameters", async () => {
  const store = new CustomerSessionStore("studio");
  const request = vi.spyOn(store, "requestPrivate").mockResolvedValue(dto);
  const signal = new AbortController().signal;
  expect((await getCustomerAppointments(store, 2, signal)).page).toBe(2);
  expect(request).toHaveBeenCalledWith("appointments?page=2&size=50&sort=starts_at%2Cdesc", { signal });
  store.dispose();
});
it.each(["logout", "business", "account"])("aborts appointments and rejects late results on %s changes", async change => {
  const sessionDto = (id = 7) => ({ business: { id: 10, name: "Studio", slug: "studio" }, customer: { id, name: "Client", email: null, phone_number: null, status: "ACTIVE", public_booking_blocked: false } });
  let resolve!: (value: Response) => void;
  const delayed = new Promise<Response>(yes => { resolve = yes; });
  let signal!: AbortSignal;
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(sessionDto()))
    .mockImplementationOnce((_url, options) => { signal = options.signal; return delayed; })
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json(sessionDto(change === "account" ? 8 : 7)));
  vi.stubGlobal("fetch", fetch);
  const store = new CustomerSessionStore("studio");
  try {
    await store.restore();
    const key = customerAppointmentsKey("studio", 7, 0);
    const pending = store.cache.fetchQuery({ queryKey: key, queryFn: ({ signal }) => getCustomerAppointments(store, 0, signal) }).catch(() => null);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    if (change === "business") store.dispose();
    else { await store.signOut(); await store.signIn("new-session"); }
    expect(signal.aborted).toBe(true);
    resolve(Response.json(dto)); await pending;
    expect(store.cache.getQueryData(key)).toBeUndefined();
    if (change === "account") expect(store.getSnapshot().session?.customer.id).toBe(8);
  } finally { store.dispose(); }
});
