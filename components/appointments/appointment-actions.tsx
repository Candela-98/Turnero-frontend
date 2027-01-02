"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, CircleCheck, Ellipsis, Pencil } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { Button, ConfirmActionDialog, Textarea } from "@/components/ui";
import { ActionMenu } from "@/components/ui/action-menu";
import { ApiError } from "@/lib/api/client";
import type { AgendaFilters, Appointment } from "@/lib/appointments/api";
import { businessDate, clockTime, compactDate } from "@/lib/appointments/dates";
import {
  actionsByStatus, changeAppointmentStatus, refreshAppointmentStatus, type AppointmentAction,
} from "@/lib/appointments/status";

const copy = {
  confirm: { label: "Confirmar turno", pending: "Confirmando…", success: "Turno confirmado" },
  complete: { label: "Completar turno", pending: "Completando…", success: "Turno completado",
    question: "¿Completar turno?", consequence: "El turno quedará registrado como atendido." },
  "no-show": { label: "Marcar ausente", pending: "Registrando…", success: "Turno marcado como ausente",
    question: "¿Marcar al cliente como ausente?", consequence: "Se registrará que el cliente no asistió." },
  cancel: { label: "Cancelar turno", pending: "Cancelando…", success: "Turno cancelado",
    question: "¿Cancelar turno?", consequence: "El turno dejará de ocupar ese horario." },
};

type Notice = { title: string; error?: boolean; description?: string };

export function useAppointmentTransition(onMissing: () => void, statusFilter: AgendaFilters["status"]) {
  const { business, refreshUser } = useAuth();
  const client = useQueryClient();
  const sending = useRef(false);
  const [pending, setPending] = useState<AppointmentAction>();
  const [notice, setNotice] = useState<Notice>();

  async function submit(appointment: Appointment, action: AppointmentAction, reason?: string) {
    if (!business || sending.current || !actionsByStatus[appointment.status].includes(action)) return;
    sending.current = true;
    setPending(action);
    setNotice(undefined);
    try {
      let result: Notice;
      try {
        const saved = await changeAppointmentStatus(appointment.id, action, reason);
        result = {
          title: copy[action].success,
          description: statusFilter === appointment.status && statusFilter !== saved.status
            ? "El turno dejó de coincidir con el filtro de estado de la agenda." : undefined,
        };
      } catch (error) {
        const status = error instanceof ApiError ? error.status : undefined;
        if (status === 401) {
          await refreshUser();
          return;
        }
        if (status === 404) {
          onMissing();
          return;
        }
        if (status === 403) {
          setNotice({ error: true, title: "No tenés permiso para cambiar el estado del turno." });
          return;
        }
        // A failed connection can hide a committed write. Read back before allowing another action.
        result = status === 409
          ? { error: true, title: "El estado del turno cambió.", description: "Revisá el detalle antes de continuar." }
          : { error: true, title: "No recibimos confirmación del servidor.", description: "Revisá el estado actualizado del turno." };
      }
      await refreshAppointmentStatus(client, business.id, appointment.id);
      setNotice(result);
    } finally {
      sending.current = false;
      setPending(undefined);
    }
  }

  return { pending, notice, submit, dismiss: () => setNotice(undefined) };
}

type ActionsProps = {
  appointment: Appointment;
  timezone: string;
  mobile: boolean;
  refreshing: boolean;
  onEdit: () => void;
  transition: ReturnType<typeof useAppointmentTransition>;
};

export function AppointmentActions({ appointment, timezone, mobile, refreshing, onEdit, transition }: ActionsProps) {
  const [primary, ...other] = actionsByStatus[appointment.status];
  const { notice, pending, submit, dismiss } = transition;
  const [confirming, setConfirming] = useState<Exclude<AppointmentAction, "confirm">>();
  const [reason, setReason] = useState("");
  const menuButton = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const disabled = Boolean(pending) || refreshing;
  const confirmation = confirming && copy[confirming];

  // A status change replaces the original trigger, including the entire menu for closed appointments.
  useEffect(() => {
    if (notice && !disabled) mainButton.current?.focus({ preventScroll: true });
  }, [notice, disabled]);

  function choose(action: AppointmentAction) {
    if (disabled) return;
    dismiss();
    if (action === "confirm") void submit(appointment, action);
    else setConfirming(action);
  }

  const edit = () => { dismiss(); onEdit(); };
  const menu = [
    ...(mobile ? [{ label: "Editar turno", onSelect: edit }] : []),
    ...other.map(action => ({
      label: copy[action].label, onSelect: () => choose(action), danger: action === "cancel",
    })),
  ];
  const moreActions = primary && (
    <ActionMenu actions={menu} trigger={
      <Button ref={menuButton} variant="outline" aria-label="Más acciones" disabled={disabled}
        className="max-md:w-11 max-md:px-0 md:mr-auto">
        <Ellipsis aria-hidden="true" /><span className="hidden md:inline">Más acciones</span>
      </Button>
    } />
  );

  return (
    <>
      <div className="flex items-center justify-end gap-3">
        {!mobile && moreActions}
        {(!primary || !mobile) && (
          <Button ref={primary ? undefined : mainButton} variant="outline" className="max-md:flex-1" disabled={disabled} onClick={edit}>
            <Pencil aria-hidden="true" />{primary ? "Editar turno" : "Editar notas"}
          </Button>
        )}
        {primary && (
          <Button ref={mainButton} className="max-md:flex-1" disabled={disabled} onClick={() => choose(primary)}>
            {primary === "confirm" ? <Check aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
            {pending === primary ? copy[primary].pending : copy[primary].label}
          </Button>
        )}
        {mobile && moreActions}
      </div>
      {confirming && confirmation && (
        <ConfirmActionDialog open title={confirmation.question} cancelLabel="Volver" fitVisualViewport={confirming === "cancel"}
          description={`${appointment.customerName} · ${compactDate(businessDate(timezone, new Date(appointment.startsAt)))} · ${clockTime(appointment.startsAt, timezone)}. ${confirmation.consequence} Esta acción no se puede deshacer.`}
          onOpenChange={open => { if (!open) { setConfirming(undefined); setReason(""); } }}
          confirmLabel={pending ? confirmation.pending : confirmation.label}
          danger={confirming === "cancel"} pending={Boolean(pending)} confirmDisabled={refreshing}
          onConfirm={async () => {
            await submit(appointment, confirming, reason);
            setConfirming(undefined);
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            const trigger = confirming === "complete" ? mainButton : menuButton;
            trigger.current?.focus({ preventScroll: true });
          }}
        >
          {confirming === "cancel" && (
            <label className="block space-y-2 text-sm font-medium">
              <span>Motivo de cancelación (opcional)</span>
              <Textarea disabled={disabled} value={reason} onChange={event => setReason(event.target.value)} />
            </label>
          )}
        </ConfirmActionDialog>
      )}
    </>
  );
}
