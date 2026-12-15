const arsFormatter = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });
export function formatPriceCents(cents: number) { return arsFormatter.format(cents / 100); }
