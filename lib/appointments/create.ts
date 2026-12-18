import { apiFetch } from "@/lib/api/client";
import type { AvailabilitySelection, AppointmentSlot } from "./availability";

export type InitialAppointmentStatus = "PENDING" | "CONFIRMED";
export type AppointmentCustomer = { id: number } | { name: string; phone: string; email: string };
export type CreatedAppointment = {
  id: number;
  staffMemberId: number;
  status: InitialAppointmentStatus;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  priceCents: number;
};

export async function createAppointment(
  selection: AvailabilitySelection,
  slot: AppointmentSlot,
  customer: AppointmentCustomer,
  status: InitialAppointmentStatus,
  customerNotes: string,
  internalNotes: string,
) {
  const customerFields = "id" in customer ? { customer_id: customer.id } : {
    customer: { name: customer.name.trim(), phone_number: customer.phone.trim(), email: customer.email.trim() || null },
  };
  return apiFetch<CreatedAppointment>("/api/v1/appointments", {
    method: "POST",
    body: {
      ...customerFields,
      staff_member_id: selection.staffMemberId,
      service_offering_id: selection.serviceOfferingId,
      starts_at: slot.startsAt,
      status,
      customer_notes: customerNotes.trim() || null,
      internal_notes: internalNotes.trim() || null,
    },
  });
}
