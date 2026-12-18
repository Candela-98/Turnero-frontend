import { afterEach, expect, it, vi } from "vitest";
import { getDailyAvailability } from "./availability";
import { appointmentKeys } from "./queries";

const selection = { date: "2026-10-20", staffMemberId: 2, serviceOfferingId: 3 };
const startsAt = "2026-10-20T14:00:00-03:00";
const endsAt = "2026-10-20T14:30:00-03:00";
const envelope = {
  date: selection.date, staff_member_id: 2, service_offering_id: 3,
  timezone: "America/Argentina/Buenos_Aires",
  slots: [
    { starts_at: startsAt, ends_at: endsAt, available: true },
    { starts_at: "2026-10-20T15:00:00-03:00", ends_at: "2026-10-20T15:30:00-03:00", available: false },
  ],
};

afterEach(() => vi.unstubAllGlobals());

it("sends the edit exclusion and cancellation signal, preserving the available slot offset", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json(envelope));
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;

  expect(await getDailyAvailability({ ...selection, excludeAppointmentId: 9 }, signal)).toEqual({
    timezone: envelope.timezone,
    slots: [{ startsAt, endsAt }],
  });
  expect(fetch).toHaveBeenCalledWith(
    "/api/backend/api/v1/availability/slots?date=2026-10-20&staff_member_id=2&service_offering_id=3&exclude_appointment_id=9",
    expect.objectContaining({ signal }),
  );
});

it("isolates queries by business, date, staff, service and excluded appointment", () => {
  const key = appointmentKeys.availability(1, selection);
  expect(appointmentKeys.availability(2, selection)).not.toEqual(key);
  for (const changed of [
    { date: "2026-10-21" }, { staffMemberId: 5 }, { serviceOfferingId: 6 }, { excludeAppointmentId: 9 },
  ]) {
    expect(appointmentKeys.availability(1, { ...selection, ...changed })).not.toEqual(key);
  }
});

it("distinguishes empty availability from backend errors and mismatched selections", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ ...envelope, slots: [] }))
    .mockResolvedValueOnce(Response.json({ message: "Selección inválida" }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ ...envelope, staff_member_id: 8 }));
  vi.stubGlobal("fetch", fetch);

  await expect(getDailyAvailability(selection)).resolves.toMatchObject({ slots: [] });
  await expect(getDailyAvailability(selection)).rejects.toMatchObject({ status: 400 });
  await expect(getDailyAvailability(selection)).rejects.toThrow("Respuesta de disponibilidad inválida");
});
