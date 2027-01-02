"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Scissors, UserRound, UserRoundCheck } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { Badge, Button, FloatingAlert, InlineAlert, ResponsiveDialog, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api/client";
import { getAppointment, statusLabels, type AgendaFilters, type Appointment } from "@/lib/appointments/api";
import { businessDate, clockTime, readableDate } from "@/lib/appointments/dates";
import { appointmentKeys } from "@/lib/appointments/queries";
import { professionalCondition } from "@/lib/appointments/timeline";
import { formatPriceCents } from "@/lib/format/money";

import { AppointmentActions, useAppointmentTransition } from "./appointment-actions";
import { AppointmentForm } from "./appointment-form";
import type { AppointmentSaveKind, SavedAppointment } from "@/lib/appointments/update";

type AppointmentDetailProps = {
  onSaved: (saved: SavedAppointment, kind: AppointmentSaveKind) => void;
  onMissing: () => void;
  rawId: string | null;
  mobile: boolean;
  statusFilter: AgendaFilters["status"];
  timezone?: string;
  onClose: () => void;
  onRestoreFocus: () => void;
};

export function AppointmentDetail({ rawId, timezone, mobile, statusFilter, onClose, onRestoreFocus, onSaved, onMissing }: AppointmentDetailProps) {
  const [editing, setEditing] = useState<Appointment>();
  const transition = useAppointmentTransition(onMissing, statusFilter);
  const { notice } = transition;
  const { business, refreshUser } = useAuth();
  const id = rawId && /^[1-9]\d*$/.test(rawId) && Number.isSafeInteger(Number(rawId)) ? Number(rawId) : null;
  const query = useQuery({
    queryKey: appointmentKeys.detail(business?.id, id),
    queryFn: ({ signal }) => getAppointment(id!, signal),
    enabled: Boolean(business && id),
    retry: false,
    staleTime: 0,
  });

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) void refreshUser();
  }, [query.error, refreshUser]);

  if (editing && timezone) {
    return <AppointmentForm
      open
      date={businessDate(timezone, new Date(editing.startsAt))}
      staffMemberId={editing.staffMemberId}
      edit={{ original: editing, timezone, onMissing }}
      setOpen={() => setEditing(undefined)}
      onSaved={onSaved}
    />;
  }

  let content;
  if (!id) {
    content = <InlineAlert tone="error">Turno no encontrado.</InlineAlert>;
  } else if (query.fetchStatus === "paused") {
    content = <InlineAlert tone="pending">Sin conexión. Actualizaremos el turno cuando vuelvas a estar en línea.</InlineAlert>;
  } else if (query.isPending) {
    content = (
      <div role="status" aria-label="Cargando detalle" className="space-y-5 motion-reduce:[&>*]:animate-none">
        <Skeleton className="h-36 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  } else if (query.error) {
    const status = query.error instanceof ApiError ? query.error.status : undefined;
    if (status === 404) content = <InlineAlert tone="error">Turno no encontrado.</InlineAlert>;
    else if (status === 403) content = <InlineAlert tone="error">No tenés acceso a este turno.</InlineAlert>;
    else content = (
      <InlineAlert tone="error">
        No pudimos cargar el turno. <Button variant="ghost" onClick={() => void query.refetch()}>Reintentar detalle</Button>
      </InlineAlert>
    );
  } else if (query.data) {
    content = <AppointmentSummary appointment={query.data} timezone={timezone} />;
  }

  return (
    <ResponsiveDialog
      open={rawId !== null}
      onOpenChange={open => { if (!open) onClose(); }}
      variant="drawer"
      closeDisabled={Boolean(transition.pending)}
      footer={notice || (query.isSuccess && timezone) ? (
        <div className="min-w-0 flex-1 space-y-3">
          {notice && (
            <FloatingAlert placement="dialog" title={notice.title} tone={notice.error ? "error" : "positive"}
              onDismiss={transition.dismiss} dismissLabel="Cerrar aviso">{notice.description}</FloatingAlert>
          )}
          {query.isSuccess && timezone && (
            <AppointmentActions key={query.data.status} appointment={query.data} timezone={timezone}
              mobile={mobile} refreshing={query.fetchStatus !== "idle"} transition={transition} onEdit={() => setEditing(query.data)} />
          )}
        </div>
      ) : undefined}
      title="Detalle del turno"
      closeLabel="Cerrar detalle"
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (!document.querySelector('[role="dialog"]')) onRestoreFocus();
      }}
    >
      {content}
    </ResponsiveDialog>
  );
}

function AppointmentSummary({ appointment, timezone }: { appointment: Appointment; timezone?: string }) {
  const { startsAt, endsAt, status } = appointment;
  const startDate = timezone ? businessDate(timezone, new Date(startsAt)) : null;
  const date = startDate ? readableDate(startDate) : startsAt;
  const time = timezone
    ? `${clockTime(startsAt, timezone)} – ${clockTime(endsAt, timezone)}${businessDate(timezone, new Date(endsAt)) !== startDate ? " (+1 día)" : ""}`
    : `${startsAt} – ${endsAt}`;
  const statusTone = status === "CONFIRMED" || status === "COMPLETED" ? "positive" : status === "PENDING" ? "pending" : "neutral";

  const references = [
    { label: "Cliente", name: appointment.customerName, condition: appointment.customerStatus === "INACTIVE" ? "Inactivo" : null, Icon: UserRound },
    { label: "Servicio", name: appointment.serviceOfferingName, condition: appointment.serviceOfferingStatus === "INACTIVE" ? "Inactivo" : null, Icon: Scissors },
    { label: "Profesional", name: appointment.staffMemberName, condition: professionalCondition(appointment), Icon: UserRoundCheck },
  ];
  const metadata = [
    { label: "Duración", value: `${appointment.durationMinutes} min` },
    { label: "Precio", value: formatPriceCents(appointment.priceCents) },
    { label: "Origen", value: appointment.source === "ADMIN" ? "Administración" : "Reserva pública" },
  ];
  const { customerNotes, internalNotes, cancellationReason } = appointment;
  const notes = [
    { label: "Del cliente", value: customerNotes?.trim() ? customerNotes : null, empty: "Sin notas del cliente" },
    { label: "Internas", value: internalNotes?.trim() ? internalNotes : null, empty: "Sin notas internas" },
  ];

  return (
    <div className="space-y-5 [overflow-wrap:anywhere]">
      <div className="rounded-2xl bg-surface-container-low p-4 sm:p-5">
        <p className="flex items-center gap-2 text-sm font-medium text-on-surface-variant">
          <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <span>{date}</span>
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{time}</p>
          <Badge tone={statusTone}>{statusLabels[status]}</Badge>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest">
        <dl className="divide-y divide-outline-variant px-4 sm:px-5">
          {references.map(({ label, name, condition, Icon }) => (
            <div key={label} className="relative py-3.5 pl-13">
              <dt className="text-sm text-on-surface-variant">
                <span aria-hidden="true" className="absolute top-1/2 left-0 grid size-10 -translate-y-1/2 place-items-center rounded-xl bg-surface-container-low text-primary">
                  <Icon className="size-5" />
                </span>
                {label}
              </dt>
              <dd className="font-semibold">
                {name}{condition && <span className="font-normal text-on-surface-variant"> · {condition}</span>}
              </dd>
            </div>
          ))}
        </dl>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-3 border-t border-outline-variant bg-surface-container-low/50 px-4 py-4 min-[380px]:grid-cols-[1fr_1fr_1.3fr] sm:grid-cols-3 sm:px-5">
          {metadata.map(({ label, value }) => (
            <div key={label}>
              <dt className="text-xs text-on-surface-variant">{label}</dt>
              <dd className="mt-1 text-sm font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
        <h2 className="font-semibold">Notas</h2>
        {notes.some(({ value }) => value !== null) ? (
          <dl className="mt-3 space-y-3">
            {notes.map(({ label, value, empty }) => (
              <div key={label}>
                <dt className="text-sm font-medium">{label}</dt>
                <dd className="mt-1 whitespace-pre-wrap text-sm text-on-surface-variant">{value ?? empty}</dd>
              </div>
            ))}
          </dl>
        ) : <p className="mt-1 text-sm text-on-surface-variant">Sin notas del cliente ni internas</p>}
        {cancellationReason?.trim() && (
          <div className="mt-3 border-t border-outline-variant pt-3">
            <h3 className="text-sm font-medium">Motivo de cancelación</h3>
            <p className="mt-1 whitespace-pre-wrap text-sm text-on-surface-variant">{cancellationReason}</p>
          </div>
        )}
      </section>
    </div>
  );
}
