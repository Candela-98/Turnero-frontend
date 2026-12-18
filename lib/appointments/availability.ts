import { apiFetch } from "@/lib/api/client";
import { validDate } from "./dates";

export type AvailabilitySelection = {
  date: string;
  staffMemberId: number;
  serviceOfferingId: number;
  excludeAppointmentId?: number;
};

export type AppointmentSlot = { startsAt: string; endsAt: string };

type DailyAvailabilityDto = {
  date: string;
  staff_member_id: number;
  service_offering_id: number;
  timezone: string;
  slots: { starts_at: string; ends_at: string; available: boolean }[];
};

function isOffsetTimestamp(value: unknown): value is string {
  return typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2}(?::\d{2})?)$/.test(value)
    && Number.isFinite(Date.parse(value));
}

export async function getDailyAvailability(selection: AvailabilitySelection, signal?: AbortSignal) {
  const { date, staffMemberId, serviceOfferingId, excludeAppointmentId } = selection;
  const ids = [staffMemberId, serviceOfferingId, ...(excludeAppointmentId === undefined ? [] : [excludeAppointmentId])];
  if (!validDate(date) || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    throw new Error("Selección de disponibilidad inválida.");
  }

  const params = new URLSearchParams({
    date,
    staff_member_id: String(staffMemberId),
    service_offering_id: String(serviceOfferingId),
  });
  if (excludeAppointmentId !== undefined) params.set("exclude_appointment_id", String(excludeAppointmentId));

  const result = await apiFetch<DailyAvailabilityDto>(`/api/v1/availability/slots?${params}`, { signal });
  if (result?.date !== date || result.staff_member_id !== staffMemberId || result.service_offering_id !== serviceOfferingId
      || typeof result.timezone !== "string" || !result.timezone || !Array.isArray(result.slots)) {
    throw new Error("Respuesta de disponibilidad inválida.");
  }
  // Validate the IANA zone before it reaches the renderer.
  new Intl.DateTimeFormat("es-AR", { timeZone: result.timezone });

  const slots: AppointmentSlot[] = [];
  for (const slot of result.slots) {
    if (typeof slot?.available !== "boolean" || !isOffsetTimestamp(slot.starts_at) || !isOffsetTimestamp(slot.ends_at)
        || Date.parse(slot.ends_at) <= Date.parse(slot.starts_at)) {
      throw new Error("Horario inválido en la respuesta de disponibilidad.");
    }
    if (slot.available) slots.push({ startsAt: slot.starts_at, endsAt: slot.ends_at });
  }
  return { timezone: result.timezone, slots };
}
