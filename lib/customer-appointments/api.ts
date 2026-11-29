import type { CustomerSessionStore } from "@/lib/auth/customer-session";

export type CustomerAppointmentStatus = "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
type NamedReference = { id: number | null; name: string | null };
export type CustomerAppointmentPageDto = {
  data: { id: number; service_offering: NamedReference; staff_member: NamedReference;
    starts_at: string; ends_at: string; status: CustomerAppointmentStatus }[];
  page: { number: number; size: number; total_elements: number; total_pages: number };
};
export const CUSTOMER_APPOINTMENTS_SIZE = 50;
export const CUSTOMER_APPOINTMENTS_SORT = "starts_at,desc";
export function adaptCustomerAppointments(dto: CustomerAppointmentPageDto) {
  return {
    appointments: dto.data.map(item => ({ id: item.id, serviceName: item.service_offering.name,
      staffName: item.staff_member.name, startsAt: item.starts_at, endsAt: item.ends_at, status: item.status })),
    page: dto.page.number, size: dto.page.size, totalElements: dto.page.total_elements, totalPages: dto.page.total_pages,
  };
}
export function customerAppointmentsKey(slug: string, customerId: number, page: number) {
  return ["customer", slug, customerId, "appointments", { page, size: CUSTOMER_APPOINTMENTS_SIZE, sort: CUSTOMER_APPOINTMENTS_SORT }] as const;
}
export async function getCustomerAppointments(store: CustomerSessionStore, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ page: String(page), size: String(CUSTOMER_APPOINTMENTS_SIZE), sort: CUSTOMER_APPOINTMENTS_SORT });
  return adaptCustomerAppointments(await store.requestPrivate<CustomerAppointmentPageDto>(`appointments?${params}`, { signal }));
}
