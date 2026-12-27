/**
 * Barras redondas por metro (comentarios del cliente 11/12 y 15/12). Cada barra se sigue por separado: el operario
 * elige la que usó y carga cuánto le quedó. Si lo que queda no supera el recorte mínimo del tipo, la barra sale del
 * stock sola; si el operario ve que no sirve, la manda a scrap. Los largos se cargan en mm y el stock se lee en metros.
 */
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { barra, barraMovimiento, barraTipo, otPieza, pieza, usuario, type Barra, type BarraTipo } from "@/lib/db/schema";

export const DIAMETRO_MAX = 76;
const LARGO_MAX = 12000;

export type TipoConBarras = BarraTipo & { barras: Barra[]; metros: number; bajo: boolean };

/** Los tipos con sus barras disponibles (la más corta primero: conviene gastar los sobrantes). */
export async function getTiposBarra(): Promise<TipoConBarras[]> {
  const [tipos, barras] = await Promise.all([
    db.select().from(barraTipo).where(eq(barraTipo.archivado, false)).orderBy(asc(barraTipo.material), asc(barraTipo.diametroMm)),
    db.select().from(barra).where(eq(barra.estado, "disponible")).orderBy(asc(barra.largoMm), asc(barra.codigo)),
  ]);
  return tipos.map((t) => {
    const suyas = barras.filter((b) => b.tipoId === t.id);
    const metros = suyas.reduce((n, b) => n + b.largoMm, 0) / 1000;
    return { ...t, barras: suyas, metros, bajo: t.puntoReordenM > 0 && metros <= t.puntoReordenM };
  });
}

export const getBarrasBajoReorden = async () => (await getTiposBarra()).filter((t) => t.bajo);

/** Qué es una barra con ese largo: disponible, recorte (hasta el mínimo del tipo, inclusive) o terminada. */
export const estadoConLargo = (largoMm: number, recorteMinMm: number): "disponible" | "scrap" | "agotada" => (largoMm === 0 ? "agotada" : largoMm <= recorteMinMm ? "scrap" : "disponible");

const enteroMm = (n: number, que: string) => {
  if (!Number.isFinite(n) || n < 0) throw new Error(`Cargá ${que} en milímetros.`);
  return Math.round(n);
};

export async function crearTipoBarra(d: { material: string; diametroMm: number }): Promise<void> {
  const material = d.material.trim().replace(/\s+/g, " ");
  if (!material) throw new Error("Falta el material.");
  if (!(d.diametroMm > 0 && d.diametroMm <= DIAMETRO_MAX)) throw new Error(`Por metro se llevan las barras redondas de hasta ${DIAMETRO_MAX} mm de diámetro.`);
  const iguales = await db
    .select()
    .from(barraTipo)
    .where(and(sql`lower(${barraTipo.material}) = ${material.toLowerCase()}`, eq(barraTipo.diametroMm, d.diametroMm)));
  if (iguales.some((x) => !x.archivado)) throw new Error("Ese material y diámetro ya está en la lista.");
  // Si se había quitado, vuelve con su configuración y su historia.
  if (iguales[0]) await db.update(barraTipo).set({ archivado: false }).where(eq(barraTipo.id, iguales[0].id));
  else await db.insert(barraTipo).values({ material, diametroMm: d.diametroMm });
}

export async function configurarTipoBarra(id: string, d: { puntoReordenM: number; recorteMinMm: number }): Promise<void> {
  if (!Number.isFinite(d.puntoReordenM) || d.puntoReordenM < 0) throw new Error("El punto de reorden va en metros, 0 o más.");
  await db.update(barraTipo).set({ puntoReordenM: d.puntoReordenM, recorteMinMm: enteroMm(d.recorteMinMm, "el recorte mínimo") }).where(eq(barraTipo.id, id));
}

export async function quitarTipoBarra(id: string): Promise<void> {
  const [b] = await db.select({ id: barra.id }).from(barra).where(and(eq(barra.tipoId, id), eq(barra.estado, "disponible"))).limit(1);
  if (b) throw new Error("Todavía hay barras de ese tipo en stock.");
  await db.update(barraTipo).set({ archivado: true }).where(eq(barraTipo.id, id));
}

/** Alta de una o varias barras iguales. Devuelve los códigos, para marcarlas. */
export async function cargarBarras(d: { tipoId: string; cantidad: number; largoMm: number; usuarioId: string }): Promise<string[]> {
  const cantidad = Math.round(d.cantidad);
  if (!(cantidad >= 1 && cantidad <= 50)) throw new Error("La cantidad de barras va de 1 a 50.");
  const largo = enteroMm(d.largoMm, "el largo");
  return db.transaction(async (tx) => {
    const [tipo] = await tx.select().from(barraTipo).where(eq(barraTipo.id, d.tipoId));
    if (!tipo) throw new Error("Ese tipo de barra ya no existe.");
    if (largo <= tipo.recorteMinMm || largo > LARGO_MAX) throw new Error(`El largo va en milímetros: una barra de 3 m son 3000 (hasta ${LARGO_MAX}).`);
    // Dos altas a la vez no pueden tomar el mismo número.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('barra_codigo'))`);
    const [{ max }] = await tx.select({ max: sql<number>`coalesce(max(substring(${barra.codigo} from 2)::int), 0)`.mapWith(Number) }).from(barra);
    const codigos = Array.from({ length: cantidad }, (_, i) => `B${String(max + 1 + i).padStart(4, "0")}`);
    const nuevas = await tx.insert(barra).values(codigos.map((codigo) => ({ codigo, tipoId: tipo.id, largoInicialMm: largo, largoMm: largo }))).returning({ id: barra.id });
    await tx.insert(barraMovimiento).values(nuevas.map((b) => ({ barraId: b.id, tipo: "alta", largoAntesMm: 0, largoDespuesMm: largo, usuarioId: d.usuarioId })));
    return codigos;
  });
}

/**
 * El operario usó una barra. `quedaMm` es lo que midió después de cortar; con `scrap`, lo que quedó no sirve (y el largo
 * es opcional). `vistoMm` es el largo que tenía en pantalla: si otro la usó en el medio, no se pisa.
 */
export async function usarBarra(d: { barraId: string; vistoMm: number; quedaMm: number | null; scrap: boolean; otPiezaId?: string | null; usuarioId: string }): Promise<string> {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(barra).where(eq(barra.id, d.barraId)).for("update");
    if (!b) throw new Error("Esa barra no existe.");
    if (b.estado !== "disponible" || b.largoMm !== d.vistoMm) throw new Error(`La barra ${b.codigo} cambió recién: elegila de nuevo.`);
    if (d.quedaMm == null && !d.scrap) throw new Error("Cargá cuánto quedó de la barra, en milímetros.");
    const queda = d.quedaMm == null ? null : enteroMm(d.quedaMm, "cuánto quedó");
    if (queda != null && (d.scrap ? queda > b.largoMm : queda >= b.largoMm)) throw new Error(`No puede quedar eso: la barra ${b.codigo} tenía ${b.largoMm} mm.`);
    const [tipo] = await tx.select().from(barraTipo).where(eq(barraTipo.id, b.tipoId));
    const estado = d.scrap ? "scrap" : estadoConLargo(queda!, tipo.recorteMinMm);
    const esRecorte = !d.scrap && estado === "scrap";
    const despues = estado === "disponible" ? queda! : 0;
    await tx.update(barra).set({ largoMm: despues, estado }).where(eq(barra.id, b.id));
    await tx.insert(barraMovimiento).values({
      barraId: b.id,
      tipo: d.scrap ? "scrap" : "corte",
      largoAntesMm: b.largoMm,
      largoDespuesMm: despues,
      descarteMm: estado === "scrap" ? queda : null,
      otPiezaId: d.otPiezaId || null,
      usuarioId: d.usuarioId,
    });
    if (d.scrap) return `Barra ${b.codigo} a scrap: ya no está en stock.`;
    if (esRecorte) return `Barra ${b.codigo}: quedaron ${queda} mm, es recorte y salió del stock.`;
    return estado === "agotada" ? `Barra ${b.codigo} terminada.` : `Barra ${b.codigo}: quedan ${queda} mm.`;
  });
}

/**
 * Corregir el largo desde Stock (conteo físico o error de carga). Reunión 23/12: vale la misma regla que en la tablet,
 * si lo que queda es recorte la barra sale del stock (se puede deshacer desde los últimos movimientos).
 */
export async function corregirBarra(d: { barraId: string; largoMm: number; usuarioId: string }): Promise<string> {
  const largo = enteroMm(d.largoMm, "el largo");
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(barra).where(eq(barra.id, d.barraId)).for("update");
    if (!b || b.estado !== "disponible") throw new Error("Esa barra ya no está en stock.");
    if (largo > LARGO_MAX) throw new Error(`El largo va en milímetros, hasta ${LARGO_MAX}.`);
    const [tipo] = await tx.select().from(barraTipo).where(eq(barraTipo.id, b.tipoId));
    const estado = estadoConLargo(largo, tipo.recorteMinMm);
    if (largo === b.largoMm && estado === "disponible") return "No había cambios.";
    const despues = estado === "disponible" ? largo : 0;
    await tx.update(barra).set({ largoMm: despues, estado }).where(eq(barra.id, b.id));
    await tx.insert(barraMovimiento).values({ barraId: b.id, tipo: "correccion", largoAntesMm: b.largoMm, largoDespuesMm: despues, descarteMm: estado === "scrap" ? largo : null, usuarioId: d.usuarioId });
    if (estado === "scrap") return `Barra ${b.codigo}: con ${largo} mm es recorte (hasta ${tipo.recorteMinMm} mm) y salió del stock. Si fue un error, deshacelo en Últimos movimientos de barras.`;
    return estado === "agotada" ? `Barra ${b.codigo} terminada: salió del stock.` : `Barra ${b.codigo}: largo corregido a ${largo} mm.`;
  });
}

/** Deshacer lo último que se registró de una barra (un corte o un scrap por error, o un alta de más). */
export async function deshacerMovimientoBarra(movimientoId: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(barraMovimiento).where(eq(barraMovimiento.id, movimientoId));
    if (!m) throw new Error("Ese movimiento ya se deshizo.");
    const [b] = await tx.select().from(barra).where(eq(barra.id, m.barraId)).for("update");
    const [ultimo] = await tx.select({ id: barraMovimiento.id }).from(barraMovimiento).where(eq(barraMovimiento.barraId, m.barraId)).orderBy(desc(barraMovimiento.fecha)).limit(1);
    if (ultimo?.id !== m.id) throw new Error(`La barra ${b.codigo} tiene un movimiento posterior: deshacé ése primero.`);
    if (m.tipo === "alta") {
      await tx.delete(barra).where(eq(barra.id, b.id));
      return `Barra ${b.codigo} eliminada: se había cargado de más.`;
    }
    await tx.update(barra).set({ largoMm: m.largoAntesMm, estado: "disponible" }).where(eq(barra.id, b.id));
    await tx.delete(barraMovimiento).where(eq(barraMovimiento.id, m.id));
    return `Deshecho: la barra ${b.codigo} vuelve a tener ${m.largoAntesMm} mm.`;
  });
}

const columnasMovimiento = {
  id: barraMovimiento.id,
  tipo: barraMovimiento.tipo,
  antes: barraMovimiento.largoAntesMm,
  despues: barraMovimiento.largoDespuesMm,
  descarte: barraMovimiento.descarteMm,
  fecha: barraMovimiento.fecha,
  barraId: barraMovimiento.barraId,
  codigo: barra.codigo,
  material: barraTipo.material,
  diametroMm: barraTipo.diametroMm,
};

export async function getMovimientosBarra(limite = 15) {
  const filas = await db
    .select({ ...columnasMovimiento, quien: usuario.nombre, otPiezaCodigo: otPieza.codigo, piezaNombre: pieza.nombre })
    .from(barraMovimiento)
    .innerJoin(barra, eq(barra.id, barraMovimiento.barraId))
    .innerJoin(barraTipo, eq(barraTipo.id, barra.tipoId))
    .innerJoin(usuario, eq(usuario.id, barraMovimiento.usuarioId))
    .leftJoin(otPieza, eq(otPieza.id, barraMovimiento.otPiezaId))
    .leftJoin(pieza, eq(pieza.id, otPieza.piezaId))
    .orderBy(desc(barraMovimiento.fecha), desc(barra.codigo))
    .limit(limite);
  // Sólo se puede deshacer lo último de cada barra (vienen del más nuevo al más viejo).
  const vistas = new Set<string>();
  return filas.map((f) => {
    const ultimo = !vistas.has(f.barraId);
    vistas.add(f.barraId);
    return { ...f, ultimo };
  });
}

/** Las barras que ya se cargaron como usadas en una pieza de una orden (para la tablet). */
export async function getBarrasUsadasEn(otPiezaId: string) {
  return db
    .select(columnasMovimiento)
    .from(barraMovimiento)
    .innerJoin(barra, eq(barra.id, barraMovimiento.barraId))
    .innerJoin(barraTipo, eq(barraTipo.id, barra.tipoId))
    .where(eq(barraMovimiento.otPiezaId, otPiezaId))
    .orderBy(asc(barraMovimiento.fecha));
}
