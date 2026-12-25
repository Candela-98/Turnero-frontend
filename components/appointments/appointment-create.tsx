"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { Button, ConfirmDiscardDialog, InlineAlert, Input, ResponsiveDialog, Select, Textarea } from "@/components/ui";
import { ApiError } from "@/lib/api/client";
import type { AppointmentSlot, AvailabilitySelection } from "@/lib/appointments/availability";
import { createAppointment, type CreatedAppointment, type InitialAppointmentStatus } from "@/lib/appointments/create";
import { getCustomers, type CustomerSummary } from "@/lib/customers/api";
import { customerKeys } from "@/lib/customers/queries";
import { staffServiceKeys } from "@/lib/staff-members/service-queries";
import { AppointmentAvailability } from "./appointment-availability";

type Props = {
  date: string;
  staffMemberId?: number;
  onCreated: (appointment: CreatedAppointment) => void;
};

export function AppointmentCreate(props: Props) {
  const [open, setOpen] = useState(false);
  return <AppointmentCreateDialog {...props} open={open} setOpen={setOpen} />;
}

function AppointmentCreateDialog({ date, staffMemberId, onCreated, open, setOpen }: Props & {
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const { business, refreshUser } = useAuth();
  const client = useQueryClient();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<"existing" | "quick">("existing");
  const [customer, setCustomer] = useState<CustomerSummary>();
  const [search, setSearch] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [page, setPage] = useState(0);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<InitialAppointmentStatus>("PENDING");
  const [customerNotes, setCustomerNotes] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [choice, setChoice] = useState<{ selection: AvailabilitySelection; slot: AppointmentSlot }>();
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
    if (!choice || Date.parse(choice.slot.startsAt) <= Date.now()) next.slot = "Elegí un horario disponible.";
    showErrors(next);
    if (!choice || Object.keys(next).length) return;

    submitting.current = true;
    setSaving(true);
    try {
      const saved = await createAppointment(choice.selection, choice.slot,
        mode === "existing" && customer ? { id: customer.id } : { name, phone, email },
        status, customerNotes, internalNotes);
      onCreated(saved);
      resetAndClose();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) void refreshUser();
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
          setError(failure instanceof ApiError && failure.status < 500
            ? "Revisá los datos del turno y volvé a intentar."
            : "No pudimos confirmar el alta. Revisá la agenda antes de volver a guardar.");
        }
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  function field(name: string) {
    return { "data-appointment-field": name, "aria-invalid": !!errors[name],
      "aria-describedby": errors[name] ? `${formId}-${name}` : undefined };
  }
  function message(name: string) {
    return errors[name] ? <span id={`${formId}-${name}`} className="block text-sm text-error">{errors[name]}</span> : null;
  }

  return (
    <>
      <ResponsiveDialog open={open} onOpenChange={next => { if (next) setOpen(true); else close(); }}
        title="Nuevo turno" variant="drawer" closeLabel="Cerrar nuevo turno" closeDisabled={saving}
        trigger={<Button type="button"><Plus aria-hidden="true" />Nuevo turno</Button>}
        footer={(
          <>
            <Button type="button" variant="ghost" onClick={close} disabled={saving}>Cancelar</Button>
            <Button type="submit" form={formId} disabled={saving}>{saving ? "Guardando…" : "Crear turno"}</Button>
          </>
        )}>
        <form ref={form} id={formId} noValidate onSubmit={submit} onChange={() => setDirty(true)} className="space-y-5">
          {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}
          <fieldset disabled={saving} className="space-y-5">
            <section className="space-y-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
              <h2 className="font-semibold">Cliente</h2>
              <div className="flex flex-wrap gap-2">
                <Button type="button" aria-pressed={mode === "existing"} variant={mode === "existing" ? "subtle" : "outline"}
                  onClick={() => { setMode("existing"); setErrors({}); }}>Cliente existente</Button>
                <Button type="button" aria-pressed={mode === "quick"} variant={mode === "quick" ? "subtle" : "outline"}
                  onClick={() => { setMode("quick"); setDirty(true); setErrors({}); }}>Cliente rápido</Button>
              </div>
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
            </section>

            {open ? <AppointmentAvailability date={date} staffMemberId={staffMemberId} futureOnly
              selectedStart={choice?.slot.startsAt ?? ""} invalidService={!!errors.service} slotError={errors.slot}
              onSelectionChange={() => { setChoice(undefined); setError(""); setErrors({}); }}
              onSelect={(selection, slot) => { setChoice({ selection, slot }); setDirty(true); setError(""); setErrors({}); }} /> : null}
            <label className="block space-y-1 text-sm font-medium">Estado inicial
              <Select value={status} onChange={event => setStatus(event.target.value === "CONFIRMED" ? "CONFIRMED" : "PENDING")}>
                <option value="PENDING">Pendiente</option>
                <option value="CONFIRMED">Confirmado</option>
              </Select>
            </label>
            <label className="block space-y-1 text-sm font-medium">Notas del cliente
              <Textarea value={customerNotes} onChange={event => setCustomerNotes(event.target.value)} />
            </label>
            <label className="block space-y-1 text-sm font-medium">Notas internas
              <Textarea value={internalNotes} onChange={event => setInternalNotes(event.target.value)} />
            </label>
          </fieldset>
        </form>
      </ResponsiveDialog>
      <ConfirmDiscardDialog open={discard} onOpenChange={setDiscard} onDiscard={resetAndClose} />
    </>
  );
}
