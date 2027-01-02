import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import { appointmentKeys } from "./queries";
import { actionsByStatus, changeAppointmentStatus, refreshAppointmentStatus } from "./status";

afterEach(() => vi.unstubAllGlobals());

it("ofrece sólo las transiciones válidas, con la acción principal primero", () => {
  expect(actionsByStatus).toEqual({
    PENDING: ["confirm", "cancel"],
    CONFIRMED: ["complete", "no-show", "cancel"],
    COMPLETED: [],
    CANCELLED: [],
    NO_SHOW: [],
  });
});

it.each([
  ["confirm", "CONFIRMED"],
  ["complete", "COMPLETED"],
  ["no-show", "NO_SHOW"],
] as const)("envía %s sin cuerpo y devuelve el resumen", async (action, status) => {
  const result = { id: 42, status };
  const fetch = vi.fn().mockResolvedValue(Response.json(result));
  vi.stubGlobal("fetch", fetch);
  await expect(changeAppointmentStatus(42, action)).resolves.toEqual(result);
  expect(fetch).toHaveBeenCalledWith(`/api/backend/api/v1/appointments/42/${action}`,
    expect.objectContaining({ method: "POST", body: undefined }));
});

it.each([
  ["  A pedido del cliente  ", { cancellation_reason: "A pedido del cliente" }],
  ["   ", {}],
  [undefined, {}],
] as const)("normaliza el motivo opcional %s en el POST de cancelación", async (reason, body) => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ id: 42, status: "CANCELLED" }));
  vi.stubGlobal("fetch", fetch);
  await changeAppointmentStatus(42, "cancel", reason);
  expect(fetch).toHaveBeenCalledWith("/api/backend/api/v1/appointments/42/cancel",
    expect.objectContaining({ method: "POST", body: JSON.stringify(body) }));
});

it("propaga el conflicto sin repetir el POST", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ code: "INVALID_STATE_TRANSITION" }, { status: 409 }));
  vi.stubGlobal("fetch", fetch);
  await expect(changeAppointmentStatus(42, "complete")).rejects.toMatchObject({
    status: 409, code: "INVALID_STATE_TRANSITION",
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("invalida el detalle, agendas filtradas, disponibilidad y dashboard sólo del negocio actual", async () => {
  const client = new QueryClient();
  const date = "2026-10-22";
  const selection = { date, serviceOfferingId: 2, staffMemberId: 1 };
  const keys = (business: number) => [
    appointmentKeys.day(business, "UTC", date, { staff: "ALL", status: "ALL" }),
    appointmentKeys.day(business, "UTC", date, { staff: "1", status: "PENDING" }),
    appointmentKeys.detail(business, 42),
    appointmentKeys.availability(business, selection),
    appointmentKeys.availability(business, { ...selection, excludeAppointmentId: 10 }),
    ["dashboard", business, date],
  ];
  const affected = keys(1);
  const unaffected = [...keys(2), appointmentKeys.detail(1, 43), appointmentKeys.staff(1)];
  for (const key of [...affected, ...unaffected]) client.setQueryData(key, []);
  await refreshAppointmentStatus(client, 1, 42);
  for (const key of affected) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of unaffected) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});
