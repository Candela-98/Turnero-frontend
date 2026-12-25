import { afterEach, expect, it, vi } from "vitest";
import { createAppointment, type AppointmentCustomer } from "./create";

afterEach(() => vi.unstubAllGlobals());

it.each([
  { customer: { id: 7 }, fields: { customer_id: 7 }, status: "PENDING" },
  { customer: { name: " Ana ", phone: " 123 ", email: " " },
    fields: { customer: { name: "Ana", phone_number: "123", email: null } }, status: "CONFIRMED" },
] as const)("sends only the accepted create fields for $status", async ({ customer, fields, status }) => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ id: 8, priceCents: 4500, durationMinutes: 30 }, { status: 201 }));
  vi.stubGlobal("fetch", fetch);
  const startsAt = "2026-12-21T10:00:00-03:00";
  const saved = await createAppointment({ date: "2026-12-21", staffMemberId: 2, serviceOfferingId: 3 },
    { startsAt, endsAt: "2026-12-21T10:30:00-03:00" }, customer as AppointmentCustomer, status, "", " Nota ");
  expect(fetch).toHaveBeenCalledWith("/api/backend/api/v1/appointments", expect.objectContaining({ method: "POST" }));
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
    ...fields, staff_member_id: 2, service_offering_id: 3, starts_at: startsAt, status,
    customer_notes: null, internal_notes: "Nota",
  });
  expect(saved).toMatchObject({ id: 8, priceCents: 4500, durationMinutes: 30 });
});
