import type { QueryClient } from "@tanstack/react-query";

import { getStaffMembers } from "@/lib/staff-members/api";
import type { AvailabilitySelection } from "./availability";
import type { AgendaFilters } from "./api";
export const appointmentKeys = {
  availability: (businessId: number | undefined, selection: AvailabilitySelection) => ["appointment-availability", businessId, selection] as const,
  detail: (businessId: number | undefined, id: number | null) => ["appointment-detail", businessId, id] as const,
  day: (businessId: number | undefined, timezone: string | undefined, date: string, filters: AgendaFilters) => ["appointments", businessId, timezone, date, filters] as const,
  staff: (businessId: number | undefined) => ["staff-members", businessId, "agenda"] as const,
  business: (businessId: number | undefined) => ["agenda-business", businessId] as const,
};

export async function refreshAppointmentLists(client: QueryClient, businessId: number | undefined) {
  if (businessId === undefined) return;
  await Promise.all([
    client.invalidateQueries({ queryKey: ["appointments", businessId] }),
    client.invalidateQueries({ queryKey: ["appointment-availability", businessId] }),
    client.invalidateQueries({ queryKey: ["dashboard", businessId] }),
  ]);
}

/** Reuse the complete catalog, including inactive staff. Search is local after all pages load. */
export async function getAgendaStaff(signal?: AbortSignal) {
  const members = [];
  for (let page = 0; ; page++) {
    signal?.throwIfAborted();
    const result = await getStaffMembers({ q: "", status: "ALL", page, size: 100 }, signal);
    if (result.page.number !== page || (result.data.length === 0 && page + 1 < result.page.total_pages)) throw new Error("Paginación de profesionales inconsistente");
    members.push(...result.data);
    if (page + 1 >= result.page.total_pages) return members;
  }
}
