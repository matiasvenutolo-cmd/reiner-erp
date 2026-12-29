/**
 * Comentarios 04/12 — versiones de una pieza y órdenes en curso.
 *
 * Una pieza tiene una sola versión vigente (la que edita ingeniería). Antes de un cambio de ingeniería, si la pieza
 * ya está en órdenes lanzadas (no borradores), se guarda una copia de cómo era: una "versión guardada" (pieza con
 * `version_de` = la vigente) que se queda con la hoja de ruta de ese momento — los mismos pasos, con sus mismos ids,
 * así que todo lo que la orden ya tiene (cola, registros, asignaciones) sigue apuntando bien — y las órdenes lanzadas
 * pasan a apuntar a esa copia. La pieza vigente recibe pasos nuevos (copias) y sobre ellos se aplica el cambio.
 *
 * Así cada orden sigue "como se lanzó" hasta que producción decide: en las órdenes en curso donde la pieza todavía no
 * arrancó, Gestión pregunta si aplica el cambio; donde ya arrancó o terminó, la orden sigue con su versión.
 *
 * Al subir la revisión (A1 → A2) la copia se guarda siempre: es la versión anterior, visible en la ficha.
 */
import { and, eq, inArray, isNull, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { pieza, operacion, piezaAdjunto, otPieza, otConjunto, otMaquina, avisoRuta, colaTarea, planAjuste, tareaBloqueo, tareaAdelanto, tareaLote, asignacionTrabajo } from "@/lib/db/schema";

/** Estados de orden en los que la orden ya se lanzó (no es un borrador). */
const LANZADA = sql`${otMaquina.estadoProyecto} <> 'borrador'`;
/** Órdenes en curso: donde todavía se puede decidir. */
export const EN_CURSO = ["activo", "en_montaje", "pausado"];

export type CambioPreparado = {
  /** Id del paso vigente que corresponde a un paso de antes del cambio (si no hubo copia, el mismo). */
  op: (operacionId: string) => string;
  versionId: string | null;
};

const SIN_COPIA: CambioPreparado = { op: (id) => id, versionId: null };

/** La pieza vigente detrás de una versión guardada (o la misma, si ya es vigente). */
export async function piezaVigente(piezaId: string): Promise<string> {
  const [p] = await db.select({ versionDe: pieza.versionDe }).from(pieza).where(eq(pieza.id, piezaId));
  return p?.versionDe ?? piezaId;
}

/** Igual que `piezaVigente`, para varias (el stock y las reservas se llevan siempre sobre la vigente). */
export async function piezasVigentes(ids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids)];
  if (!unicos.length) return new Map();
  const filas = await db.select({ id: pieza.id, versionDe: pieza.versionDe }).from(pieza).where(inArray(pieza.id, unicos));
  return new Map(filas.map((f) => [f.id, f.versionDe ?? f.id]));
}

/** Dónde está la pieza vigente en órdenes ya lanzadas. */
const piezasLanzadas = (piezaId: string) =>
  db
    .select({ id: otPieza.id })
    .from(otPieza)
    .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
    .innerJoin(otMaquina, eq(otMaquina.id, otConjunto.otMaquinaId))
    .where(and(eq(otPieza.piezaId, piezaId), LANZADA));
export const tieneOrdenesLanzadas = async (piezaId: string) => (await piezasLanzadas(piezaId)).length > 0;

/**
 * Antes de cambiar algo de ingeniería de la pieza: si hay órdenes lanzadas con ella, guarda la versión actual y las
 * órdenes pasan a ella. `siempre` (subir la revisión) la guarda aunque no haya órdenes, como versión anterior.
 */
export async function prepararCambio(piezaId: string, motivo: string, opciones: { siempre?: boolean } = {}): Promise<CambioPreparado> {
  const [p] = await db.select().from(pieza).where(eq(pieza.id, piezaId));
  if (!p || p.versionDe) return SIN_COPIA;

  const lanzadas = await piezasLanzadas(piezaId);
  if (!lanzadas.length && !opciones.siempre) return SIN_COPIA;

  const versionId = `${piezaId}@${p.revision || "s-r"}-${crypto.randomUUID().slice(0, 6)}`;
  const mapa = new Map<string, string>();
  await db.transaction(async (tx) => {
    const { id: _id, ...datos } = p;
    void _id;
    await tx.insert(pieza).values({ ...datos, id: versionId, versionDe: piezaId, versionAt: new Date(), versionMotivo: motivo });
    // Los pasos de antes (con sus ids) quedan en la versión guardada; la vigente recibe copias.
    const pasos = await tx.select().from(operacion).where(eq(operacion.piezaId, piezaId));
    if (pasos.length) {
      await tx.update(operacion).set({ piezaId: versionId }).where(eq(operacion.piezaId, piezaId));
      for (const paso of pasos) {
        const nuevo = `${piezaId}-op-${crypto.randomUUID().slice(0, 8)}`;
        mapa.set(paso.id, nuevo);
        await tx.insert(operacion).values({ ...paso, id: nuevo, piezaId });
      }
    }
    // El plano y las fotos de ese momento (mismos archivos).
    const adjuntos = await tx.select().from(piezaAdjunto).where(eq(piezaAdjunto.piezaId, piezaId));
    for (const a of adjuntos) {
      const { id: _a, ...resto } = a;
      void _a;
      await tx.insert(piezaAdjunto).values({ ...resto, piezaId: versionId });
    }
    if (lanzadas.length) await tx.update(otPieza).set({ piezaId: versionId }).where(inArray(otPieza.id, lanzadas.map((l) => l.id)));
  });
  return { op: (id) => mapa.get(id) ?? id, versionId };
}

/**
 * Después del cambio: cada orden en curso que sigue con una versión anterior de la pieza recibe el aviso. Si en esa
 * orden la pieza todavía no arrancó, el aviso es una pregunta (aplicar o seguir con la versión con que se lanzó).
 * Los cambios seguidos se suman al mismo aviso mientras nadie lo resuelva.
 */
export async function avisarCambioAOrdenes(piezaId: string, usuarioId: string, cambio: string, revision: string | null): Promise<void> {
  const filas = await db
    .select({ otMaquinaId: otMaquina.id, otPiezaId: otPieza.id, versionId: otPieza.piezaId, fechaInicio: otPieza.fechaInicio, fechaFin: otPieza.fechaFin })
    .from(otPieza)
    .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
    .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
    .innerJoin(otMaquina, eq(otMaquina.id, otConjunto.otMaquinaId))
    .where(and(eq(pieza.versionDe, piezaId), inArray(otMaquina.estadoProyecto, EN_CURSO), isNull(otPieza.fechaFin), sql`${otPieza.cantidadAFabricar} > 0`));
  const porOrden = new Map<string, typeof filas>();
  for (const f of filas) porOrden.set(f.otMaquinaId, [...(porOrden.get(f.otMaquinaId) ?? []), f]);

  for (const [otMaquinaId, piezas] of porOrden) {
    const sinArrancar = piezas.filter((x) => !x.fechaInicio);
    const pregunta = sinArrancar.length > 0;
    const versionId = (sinArrancar[0] ?? piezas[0]).versionId;
    const [abierto] = await db
      .select({ id: avisoRuta.id, cambios: avisoRuta.cambios })
      .from(avisoRuta)
      .where(and(eq(avisoRuta.otMaquinaId, otMaquinaId), eq(avisoRuta.piezaId, piezaId), isNull(avisoRuta.vistoAt), isNull(avisoRuta.decision)));
    if (abierto) {
      await db.update(avisoRuta).set({ cambios: [...abierto.cambios, cambio], revision, usuarioId, pregunta, versionId, updatedAt: new Date() }).where(eq(avisoRuta.id, abierto.id));
    } else {
      await db.insert(avisoRuta).values({ otMaquinaId, piezaId, cambios: [cambio], revision, usuarioId, pregunta, versionId });
    }
  }
}

/**
 * La decisión de producción. Aplicar: las piezas de esa orden que todavía no arrancaron pasan a la versión vigente
 * (lo que tenían armado para los pasos de antes —cola, asignación, ajustes— se descarta y el plan las vuelve a
 * ubicar). Mantener: la orden sigue con la versión con que se lanzó.
 */
export async function decidirCambio(avisoId: string, decision: "aplicar" | "mantener", usuarioId: string): Promise<string> {
  const [a] = await db.select().from(avisoRuta).where(eq(avisoRuta.id, avisoId));
  if (!a) throw new Error("Aviso inexistente.");
  if (a.decision || a.vistoAt) return "Ese aviso ya estaba resuelto.";
  let texto = "La orden sigue con la versión con que se lanzó.";
  if (decision === "aplicar") {
    const piezas = await db
      .select({ id: otPieza.id, piezaId: otPieza.piezaId, fechaInicio: otPieza.fechaInicio })
      .from(otPieza)
      .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
      .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
      .where(and(eq(otConjunto.otMaquinaId, a.otMaquinaId), eq(pieza.versionDe, a.piezaId), isNull(otPieza.fechaFin)));
    const libres = piezas.filter((x) => !x.fechaInicio);
    if (!libres.length) throw new Error("La pieza ya arrancó en esta orden: sigue con la versión con que se lanzó.");
    const ids = libres.map((x) => x.id);
    const [vigente] = await db.select({ material: pieza.material }).from(pieza).where(eq(pieza.id, a.piezaId));
    await db.transaction(async (tx) => {
      for (const tabla of [colaTarea, planAjuste, tareaBloqueo, tareaAdelanto, tareaLote, asignacionTrabajo]) {
        await tx.delete(tabla).where(inArray(tabla.otPiezaId, ids));
      }
      await tx.update(otPieza).set({ piezaId: a.piezaId, material: vigente?.material ?? null, updatedAt: new Date() }).where(inArray(otPieza.id, ids));
    });
    texto = `Cambio aplicado: ${libres.length === 1 ? "la pieza sigue" : `${libres.length} piezas siguen`} la hoja de ruta nueva.`;
  }
  await db.update(avisoRuta).set({ decision, vistoPorId: usuarioId, vistoAt: new Date() }).where(eq(avisoRuta.id, avisoId));
  return texto;
}

/** Versiones guardadas de una pieza (la más nueva primero), con las órdenes que siguen con cada una. */
export async function getVersionesGuardadas(piezaId: string) {
  const versiones = await db
    .select({ id: pieza.id, codigo: pieza.codigo, revision: pieza.revision, material: pieza.material, numeroPlano: pieza.numeroPlano, cuando: pieza.versionAt, motivo: pieza.versionMotivo })
    .from(pieza)
    .where(and(eq(pieza.versionDe, piezaId), isNotNull(pieza.versionAt)))
    .orderBy(sql`${pieza.versionAt} desc`);
  if (!versiones.length) return [];
  const usos = await db
    .selectDistinct({ versionId: otPieza.piezaId, orden: otMaquina.codigo })
    .from(otPieza)
    .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
    .innerJoin(otMaquina, eq(otMaquina.id, otConjunto.otMaquinaId))
    .where(inArray(otPieza.piezaId, versiones.map((v) => v.id)));
  return versiones.map((v) => ({ ...v, ordenes: usos.filter((u) => u.versionId === v.id).map((u) => u.orden) }));
}
