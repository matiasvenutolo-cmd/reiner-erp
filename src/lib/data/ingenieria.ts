/**
 * Reunión 23/12 — Ingeniería: Modelo de la pieza, grupos de selección, conjunto opcional y un código por material.
 */
import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { conjunto, configuracion, grupoSeleccion, operacion, pieza, piezaAdjunto, piezaConfiguracion } from "@/lib/db/schema";
import { esInstrumentacion, esTamano, textoModelo } from "@/lib/modelo-pieza";
import { registrarCambioPieza } from "./maestros";
import { prepararCambio } from "./versiones";

const REVISION = /^[A-Z]\d+$/;
export const normalizarRevision = (v: string) => v.replace(/\s+/g, "").toUpperCase();
const normalizarCodigo = (v: string) => v.trim().replace(/\s+/g, " ");

/** Un id libre para una pieza nueva: el código, salvo que ya lo use otra pieza a la que se le cambió el código. */
export async function idLibrePieza(codigo: string): Promise<string> {
  let id = codigo;
  for (let i = 2; (await db.select({ id: pieza.id }).from(pieza).where(eq(pieza.id, id))).length; i++) id = `${codigo}~${i}`;
  return id;
}

async function piezaConCodigo(codigo: string, exceptoId?: string) {
  const [otra] = await db
    .select({ id: pieza.id, codigo: pieza.codigo, nombre: pieza.nombre })
    .from(pieza)
    .where(and(isNull(pieza.versionDe), sql`lower(${pieza.codigo}) = lower(${codigo})`, exceptoId ? ne(pieza.id, exceptoId) : undefined))
    .limit(1);
  return otra;
}

/** El Modelo es obligatorio en las piezas que van en alguna máquina PS en uso. */
export async function requiereModelo(piezaId: string): Promise<boolean> {
  const [fila] = await db
    .select({ id: piezaConfiguracion.piezaId })
    .from(piezaConfiguracion)
    .innerJoin(configuracion, eq(configuracion.id, piezaConfiguracion.configuracionId))
    .where(and(eq(piezaConfiguracion.piezaId, piezaId), eq(configuracion.modeloId, "PS"), eq(configuracion.archivada, false)))
    .limit(1);
  return !!fila;
}

export type ModeloInput = { tamano: string; instrumentacion: string };
/** Valida lo elegido. `obligatorio`: no se puede guardar sin los dos datos. */
export function leerModelo(m: ModeloInput, obligatorio: boolean): { tamano: string | null; instrumentacion: string | null } {
  if ((m.tamano && !esTamano(m.tamano)) || (m.instrumentacion && !esInstrumentacion(m.instrumentacion))) throw new Error("El Modelo elegido no es válido.");
  if (obligatorio && (!m.tamano || !m.instrumentacion)) throw new Error("Falta el Modelo: elegí el tamaño (120, 124 o los dos) y la instrumentación (I, S o las dos).");
  return { tamano: m.tamano || null, instrumentacion: m.instrumentacion || null };
}

// ── Datos de la pieza ───────────────────────────────────────────────────────

export type DatosPieza = ModeloInput & { codigo: string; material: string; numeroPlano: string; revision: string };

/**
 * Guarda juntos los datos de la ficha. Cambiar el código o la revisión deja guardada la versión anterior; cambiar el
 * material o el plano la guarda si hay órdenes lanzadas (siguen como se lanzaron hasta que Gestión decida).
 */
export async function guardarDatosPieza(piezaId: string, d: DatosPieza, usuarioId: string): Promise<string[]> {
  const [p] = await db.select().from(pieza).where(eq(pieza.id, piezaId));
  if (!p || p.versionDe) throw new Error("Elegí la versión vigente de la pieza.");
  const codigo = normalizarCodigo(d.codigo);
  if (!codigo) throw new Error("El código no puede quedar vacío.");
  const revision = normalizarRevision(d.revision) || null;
  if (revision && revision !== p.revision && !REVISION.test(revision)) throw new Error("La versión va con una letra y un número, por ejemplo A1, A2 o B1.");
  const nuevo = {
    codigo,
    material: d.material.trim() || null,
    numeroPlano: d.numeroPlano.trim() || null,
    revision,
    ...leerModelo(d, await requiereModelo(piezaId)),
  };
  if (codigo !== p.codigo) {
    const otra = await piezaConCodigo(codigo, piezaId);
    if (otra) throw new Error(`El código ${otra.codigo} ya es de otra pieza (${otra.nombre}).`);
  }

  const campos = [
    ["Código", p.codigo, nuevo.codigo],
    ["Versión", p.revision, nuevo.revision],
    ["Plano", p.numeroPlano, nuevo.numeroPlano],
    ["Material", p.material, nuevo.material],
  ] as const;
  const cambiados = campos.filter(([, antes, despues]) => (antes || "") !== (despues || ""));
  const modeloAntes = textoModelo(p);
  const modeloNuevo = textoModelo(nuevo);
  const cambioModelo = p.tamano !== nuevo.tamano || p.instrumentacion !== nuevo.instrumentacion;
  if (!cambiados.length && !cambioModelo) return [];

  // Completar un dato que faltaba no es un cambio para las órdenes; cambiar uno que ya estaba, sí.
  const deVerdad = cambiados.filter(([, antes]) => !!antes);
  if (deVerdad.length) {
    const texto = deVerdad.map(([c, antes, despues]) => `${c.toLowerCase()} ${antes} → ${despues || "—"}`).join(", ");
    await prepararCambio(piezaId, `Antes del cambio de ${texto}`, { siempre: deVerdad.some(([c]) => c === "Código" || c === "Versión") });
  }

  await db.transaction(async (tx) => {
    // Una variante vieja (V1, V2) que recibe su propio código pasa a ser una opción de un grupo, para que se siga eligiendo una sola.
    // Primero cambia de código y pierde la marca juntos: (código, variante) es único.
    const separa = !!p.variante && codigo !== p.codigo;
    await tx.update(pieza).set({ ...nuevo, ...(separa ? { variante: null } : {}) }).where(eq(pieza.id, piezaId));
    if (separa) {
      const hermanas = await tx.select({ id: pieza.id, grupoId: pieza.grupoId }).from(pieza).where(and(eq(pieza.codigo, p.codigo), isNull(pieza.versionDe), ne(pieza.id, piezaId)));
      if (hermanas.length) {
        const grupoId = p.grupoId ?? hermanas.find((h) => h.grupoId)?.grupoId ?? (await tx.insert(grupoSeleccion).values({ conjuntoId: p.conjuntoId, nombre: p.nombre }).returning({ id: grupoSeleccion.id }))[0].id;
        await tx.update(pieza).set({ grupoId, opcion: null }).where(inArray(pieza.id, [piezaId, ...hermanas.map((h) => h.id)]));
        if (hermanas.length === 1) await tx.update(pieza).set({ variante: null }).where(eq(pieza.id, hermanas[0].id));
      }
    }
  });

  if (cambiados.length) await registrarCambioPieza(piezaId, usuarioId, cambiados.map(([c, antes, despues]) => `${c}: ${antes || "—"} → ${despues || "—"}`).join(" · "), { avisarOrdenes: deVerdad.length > 0 });
  if (cambioModelo) await registrarCambioPieza(piezaId, usuarioId, `Modelo: ${modeloAntes ?? "—"} → ${modeloNuevo ?? "—"}`);
  return [...cambiados.map(([c]) => c), ...(cambioModelo ? ["Modelo"] : [])];
}

/** Completa el Modelo de varias piezas a la vez (las que vinieron sin ese dato). Sólo toca las que tienen los dos datos. */
export async function guardarModelos(filas: { piezaId: string; tamano: string; instrumentacion: string }[], usuarioId: string): Promise<number> {
  const completas = filas.filter((f) => f.tamano && f.instrumentacion).map((f) => ({ piezaId: f.piezaId, ...leerModelo(f, true) }));
  if (!completas.length) throw new Error("Elegí el tamaño y la instrumentación de al menos una pieza.");
  const actuales = new Map((await db.select().from(pieza).where(and(inArray(pieza.id, completas.map((f) => f.piezaId)), isNull(pieza.versionDe)))).map((p) => [p.id, p]));
  let n = 0;
  for (const { piezaId, ...m } of completas) {
    const p = actuales.get(piezaId);
    if (!p || (p.tamano === m.tamano && p.instrumentacion === m.instrumentacion)) continue;
    await db.update(pieza).set(m).where(eq(pieza.id, piezaId));
    await registrarCambioPieza(piezaId, usuarioId, `Modelo: ${textoModelo(p) ?? "—"} → ${textoModelo(m)}`);
    n++;
  }
  return n;
}

// ── Conjunto opcional ───────────────────────────────────────────────────────

export async function marcarConjuntoOpcional(conjuntoId: string, opcional: boolean): Promise<void> {
  await db.update(conjunto).set({ opcional }).where(eq(conjunto.id, conjuntoId));
}

// ── Grupos de selección ─────────────────────────────────────────────────────

export async function getGruposDeConjunto(conjuntoId: string) {
  return db.select().from(grupoSeleccion).where(eq(grupoSeleccion.conjuntoId, conjuntoId)).orderBy(asc(grupoSeleccion.createdAt));
}
export async function getGrupo(id: string) {
  const [g] = await db.select().from(grupoSeleccion).where(eq(grupoSeleccion.id, id));
  return g;
}
/** Las piezas vigentes de un grupo, para la ficha. */
export async function getOpcionesDeGrupo(grupoId: string) {
  return db
    .select({ id: pieza.id, codigo: pieza.codigo, nombre: pieza.nombre, material: pieza.material, opcion: pieza.opcion })
    .from(pieza)
    .where(and(eq(pieza.grupoId, grupoId), isNull(pieza.versionDe)))
    .orderBy(asc(pieza.codigo));
}

async function validarNombreGrupo(conjuntoId: string, nombre: string, exceptoId?: string): Promise<string> {
  const limpio = nombre.trim();
  if (!limpio) throw new Error("Poné el nombre del grupo.");
  const repetido = (await getGruposDeConjunto(conjuntoId)).find((g) => g.id !== exceptoId && g.nombre.toLowerCase() === limpio.toLowerCase());
  if (repetido) throw new Error(`Este conjunto ya tiene un grupo «${repetido.nombre}».`);
  return limpio;
}

export async function crearGrupo(d: { conjuntoId: string; nombre: string; piezaIds: string[] }, usuarioId: string): Promise<string> {
  const nombre = await validarNombreGrupo(d.conjuntoId, d.nombre);
  const [g] = await db.insert(grupoSeleccion).values({ conjuntoId: d.conjuntoId, nombre }).returning({ id: grupoSeleccion.id });
  for (const id of new Set(d.piezaIds)) await ponerEnGrupo(id, g.id, usuarioId);
  return g.id;
}

export async function renombrarGrupo(grupoId: string, nombre: string): Promise<void> {
  const g = await getGrupo(grupoId);
  if (!g) throw new Error("Ese grupo ya no existe.");
  await db.update(grupoSeleccion).set({ nombre: await validarNombreGrupo(g.conjuntoId, nombre, grupoId) }).where(eq(grupoSeleccion.id, grupoId));
}

/** Deshace el grupo: sus piezas siguen en el conjunto, como fijas. */
export async function eliminarGrupo(grupoId: string, usuarioId: string): Promise<void> {
  const g = await getGrupo(grupoId);
  if (!g) throw new Error("Ese grupo ya no existe.");
  const opciones = await getOpcionesDeGrupo(grupoId);
  await db.transaction(async (tx) => {
    await tx.update(pieza).set({ grupoId: null, opcion: null }).where(eq(pieza.grupoId, grupoId));
    await tx.delete(grupoSeleccion).where(eq(grupoSeleccion.id, grupoId));
  });
  for (const o of opciones) await registrarCambioPieza(o.id, usuarioId, `Sale del grupo de selección «${g.nombre}» (se deshizo el grupo)`);
}

/**
 * Pone la pieza como opción de un grupo de su conjunto (o la saca, con null). Una opción de un grupo no es además
 * opcional. `junto`: otra pieza del grupo con la que va; las dos forman una misma opción. Sin `junto`, una pieza que
 * iba con otras se separa y queda como opción aparte.
 */
export async function ponerEnGrupo(piezaId: string, grupoId: string | null, usuarioId: string, junto?: string | null): Promise<void> {
  const [p] = await db.select().from(pieza).where(and(eq(pieza.id, piezaId), isNull(pieza.versionDe)));
  if (!p) throw new Error("Pieza inexistente.");
  if (p.grupoId === grupoId && !junto && !p.opcion) return;
  if (junto === piezaId) throw new Error("Elegí otra pieza: no puede ir junto con ella misma.");
  const g = grupoId ? await getGrupo(grupoId) : null;
  if (grupoId && (!g || g.conjuntoId !== p.conjuntoId)) throw new Error("Ese grupo no es de este conjunto.");
  const [con] = grupoId && junto ? await db.select().from(pieza).where(and(eq(pieza.id, junto), eq(pieza.grupoId, grupoId), isNull(pieza.versionDe))) : [];
  if (junto && !con) throw new Error("La pieza con la que iba junta ya no está en el grupo.");
  if (con && (p.variante || con.variante)) throw new Error("Las variantes V1/V2 no se pueden juntar con otra pieza: primero dale a cada una su propio código.");
  const opcion = con ? (con.opcion ?? crypto.randomUUID()) : null;
  const antes = p.grupoId ? await getGrupo(p.grupoId) : null;
  // Las variantes viejas de un mismo código van juntas.
  const ids = (await db.select({ id: pieza.id }).from(pieza).where(and(isNull(pieza.versionDe), or(eq(pieza.id, piezaId), p.variante ? eq(pieza.codigo, p.codigo) : undefined)))).map((x) => x.id);
  await db.transaction(async (tx) => {
    await tx.update(pieza).set({ grupoId, opcion }).where(inArray(pieza.id, ids));
    if (con && !con.opcion) await tx.update(pieza).set({ opcion }).where(eq(pieza.id, con.id));
    if (grupoId) await tx.update(piezaConfiguracion).set({ opcional: false }).where(inArray(piezaConfiguracion.piezaId, ids));
  });
  for (const id of ids) await registrarCambioPieza(id, usuarioId, g ? (con ? `Va junto con ${con.codigo} en el grupo de selección «${g.nombre}»` : `Es una opción del grupo de selección «${g.nombre}»`) : `Sale del grupo de selección «${antes?.nombre ?? "—"}»`);
}

// ── Un código por material ──────────────────────────────────────────────────

/**
 * La misma pieza en otro material: una pieza nueva con su propio código, copiada con su hoja de ruta, tiempos,
 * archivos y máquinas. Las dos quedan como opciones de un grupo de selección (se crea si no lo había).
 */
export async function crearEnOtroMaterial(piezaId: string, d: { codigo: string; material: string }, usuarioId: string): Promise<string> {
  const [p] = await db.select().from(pieza).where(eq(pieza.id, piezaId));
  if (!p || p.versionDe) throw new Error("Elegí la versión vigente de la pieza.");
  const codigo = normalizarCodigo(d.codigo);
  const material = d.material.trim();
  if (!codigo || !material) throw new Error("Completá el código y el material.");
  const otra = await piezaConCodigo(codigo);
  if (otra) throw new Error(`El código ${otra.codigo} ya es de otra pieza (${otra.nombre}).`);
  const id = await idLibrePieza(codigo);
  let grupoId = p.grupoId;
  if (!grupoId) {
    const nombres = new Set((await getGruposDeConjunto(p.conjuntoId)).map((g) => g.nombre.toLowerCase()));
    grupoId = await crearGrupo({ conjuntoId: p.conjuntoId, nombre: nombres.has(p.nombre.toLowerCase()) ? `${p.nombre} (${p.codigo})` : p.nombre, piezaIds: [p.id] }, usuarioId);
  }
  await db.transaction(async (tx) => {
    await tx.insert(pieza).values({ ...p, id, codigo, material, variante: null, grupoId, opcion: null });
    for (const paso of await tx.select().from(operacion).where(eq(operacion.piezaId, p.id))) {
      await tx.insert(operacion).values({ ...paso, id: `${id}-op-${crypto.randomUUID().slice(0, 8)}`, piezaId: id });
    }
    const maquinas = await tx.select().from(piezaConfiguracion).where(and(eq(piezaConfiguracion.piezaId, p.id), isNull(piezaConfiguracion.archivadaAt)));
    if (maquinas.length) await tx.insert(piezaConfiguracion).values(maquinas.map((m) => ({ ...m, piezaId: id, opcional: false })));
    for (const a of await tx.select().from(piezaAdjunto).where(eq(piezaAdjunto.piezaId, p.id))) {
      const { id: _a, ...resto } = a;
      void _a;
      await tx.insert(piezaAdjunto).values({ ...resto, piezaId: id });
    }
  });
  await registrarCambioPieza(id, usuarioId, `Creada a partir de ${p.codigo}, en ${material}`);
  await registrarCambioPieza(p.id, usuarioId, `Se creó la misma pieza en ${material}: ${codigo}`);
  return id;
}

