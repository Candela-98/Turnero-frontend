"use client";

import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/components/auth/auth-provider";
import { Button, InlineAlert, Input, Select, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api/client";
import { getDailyAvailability, type AppointmentSlot, type AvailabilitySelection } from "@/lib/appointments/availability";
import { useAgendaClock } from "@/lib/appointments/use-agenda-clock";
import { businessDate, clockTime, validDate } from "@/lib/appointments/dates";
import { appointmentKeys, getAgendaStaff } from "@/lib/appointments/queries";
import { staffServiceKeys } from "@/lib/staff-members/service-queries";
import { getStaffServices } from "@/lib/staff-members/services";

type Props = {
  date: string;
  staffMemberId?: number;
  serviceOfferingId?: number;
  excludeAppointmentId?: number;
  selectedStart: string;
  onSelectionChange: () => void;
  onSelect: (selection: AvailabilitySelection, slot: AppointmentSlot) => void;
  invalidService?: boolean;
  slotError?: string;
  futureOnly?: boolean;
};

export function AppointmentAvailability({ date: initialDate, staffMemberId, serviceOfferingId, excludeAppointmentId, selectedStart, onSelectionChange, onSelect, invalidService, slotError, futureOnly = false }: Props) {
  const { business, refreshUser } = useAuth();
  const [date, setDate] = useState(initialDate);
  const [staffId, setStaffId] = useState(staffMemberId ?? 0);
  const [serviceId, setServiceId] = useState(serviceOfferingId ?? 0);
  const slotGroupName = useId();
  const slotErrorId = slotError ? `${slotGroupName}-error` : undefined;
  const now = useAgendaClock();

  const staffQuery = useQuery({
    queryKey: appointmentKeys.staff(business?.id),
    queryFn: ({ signal }) => getAgendaStaff(signal),
    enabled: !!business,
    retry: false,
  });
  const staff = staffQuery.data?.filter(member => member.status === "ACTIVE") ?? [];
  const activeStaffId = staff.some(member => member.id === staffId) ? staffId : 0;

  const servicesQuery = useQuery({
    queryKey: staffServiceKeys.selection(business?.id, activeStaffId),
    queryFn: ({ signal }) => getStaffServices(activeStaffId, signal),
    enabled: !!business && !!activeStaffId,
    retry: false,
  });
  const services = servicesQuery.data?.filter(service => service.status === "ACTIVE") ?? [];
  const activeServiceId = services.some(service => service.id === serviceId) ? serviceId : 0;

  const selection: AvailabilitySelection = {
    date, staffMemberId: activeStaffId, serviceOfferingId: activeServiceId, excludeAppointmentId,
  };
  const ready = validDate(date) && !!activeStaffId && !!activeServiceId;
  const slotsQuery = useQuery({
    queryKey: appointmentKeys.availability(business?.id, selection),
    queryFn: ({ signal }) => getDailyAvailability(selection, signal),
    enabled: !!business && ready,
    retry: false,
  });
  const slots = (slotsQuery.data?.slots ?? []).filter(slot => !futureOnly || (now !== null && Date.parse(slot.startsAt) > now));
  const failedQuery = [staffQuery, servicesQuery, slotsQuery].find(query => query.isError);
  const unauthorized = failedQuery?.error instanceof ApiError && failedQuery.error.status === 401;
  useEffect(() => { if (unauthorized) void refreshUser(); }, [unauthorized, refreshUser]);

  const loading = !business || staffQuery.isFetching || (!!activeStaffId && servicesQuery.isFetching) || (ready && slotsQuery.isFetching);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
        <label className="space-y-1 text-sm font-medium">
          <span>Fecha del turno</span>
          <Input type="date" value={date} onChange={event => { setDate(event.target.value); onSelectionChange(); }} />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>Profesional</span>
          <Select value={activeStaffId} onChange={event => {
            setStaffId(Number(event.target.value));
            setServiceId(0);
            onSelectionChange();
          }}>
            <option value={0}>Elegí un profesional</option>
            {staff.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
          </Select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>Servicio</span>
          <Select className="truncate" data-appointment-field="service" aria-invalid={invalidService || undefined} aria-describedby={invalidService ? "appointment-service-error" : undefined} value={activeServiceId} disabled={!activeStaffId || servicesQuery.isFetching} onChange={event => {
            setServiceId(Number(event.target.value));
            onSelectionChange();
          }}>
            <option value={0}>Elegí un servicio</option>
            {services.map(service => (
              <option key={service.id} value={service.id}>
                {service.name} · {service.durationMinutes} min
              </option>
            ))}
          </Select>
          {invalidService ? <span id="appointment-service-error" className="block text-error">Revisá el servicio asignado al profesional.</span> : null}
        </label>
      </div>

      {slotError ? (
        <p id={slotErrorId} data-appointment-field="slot" tabIndex={-1} role="alert"
          className="scroll-mt-4 text-sm font-medium text-error">
          {slotError}
        </p>
      ) : null}
      {failedQuery ? (
        <InlineAlert tone="error">
          {failedQuery === slotsQuery ? "No pudimos cargar la disponibilidad." : "No pudimos cargar las opciones."}
          <Button variant="ghost" onClick={() => void failedQuery.refetch()}>Reintentar</Button>
        </InlineAlert>
      ) : loading ? (
        <div role="status" aria-label="Cargando disponibilidad"><Skeleton className="h-20 rounded-xl" /></div>
      ) : !staff.length ? (
        <p className="text-sm text-on-surface-variant">No hay profesionales activos.</p>
      ) : activeStaffId && !services.length ? (
        <p className="text-sm text-on-surface-variant">Este profesional no tiene servicios activos asignados.</p>
      ) : ready && slotsQuery.data ? (
        <fieldset className="space-y-3" aria-invalid={!!slotErrorId || undefined} aria-describedby={slotErrorId}>
          <legend className="font-semibold">Horarios disponibles</legend>
          {slots.length ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {slots.map(slot => {
                const zone = slotsQuery.data.timezone;
                const start = clockTime(slot.startsAt, zone);
                const end = clockTime(slot.endsAt, zone);
                const nextDay = businessDate(zone, new Date(slot.endsAt)) !== date;
                return (
                  <label key={slot.startsAt} className="block cursor-pointer">
                    <input type="radio" name={slotGroupName} className="peer sr-only"
                      checked={Date.parse(selectedStart) === Date.parse(slot.startsAt)} onChange={() => onSelect(selection, slot)} />
                    <span className="flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest px-2 text-center text-sm font-medium peer-checked:border-primary peer-checked:bg-primary-fixed peer-checked:text-primary peer-focus-visible:outline-focus-ring">
                      {start} – {end}{nextDay ? " (+1 día)" : ""}
                    </span>
                  </label>
                );
              })}
            </div>
          ) : <p role="status" className="text-sm text-on-surface-variant">No hay horarios disponibles para esta selección.</p>}
        </fieldset>
      ) : <p className="text-sm text-on-surface-variant">Elegí fecha, profesional y servicio para ver los horarios.</p>}
    </div>
  );
}
