"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCustomerSession } from "@/components/auth/customer-session-provider";
import { Button, EmptyState, InlineAlert, Pagination, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api/client";
import { customerAppointmentsKey, getCustomerAppointments } from "@/lib/customer-appointments/api";
import { CustomerAppointmentCard } from "./customer-appointment-card";

export function CustomerAppointments({ timezone }: { timezone?: string }) {
  const { state } = useCustomerSession();
  if (state.status !== "authenticated" || !state.session) return null;
  return <section aria-labelledby="customer-appointments-title" className="space-y-4">
    <h2 id="customer-appointments-title" className="text-xl font-semibold">Mis turnos</h2>
    <AppointmentList key={state.session.customer.id} timezone={timezone} customerId={state.session.customer.id} />
  </section>;
}
function AppointmentList({ timezone, customerId }: { timezone?: string; customerId: number }) {
  const { store } = useCustomerSession();
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: customerAppointmentsKey(store.slug, customerId, page),
    queryFn: ({ signal }) => getCustomerAppointments(store, page, signal),
    refetchOnWindowFocus: false,
  });
  if (query.isPending) return <div role="status" aria-label="Cargando tus turnos" className="space-y-3"><p>Cargando tus turnos…</p><Skeleton className="h-40 w-full" /></div>;
  if (query.isError) return <InlineAlert tone="error" title={query.error instanceof ApiError && query.error.status === 403 ? "No tenés acceso a los turnos de este negocio" : "No pudimos cargar tus turnos"}>
    <Button variant="outline" onClick={() => void query.refetch()}>Reintentar turnos</Button>
  </InlineAlert>;
  const result = query.data;
  return <div className="space-y-4" aria-busy={query.isFetching}>
    {result.appointments.length ? <ul className="space-y-3" aria-label="Tus turnos">
      {result.appointments.map(item => <li key={item.id}><CustomerAppointmentCard {...item} timezone={timezone} /></li>)}
    </ul> : <EmptyState title={result.totalElements === 0 ? "Todavía no tenés turnos propios en este negocio" : "No hay turnos en esta página"}
      description="Las reservas realizadas como invitado no aparecen aquí."
      action={page > 0 ? <Button variant="outline" onClick={() => setPage(0)}>Volver a la primera página</Button> : undefined} />}
    <Pagination page={page} pageCount={result.totalPages} onPageChange={setPage} disabled={query.isFetching} label="Paginación de mis turnos" />
  </div>;
}
