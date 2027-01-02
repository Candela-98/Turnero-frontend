import type { QueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api/client";
import type { AppointmentStatus } from "./api";
import { appointmentKeys, refreshAppointmentLists } from "./queries";

export type AppointmentAction = "confirm" | "cancel" | "complete" | "no-show";

// The first action is the primary one in the detail drawer.
export const actionsByStatus: Record<AppointmentStatus, readonly AppointmentAction[]> = {
  PENDING: ["confirm", "cancel"],
  CONFIRMED: ["complete", "no-show", "cancel"],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

export function changeAppointmentStatus(id: number, action: AppointmentAction, reason?: string) {
  const cancellationReason = reason?.trim();
  const body = action === "cancel" ? { cancellation_reason: cancellationReason || undefined } : undefined;
  return apiFetch<{ id: number; status: AppointmentStatus }>(`/api/v1/appointments/${id}/${action}`, {
    method: "POST", body,
  });
}

// The POST only returns a summary. Refetch the complete detail, including its references.
export async function refreshAppointmentStatus(client: QueryClient, businessId: number, id: number) {
  const detail = appointmentKeys.detail(businessId, id);
  await Promise.all([
    client.invalidateQueries({ queryKey: detail, exact: true }),
    refreshAppointmentLists(client, businessId),
  ]);
}
