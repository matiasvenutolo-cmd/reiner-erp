/**
 * Servicio técnico (18/12): parque instalado, informes, pendientes y tablero. Reglas en src/lib/servicio/reglas.ts.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { cliente, stInforme, stItem, stMaquina, stPendiente, stTipoServicio, usuario, type StInforme, type StMaquina, type StPendiente } from "@/lib/db/schema";
import { hoyISO } from "@/lib/fecha";
import { eliminarAdjunto } from "@/lib/blob";
import {
  armarInforme,
  calcularSemaforo,
  contarRespuestas,
  faltaParaCerrar,
  lineas,
  NIVEL_ORDEN,
  numeroInforme,
  TIPO_DIAGNOSTICO,
  type EstadoMaquina,
  type Ficha,
  type Frecuencia,
  type ItemPlantilla,
  type Parte,
  type Semaforo,
  type TipoServicioConfig,
} from "@/lib/servicio/reglas";
import { datosVacios, type DatosInforme } from "@/lib/servicio/documento";

// ── Configuración ────────────────────────────────────────────────────────────

export type TipoServicio = TipoServicioConfig & { descripcion: string };

export async function getTiposServicio(): Promise<TipoServicio[]> {
  const filas = await db.select().from(stTipoServicio).where(eq(stTipoServicio.activo, true)).orderBy(asc(stTipoServicio.orden));
  return filas.map((t) => ({ codigo: t.codigo, nombre: t.nombre, descripcion: t.descripcion, nivelMax: t.nivelMax, partes: t.partes as Parte[] }));
}

export async function getPlantilla(incluirInactivos = false): Promise<(ItemPlantilla & { activo: boolean })[]> {
  const filas = await db
    .select()
    .from(stItem)
    .where(incluirInactivos ? undefined : eq(stItem.activo, true))
    .orderBy(asc(stItem.orden));
  return filas.map((i) => ({ ...i, seccion: i.seccion as ItemPlantilla["seccion"], tipoRespuesta: i.tipoRespuesta as ItemPlantilla["tipoRespuesta"], condicion: i.condicion as ItemPlantilla["condicion"] }));
}

export async function actualizarItem(id: string, c: { texto: string; nivel: number; conjuntoCodigo: string; conjuntoNombre: string; condicion: string; tolerancia: string; activo: boolean }) {
  if (!c.texto.trim()) throw new Error("El ítem necesita un texto.");
  if (![1, 2, 3].includes(c.nivel)) throw new Error("El nivel es 1, 2 o 3.");
  await db.update(stItem).set({ ...c, texto: c.texto.trim(), tolerancia: c.tolerancia.trim(), updatedAt: new Date() }).where(eq(stItem.id, id));
}

export async function agregarItem(c: { seccion: string; grupo: string; texto: string; nivel: number; tipoRespuesta: string; tolerancia: string }) {
  const texto = c.texto.trim();
  if (!texto) throw new Error("El ítem necesita un texto.");
  if (!["diagnostico", "metrologia", "servicio"].includes(c.seccion)) throw new Error("Esa plantilla no existe.");
  if (![1, 2, 3].includes(c.nivel)) throw new Error("Elegí el nivel del ítem.");
  const escrito = c.grupo.trim().replace(/\s+/g, " ");
  if (!escrito) throw new Error("Elegí un grupo o escribí uno nuevo.");
  const pref = c.seccion === "diagnostico" ? "DIA" : c.seccion === "metrologia" ? "MET" : "SER";
  await db.transaction(async (tx) => {
    // Dos altas a la vez no pueden tomar el mismo número.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('st_item'))`);
    const items = await tx.select({ id: stItem.id, seccion: stItem.seccion, grupo: stItem.grupo, orden: stItem.orden }).from(stItem);
    const deLaSeccion = items.filter((i) => i.seccion === c.seccion);
    // El mismo grupo escrito con otra mayúscula es el mismo grupo; uno nuevo va al final de su plantilla.
    const grupo = deLaSeccion.find((i) => i.grupo.toLowerCase() === escrito.toLowerCase())?.grupo ?? escrito;
    const delGrupo = deLaSeccion.filter((i) => i.grupo === grupo);
    const base = delGrupo.length ? delGrupo : deLaSeccion.length ? deLaSeccion : items;
    const orden = Math.max(0, ...base.map((i) => i.orden)) + 1;
    const num = Math.max(0, ...items.map((i) => Number(i.id.slice(4)) || 0)) + 1;
    await tx.update(stItem).set({ orden: sql`${stItem.orden} + 1` }).where(sql`${stItem.orden} >= ${orden}`);
    await tx.insert(stItem).values({ id: `${pref}-${String(num).padStart(3, "0")}`, seccion: c.seccion, grupo, nivel: c.nivel, texto, tipoRespuesta: c.tipoRespuesta, orden, ...(c.tolerancia ? { tolerancia: c.tolerancia } : {}) });
  });
}

// ── Máquinas ─────────────────────────────────────────────────────────────────

export type MaquinaInput = {
  clienteId: string;
  identificacion: string;
  numeroSerie: string;
  modeloTexto: string;
  fabricante: string;
  modeloId: string | null;
  planta: string;
  frecuencia: Frecuencia;
  ficha: Ficha;
  notas: string;
};

function validarMaquina(m: MaquinaInput) {
  if (!m.clienteId) throw new Error("Elegí el cliente.");
  if (!m.identificacion.trim() && !m.numeroSerie.trim() && !m.modeloTexto.trim()) throw new Error("Cargá al menos el ID de laboratorio, el número de serie o el modelo.");
}

export async function crearMaquina(m: MaquinaInput): Promise<string> {
  validarMaquina(m);
  const [fila] = await db.insert(stMaquina).values({ ...m, ficha: m.ficha as Record<string, string> }).returning({ id: stMaquina.id });
  return fila.id;
}

export async function actualizarMaquina(id: string, m: MaquinaInput) {
  validarMaquina(m);
  await db.update(stMaquina).set({ ...m, ficha: m.ficha as Record<string, string>, updatedAt: new Date() }).where(eq(stMaquina.id, id));
}

export async function crearCliente(razonSocial: string): Promise<string> {
  const nombre = razonSocial.trim();
  if (!nombre) throw new Error("Escribí el nombre del cliente.");
  const [existe] = await db.select({ id: cliente.id }).from(cliente).where(sql`lower(${cliente.razonSocial}) = lower(${nombre})`);
  if (existe) return existe.id;
  const [fila] = await db.insert(cliente).values({ razonSocial: nombre }).returning({ id: cliente.id });
  return fila.id;
}

/** Nombre corto para mostrar: ID de laboratorio, si no "Modelo · serie N". */
export function nombreMaquina(m: Pick<StMaquina, "identificacion" | "modeloTexto" | "numeroSerie" | "planta">): string {
  if (m.identificacion) return m.identificacion;
  // Sin ID ni serie, la planta distingue dos máquinas iguales del mismo cliente.
  const partes = [m.modeloTexto || "Sin identificar", m.numeroSerie ? `serie ${m.numeroSerie}` : m.planta].filter(Boolean);
  return partes.join(" · ");
}

export type MaquinaParque = StMaquina & {
  nombre: string;
  clienteNombre: string;
  semaforo: Semaforo;
  ultimoInforme: { id: string; numero: string; tipo: string; fecha: string | null } | null;
  pendientesAbiertos: number;
  borradores: { id: string; numero: string }[];
};

/** Para desempatar informes del mismo día (los correctivos en papel no tienen correlativo). */
const orden = (i: { anio: number | null; correlativo: number | null }) => (i.anio ?? 0) * 10000 + (i.correlativo ?? 0);

/** Todas las máquinas con su semáforo, de la más comprometida a la más tranquila. */
export async function getParque(): Promise<MaquinaParque[]> {
  const hoy = hoyISO();
  const [maquinas, informes, pendientes] = await Promise.all([
    db.select({ m: stMaquina, clienteNombre: cliente.razonSocial }).from(stMaquina).innerJoin(cliente, eq(cliente.id, stMaquina.clienteId)).where(eq(stMaquina.activa, true)),
    db
      .select({ id: stInforme.id, maquinaId: stInforme.maquinaId, numero: stInforme.numero, anio: stInforme.anio, correlativo: stInforme.correlativo, tipo: stInforme.tipo, fecha: stInforme.fecha, estado: stInforme.estado, items: stInforme.items, datos: stInforme.datos })
      .from(stInforme),
    db.select().from(stPendiente).where(eq(stPendiente.estado, "abierto")),
  ]);
  return maquinas
    .map(({ m, clienteNombre }) => {
      const propios = informes.filter((i) => i.maquinaId === m.id);
      const cerrados = propios.filter((i) => i.estado === "cerrado");
      const pend = pendientes.filter((p) => p.maquinaId === m.id);
      const semaforo = calcularSemaforo(
        {
          estado: m.estado as EstadoMaquina,
          tieneDiagnostico: m.tieneDiagnostico,
          frecuencia: m.frecuencia as Frecuencia,
          informes: cerrados.map((i) => {
            const c = contarRespuestas(i.items as ItemPlantilla[], ((i.datos as Partial<DatosInforme>).respuestas ?? {}));
            return { tipo: i.tipo, fecha: i.fecha, m: c.m, r: c.r, orden: orden(i) };
          }),
          pendientes: pend,
        },
        hoy,
      );
      const ultimo = [...cerrados].sort((a, b) => ((a.fecha ?? "") !== (b.fecha ?? "") ? ((a.fecha ?? "") < (b.fecha ?? "") ? 1 : -1) : orden(b) - orden(a)))[0];
      return {
        ...m,
        nombre: nombreMaquina(m),
        clienteNombre,
        semaforo,
        ultimoInforme: ultimo ? { id: ultimo.id, numero: ultimo.numero, tipo: ultimo.tipo, fecha: ultimo.fecha } : null,
        pendientesAbiertos: pend.filter((p) => p.tipo !== "recordatorio").length,
        borradores: propios.filter((i) => i.estado === "borrador").map((i) => ({ id: i.id, numero: i.numero })),
      };
    })
    .sort((a, b) => NIVEL_ORDEN[b.semaforo.nivel] - NIVEL_ORDEN[a.semaforo.nivel] || a.clienteNombre.localeCompare(b.clienteNombre) || a.nombre.localeCompare(b.nombre));
}

export type Medicion = { itemId: string; texto: string; tolerancia: string; valores: Record<string, string> };

export async function getMaquina(id: string) {
  const [fila] = await db.select({ m: stMaquina, clienteNombre: cliente.razonSocial }).from(stMaquina).innerJoin(cliente, eq(cliente.id, stMaquina.clienteId)).where(eq(stMaquina.id, id));
  if (!fila) return null;
  const [informes, pendientes, plantilla, parque] = await Promise.all([
    db.select().from(stInforme).where(eq(stInforme.maquinaId, id)).orderBy(sql`${stInforme.fecha} desc nulls last`, desc(stInforme.createdAt)),
    db.select().from(stPendiente).where(eq(stPendiente.maquinaId, id)).orderBy(asc(stPendiente.estado), desc(stPendiente.createdAt)),
    getPlantilla(true),
    getParque(),
  ]);
  const cerrados = informes.filter((i) => i.estado === "cerrado");
  // Evolución de mediciones: los valores de metrología de los informes cerrados, del más viejo al más nuevo.
  const columnas = [...cerrados].reverse().slice(-6);
  const mediciones: Medicion[] = [];
  for (const it of plantilla.filter((p) => p.tipoRespuesta === "VALOR+BM")) {
    const valores: Record<string, string> = {};
    for (const inf of columnas) {
      const v = (inf.datos as Partial<DatosInforme>).respuestas?.[it.id]?.valor?.trim();
      if (v) valores[inf.id] = v;
    }
    if (Object.keys(valores).length) mediciones.push({ itemId: it.id, texto: it.texto, tolerancia: it.tolerancia, valores });
  }
  return {
    maquina: { ...fila.m, nombre: nombreMaquina(fila.m), clienteNombre: fila.clienteNombre },
    semaforo: parque.find((p) => p.id === id)?.semaforo ?? null,
    informes,
    pendientes,
    mediciones,
    columnasMediciones: columnas.map((c) => ({ id: c.id, numero: c.numero, fecha: c.fecha })),
  };
}

// ── Informes ─────────────────────────────────────────────────────────────────

/** Último valor medido de cada ítem de metrología (para mostrar "Anterior: 13,3" al cargar). */
export async function getValoresAnteriores(maquinaId: string, excluirInformeId: string): Promise<Record<string, string>> {
  const cerrados = await db
    .select({ datos: stInforme.datos })
    .from(stInforme)
    .where(and(eq(stInforme.maquinaId, maquinaId), eq(stInforme.estado, "cerrado"), sql`${stInforme.id} <> ${excluirInformeId}`))
    .orderBy(sql`${stInforme.fecha} desc nulls last`);
  const out: Record<string, string> = {};
  for (const c of cerrados) {
    for (const [itemId, r] of Object.entries((c.datos as Partial<DatosInforme>).respuestas ?? {})) {
      if (r.valor?.trim() && !out[itemId]) out[itemId] = r.valor.trim();
    }
  }
  return out;
}

export async function crearInforme(p: { maquinaId: string; tipo: string; fecha: string; tecnicoNombre: string; usuarioId: string }): Promise<string> {
  const [maq] = await db.select().from(stMaquina).where(eq(stMaquina.id, p.maquinaId));
  if (!maq) throw new Error("No encontré la máquina.");
  const tipo = (await getTiposServicio()).find((t) => t.codigo === p.tipo);
  if (!tipo) throw new Error("Elegí el tipo de servicio.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.fecha)) throw new Error("Elegí la fecha de la intervención.");
  const ficha = maq.ficha as Ficha;
  const armado = armarInforme(tipo, await getPlantilla(), ficha, { sinIdentificar: !maq.identificacion });
  const anio = Number(p.fecha.slice(0, 4));
  const datos = datosVacios({ ficha, identificacion: maq.identificacion, numeroSerie: maq.numeroSerie });
  // Numeración única por año (NN-AA). Dos altas al mismo tiempo: la restricción única obliga a reintentar.
  for (let intento = 0; intento < 3; intento++) {
    const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${stInforme.correlativo}), 0)::int` }).from(stInforme).where(eq(stInforme.anio, anio));
    const correlativo = Number(max) + 1;
    try {
      const [fila] = await db
        .insert(stInforme)
        .values({
          numero: numeroInforme(correlativo, anio),
          anio,
          correlativo,
          maquinaId: maq.id,
          tipo: tipo.codigo,
          fecha: p.fecha,
          tecnicoNombre: p.tecnicoNombre.trim(),
          estadoMaquina: maq.estado,
          partes: armado.partes,
          items: armado.items,
          ocultos: armado.ocultos,
          datos,
          creadoPorId: p.usuarioId,
          actualizadoPorId: p.usuarioId,
        })
        .returning({ id: stInforme.id });
      return fila.id;
    } catch (e) {
      // Drizzle envuelve el error de Postgres: el código 23505 (clave duplicada) viene en `cause`.
      const codigo = (e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
      if (intento === 2 || codigo !== "23505") throw e;
    }
  }
  throw new Error("No se pudo numerar el informe.");
}

export type InformeCompleto = StInforme & {
  maquina: StMaquina & { nombre: string; clienteNombre: string };
  tipoNombre: string;
  datosDoc: DatosInforme;
  itemsDoc: ItemPlantilla[];
  cerradoPorNombre: string | null;
};

export async function getInforme(id: string): Promise<InformeCompleto | null> {
  const [fila] = await db
    .select({ i: stInforme, m: stMaquina, clienteNombre: cliente.razonSocial, tipoNombre: stTipoServicio.nombre })
    .from(stInforme)
    .innerJoin(stMaquina, eq(stMaquina.id, stInforme.maquinaId))
    .innerJoin(cliente, eq(cliente.id, stMaquina.clienteId))
    .innerJoin(stTipoServicio, eq(stTipoServicio.codigo, stInforme.tipo))
    .where(eq(stInforme.id, id));
  if (!fila) return null;
  const [cerro] = fila.i.cerradoPorId ? await db.select({ nombre: usuario.nombre }).from(usuario).where(eq(usuario.id, fila.i.cerradoPorId)) : [];
  return {
    ...fila.i,
    maquina: { ...fila.m, nombre: nombreMaquina(fila.m), clienteNombre: fila.clienteNombre },
    tipoNombre: fila.tipoNombre,
    datosDoc: datosVacios(fila.i.datos as Partial<DatosInforme>),
    itemsDoc: fila.i.items as ItemPlantilla[],
    cerradoPorNombre: cerro?.nombre ?? null,
  };
}

export type CambiosBorrador = { datos: DatosInforme; estadoMaquina: string; fecha: string; tecnicoNombre: string };

/**
 * Guarda el borrador entero. Si otra persona guardó mientras tanto (`version` cambió), gana este guardado
 * y se avisa (especificación: caso poco probable en la etapa 1).
 */
export async function guardarBorrador(id: string, c: CambiosBorrador, versionBase: number, usuarioId: string): Promise<{ version: number; pisoOtro: boolean }> {
  const [actual] = await db.select({ estado: stInforme.estado, version: stInforme.version, actualizadoPorId: stInforme.actualizadoPorId }).from(stInforme).where(eq(stInforme.id, id));
  if (!actual) throw new Error("El informe ya no existe.");
  if (actual.estado !== "borrador") throw new Error("El informe ya está cerrado: no se puede modificar.");
  if (c.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(c.fecha)) throw new Error("Fecha inválida.");
  const [fila] = await db
    .update(stInforme)
    .set({
      datos: c.datos as unknown as Record<string, unknown>,
      estadoMaquina: c.estadoMaquina,
      fecha: c.fecha || null,
      tecnicoNombre: c.tecnicoNombre.trim(),
      version: sql`${stInforme.version} + 1`,
      actualizadoPorId: usuarioId,
      updatedAt: new Date(),
    })
    .where(eq(stInforme.id, id))
    .returning({ version: stInforme.version });
  return { version: fila.version, pisoOtro: actual.version > versionBase && actual.actualizadoPorId !== usuarioId };
}

/** Cierra: queda de solo lectura, actualiza la máquina y genera los pendientes (recomendaciones y hallazgos). */
export async function cerrarInforme(id: string, usuarioId: string): Promise<string> {
  const inf = await getInforme(id);
  if (!inf) throw new Error("No encontré el informe.");
  if (inf.estado !== "borrador") throw new Error("El informe ya estaba cerrado.");
  if (!inf.fecha) throw new Error("Falta la fecha de la intervención.");
  const falta = faltaParaCerrar(inf.datosDoc.firmas);
  if (falta) throw new Error(falta);
  const d = inf.datosDoc;
  await db.transaction(async (tx) => {
    await tx.update(stInforme).set({ estado: "cerrado", cerradoAt: new Date(), cerradoPorId: usuarioId, updatedAt: new Date() }).where(eq(stInforme.id, id));
    const ficha = inf.partes.includes("dni") ? { ...(inf.maquina.ficha as Ficha), ...Object.fromEntries(Object.entries(d.ficha).filter(([, v]) => v !== "" && v != null)) } : inf.maquina.ficha;
    await tx
      .update(stMaquina)
      .set({
        estado: inf.estadoMaquina,
        ficha: ficha as Record<string, string>,
        ...(inf.partes.includes("dni") && d.identificacion.trim() ? { identificacion: d.identificacion.trim() } : {}),
        ...(inf.partes.includes("dni") && d.numeroSerie.trim() ? { numeroSerie: d.numeroSerie.trim() } : {}),
        ...(inf.tipo === TIPO_DIAGNOSTICO ? { tieneDiagnostico: true } : {}),
        updatedAt: new Date(),
      })
      .where(eq(stMaquina.id, inf.maquinaId));
    // Si se reabrió y se vuelve a cerrar, no duplica lo que ya estaba (ni lo que ya se cerró a mano).
    const ya = new Set((await tx.select({ texto: stPendiente.texto }).from(stPendiente).where(eq(stPendiente.informeId, id))).map((p) => p.texto));
    const nuevos = [
      ...lineas(d.recomendaciones).map((texto) => ({ tipo: "recomendacion", texto, conjunto: "", prioridad: "normal" })),
      ...d.hallazgos.filter((h) => h.texto.trim()).map((h) => ({ tipo: "hallazgo", texto: h.texto.trim(), conjunto: h.conjunto, prioridad: h.prioridad })),
    ].filter((p) => !ya.has(p.texto));
    if (nuevos.length) await tx.insert(stPendiente).values(nuevos.map((p) => ({ ...p, maquinaId: inf.maquinaId, informeId: id, creadoPorId: usuarioId })));
  });
  return inf.numero;
}

/** Sólo dirección: el informe vuelve a borrador y queda registrado quién y por qué. */
export async function reabrirInforme(id: string, usuarioId: string, motivo: string) {
  if (!motivo.trim()) throw new Error("Escribí por qué se reabre.");
  const [inf] = await db.select().from(stInforme).where(eq(stInforme.id, id));
  if (!inf || inf.estado !== "cerrado") throw new Error("El informe no está cerrado.");
  if (inf.historico) throw new Error("Los informes cargados desde el papel no se reabren.");
  await db.transaction(async (tx) => {
    await tx
      .update(stInforme)
      .set({ estado: "borrador", reaperturas: [...inf.reaperturas, { fecha: new Date().toISOString(), usuarioId, motivo: motivo.trim() }], version: sql`${stInforme.version} + 1`, updatedAt: new Date() })
      .where(eq(stInforme.id, id));
    // Los pendientes que salieron de este informe y siguen abiertos se rearman al volver a cerrarlo.
    await tx.delete(stPendiente).where(and(eq(stPendiente.informeId, id), eq(stPendiente.estado, "abierto")));
  });
}

export async function eliminarBorrador(id: string) {
  const [inf] = await db.select({ estado: stInforme.estado, maquinaId: stInforme.maquinaId, datos: stInforme.datos }).from(stInforme).where(eq(stInforme.id, id));
  if (!inf) throw new Error("El informe ya no existe.");
  if (inf.estado !== "borrador") throw new Error("Sólo se puede borrar un borrador.");
  await db.delete(stInforme).where(eq(stInforme.id, id));
  // Las fotos ya subidas no las usa nadie más: se borran del Blob. Si falla, el
  // borrador igual queda borrado (una foto huérfana no rompe nada).
  const fotos = (inf.datos as Partial<DatosInforme> | null)?.fotos ?? [];
  await Promise.allSettled(fotos.filter((f) => f.pathname.startsWith(`servicio/${id}/`)).map((f) => eliminarAdjunto(f.pathname)));
  return inf.maquinaId;
}

export async function esBorrador(id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const [inf] = await db.select({ estado: stInforme.estado }).from(stInforme).where(eq(stInforme.id, id));
  return inf?.estado === "borrador";
}

/** Para corregir un alta equivocada: sólo si la máquina todavía no tiene informes. */
export async function eliminarMaquina(id: string) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(stInforme).where(eq(stInforme.maquinaId, id));
  if (Number(n) > 0) throw new Error("La máquina ya tiene informes: no se puede eliminar.");
  await db.transaction(async (tx) => {
    await tx.delete(stPendiente).where(eq(stPendiente.maquinaId, id));
    await tx.delete(stMaquina).where(eq(stMaquina.id, id));
  });
}

// ── Pendientes y recordatorios ───────────────────────────────────────────────

export async function agregarRecordatorio(p: { maquinaId: string; texto: string; fechaAviso: string; prioridad: string; usuarioId: string }) {
  if (!p.texto.trim()) throw new Error("Escribí qué hay que hacer.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.fechaAviso)) throw new Error("Elegí la fecha del aviso.");
  await db.insert(stPendiente).values({ maquinaId: p.maquinaId, tipo: "recordatorio", texto: p.texto.trim(), fechaAviso: p.fechaAviso, prioridad: p.prioridad || "normal", creadoPorId: p.usuarioId });
}

export async function ponerFechaAviso(id: string, fecha: string | null) {
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error("Fecha inválida.");
  await db.update(stPendiente).set({ fechaAviso: fecha }).where(eq(stPendiente.id, id));
}

export async function cerrarPendiente(id: string, comentario: string, usuarioId: string) {
  if (!comentario.trim()) throw new Error("Contá en una línea cómo se resolvió.");
  await db.update(stPendiente).set({ estado: "cerrado", comentarioCierre: comentario.trim(), cerradoPorId: usuarioId, cerradoAt: new Date() }).where(and(eq(stPendiente.id, id), eq(stPendiente.estado, "abierto")));
}

// ── Tablero ──────────────────────────────────────────────────────────────────

export type PendienteTablero = StPendiente & { maquinaNombre: string; clienteNombre: string; informeNumero: string | null };

export async function getTablero() {
  const hoy = hoyISO();
  const parque = await getParque();
  const [pendientes, borradores] = await Promise.all([
    db
      .select({ p: stPendiente, numero: stInforme.numero })
      .from(stPendiente)
      .leftJoin(stInforme, eq(stInforme.id, stPendiente.informeId))
      .where(eq(stPendiente.estado, "abierto"))
      .orderBy(sql`${stPendiente.fechaAviso} asc nulls last`, desc(stPendiente.createdAt)),
    db
      .select({ id: stInforme.id, numero: stInforme.numero, tipo: stTipoServicio.nombre, fecha: stInforme.fecha, tecnico: stInforme.tecnicoNombre, maquinaId: stInforme.maquinaId, updatedAt: stInforme.updatedAt })
      .from(stInforme)
      .innerJoin(stTipoServicio, eq(stTipoServicio.codigo, stInforme.tipo))
      .where(eq(stInforme.estado, "borrador"))
      .orderBy(asc(stInforme.fecha)),
  ]);
  const porId = new Map(parque.map((m) => [m.id, m]));
  const conMaquina: PendienteTablero[] = pendientes
    .filter(({ p }) => porId.has(p.maquinaId))
    .map(({ p, numero }) => ({ ...p, maquinaNombre: porId.get(p.maquinaId)!.nombre, clienteNombre: porId.get(p.maquinaId)!.clienteNombre, informeNumero: numero }));
  const visitas = parque
    .filter((m) => m.semaforo.proximoServicio && m.semaforo.diasParaServicio !== null && m.semaforo.diasParaServicio <= 30)
    .sort((a, b) => a.semaforo.diasParaServicio! - b.semaforo.diasParaServicio!);
  return {
    hoy,
    parque,
    visitas,
    // Recordatorios con fecha (vencidos y de los próximos 15 días) y pendientes urgentes.
    recordatorios: conMaquina.filter((p) => (p.fechaAviso && p.fechaAviso <= sumar(hoy, 15)) || p.prioridad === "urgente"),
    pendientes: conMaquina,
    borradores: borradores.map((b) => ({ ...b, maquina: porId.get(b.maquinaId) ?? null })),
  };
}

function sumar(fecha: string, dias: number) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Número del menú: máquinas en Crítica o Comprometida. */
export async function contarMaquinasEnRiesgo(): Promise<number> {
  const parque = await getParque();
  return parque.filter((m) => m.semaforo.nivel === "critica" || m.semaforo.nivel === "comprometida").length;
}

export async function getMaquinasParaElegir() {
  const filas = await db.select({ m: stMaquina, clienteNombre: cliente.razonSocial }).from(stMaquina).innerJoin(cliente, eq(cliente.id, stMaquina.clienteId)).where(eq(stMaquina.activa, true));
  return filas
    .map(({ m, clienteNombre }) => ({ id: m.id, nombre: nombreMaquina(m), clienteNombre, identificada: !!m.identificacion, tieneDiagnostico: m.tieneDiagnostico, ficha: m.ficha as Ficha }))
    .sort((a, b) => a.clienteNombre.localeCompare(b.clienteNombre) || a.nombre.localeCompare(b.nombre));
}

export async function getNombresUsuarios(ids: string[]): Promise<Record<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  if (!unicos.length) return {};
  const filas = await db.select({ id: usuario.id, nombre: usuario.nombre }).from(usuario).where(inArray(usuario.id, unicos));
  return Object.fromEntries(filas.map((f) => [f.id, f.nombre]));
}
