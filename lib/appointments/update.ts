import { apiFetch } from "@/lib/api/client";
import type { Appointment } from "./api";
import type { AvailabilitySelection, AppointmentSlot } from "./availability";

export type ScheduleChoice = { selection: AvailabilitySelection; slot: AppointmentSlot };
export type AppointmentSaveKind = "created" | "rescheduled" | "updated";
export type SavedAppointment = Pick<Appointment, "id" | "staffMemberId" | "startsAt" | "status">;
type Editable = Pick<Appointment, "customerId" | "staffMemberId" | "serviceOfferingId" | "startsAt" | "customerNotes" | "internalNotes">;

export function appointmentChanges(original: Editable, draft: Editable) {
  const body: {
    customer_id?: number;
    staff_member_id?: number;
    service_offering_id?: number;
    starts_at?: string;
    customer_notes?: string | null;
    internal_notes?: string | null;
  } = {};
  if (draft.customerId !== original.customerId) body.customer_id = draft.customerId;
  if (draft.staffMemberId !== original.staffMemberId) body.staff_member_id = draft.staffMemberId;
  if (draft.serviceOfferingId !== original.serviceOfferingId) body.service_offering_id = draft.serviceOfferingId;
  if (Date.parse(draft.startsAt) !== Date.parse(original.startsAt)) body.starts_at = draft.startsAt;
  const note = (value: string | null) => value?.trim() || null;
  if (note(draft.customerNotes) !== note(original.customerNotes)) body.customer_notes = note(draft.customerNotes);
  if (note(draft.internalNotes) !== note(original.internalNotes)) body.internal_notes = note(draft.internalNotes);
  return body;
}

export function updateAppointment(id: number, body: ReturnType<typeof appointmentChanges>) {
  return apiFetch<SavedAppointment>(`/api/v1/appointments/${id}`, { method: "PATCH", body });
}
