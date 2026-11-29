import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
    businessDate,
    clockTime,
    readableDate,
} from "@/lib/appointments/dates";

import type { CustomerAppointmentStatus } from "@/lib/customer-appointments/api";

export type CustomerAppointmentCardProps = {
    serviceName: string | null;
    staffName: string | null;
    startsAt: string;
    endsAt: string;
    status: CustomerAppointmentStatus;
    timezone?: string;
};

const statusLabels: Record<CustomerAppointmentStatus, string> = {
    PENDING: "Pendiente",
    CONFIRMED: "Confirmado",
    CANCELLED: "Cancelado",
    COMPLETED: "Completado",
    NO_SHOW: "No asistió",
};

const statusTones: Record<
    CustomerAppointmentStatus,
    NonNullable<BadgeProps["tone"]>
> = {
    PENDING: "pending",
    CONFIRMED: "positive",
    CANCELLED: "error",
    COMPLETED: "neutral",
    NO_SHOW: "error",
};

export function CustomerAppointmentCard(
    props: CustomerAppointmentCardProps,
) {
    // TURN-121 already serializes each timestamp in the business timezone.
    // Keep its wall-clock values if the public profile (IANA zone) is unavailable.
    const startDate = props.timezone
        ? businessDate(props.timezone, new Date(props.startsAt))
        : props.startsAt.slice(0, 10);
    const endDate = props.timezone
        ? businessDate(props.timezone, new Date(props.endsAt))
        : props.endsAt.slice(0, 10);

    const dateLabel = readableDate(startDate);
    const startTime = props.timezone ? clockTime(props.startsAt, props.timezone) : props.startsAt.slice(11, 16);
    const endTime = props.timezone ? clockTime(props.endsAt, props.timezone) : props.endsAt.slice(11, 16);
    const endsOnAnotherDay = startDate !== endDate;

    return (
        <article className="min-w-0">
            <Card className="min-w-0 space-y-3 break-words p-5">
                <h3 className="text-base font-semibold">
                    {props.serviceName ?? "Servicio no disponible"}
                </h3>

                <p className="text-sm text-on-surface-variant">
                    {props.staffName ?? "Profesional no disponible"}
                </p>

                <p className="font-medium">{dateLabel}</p>

                <p className="text-sm">
                    <time dateTime={props.startsAt}>{startTime}</time>
                    {" – "}
                    <time dateTime={props.endsAt}>{endTime}</time>

                    {endsOnAnotherDay && (
                        <span> ({readableDate(endDate)})</span>
                    )}
                </p>

                <Badge tone={statusTones[props.status]}>
                    {statusLabels[props.status]}
                </Badge>
            </Card>
        </article>
    );
}
