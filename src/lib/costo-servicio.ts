/**
 * El costo de un servicio de terceros (respuestas de Julián, 29/12). A veces se sabe el precio de cada pieza y otras
 * sólo el total del remito. El de cada pieza va a su orden; si se sabe sólo el total, queda en el remito y en la orden
 * figura como dato faltante: nunca se reparte por cantidad.
 */
export type Moneda = "ARS" | "USD" | "EUR";
export type ItemCosto = { id: string; nombre: string; cantidad: number; costo: number | null };
export type CostoPorItem = { id: string; costo: number }[];

/** Importe que se escribe a mano: con coma o punto decimal. null = no es un número. */
export function leerImporte(texto: string): number | null {
  const t = texto.trim().replace(/\s|\$/g, "");
  // "1.250.000,50" y "1250000.50" son lo mismo; "1.250.000" también son miles.
  const limpio = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  return /^\d+(\.\d+)?$/.test(limpio) ? Number(limpio) : null;
}
export const escribirImporte = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

const centavos = (n: number) => Math.round(n * 100) / 100;
export const sumarCostos = (costos: number[]) => centavos(costos.reduce((n, c) => n + c, 0));

export type CamposCosto = { porPieza: boolean; total: string; piezas: Record<string, string>; moneda: Moneda };

/** Lo escrito en el formulario. `null` = no se cargó nada (en la vuelta, el costo se puede dejar para después). */
export function leerCampos(c: CamposCosto, items: ItemCosto[]): { error: string } | { total: number; porItem: CostoPorItem | null } | null {
  if (!c.porPieza) {
    if (!c.total.trim()) return null;
    const total = leerImporte(c.total);
    return total === null ? { error: "El costo va en números (0 si fue sin cargo)." } : { total: centavos(total), porItem: null };
  }
  if (items.every((i) => !c.piezas[i.id]?.trim())) return null;
  const porItem: CostoPorItem = [];
  for (const i of items) {
    const texto = c.piezas[i.id] ?? "";
    if (!texto.trim()) return { error: `Falta el costo de ${i.nombre}. Si no lo tenés, cargá sólo el total del remito.` };
    const n = leerImporte(texto);
    if (n === null) return { error: `El costo de ${i.nombre} va en números (0 si fue sin cargo).` };
    porItem.push({ id: i.id, costo: centavos(n) });
  }
  return { total: sumarCostos(porItem.map((x) => x.costo)), porItem };
}

/**
 * Lo que costó cada pieza del servicio, o null si no se sabe. Con una sola pieza en el remito, el total es el suyo; si
 * fue sin cargo, todas valen cero. Con varias, sólo valen si están todos y suman el costo vigente (si después se eligió otra cotización, ya no sirven).
 */
export function costosPorItem(items: { id: string; costo: number | null }[], total: number | null): Map<string, number> | null {
  if (total === null || !items.length) return null;
  if (items.length === 1 || total === 0) return new Map(items.map((i) => [i.id, total]));
  if (items.some((i) => i.costo === null) || sumarCostos(items.map((i) => i.costo!)) !== centavos(total)) return null;
  return new Map(items.map((i) => [i.id, i.costo!]));
}
