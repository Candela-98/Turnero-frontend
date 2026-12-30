"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { Button, ConfirmDiscardDialog, InlineAlert, Input, ResponsiveDialog, SaveChangesButton, Select, Textarea } from "@/components/ui";
import { ApiError } from "@/lib/api/client";
import type { Appointment } from "@/lib/appointments/api";
import { clockTime, readableDate } from "@/lib/appointments/dates";
import { appointmentChanges, updateAppointment, type AppointmentSaveKind, type SavedAppointment, type ScheduleChoice } from "@/lib/appointments/update";
import { createAppointment, type InitialAppointmentStatus } from "@/lib/appointments/create";
import { getCustomers, type CustomerSummary } from "@/lib/customers/api";
import { customerKeys } from "@/lib/customers/queries";
import { staffServiceKeys } from "@/lib/staff-members/service-queries";
import { AppointmentAvailability } from "./appointment-availability";

type Props = {
  date: string;
  staffMemberId?: number;
  onSaved: (appointment: SavedAppointment, kind: AppointmentSaveKind) => void;
};

export function AppointmentCreate(props: Props) {
  const [open, setOpen] = useState(false);
  return <AppointmentForm {...props} open={open} setOpen={setOpen} />;
}

type Edit = {
  original: Appointment;
  timezone: string;
  onMissing: () => void;
};

export function AppointmentForm({ date, staffMemberId, onSaved, open, setOpen, edit }: Props & {
  open: boolean;
  setOpen: (open: boolean) => void;
  edit?: Edit;
}) {
  const original = edit?.original;
  const notesOnly = original && original.status !== "PENDING" && original.status !== "CONFIRMED";
  const { business, refreshUser } = useAuth();
  const client = useQueryClient();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [createDirty, setDirty] = useState(false);
  const [mode, setMode] = useState<"existing" | "quick">("existing");
  const [customer, setCustomer] = useState<Pick<CustomerSummary, "id" | "name" | "phoneNumber"> | undefined>(
    original && { id: original.customerId, name: original.customerName, phoneNumber: null },
  );
  const [search, setSearch] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [page, setPage] = useState(0);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<InitialAppointmentStatus>("PENDING");
  const [customerNotes, setCustomerNotes] = useState(original?.customerNotes ?? "");
  const [internalNotes, setInternalNotes] = useState(original?.internalNotes ?? "");
  const [choice, setChoice] = useState<ScheduleChoice | undefined>(() => original && ({
    selection: { date, staffMemberId: original.staffMemberId, serviceOfferingId: original.serviceOfferingId },
    slot: { startsAt: original.startsAt, endsAt: original.endsAt },
  }));
  const changes = original && customer && choice ? appointmentChanges(original, {
    customerId: customer.id, staffMemberId: choice.selection.staffMemberId,
    serviceOfferingId: choice.selection.serviceOfferingId, startsAt: choice.slot.startsAt,
    customerNotes, internalNotes,
  }) : undefined;
  const hasChanges = !!changes && Object.keys(changes).length > 0;
  const dirty = original ? !customer || !choice || hasChanges : createDirty;
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const searchingCustomers = open && !!business && mode === "existing" && !customer;
  useEffect(() => {
    const term = search.trim();
    if (!searchingCustomers || term.length < 2 || term === customerQuery) return;
    const timer = window.setTimeout(() => setCustomerQuery(term), 300);
    return () => window.clearTimeout(timer);
  }, [search, customerQuery, searchingCustomers]);

  const filters = { q: customerQuery, page, size: 5, status: "ACTIVE" as const };
  const customers = useQuery({
    queryKey: customerKeys.list(business?.id, filters),
    queryFn: ({ signal }) => getCustomers(filters, signal),
    enabled: searchingCustomers && !!customerQuery,
    retry: false,
  });
  useEffect(() => {
    if (customers.error instanceof ApiError && customers.error.status === 401) void refreshUser();
  }, [customers.error, refreshUser]);

  function close() {
    if (submitting.current) return;
    if (dirty) setDiscard(true);
    else resetAndClose();
  }

  function resetAndClose() {
    setOpen(false);
    if (edit) return;
    setDiscard(false);
    setDirty(false);
    setMode("existing");
    setCustomer(undefined);
    setSearch("");
    setCustomerQuery("");
    setPage(0);
    setName("");
    setPhone("");
    setEmail("");
    setStatus("PENDING");
    setCustomerNotes("");
    setInternalNotes("");
    setChoice(undefined);
    setError("");
    setErrors({});
  }

  function showErrors(next: Record<string, string>) {
    setErrors(next);
    const field = Object.keys(next)[0];
    if (field) requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(`[data-appointment-field="${field}"]`)?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    const next: Record<string, string> = {};
    if (mode === "existing" && !customer) next.customer = "Elegí un cliente.";
    if (mode === "quick") {
      if (!name.trim() || name.trim().length > 100) next.name = "Ingresá un nombre de hasta 100 caracteres.";
      if (!phone.trim() || phone.trim().length > 30) next.phone = "Ingresá un teléfono de hasta 30 caracteres.";
      if (email.trim() && (email.trim().length > 150 || !/^[^\s@]+@[^\s@]+$/.test(email.trim()))) {
        next.email = "Ingresá un correo válido.";
      }
    }
    const requiresSlot = !original || changes?.starts_at || changes?.staff_member_id || changes?.service_offering_id;
    if (!choice || (requiresSlot && Date.parse(choice.slot.startsAt) <= Date.now())) next.slot = "Elegí un horario disponible.";
    showErrors(next);
    if (!choice || Object.keys(next).length || (original && !hasChanges)) return;

    submitting.current = true;
    setSaving(true);
    try {
      if (original) {
        if (!changes) return;
        const kind = changes.starts_at || changes.staff_member_id ? "rescheduled" : "updated";
        onSaved(await updateAppointment(original.id, changes), kind);
      } else {
        const saved = await createAppointment(choice.selection, choice.slot,
          mode === "existing" && customer ? { id: customer.id } : { name, phone, email },
          status, customerNotes, internalNotes);
        onSaved(saved, "created");
        resetAndClose();
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) void refreshUser();
      if (edit && failure instanceof ApiError && failure.status === 404) {
        edit.onMissing();
        return;
      }
      if (failure instanceof ApiError && ["SLOT_UNAVAILABLE", "STAFF_SERVICE_MISMATCH"].includes(failure.code ?? "")) {
        setChoice(undefined);
        const mismatch = failure.code === "STAFF_SERVICE_MISMATCH";
        if (mismatch) {
          setError("El profesional ya no ofrece ese servicio.");
          await client.invalidateQueries({ queryKey: staffServiceKeys.selection(business?.id, choice.selection.staffMemberId) });
        }
        await client.invalidateQueries({ queryKey: ["appointment-availability", business?.id] });
        showErrors(mismatch ? { service: "Revisá el servicio." } : { slot: "Ese horario ya no está disponible. Elegí otro." });
      } else {
        const details = failure instanceof ApiError ? failure.details : null;
        const fieldNames: Record<string, string> = {
          "customer.name": "name", "customer.phoneNumber": "phone", "customer.email": "email",
          customerId: "customer", startsAt: "slot", serviceOfferingId: "service",
        };
        const fieldErrors: Record<string, string> = {};
        if (Array.isArray(details)) for (const detail of details) {
          if (detail && Object.hasOwn(fieldNames, detail.field)) fieldErrors[fieldNames[detail.field]] = "Revisá este dato.";
        }
        showErrors(fieldErrors);
        if (!Object.keys(fieldErrors).length) {
          if (failure instanceof ApiError && failure.status === 403) setError("No tenés permiso para guardar este turno.");
          else if (failure instanceof ApiError && failure.status === 409) {
            setError("No se pudo guardar el turno. Revisá el cliente, el profesional y el estado actual.");
            await client.invalidateQueries({ queryKey: ["appointment-availability", business?.id] });
          } else if (failure instanceof ApiError && failure.status < 500) setError("Revisá los datos del turno y volvé a intentar.");
          else setError(edit ? "No pudimos confirmar los cambios. Revisá la agenda antes de volver a guardar."
            : "No pudimos confirmar el alta. Revisá la agenda antes de volver a guardar.");
        }
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  useEffect(() => {
    if (error) form.current?.querySelector<HTMLElement>('[data-appointment-field="error"]')?.focus();
  }, [error]);

  function field(name: string) {
    return { "data-appointment-field": name, "aria-invalid": !!errors[name],
      "aria-describedby": errors[name] ? `${formId}-${name}` : undefined };
  }
  function message(name: string) {
    return errors[name] ? <span id={`${formId}-${name}`} className="block text-sm text-error">{errors[name]}</span> : null;
  }

  return (
      <ResponsiveDialog open={open} onOpenChange={next => { if (next) setOpen(true); else close(); }}
        title={edit ? "Editar turno" : "Nuevo turno"} variant="drawer" closeLabel={edit ? "Cerrar edición" : "Cerrar nuevo turno"} closeDisabled={saving}
        trigger={edit ? undefined : <Button type="button"><Plus aria-hidden="true" />Nuevo turno</Button>}
        footer={(
          <>
            <Button type="button" variant="ghost" onClick={close} disabled={saving}>Cancelar</Button>
            {edit ? <SaveChangesButton form={formId} hasChanges={hasChanges} isSaving={saving} />
              : <Button type="submit" form={formId} disabled={saving}>{saving ? "Guardando…" : "Crear turno"}</Button>}
          </>
        )}>
        <form ref={form} id={formId} noValidate onSubmit={submit} onChange={() => setDirty(true)} className="space-y-5">
          {error && <InlineAlert tone="error" tabIndex={-1} data-appointment-field="error">{error}</InlineAlert>}
          <fieldset disabled={saving} className="space-y-5">
            {edit && (
              <div className="rounded-2xl bg-surface-container-low p-4 [overflow-wrap:anywhere]">
                <p className="text-sm font-medium text-on-surface-variant">Turno actual · {readableDate(date)}</p>
                <p className="mt-1 font-semibold tabular-nums">
                  {clockTime(edit.original.startsAt, edit.timezone)} – {clockTime(edit.original.endsAt, edit.timezone)}
                </p>
                <p className="mt-1 text-sm">{edit.original.staffMemberName} · {edit.original.serviceOfferingName}</p>
                {notesOnly && <p className="mt-2 text-sm">{edit.original.customerName} · Solo podés editar las notas de este turno.</p>}
              </div>
            )}
            {!notesOnly && <section className="space-y-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
              <h2 className="font-semibold">Cliente</h2>
              {!edit && <div className="flex flex-wrap gap-2">
                <Button type="button" aria-pressed={mode === "existing"} variant={mode === "existing" ? "subtle" : "outline"}
                  onClick={() => { setMode("existing"); setErrors({}); }}>Cliente existente</Button>
                <Button type="button" aria-pressed={mode === "quick"} variant={mode === "quick" ? "subtle" : "outline"}
                  onClick={() => { setMode("quick"); setDirty(true); setErrors({}); }}>Cliente rápido</Button>
              </div>}
              {mode === "existing" ? (
                customer ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-low p-3"
                    data-appointment-field="customer" tabIndex={-1}>
                    <div className="min-w-0 break-words">
                      <p className="text-sm font-semibold">{customer.name}</p>
                      {customer.phoneNumber ? <p className="text-sm text-on-surface-variant">{customer.phoneNumber}</p> : null}
                      {message("customer")}
                    </div>
                    <Button type="button" variant="ghost" onClick={() => {
                      setCustomer(undefined);
                      setErrors(previous => ({ ...previous, customer: "" }));
                      requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('input[data-appointment-field="customer"]')?.focus());
                    }}>Cambiar cliente</Button>
                  </div>
                ) : (
                  <>
                    <label className="block space-y-1 text-sm font-medium">
                      <span>Buscar cliente</span>
                      <Input {...field("customer")} type="search" placeholder="Nombre, teléfono o email"
                        value={search} onChange={event => {
                          setSearch(event.target.value);
                          setCustomerQuery("");
                          setPage(0);
                        }} />
                      {message("customer")}
                    </label>
                    {!customerQuery ? null : customers.isError ? <InlineAlert tone="error">No pudimos cargar los clientes.{" "}
                      <Button type="button" variant="ghost" onClick={() => void customers.refetch()}>Reintentar clientes</Button>
                    </InlineAlert> : customers.isFetching ? (
                      <p role="status" className="text-sm text-on-surface-variant">Buscando clientes…</p>
                    ) : customers.data?.data.length ? (
                      <ul aria-label="Resultados de clientes" className="divide-y divide-outline-variant rounded-lg border border-outline-variant">
                        {customers.data.data.map(result => (
                          <li key={result.id}>
                            <Button type="button" variant="ghost" className="h-auto w-full justify-start whitespace-normal break-words px-3 py-2 text-left"
                              onClick={() => {
                                setCustomer(result);
                                setDirty(true);
                                setErrors(previous => ({ ...previous, customer: "" }));
                                requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[data-appointment-field="customer"]')?.focus());
                              }}>
                              <span>{result.name}{result.phoneNumber ? ` · ${result.phoneNumber}` : ""}</span>
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : <p role="status" className="text-sm text-on-surface-variant">No encontramos clientes activos.</p>}
                    {customerQuery && customers.isSuccess && !customers.isFetching && customers.data.page.totalPages > 1 ? (
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" disabled={page === 0}
                          onClick={() => setPage(page - 1)}>Clientes anteriores</Button>
                        <Button type="button" variant="outline" disabled={page + 1 >= customers.data.page.totalPages}
                          onClick={() => setPage(page + 1)}>Más clientes</Button>
                      </div>
                    ) : null}
                  </>
                )
              ) : (
                <>
                  <label className="block space-y-1 text-sm font-medium">Nombre
                    <Input {...field("name")} value={name} onChange={event => setName(event.target.value)} required />{message("name")}
                  </label>
                  <label className="block space-y-1 text-sm font-medium">Teléfono
                    <Input {...field("phone")} type="tel" value={phone} onChange={event => setPhone(event.target.value)} required />{message("phone")}
                  </label>
                  <label className="block space-y-1 text-sm font-medium">Correo electrónico (opcional)
                    <Input {...field("email")} type="email" value={email} onChange={event => setEmail(event.target.value)} />{message("email")}
                  </label>
                </>
              )}
            </section>}

            {open && !notesOnly ? <AppointmentAvailability date={date} staffMemberId={staffMemberId} futureOnly
              serviceOfferingId={original?.serviceOfferingId} excludeAppointmentId={original?.id}
              selectedStart={choice?.slot.startsAt ?? ""} invalidService={!!errors.service} slotError={errors.slot}
              onSelectionChange={() => { setChoice(undefined); setError(""); setErrors({}); }}
              onSelect={(selection, slot) => { setChoice({ selection, slot }); setDirty(true); setError(""); setErrors({}); }} /> : null}
            {!edit && <label className="block space-y-1 text-sm font-medium">Estado inicial
              <Select value={status} onChange={event => setStatus(event.target.value === "CONFIRMED" ? "CONFIRMED" : "PENDING")}>
                <option value="PENDING">Pendiente</option>
                <option value="CONFIRMED">Confirmado</option>
              </Select>
            </label>}
            <label className="block space-y-1 text-sm font-medium">Notas del cliente
              <Textarea value={customerNotes} onChange={event => setCustomerNotes(event.target.value)} />
            </label>
            <label className="block space-y-1 text-sm font-medium">Notas internas
              <Textarea value={internalNotes} onChange={event => setInternalNotes(event.target.value)} />
            </label>
          </fieldset>
        </form>
        {/* Keep touch events from the confirmation inside the drawer's React tree. */}
        <ConfirmDiscardDialog open={discard} onOpenChange={setDiscard} onDiscard={resetAndClose} />
      </ResponsiveDialog>
  );
}
