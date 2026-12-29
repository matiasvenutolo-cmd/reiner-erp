/**
 * Comentarios 28/12 — la ficha de la pieza se edita entera y se guarda con un solo botón. Los valores viajan como texto,
 * tal como se ven en pantalla: con la misma forma se comparan "lo que hay" y "lo que se cargó".
 */
export type PasoFicha = {
  /** Id del paso, o `NUEVO` + algo para uno que todavía no se guardó. */
  id: string;
  procesoId: string;
  /** Vacío = el centro del proceso. */
  centroTrabajoId: string;
  descripcion: string;
  dispositivoId: string;
  ops: string;
  setupMin: string;
  minPorUnidad: string;
  proveedorId: string;
  plazoDias: string;
};

export type Ficha = {
  nombre: string;
  codigo: string;
  revision: string;
  numeroPlano: string;
  conjuntoId: string;
  tamano: string;
  instrumentacion: string;
  clase: string;
  material: string;
  materialCantidad: string;
  materialUnidad: string;
  materialDeStock: boolean;
  barraTipoId: string;
  proveedorHabitualId: string;
  plazoCompraDias: string;
  pasos: PasoFicha[];
};

export const NUEVO = "nuevo-";
export const esNuevo = (p: Pick<PasoFicha, "id">) => p.id.startsWith(NUEVO);
export const firmaFicha = (f: Ficha) => JSON.stringify(f);
export const UNIDADES = ["kg", "m", "mm", "u.", "m²"];
export const NOMBRE_CLASE: Record<string, string> = { fabricada: "se fabrica en REINER", a_medida: "a medida (la fabrica un proveedor)", comercial: "comercial (se compra hecha)" };

/** "12,5" → 12.5; vacío → null. Rechaza lo que no es un número de 0 o más. */
export function leerNumero(v: string, que: string, opciones: { entero?: boolean; max?: number } = {}): number | null {
  const limpio = v.trim().replace(",", ".");
  if (!limpio) return null;
  const n = Number(limpio);
  if (!/^\d*\.?\d+$|^\d+\.$/.test(limpio) || !Number.isFinite(n)) throw new Error(`${que}: poné un número (0 o más).`);
  if (opciones.entero && !Number.isInteger(n)) throw new Error(`${que}: va un número entero.`);
  if (n > (opciones.max ?? 999_999)) throw new Error(`${que}: el número es demasiado grande.`);
  return n;
}
export const comoTexto = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

const mismoNumero = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.trim().replace(",", "."));
  return x === y || (!!x && !!y && Number(x) === Number(y));
};

type NombresPaso = { proceso: (id: string) => string; centro: (id: string) => string; dispositivo: (id: string) => string };

/** Qué cambió en los pasos que quedan, los nuevos y los quitados. `hoja` cambia la hoja de ruta; `datos` son tiempos, OPS y proveedor. */
export function compararPasos(antes: PasoFicha[], ahora: PasoFicha[], n: NombresPaso): { hoja: string[]; datos: string[]; quitados: string[]; otroProceso: string[] } {
  const hoja: string[] = [];
  const datos: string[] = [];
  const previo = new Map(antes.map((p, i) => [p.id, { p, i }]));
  const siguen = new Set(ahora.map((p) => p.id));
  const paso = (p: PasoFicha, i: number) => `paso ${i + 1} · ${n.proceso(p.procesoId)}`;
  const quitados = antes.filter((p) => !siguen.has(p.id)).map((p) => p.id);
  const otroProceso: string[] = [];
  antes.forEach((p, i) => {
    if (!siguen.has(p.id)) hoja.push(`paso eliminado (${paso(p, i)})`);
  });
  const ordenAntes = antes.filter((p) => siguen.has(p.id)).map((p) => p.id);
  const ordenAhora = ahora.filter((p) => previo.has(p.id)).map((p) => p.id);
  if (ordenAntes.join() !== ordenAhora.join()) hoja.push(`orden de los pasos: ${ahora.map((p) => n.proceso(p.procesoId)).join(" → ")}`);
  ahora.forEach((p, i) => {
    const x = previo.get(p.id)?.p;
    if (!x) {
      hoja.push(`paso agregado (${paso(p, i)})`);
      return;
    }
    if (x.procesoId !== p.procesoId) {
      otroProceso.push(p.id);
      hoja.push(`${paso(x, i)} → ${n.proceso(p.procesoId)}`);
    }
    if (x.centroTrabajoId !== p.centroTrabajoId) hoja.push(`centro del ${paso(p, i)} → ${p.centroTrabajoId ? n.centro(p.centroTrabajoId) : "el del proceso"}`);
    if (x.descripcion.trim() !== p.descripcion.trim()) hoja.push(`detalle del ${paso(p, i)} → ${p.descripcion.trim() ? `«${p.descripcion.trim()}»` : "borrado"}`);
    if (x.dispositivoId !== p.dispositivoId) hoja.push(`dispositivo del ${paso(p, i)} → ${p.dispositivoId ? n.dispositivo(p.dispositivoId) : "ninguno"}`);
    for (const [k, l] of [["ops", "OPS"], ["setupMin", "setup"], ["minPorUnidad", "min/unidad"], ["plazoDias", "plazo en días"]] as const) {
      if (!mismoNumero(x[k], p[k])) datos.push(`paso ${i + 1} ${l} ${x[k].trim() || "—"} → ${p[k].trim() || "—"}`);
    }
    if (x.proveedorId !== p.proveedorId) datos.push(`paso ${i + 1} proveedor cambiado`);
  });
  return { hoja, datos, quitados, otroProceso };
}
