/**
 * Reunión 23/12 — «Modelo» de una pieza: para qué máquina PS sirve. Se carga a mano en la ficha (no se deduce del
 * código, que se puede editar) y es obligatorio en las piezas de una máquina PS. Lo usa el asistente de órdenes para
 * elegir solo lo que depende de 120 / 124 y de con o sin instrumentar.
 */
export const TAMANOS = [
  ["120", "120"],
  ["124", "124"],
  ["ambos", "120 y 124"],
] as const;
export const INSTRUMENTACIONES = [
  ["I", "Instrumentada (I)"],
  ["S", "Sin instrumentar (S)"],
  ["ambas", "I y S"],
] as const;

export type ModeloPieza = { tamano: string | null; instrumentacion: string | null };

export const esTamano = (v: string) => TAMANOS.some(([x]) => x === v);
export const esInstrumentacion = (v: string) => INSTRUMENTACIONES.some(([x]) => x === v);
export const modeloCompleto = (p: ModeloPieza) => !!p.tamano && !!p.instrumentacion;

/** "120 · I", "120 y 124 · I y S"… o null si falta. */
export function textoModelo(p: ModeloPieza): string | null {
  if (!modeloCompleto(p)) return null;
  return `${p.tamano === "ambos" ? "120 y 124" : p.tamano} · ${p.instrumentacion === "ambas" ? "I y S" : p.instrumentacion}`;
}
