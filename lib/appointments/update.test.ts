import { afterEach, expect, it, vi } from "vitest";
import { appointmentChanges, updateAppointment } from "./update";

const original = {
  id: 42, customerId: 1, staffMemberId: 2, serviceOfferingId: 3, startsAt: "2030-01-01T09:15:00-03:00",
  customerNotes: null, internalNotes: "Cuidado", status: "PENDING", durationMinutes: 15, priceCents: 3500,
};
afterEach(() => vi.unstubAllGlobals());

it("ignora reversiones, espacios y cambios de representación del mismo instante", () => {
  expect(appointmentChanges(original, {
    ...original, customerNotes: " ", internalNotes: " Cuidado ", startsAt: "2030-01-01T12:15:00Z",
  })).toEqual({});
});

it("distingue una nota eliminada de una nota sin editar", () => {
  expect(appointmentChanges(original, { ...original, internalNotes: " " })).toEqual({ internal_notes: null });
});

it("envía solo los cambios permitidos al BFF con el offset del horario elegido", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json(original));
  vi.stubGlobal("fetch", fetch);
  const startsAt = "2030-01-02T11:15:00-03:00";
  const draft = { ...original, startsAt, customerId: 4, serviceOfferingId: 5, staffMemberId: 6, customerNotes: " Ana ",
    status: "CONFIRMED", durationMinutes: 45, priceCents: 0 };
  await updateAppointment(original.id, appointmentChanges(original, draft));
  expect(fetch).toHaveBeenCalledWith("/api/backend/api/v1/appointments/42", expect.objectContaining({ method: "PATCH" }));
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
    starts_at: startsAt, customer_id: 4, service_offering_id: 5, staff_member_id: 6, customer_notes: "Ana",
  });
});
