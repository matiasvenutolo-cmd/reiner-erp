/**
 * Qué volvió de cada envío a un tercero. La vuelta se registra por pieza de la orden, no por remito: si la misma pieza
 * salió varias veces (dos tandas, o un proceso después de otro), cada vuelta completa primero el envío más viejo.
 */
export type Envio = { id: string; otPiezaId: string; cantidad: number; fecha: Date };
export type Vuelta = { otPiezaId: string; cantidad: number; fecha: Date; resultado: "ok" | "no_ok" | null };
export type Vuelto = { cantidad: number; noOk: number; ultima: Date | null };

export function repartirVueltas(envios: Envio[], vueltas: Vuelta[]): Map<string, Vuelto> {
  const r = new Map<string, Vuelto>(envios.map((e) => [e.id, { cantidad: 0, noOk: 0, ultima: null }]));
  const porFecha = <T extends { fecha: Date }>(xs: T[]) => [...xs].sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
  const enOrden = porFecha(envios);
  for (const v of porFecha(vueltas)) {
    let resto = v.cantidad;
    for (const e of enOrden) {
      if (!resto) break;
      if (e.otPiezaId !== v.otPiezaId || e.fecha > v.fecha) continue;
      const x = r.get(e.id)!;
      const toma = Math.min(resto, e.cantidad - x.cantidad);
      if (toma <= 0) continue;
      x.cantidad += toma;
      if (v.resultado === "no_ok") x.noOk += toma;
      x.ultima = v.fecha;
      resto -= toma;
    }
  }
  return r;
}

/** La parte del costo de un servicio que le toca a una orden, si en el mismo envío fueron piezas de varias. */
export function parteDeLaOrden(items: { cantidad: number; otMaquinaId: string | null }[], otMaquinaId: string): number {
  const total = items.reduce((n, i) => n + i.cantidad, 0);
  return total ? items.filter((i) => i.otMaquinaId === otMaquinaId).reduce((n, i) => n + i.cantidad, 0) / total : 0;
}

/** El proveedor cargado que se llama igual que el destino de un remito (el destino es texto libre). */
export const proveedorDe = (proveedores: { id: string; razonSocial: string }[], destino: string): string | null =>
  proveedores.find((p) => p.razonSocial.trim().toLowerCase() === destino.trim().toLowerCase())?.id ?? null;
