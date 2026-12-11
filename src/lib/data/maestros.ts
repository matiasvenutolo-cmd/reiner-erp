/**
 * Lecturas de maestros: modelo → configuración → conjunto → pieza →
 * operación. Todo lo que sale de los Excel del cliente (ver
 * docs/01-analisis.md y docs/migracion-datos.md).
 *
 * Consulta Postgres (Neon) vía Drizzle. Antes de conectar la base esto leía
 * un array en memoria cargado de fixtures JSON — la firma de cada función
 * no cambió, así que ninguna pantalla tuvo que tocarse (ver docs/01 §6).
 */
import { and, eq, inArray, asc, desc, or, sql, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import {
  modelo,
  configuracion,
  conjunto,
  conjuntoModelo,
  proceso,
  dispositivo,
  pieza,
  piezaNota,
  piezaAdjunto,
  piezaConfiguracion,
  operacion,
  usuario,
  piezaCambio,
  otPieza,
  otConjunto,
  otMaquina,
  avisoRuta,
  montajeConjunto,
  colaTarea,
  centroTrabajo,
  registroOperacion,
} from "@/lib/db/schema";
import { avisarCambioAOrdenes } from "./versiones";
import type { Modelo, Configuracion, Conjunto, Pieza, Proceso, PiezaNota, PiezaAdjunto } from "@/lib/db/schema";

/**
 * El modelo de una pieza no es un campo propio en la base (una pieza puede
 * compartirse entre familias, ver hallazgo de migración §3). Para mostrar
 * en la UI de qué familia es "nativa", se infiere del prefijo del código,
 * igual que scripts/migrate-excel.ts.
 */
export function modeloDeCodigo(codigo: string): "RD" | "PS" {
  return /^RD\d/i.test(codigo) ? "RD" : "PS";
}

export async function getModelos(): Promise<Modelo[]> {
  return db.select().from(modelo);
}

export async function getModelo(id: string): Promise<Modelo | undefined> {
  const [row] = await db.select().from(modelo).where(eq(modelo.id, id));
  return row;
}

export async function getConfiguraciones(modeloId?: string): Promise<Configuracion[]> {
  // Las archivadas (reorganización 30/10 §6.1) no se ofrecen en ninguna pantalla.
  const query = db.select().from(configuracion);
  return modeloId ? query.where(and(eq(configuracion.modeloId, modeloId), eq(configuracion.archivada, false))) : query.where(eq(configuracion.archivada, false));
}

export async function getConfiguracion(id: string): Promise<Configuracion | undefined> {
  const [row] = await db.select().from(configuracion).where(eq(configuracion.id, id));
  return row;
}

export async function getConjuntos(modeloId?: string): Promise<Conjunto[]> {
  if (!modeloId) {
    return db.select().from(conjunto).orderBy(asc(conjunto.orden));
  }
  const rows = await db
    .select({ conjunto })
    .from(conjuntoModelo)
    .innerJoin(conjunto, eq(conjunto.id, conjuntoModelo.conjuntoId))
    .where(eq(conjuntoModelo.modeloId, modeloId))
    .orderBy(asc(conjunto.orden));
  return rows.map((r) => r.conjunto);
}

export async function getConjunto(id: string): Promise<Conjunto | undefined> {
  const [row] = await db.select().from(conjunto).where(eq(conjunto.id, id));
  return row;
}

export async function getProcesos(): Promise<Proceso[]> {
  return db.select().from(proceso).orderBy(asc(proceso.ordenFlujo));
}

export async function getProceso(id: string): Promise<Proceso | undefined> {
  const [row] = await db.select().from(proceso).where(eq(proceso.id, id));
  return row;
}

/**
 * Piezas que aplican a una configuración dada, con su cantidad necesaria. Comentarios 03/12: sin las versiones
 * anteriores (archivadas), salvo que se pidan (para elegir un repuesto).
 */
export async function getPiezasPorConfiguracion(
  configuracionId: string,
  opciones: { incluirArchivadas?: boolean } = {},
): Promise<(Pieza & { cantidadNecesaria: number; archivadaAt: Date | null; opcional: boolean })[]> {
  const rows = await db
    .select({ pieza, cantidadNecesaria: piezaConfiguracion.cantidadNecesaria, archivadaAt: piezaConfiguracion.archivadaAt, opcional: piezaConfiguracion.opcional })
    .from(piezaConfiguracion)
    .innerJoin(pieza, eq(pieza.id, piezaConfiguracion.piezaId))
    .where(opciones.incluirArchivadas ? eq(piezaConfiguracion.configuracionId, configuracionId) : and(eq(piezaConfiguracion.configuracionId, configuracionId), isNull(piezaConfiguracion.archivadaAt)));
  return rows.map((r) => ({ ...r.pieza, cantidadNecesaria: r.cantidadNecesaria, archivadaAt: r.archivadaAt, opcional: r.opcional }));
}

export async function getPiezasPorConjunto(conjuntoId: string, modeloId?: string): Promise<Pieza[]> {
  if (!modeloId) {
    return db.select().from(pieza).where(and(eq(pieza.conjuntoId, conjuntoId), isNull(pieza.versionDe)));
  }
  // El modelo de una pieza no es un campo propio: se infiere por qué
  // configuraciones (y por lo tanto qué modelo) la usan.
  const rows = await db
    .select({ pieza })
    .from(pieza)
    .innerJoin(piezaConfiguracion, eq(piezaConfiguracion.piezaId, pieza.id))
    .innerJoin(configuracion, eq(configuracion.id, piezaConfiguracion.configuracionId))
    .where(and(eq(pieza.conjuntoId, conjuntoId), isNull(piezaConfiguracion.archivadaAt)));
  const filtradas = rows.map((r) => r.pieza);
  const vistos = new Set<string>();
  const unicas: Pieza[] = [];
  for (const p of filtradas) {
    if (!vistos.has(p.id)) {
      vistos.add(p.id);
      unicas.push(p);
    }
  }
  return unicas;
}

export async function getPieza(id: string): Promise<Pieza | undefined> {
  const [row] = await db.select().from(pieza).where(eq(pieza.id, id));
  return row;
}

export async function actualizarMaterialPieza(piezaId: string, material: string): Promise<void> {
  await db
    .update(pieza)
    .set({ material: material || null })
    .where(eq(pieza.id, piezaId));
}

/** Revisión y número de plano — devolución del cliente: "todos los campos de
 * las piezas deberían ser editables por ingeniería". Antes sólo Material y
 * Tipo lo eran; Revisión se mostraba de sólo lectura y "número de plano" no
 * existía como campo propio. */
export async function actualizarRevisionPieza(piezaId: string, revision: string): Promise<void> {
  await db
    .update(pieza)
    .set({ revision: revision || null })
    .where(eq(pieza.id, piezaId));
}

export async function actualizarNumeroPlanoPieza(piezaId: string, numeroPlano: string): Promise<void> {
  await db
    .update(pieza)
    .set({ numeroPlano: numeroPlano || null })
    .where(eq(pieza.id, piezaId));
}

/** Marca una pieza como sólo de compra o de fabricación (Release 3, pedido
 * del cliente — docs/06-backlog-release-3.md §7: "Compra Chiapas soporte
 * Wiper" no debería tratarse igual que una pieza que hay que fabricar).
 * `pieza.tipo` ya existía en el schema pero la migración del Excel siempre
 * cargó "fabricada" — no había forma de derivarlo del origen, así que se
 * deja como toggle manual que ingeniería va corrigiendo. */
export async function actualizarTipoPieza(piezaId: string, tipo: "fabricada" | "comprada"): Promise<void> {
  // Comentarios 03/12: tipo y clase van juntos (una pieza "se compra" no puede quedar con clase "fabricada").
  const [p] = await db.select({ clase: pieza.clase }).from(pieza).where(eq(pieza.id, piezaId));
  const clase = tipo === "fabricada" ? "fabricada" : p?.clase === "a_medida" ? "a_medida" : "comercial";
  await db.update(pieza).set({ tipo, clase }).where(eq(pieza.id, piezaId));
}

/** Mínimo de stock (RF sugerido, Fase 2) — quedó siempre en 0 desde la
 * migración del Excel (`scripts/migrate-excel.ts` lo hardcodea), así que
 * la alerta de "por debajo del mínimo" en /stock nunca tenía nada para
 * mostrar. Editable acá para que ingeniería lo vaya cargando de verdad. */
export async function actualizarStockMinimoPieza(piezaId: string, stockMinimo: number): Promise<void> {
  await db.update(pieza).set({ stockMinimo }).where(eq(pieza.id, piezaId));
}

export async function actualizarDescripcionOperacion(operacionId: string, descripcion: string): Promise<void> {
  await db
    .update(operacion)
    .set({ descripcion: descripcion || null })
    .where(eq(operacion.id, operacionId));
}

/**
 * Hoja de ruta editable de verdad (devolución del cliente: "todos los
 * campos de las piezas deberían ser editables... hojas de ruta") — antes
 * sólo se podía tocar el texto de `descripcion`, no agregar, quitar,
 * reordenar operaciones ni cambiar a qué proceso corresponde cada una.
 */
/** Centro de trabajo para una operación de una pieza puntual; null vuelve al del tipo de operación. */
export async function actualizarCentroOperacion(operacionId: string, centroTrabajoId: string | null): Promise<void> {
  await db.update(operacion).set({ centroTrabajoId }).where(eq(operacion.id, operacionId));
}

/** Qué cuelga de un paso de la hoja de ruta: trabajo registrado en taller (o
 * compras/tercerizados cerrados), días planificados y controles de calidad. */
export async function getUsoDeOperacion(operacionId: string): Promise<{ registros: number; asignaciones: number; controles: number }> {
  const filas = await db.execute<{ registros: number; asignaciones: number; controles: number }>(sql`
    select
      (select count(*) from registro_operacion where operacion_id = ${operacionId})::int as registros,
      (select count(*) from asignacion_trabajo where operacion_id = ${operacionId})::int as asignaciones,
      (select count(*) from control_calidad where operacion_id = ${operacionId})::int as controles`);
  return filas[0];
}

/** No se cambia el tipo de un paso que ya se trabajó: su historial (tiempos,
 * paradas, piezas) quedaría a nombre de otra operación. Para corregirlo se
 * agrega el paso correcto y éste queda como estaba. */
export async function actualizarProcesoOperacion(operacionId: string, procesoId: string): Promise<void> {
  const uso = await getUsoDeOperacion(operacionId);
  if (uso.registros > 0) {
    throw new Error("Ese paso ya tiene trabajo registrado: cambiarle la operación reescribiría su historial. Agregá el paso correcto en su lugar.");
  }
  await db.update(operacion).set({ procesoId }).where(eq(operacion.id, operacionId));
}

export async function agregarOperacion(input: { piezaId: string; procesoId: string }): Promise<string> {
  const existentes = await db.select({ secuencia: operacion.secuencia }).from(operacion).where(eq(operacion.piezaId, input.piezaId));
  const siguienteSecuencia = existentes.length ? Math.max(...existentes.map((o) => o.secuencia)) + 1 : 1;
  const id = `${input.piezaId}-op-${crypto.randomUUID().slice(0, 8)}`;
  await db.insert(operacion).values({ id, piezaId: input.piezaId, procesoId: input.procesoId, secuencia: siguienteSecuencia });
  return id;
}

/** Sólo un paso que nada usa: si taller ya lo trabajó, está planificado o
 * tiene controles, borrarlo perdería ese historial (antes lo frenaba la FK
 * con un error crudo; ahora se explica antes de intentar). */
export async function eliminarOperacion(operacionId: string): Promise<void> {
  const [op] = await db.select({ piezaId: operacion.piezaId }).from(operacion).where(eq(operacion.id, operacionId));
  if (!op) return;
  const uso = await getUsoDeOperacion(operacionId);
  if (uso.registros > 0) throw new Error("No se puede borrar: ese paso ya tiene trabajo registrado en taller, compras o tercerizados.");
  if (uso.asignaciones > 0) throw new Error("No se puede borrar: ese paso está planificado. Sacá primero la asignación en Planificación.");
  if (uso.controles > 0) throw new Error("No se puede borrar: ese paso tiene controles de calidad registrados.");
  await db.transaction(async (tx) => {
    await tx.delete(operacion).where(eq(operacion.id, operacionId));
    // Renumera para que no queden huecos ("Operación 5" en una ruta de 4 pasos).
    const restantes = await tx.select({ id: operacion.id }).from(operacion).where(eq(operacion.piezaId, op.piezaId)).orderBy(asc(operacion.secuencia));
    for (const [i, r] of restantes.entries()) {
      await tx.update(operacion).set({ secuencia: i + 1 }).where(eq(operacion.id, r.id));
    }
  });
}

/** Sube o baja una operación un lugar en la hoja de ruta, intercambiando su
 * `secuencia` con la del vecino — igual de simple que las flechas que ya se
 * habían reemplazado por arrastre en Centros de trabajo, pero acá una hoja
 * de ruta rara vez pasa de 10 pasos, así que no hace falta drag&drop. */
export async function moverOperacion(operacionId: string, direccion: "arriba" | "abajo"): Promise<void> {
  const [op] = await db.select().from(operacion).where(eq(operacion.id, operacionId));
  if (!op) return;

  const ruta = await db
    .select()
    .from(operacion)
    .where(eq(operacion.piezaId, op.piezaId))
    .orderBy(asc(operacion.secuencia));
  const idx = ruta.findIndex((o) => o.id === operacionId);
  const vecinoIdx = direccion === "arriba" ? idx - 1 : idx + 1;
  if (vecinoIdx < 0 || vecinoIdx >= ruta.length) return;

  const vecino = ruta[vecinoIdx];
  await db.transaction(async (tx) => {
    await tx.update(operacion).set({ secuencia: vecino.secuencia }).where(eq(operacion.id, op.id));
    await tx.update(operacion).set({ secuencia: op.secuencia }).where(eq(operacion.id, vecino.id));
  });
}

export type NotaPiezaConAutor = PiezaNota & { autorNombre: string };

/** Bitácora de una pieza (docs/05-backlog-release-2.md §1, §2): notas de
 * ingeniería (versión/diseño) y de producción, más recientes primero. */
export async function getNotasPieza(piezaId: string): Promise<NotaPiezaConAutor[]> {
  const rows = await db
    .select({ nota: piezaNota, autorNombre: usuario.nombre })
    .from(piezaNota)
    .innerJoin(usuario, eq(usuario.id, piezaNota.usuarioId))
    .where(eq(piezaNota.piezaId, piezaId))
    .orderBy(desc(piezaNota.createdAt));
  return rows.map((r) => ({ ...r.nota, autorNombre: r.autorNombre }));
}

export async function crearNotaPieza(input: {
  piezaId: string;
  tipo: "ingenieria" | "produccion";
  texto: string;
  usuarioId: string;
}): Promise<void> {
  await db.insert(piezaNota).values(input);
}

export type AdjuntoPiezaConAutor = PiezaAdjunto & { autorNombre: string };

/** Adjuntos de ingeniería de una pieza (planos, fotos) — ver `piezaAdjunto` en schema.ts. */
export async function getAdjuntosPieza(piezaId: string): Promise<AdjuntoPiezaConAutor[]> {
  const rows = await db
    .select({ adjunto: piezaAdjunto, autorNombre: usuario.nombre })
    .from(piezaAdjunto)
    .innerJoin(usuario, eq(usuario.id, piezaAdjunto.usuarioId))
    .where(eq(piezaAdjunto.piezaId, piezaId))
    .orderBy(desc(piezaAdjunto.createdAt));
  return rows.map((r) => ({ ...r.adjunto, autorNombre: r.autorNombre }));
}

export async function crearAdjuntoPieza(input: {
  piezaId: string;
  tipo: "plano" | "foto";
  nombreArchivo: string;
  pathname: string;
  usuarioId: string;
}): Promise<void> {
  await db.insert(piezaAdjunto).values(input);
}

export async function getAdjuntoPieza(id: string): Promise<PiezaAdjunto | undefined> {
  const [row] = await db.select().from(piezaAdjunto).where(eq(piezaAdjunto.id, id));
  return row;
}

export async function eliminarAdjuntoPieza(id: string): Promise<void> {
  await db.delete(piezaAdjunto).where(eq(piezaAdjunto.id, id));
}

export async function getPiezas(modeloId?: string): Promise<Pieza[]> {
  if (!modeloId) return db.select().from(pieza).where(isNull(pieza.versionDe));
  return getPiezasPorModelo(modeloId);
}

async function getPiezasPorModelo(modeloId: string): Promise<Pieza[]> {
  const rows = await db
    .select({ pieza })
    .from(pieza)
    .innerJoin(piezaConfiguracion, eq(piezaConfiguracion.piezaId, pieza.id))
    .innerJoin(configuracion, eq(configuracion.id, piezaConfiguracion.configuracionId))
    .where(and(eq(configuracion.modeloId, modeloId), isNull(piezaConfiguracion.archivadaAt)));
  const vistos = new Set<string>();
  const unicas: Pieza[] = [];
  for (const r of rows) {
    if (!vistos.has(r.pieza.id)) {
      vistos.add(r.pieza.id);
      unicas.push(r.pieza);
    }
  }
  return unicas;
}

export type OperacionConDetalle = {
  id: string;
  secuencia: number;
  // El cliente confirmó (devolución de Fase 2, pregunta 8) que un OPS vacío
  // es un dato que falta cargar, NO "1 operación" — antes el código lo
  // defaulteaba a 1, mostrando un valor inventado como si fuera real.
  ops: number | null;
  proceso: Proceso;
  descripcion: string | null;
  dispositivoNombre: string | null;
  /** Centro elegido para esta pieza; null = el del tipo de operación (proceso.centroTrabajoId). */
  centroTrabajoId: string | null;
};

/** Nombre a mostrar de una operación: el detalle específico si se cargó
 * (ej. "Roscado"), si no el nombre genérico del proceso (ej. "Torno") —
 * Release 3, docs/06-backlog-release-3.md §5. */
export function nombreOperacion(op: { descripcion: string | null; proceso: { nombre: string } }): string {
  return op.descripcion?.trim() || op.proceso.nombre;
}

/** Hoja de ruta de una pieza: sus operaciones en secuencia, con el proceso resuelto. */
export async function getRoutingPieza(piezaId: string): Promise<OperacionConDetalle[]> {
  const rows = await db
    .select({ operacion, proceso, dispositivoNombre: dispositivo.nombre })
    .from(operacion)
    .innerJoin(proceso, eq(proceso.id, operacion.procesoId))
    .leftJoin(dispositivo, eq(dispositivo.id, operacion.dispositivoId))
    .where(eq(operacion.piezaId, piezaId))
    .orderBy(asc(operacion.secuencia));
  return rows.map((r) => ({
    id: r.operacion.id,
    secuencia: r.operacion.secuencia,
    ops: r.operacion.ops,
    proceso: r.proceso,
    descripcion: r.operacion.descripcion,
    dispositivoNombre: r.dispositivoNombre,
    centroTrabajoId: r.operacion.centroTrabajoId,
  }));
}

export async function contarPiezasPorConjunto(modeloId?: string): Promise<Record<string, number>> {
  const piezas = await getPiezas(modeloId);
  const conteo: Record<string, number> = {};
  for (const p of piezas) conteo[p.conjuntoId] = (conteo[p.conjuntoId] ?? 0) + 1;
  return conteo;
}

/** Cantidad de piezas distintas que aplican a cada configuración (máquina) —
 * para el índice de Maestros, que ahora entra por máquina (devolución del
 * cliente, docs/06-backlog-release-3.md: "que aparezca por Máquina, no por
 * conjunto"). */
export async function contarPiezasPorConfiguracion(): Promise<Record<string, number>> {
  const rows = await db.select({ configuracionId: piezaConfiguracion.configuracionId }).from(piezaConfiguracion);
  const conteo: Record<string, number> = {};
  for (const r of rows) conteo[r.configuracionId] = (conteo[r.configuracionId] ?? 0) + 1;
  return conteo;
}

export type ResumenConjuntoDeConfiguracion = {
  conjunto: Conjunto;
  totalPiezas: number;
  aProducir: number;
  aComprar: number;
};

/**
 * Conjuntos que aparecen en una configuración (máquina) puntual, con cuántas
 * de sus piezas son a producir vs. a comprar — devolución del cliente: "que
 * de cada conjunto diferencie piezas a comprar y a producir". Se apoya en
 * `getPiezasPorConfiguracion`, el mismo vínculo que usa la explosión de OT.
 */
export async function getResumenConjuntosDeConfiguracion(configuracionId: string): Promise<ResumenConjuntoDeConfiguracion[]> {
  const piezas = await getPiezasPorConfiguracion(configuracionId);
  if (piezas.length === 0) return [];

  const conteoPorConjunto = new Map<string, { aProducir: number; aComprar: number }>();
  for (const p of piezas) {
    const acc = conteoPorConjunto.get(p.conjuntoId) ?? { aProducir: 0, aComprar: 0 };
    if (p.tipo === "comprada") acc.aComprar += 1;
    else acc.aProducir += 1;
    conteoPorConjunto.set(p.conjuntoId, acc);
  }

  const conjuntos = await db.select().from(conjunto).where(inArray(conjunto.id, [...conteoPorConjunto.keys()]));
  return conjuntos
    .map((c) => {
      const counts = conteoPorConjunto.get(c.id)!;
      return { conjunto: c, totalPiezas: counts.aProducir + counts.aComprar, aProducir: counts.aProducir, aComprar: counts.aComprar };
    })
    .sort((a, b) => a.conjunto.orden - b.conjunto.orden);
}

/** Piezas de un conjunto puntual dentro de una configuración (máquina)
 * puntual — el mismo par que gobierna `/maestros/[configuracionId]/[conjuntoId]`. */
export async function getPiezasPorConfiguracionYConjunto(
  configuracionId: string,
  conjuntoId: string,
): Promise<(Pieza & { cantidadNecesaria: number; opcional: boolean })[]> {
  const piezas = await getPiezasPorConfiguracion(configuracionId);
  return piezas.filter((p) => p.conjuntoId === conjuntoId);
}

/** Busca piezas por código o nombre (usado en /stock). */
/**
 * Busca por código o por nombre, sin importar mayúsculas ni acentos (mejoras
 * de usabilidad §4.4): "buje", "BUJE" y "bujé" encuentran lo mismo.
 */
export async function buscarPiezas(query: string, limite = 30): Promise<Pieza[]> {
  const sinAcento = (col: unknown) => sql`translate(lower(${col}), 'áéíóúüñàèìòù', 'aeiouunaeiou')`;
  const patron = `%${query.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()}%`;
  return db
    .select()
    .from(pieza)
    // Comentarios 04/12: las versiones guardadas no se buscan (se ven desde la ficha de la pieza vigente).
    .where(and(isNull(pieza.versionDe), or(sql`${sinAcento(pieza.codigo)} like ${patron}`, sql`${sinAcento(pieza.nombre)} like ${patron}`)))
    .limit(limite);
}

/** Trae varias piezas de una sola consulta (evita N+1 en listados). */
export async function getPiezasPorIds(ids: string[]): Promise<Map<string, Pieza>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select().from(pieza).where(inArray(pieza.id, ids));
  return new Map(rows.map((r) => [r.id, r]));
}


// ── Alta de piezas en un conjunto y versiones (diciembre 2026) ─────────────

export type NuevaPiezaInput = {
  codigo: string;
  nombre: string;
  tipo: "fabricada" | "comprada";
  cantidad: number;
  material: string | null;
  numeroPlano: string | null;
  revision: string | null;
  conjuntoId: string;
  configuracionId: string;
};

/**
 * Agrega una pieza a un conjunto de una máquina. Si el código no existe, crea la pieza; si ya existe en ese mismo
 * conjunto (por ejemplo, la lleva otra máquina), sólo la suma a esta máquina con su cantidad.
 */
export async function crearPiezaEnConjunto(input: NuevaPiezaInput, usuarioId: string): Promise<{ piezaId: string; nueva: boolean }> {
  const codigo = input.codigo.trim();
  if (!codigo || !input.nombre.trim()) throw new Error("Faltan el código o el nombre de la pieza.");
  if (!Number.isInteger(input.cantidad) || input.cantidad < 1) throw new Error("La cantidad por máquina tiene que ser 1 o más.");
  const mismas = await db.select().from(pieza).where(and(isNull(pieza.versionDe), or(eq(pieza.id, codigo), eq(pieza.codigo, codigo))));
  if (mismas.length > 1) throw new Error(`El código ${codigo} tiene variantes (${mismas.map((m) => m.variante).join(", ")}): agregalas desde la ficha de la pieza.`);
  const [existente] = mismas;
  if (existente && existente.conjuntoId !== input.conjuntoId) throw new Error(`El código ${codigo} ya existe en otro conjunto (${existente.nombre}).`);
  if (existente) {
    const [ya] = await db.select().from(piezaConfiguracion).where(and(eq(piezaConfiguracion.piezaId, existente.id), eq(piezaConfiguracion.configuracionId, input.configuracionId)));
    if (ya) throw new Error(`${existente.nombre} (${codigo}) ya está en esta máquina.`);
    await db.insert(piezaConfiguracion).values({ piezaId: existente.id, configuracionId: input.configuracionId, cantidadNecesaria: input.cantidad });
    await registrarCambioPieza(existente.id, usuarioId, `Agregada a la máquina ${await nombreMaquina(input.configuracionId)} × ${input.cantidad}`);
    // Comentarios 03/12: lo elegido en "¿Se fabrica o se compra?" vale también para una pieza que ya existía.
    const comprada = input.tipo === "comprada";
    if (comprada !== (existente.tipo === "comprada" || existente.clase !== "fabricada")) {
      const clase = comprada ? (existente.clase === "a_medida" ? "a_medida" : "comercial") : "fabricada";
      await db.update(pieza).set({ tipo: input.tipo, clase }).where(eq(pieza.id, existente.id));
      await registrarCambioPieza(existente.id, usuarioId, `Tipo: ${comprada ? "se fabrica → se compra" : "se compra → se fabrica"}`);
    }
    return { piezaId: existente.id, nueva: false };
  }
  await db.transaction(async (tx) => {
    await tx.insert(pieza).values({
      id: codigo,
      codigo,
      nombre: input.nombre.trim(),
      conjuntoId: input.conjuntoId,
      tipo: input.tipo,
      clase: input.tipo === "comprada" ? "comercial" : "fabricada",
      material: input.material,
      numeroPlano: input.numeroPlano,
      revision: input.revision,
    });
    await tx.insert(piezaConfiguracion).values({ piezaId: codigo, configuracionId: input.configuracionId, cantidadNecesaria: input.cantidad });
  });
  await registrarCambioPieza(codigo, usuarioId, `Alta de la pieza (${input.tipo === "comprada" ? "se compra" : "se fabrica"}) en la máquina ${await nombreMaquina(input.configuracionId)} × ${input.cantidad}`);
  return { piezaId: codigo, nueva: true };
}

/** Cuántas lleva cada máquina. Las órdenes ya generadas no cambian: la cantidad se toma al generarlas. */
export async function actualizarCantidadEnConfiguracion(piezaId: string, configuracionId: string, cantidad: number, usuarioId: string): Promise<void> {
  if (!Number.isInteger(cantidad) || cantidad < 1) throw new Error("La cantidad por máquina tiene que ser 1 o más.");
  const [antes] = await db.select().from(piezaConfiguracion).where(and(eq(piezaConfiguracion.piezaId, piezaId), eq(piezaConfiguracion.configuracionId, configuracionId)));
  if (!antes || antes.cantidadNecesaria === cantidad) return;
  await db.update(piezaConfiguracion).set({ cantidadNecesaria: cantidad }).where(and(eq(piezaConfiguracion.piezaId, piezaId), eq(piezaConfiguracion.configuracionId, configuracionId)));
  await registrarCambioPieza(piezaId, usuarioId, `Cantidad por máquina en ${await nombreMaquina(configuracionId)}: ${antes.cantidadNecesaria} → ${cantidad}`);
}

/**
 * Saca la pieza de una máquina (no la borra: queda con su historia, sus órdenes y su stock). No se puede si está en
 * una orden de esa máquina que no está cerrada.
 */
/**
 * Comentarios 11/12 — quitar una pieza de una máquina. La pieza no se borra (queda con su historial y sus
 * versiones) y las órdenes ya lanzadas no cambian: cada orden tiene sus propias piezas.
 */
export async function quitarPiezaDeConfiguracion(piezaId: string, configuracionId: string, usuarioId: string): Promise<void> {
  await db.delete(piezaConfiguracion).where(and(eq(piezaConfiguracion.piezaId, piezaId), eq(piezaConfiguracion.configuracionId, configuracionId)));
  await registrarCambioPieza(piezaId, usuarioId, `Quitada de la máquina ${await nombreMaquina(configuracionId)}`);
}

/** Las órdenes no cerradas que tienen esta pieza para fabricar: un cambio en su hoja de ruta también les aplica. */
export async function getOrdenesEnCursoDePieza(piezaId: string): Promise<{ id: string; codigo: string; configuracionId: string | null; estadoProyecto: string }[]> {
  const filas = await db
    .selectDistinct({ id: otMaquina.id, codigo: otMaquina.codigo, configuracionId: otMaquina.configuracionId, estadoProyecto: otMaquina.estadoProyecto })
    .from(otPieza)
    .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
    .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
    .innerJoin(otMaquina, eq(otMaquina.id, otConjunto.otMaquinaId))
    // Comentarios 04/12: también las órdenes que siguen con una versión guardada de la pieza.
    .where(and(or(eq(otPieza.piezaId, piezaId), eq(pieza.versionDe, piezaId)), sql`${otPieza.cantidadAFabricar} > 0`, inArray(otMaquina.estadoProyecto, ["borrador", "activo", "en_montaje", "pausado"])));
  return filas;
}

async function nombreMaquina(configuracionId: string): Promise<string> {
  const [c] = await db.select({ nombre: configuracion.nombre }).from(configuracion).where(eq(configuracion.id, configuracionId));
  return c?.nombre ?? configuracionId;
}

/**
 * Guarda un cambio de ingeniería de la pieza, con la revisión vigente. Con `avisarOrdenes` (cambios de la hoja de
 * ruta) además avisa a Gestión en cada orden en curso que tiene la pieza: el cambio ya se aplicó, el aviso es para
 * que producción se entere (comentarios 03/12).
 */
export async function registrarCambioPieza(piezaId: string, usuarioId: string, texto: string, opciones: { avisarOrdenes?: boolean } = {}): Promise<void> {
  const [p] = await db.select({ revision: pieza.revision }).from(pieza).where(eq(pieza.id, piezaId));
  await db.insert(piezaCambio).values({ piezaId, usuarioId, texto, revision: p?.revision ?? null });
  if (opciones.avisarOrdenes) await avisarCambioAOrdenes(piezaId, usuarioId, texto.replace(/^Hoja de ruta: /, ""), p?.revision ?? null);
}


/**
 * Comentarios 03/12 — si ingeniería cambia el centro de un paso, las tareas de ese paso que estaban asignadas a un
 * operario y todavía no empezaron quedan sin asignar, para que aparezcan en la cola del centro nuevo. Las que
 * Gestión mandó a mano a otro centro, y las ya empezadas, no se tocan. Devuelve cuántas liberó.
 */
export async function nombreCentro(id: string | null): Promise<string | null> {
  if (!id) return null;
  const [c] = await db.select({ nombre: centroTrabajo.nombre }).from(centroTrabajo).where(eq(centroTrabajo.id, id));
  return c?.nombre ?? id;
}

/** El centro donde se hace el paso: el propio del paso o, si no tiene, el de su proceso. */
export async function centroEfectivoDeOperacion(operacionId: string): Promise<string | null> {
  const [f] = await db
    .select({ propio: operacion.centroTrabajoId, delProceso: proceso.centroTrabajoId })
    .from(operacion)
    .innerJoin(proceso, eq(proceso.id, operacion.procesoId))
    .where(eq(operacion.id, operacionId));
  return f ? (f.propio ?? f.delProceso) : null;
}

export async function liberarTareasPorCambioDeCentro(operacionId: string): Promise<number> {
  const asignadas = await db
    .select({ id: colaTarea.id, otPiezaId: colaTarea.otPiezaId })
    .from(colaTarea)
    .where(and(eq(colaTarea.operacionId, operacionId), isNull(colaTarea.centroId), sql`${colaTarea.operarioId} is not null`));
  if (!asignadas.length) return 0;
  const empezadas = new Set(
    (await db.select({ otPiezaId: registroOperacion.otPiezaId }).from(registroOperacion).where(and(eq(registroOperacion.operacionId, operacionId), inArray(registroOperacion.otPiezaId, asignadas.map((a) => a.otPiezaId))))).map((r) => r.otPiezaId),
  );
  const libres = asignadas.filter((a) => !empezadas.has(a.otPiezaId));
  if (libres.length) await db.update(colaTarea).set({ operarioId: null, posicion: null, updatedAt: new Date() }).where(inArray(colaTarea.id, libres.map((a) => a.id)));
  return libres.length;
}

export type AvisoRutaVista = {
  id: string;
  otMaquinaId: string;
  orden: string;
  piezaId: string;
  pieza: string;
  codigo: string;
  variante: string | null;
  revision: string | null;
  cambios: string[];
  quien: string;
  cuando: Date;
  vistoPor: string | null;
  vistoAt: Date | null;
  pregunta: boolean;
  decision: string | null;
  versionId: string | null;
};

/** Avisos de cambios de hoja de ruta: los sin ver (Gestión) o los de una orden (pantalla de la orden). */
export async function getAvisosRuta(filtro: { otMaquinaId?: string; soloSinVer?: boolean }): Promise<AvisoRutaVista[]> {
  const visto = sql<string | null>`(select nombre from usuario v where v.id = ${avisoRuta.vistoPorId})`;
  const conds = [filtro.otMaquinaId ? eq(avisoRuta.otMaquinaId, filtro.otMaquinaId) : undefined, filtro.soloSinVer ? isNull(avisoRuta.vistoAt) : undefined].filter((c) => c !== undefined);
  return db
    .select({
      id: avisoRuta.id,
      otMaquinaId: avisoRuta.otMaquinaId,
      orden: otMaquina.codigo,
      piezaId: avisoRuta.piezaId,
      pieza: pieza.nombre,
      codigo: pieza.codigo,
      variante: pieza.variante,
      revision: avisoRuta.revision,
      cambios: avisoRuta.cambios,
      quien: usuario.nombre,
      cuando: avisoRuta.updatedAt,
      vistoPor: visto,
      vistoAt: avisoRuta.vistoAt,
      pregunta: avisoRuta.pregunta,
      decision: avisoRuta.decision,
      versionId: avisoRuta.versionId,
    })
    .from(avisoRuta)
    .innerJoin(otMaquina, eq(otMaquina.id, avisoRuta.otMaquinaId))
    .innerJoin(pieza, eq(pieza.id, avisoRuta.piezaId))
    .innerJoin(usuario, eq(usuario.id, avisoRuta.usuarioId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(avisoRuta.updatedAt));
}

export async function marcarAvisoRutaVisto(id: string, usuarioId: string): Promise<void> {
  await db.update(avisoRuta).set({ vistoPorId: usuarioId, vistoAt: new Date() }).where(and(eq(avisoRuta.id, id), isNull(avisoRuta.vistoAt)));
}

export async function getCambiosPieza(piezaId: string) {
  return db
    .select({ id: piezaCambio.id, texto: piezaCambio.texto, revision: piezaCambio.revision, fecha: piezaCambio.createdAt, quien: usuario.nombre })
    .from(piezaCambio)
    .innerJoin(usuario, eq(usuario.id, piezaCambio.usuarioId))
    .where(eq(piezaCambio.piezaId, piezaId))
    .orderBy(desc(piezaCambio.createdAt))
    .limit(50);
}

/** Lo que hace falta para describir un paso en el historial ("paso 3 · Torno"). */
export async function describirOperacion(operacionId: string): Promise<string> {
  const [o] = await db.select({ secuencia: operacion.secuencia, proceso: proceso.nombre }).from(operacion).innerJoin(proceso, eq(proceso.id, operacion.procesoId)).where(eq(operacion.id, operacionId));
  return o ? `paso ${o.secuencia} · ${o.proceso}` : "un paso";
}

/**
 * Comentarios 03/12 — piezas que dejan de usarse: quedan archivadas como versión anterior de esa máquina. No entran
 * en órdenes nuevas de la máquina, pero conservan plano, revisión e historial, y se pueden pedir como repuesto.
 */
export async function archivarPiezaEnConfiguracion(piezaId: string, configuracionId: string, usuarioId: string): Promise<void> {
  await db
    .update(piezaConfiguracion)
    .set({ archivadaAt: new Date() })
    .where(and(eq(piezaConfiguracion.piezaId, piezaId), eq(piezaConfiguracion.configuracionId, configuracionId)));
  await registrarCambioPieza(piezaId, usuarioId, `Archivada como versión anterior en la máquina ${await nombreMaquina(configuracionId)}`);
}

export async function restaurarPiezaEnConfiguracion(piezaId: string, configuracionId: string, usuarioId: string): Promise<void> {
  await db
    .update(piezaConfiguracion)
    .set({ archivadaAt: null })
    .where(and(eq(piezaConfiguracion.piezaId, piezaId), eq(piezaConfiguracion.configuracionId, configuracionId)));
  await registrarCambioPieza(piezaId, usuarioId, `Vuelve a ser vigente en la máquina ${await nombreMaquina(configuracionId)}`);
}

// ── Comentarios 03/12: ingeniería edita conjuntos y máquinas ─────────────────

const slug = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** El próximo código libre de conjunto (C25, C26…). */
export async function siguienteCodigoConjunto(): Promise<string> {
  const filas = await db.select({ codigo: conjunto.codigo }).from(conjunto);
  const n = Math.max(0, ...filas.map((f) => Number(/^C(\d+)$/.exec(f.codigo)?.[1] ?? 0)));
  return `C${String(n + 1).padStart(2, "0")}`;
}

/** Conjunto nuevo para el modelo de la máquina (PS o RD). Devuelve su id. */
export async function crearConjunto(input: { codigo: string; nombre: string; configuracionId: string }): Promise<string> {
  const codigo = input.codigo.trim().toUpperCase();
  const nombre = input.nombre.trim();
  if (!codigo || !nombre) throw new Error("Completá el código y el nombre del conjunto.");
  const config = await getConfiguracion(input.configuracionId);
  if (!config) throw new Error("Máquina inexistente.");
  const [mismoCodigo] = await db.select({ nombre: conjunto.nombre }).from(conjunto).where(eq(conjunto.codigo, codigo));
  if (mismoCodigo) throw new Error(`El código ${codigo} ya es del conjunto ${mismoCodigo.nombre}.`);
  const base = slug(nombre) || slug(codigo);
  let id = base;
  for (let i = 2; (await db.select({ id: conjunto.id }).from(conjunto).where(eq(conjunto.id, id))).length; i++) id = `${base}-${i}`;
  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${conjunto.orden}) filter (where ${conjunto.orden} < 999), 0)` }).from(conjunto);
  await db.transaction(async (tx) => {
    await tx.insert(conjunto).values({ id, codigo, nombre, orden: Number(max) + 1 });
    await tx.insert(conjuntoModelo).values({ conjuntoId: id, modeloId: config.modeloId });
  });
  return id;
}

export async function renombrarConjunto(id: string, nombre: string): Promise<void> {
  if (!nombre.trim()) throw new Error("El nombre no puede quedar vacío.");
  await db.update(conjunto).set({ nombre: nombre.trim() }).where(eq(conjunto.id, id));
}

/** Conjuntos del modelo de la máquina que todavía no tienen piezas en ella (por ejemplo, uno recién creado). */
export async function getConjuntosSinPiezas(configuracionId: string): Promise<Conjunto[]> {
  const config = await getConfiguracion(configuracionId);
  if (!config) return [];
  const [delModelo, piezas] = await Promise.all([getConjuntos(config.modeloId), getPiezasPorConfiguracion(configuracionId)]);
  const conPiezas = new Set(piezas.map((p) => p.conjuntoId));
  return delModelo.filter((c) => !conPiezas.has(c.id));
}

/**
 * Máquina nueva copiando otra: mismos datos de montaje y las mismas piezas vigentes con sus cantidades (las
 * versiones anteriores no se copian). Después ingeniería ajusta lo que cambia. Devuelve su id.
 */
export async function crearMaquinaCopiando(input: { desdeId: string; codigo: string; nombre: string }): Promise<string> {
  const codigo = input.codigo.trim().toUpperCase();
  const nombre = input.nombre.trim();
  if (!codigo || !nombre) throw new Error("Completá el código y el nombre de la máquina.");
  const desde = await getConfiguracion(input.desdeId);
  if (!desde) throw new Error("Elegí la máquina a copiar.");
  const [mismoCodigo] = await db.select({ nombre: configuracion.nombre }).from(configuracion).where(eq(configuracion.codigo, codigo));
  if (mismoCodigo) throw new Error(`El código ${codigo} ya es de la máquina ${mismoCodigo.nombre}.`);
  const base = slug(codigo).replace(/-/g, "");
  let id = base;
  for (let i = 2; (await db.select({ id: configuracion.id }).from(configuracion).where(eq(configuracion.id, id))).length; i++) id = `${base}-${i}`;
  await db.transaction(async (tx) => {
    await tx.insert(configuracion).values({
      id,
      modeloId: desde.modeloId,
      codigo,
      variante: desde.variante,
      instrumentacion: desde.instrumentacion,
      nombre,
      montajeFinalDias: desde.montajeFinalDias,
      margenMontajeDias: desde.margenMontajeDias,
      montajeOrigen: desde.montajeOrigen,
    });
    const piezas = await tx
      .select({ piezaId: piezaConfiguracion.piezaId, cantidadNecesaria: piezaConfiguracion.cantidadNecesaria })
      .from(piezaConfiguracion)
      .where(and(eq(piezaConfiguracion.configuracionId, desde.id), isNull(piezaConfiguracion.archivadaAt)));
    if (piezas.length) await tx.insert(piezaConfiguracion).values(piezas.map((p) => ({ ...p, configuracionId: id })));
  });
  return id;
}

export async function renombrarMaquina(id: string, nombre: string): Promise<void> {
  if (!nombre.trim()) throw new Error("El nombre no puede quedar vacío.");
  await db.update(configuracion).set({ nombre: nombre.trim() }).where(eq(configuracion.id, id));
}

// ── Comentarios 04/12: variantes (V1, V2…) ────────────────────────────────────

/**
 * Variante nueva del mismo código: mismo plano, otro material. Se copia la pieza con su hoja de ruta, sus tiempos,
 * sus archivos y las máquinas donde va; después ingeniería ajusta lo que cambia. La primera variante de un código
 * pasa a llamarse V1. Al lanzar una orden con las dos, el sistema pregunta cuál lleva.
 */
export async function crearVariante(piezaId: string, material: string | null, usuarioId: string): Promise<string> {
  const [p] = await db.select().from(pieza).where(eq(pieza.id, piezaId));
  if (!p || p.versionDe) throw new Error("Elegí la versión vigente de la pieza.");
  const hermanas = await db.select({ id: pieza.id, variante: pieza.variante }).from(pieza).where(and(eq(pieza.codigo, p.codigo), isNull(pieza.versionDe)));
  const n = Math.max(1, ...hermanas.map((h) => Number(/^V(\d+)$/.exec(h.variante ?? "")?.[1] ?? 1))) + 1;
  const variante = `V${n}`;
  let id = `${p.codigo}-${variante}`;
  for (let i = 2; (await db.select({ id: pieza.id }).from(pieza).where(eq(pieza.id, id))).length; i++) id = `${p.codigo}-${variante}-${i}`;
  await db.transaction(async (tx) => {
    if (!p.variante) await tx.update(pieza).set({ variante: "V1" }).where(eq(pieza.id, p.id));
    const { id: _id, ...datos } = p;
    void _id;
    await tx.insert(pieza).values({ ...datos, id, variante, material: material ?? p.material });
    for (const paso of await tx.select().from(operacion).where(eq(operacion.piezaId, p.id))) {
      await tx.insert(operacion).values({ ...paso, id: `${id}-op-${crypto.randomUUID().slice(0, 8)}`, piezaId: id });
    }
    const maquinas = await tx.select().from(piezaConfiguracion).where(and(eq(piezaConfiguracion.piezaId, p.id), isNull(piezaConfiguracion.archivadaAt)));
    if (maquinas.length) await tx.insert(piezaConfiguracion).values(maquinas.map((m) => ({ ...m, piezaId: id })));
    for (const a of await tx.select().from(piezaAdjunto).where(eq(piezaAdjunto.piezaId, p.id))) {
      const { id: _a, ...resto } = a;
      void _a;
      await tx.insert(piezaAdjunto).values({ ...resto, piezaId: id });
    }
  });
  await registrarCambioPieza(id, usuarioId, `Variante ${variante} creada a partir de ${p.variante ?? "V1"}${material ? ` · material ${material}` : ""}`);
  await registrarCambioPieza(p.id, usuarioId, `${p.variante ? "" : "Pasa a ser la V1 · "}se creó la variante ${variante}${material ? ` (${material})` : ""}`);
  return id;
}

/** Las variantes vigentes de un código (V1, V2…), para la ficha de la pieza. */
export async function getVariantes(codigo: string) {
  return db
    .select({ id: pieza.id, variante: pieza.variante, material: pieza.material, revision: pieza.revision })
    .from(pieza)
    .where(and(eq(pieza.codigo, codigo), isNull(pieza.versionDe)))
    .orderBy(asc(pieza.variante));
}

// ── Comentarios 11/12: piezas opcionales y quitar conjuntos de una máquina ──────

/** Una pieza opcional de la máquina no entra en la orden salvo que se la elija al pedirla. */
export async function marcarOpcional(piezaId: string, configuracionId: string, opcional: boolean, usuarioId: string): Promise<void> {
  await db
    .update(piezaConfiguracion)
    .set({ opcional })
    .where(and(eq(piezaConfiguracion.piezaId, piezaId), eq(piezaConfiguracion.configuracionId, configuracionId)));
  await registrarCambioPieza(piezaId, usuarioId, `${opcional ? "Pasa a ser opcional" : "Deja de ser opcional"} en la máquina ${await nombreMaquina(configuracionId)}`);
}

/**
 * Quita un conjunto de una máquina: sus piezas dejan de ir en ella (no se borran) y sale del orden de montaje.
 * El conjunto sigue existiendo y se puede volver a armar. Las órdenes ya lanzadas no cambian.
 */
export async function quitarConjuntoDeConfiguracion(configuracionId: string, conjuntoId: string, usuarioId: string): Promise<number> {
  const filas = await db
    .select({ piezaId: piezaConfiguracion.piezaId })
    .from(piezaConfiguracion)
    .innerJoin(pieza, eq(pieza.id, piezaConfiguracion.piezaId))
    .where(and(eq(piezaConfiguracion.configuracionId, configuracionId), eq(pieza.conjuntoId, conjuntoId)));
  const ids = filas.map((f) => f.piezaId);
  await db.transaction(async (tx) => {
    if (ids.length) await tx.delete(piezaConfiguracion).where(and(eq(piezaConfiguracion.configuracionId, configuracionId), inArray(piezaConfiguracion.piezaId, ids)));
    await tx.delete(montajeConjunto).where(and(eq(montajeConjunto.configuracionId, configuracionId), eq(montajeConjunto.conjuntoId, conjuntoId)));
  });
  const maquina = await nombreMaquina(configuracionId);
  for (const id of ids) await registrarCambioPieza(id, usuarioId, `Quitada de la máquina ${maquina} (se quitó su conjunto)`);
  return ids.length;
}
