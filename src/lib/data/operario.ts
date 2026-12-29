/**
 * v2 — Vista del operario (mejoras de usabilidad §3): su cola del día y todo lo
 * que necesita saber de cada tarea para no tener que preguntar.
 */
import { getGestion, getTareasDelOperario } from "./gestion";
import { getClavesEnReproceso } from "./desvios";
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import {
  asignacionTrabajo, semanaConfirmada, tareaAdelanto, registroOperacion, operacion, proceso, dispositivo, pieza, piezaAdjunto, piezaNota, otPieza,
} from "@/lib/db/schema";
import { getPlan, getCalendario } from "@/lib/planning/datos";
import { ajustarAHabil, lunesDe } from "@/lib/planning/calendario";
import { urlDeAdjunto } from "@/lib/blob";
import { hoyISO, fechaISO } from "@/lib/fecha";
import type { Tarea } from "@/lib/planning/motor";

/** Horas que un operario puede planificarse por día: las del calendario × eficiencia (8 h × 85 %). */
export const HORAS_OPERARIO_DIA = 6.8;

export type ColaOperario = {
  hoy: string;
  /** El jefe de planta confirmó la semana: la cola es la confirmada. Si no, es la propuesta (§1.8). */
  confirmada: boolean;
  tareas: Tarea[];
  hechas: number;
  horasHechas: number;
  horasTotales: number;
  /** Tareas que el operario adelantó hoy ("Hacer esta antes"). */
  adelantadas: Set<string>;
};

/**
 * Cola del operario para hoy. Con la semana confirmada: lo que le asignó el
 * plan confirmado (lo que no terminó ayer sigue). Sin confirmar: la cola
 * propuesta por el motor, para que la planta no se frene un lunes a la mañana.
 * Si tiene varios centros, la cola los junta en el orden del plan (§3.6).
 */
export async function getColaOperario(usuarioId: string): Promise<ColaOperario> {
  const hoy = ajustarAHabil(hoyISO(), await getCalendario());
  const lunes = lunesDe(hoy);
  // "Hecho hoy" cuenta desde las 0 h del día real (un sábado de prueba también suma).
  const desdeHoy = new Date(`${hoyISO()}T00:00:00-03:00`);
  const [plan, [semana], asignadas, adelantos, cerradosHoy, cola] = await Promise.all([
    getPlan(),
    db.select().from(semanaConfirmada).where(eq(semanaConfirmada.lunes, lunes)),
    db
      .select()
      .from(asignacionTrabajo)
      .where(and(eq(asignacionTrabajo.operarioId, usuarioId), eq(asignacionTrabajo.dePlanConfirmado, true), gte(asignacionTrabajo.fecha, lunes), lte(asignacionTrabajo.fecha, hoy))),
    db
      .select()
      .from(tareaAdelanto)
      .where(and(eq(tareaAdelanto.usuarioId, usuarioId), gte(tareaAdelanto.createdAt, desdeHoy)))
      .orderBy(desc(tareaAdelanto.createdAt)),
    db
      .select({ otPiezaId: registroOperacion.otPiezaId, operacionId: registroOperacion.operacionId })
      .from(registroOperacion)
      .where(and(eq(registroOperacion.usuarioId, usuarioId), eq(registroOperacion.tipo, "ejecucion"), isNotNull(registroOperacion.fin), gte(registroOperacion.fin, desdeHoy))),
    getTareasDelOperario(usuarioId),
  ]);
  const porClave = new Map(plan.resultado.tareas.map((t) => [t.clave, t]));
  // Fallas 26/11: la tablet muestra la cola de Gestión de sus centros (lo suyo y lo que no tiene operario), en el
  // mismo orden. Las que esperan el paso anterior aparecen recién cuando se habilitan.
  const conCola = true;
  const confirmada = cola.length > 0 || !!semana || asignadas.length > 0;
  let tareas: Tarea[] = cola
    .map((f) => porClave.get(f.clave))
    .filter((t): t is Tarea => !!t && ["lista", "en_curso", "pausada"].includes(t.estado));
  tareas = tareas.filter((t) => t.estado !== "terminada");
  const ordenAdelanto = new Map<string, number>();
  adelantos.forEach((a, i) => {
    const c = `${a.otPiezaId}::${a.operacionId}`;
    if (!ordenAdelanto.has(c)) ordenAdelanto.set(c, i);
  });
  // Primero lo que el operario adelantó (el último adelanto arriba), después lo que se puede hacer ya, en el orden del plan.
  const lugar = new Map(tareas.map((t, i) => [t.clave, i]));
  tareas.sort(
    (a, b) =>
      (ordenAdelanto.get(a.clave) ?? 1e9) - (ordenAdelanto.get(b.clave) ?? 1e9) ||
      (conCola ? lugar.get(a.clave)! - lugar.get(b.clave)! : 0) ||
      Number(b.estado === "lista" || b.estado === "en_curso" || b.estado === "pausada") - Number(a.estado === "lista" || a.estado === "en_curso" || a.estado === "pausada") ||
      (a.fechaPlan ?? "").localeCompare(b.fechaPlan ?? "") ||
      a.holgura - b.holgura,
  );
  const hechasClaves = [...new Set(cerradosHoy.map((r) => `${r.otPiezaId}::${r.operacionId}`))];
  const horasDe = (t: Tarea) => t.horasPorDia[hoy] ?? t.horas;
  const horasHechas = hechasClaves.reduce((s, c) => s + (porClave.get(c)?.horas ?? 0), 0);
  return {
    hoy,
    confirmada,
    tareas,
    hechas: hechasClaves.length,
    horasHechas,
    horasTotales: horasHechas + tareas.reduce((s, t) => s + horasDe(t), 0),
    adelantadas: new Set(ordenAdelanto.keys()),
  };
}

export type EstadoProxima = "en_curso" | "lista" | "atrasada" | "material" | "espera" | "por_enviar" | "trabada";
export type TareaProxima = {
  tarea: Tarea;
  estado: EstadoProxima;
  /** Cuándo arranca aprox., con la misma cuenta que la carga de Gestión (null = más de cuatro semanas). */
  arranca: string | null;
  /** Desde cuándo se podía empezar (para "Inicio atrasado"). */
  listaDesde: string | null;
  motivo: string | null;
};

/**
 * Mis próximas tareas (tanda 2, 05/11): toda la cola que le armó el jefe de planta, también lo que todavía no
 * puede empezar, con el estado y cuándo arrancaría. "Inicio atrasado" es una tarea que ya se podía empezar desde
 * un día anterior y todavía no se empezó.
 */
export async function getProximasDe(usuarioId: string): Promise<TareaProxima[]> {
  const [gestion, plan, cola] = await Promise.all([getGestion(), getPlan(), getTareasDelOperario(usuarioId)]);
  const porClave = new Map(plan.resultado.tareas.map((t) => [t.clave, t]));
  const arranque = new Map<string, string>();
  for (const t of gestion.cargaDia.tramos) if (!arranque.has(t.clave)) arranque.set(t.clave, t.dia);
  const tareas = cola.map((f) => porClave.get(f.clave)).filter((t): t is Tarea => !!t && t.estado !== "terminada");
  if (!tareas.length) return [];
  const otPiezaIds = [...new Set(tareas.map((t) => t.otPiezaId))];
  const [cerrados, enviadas] = await Promise.all([
    db.select({ otPiezaId: registroOperacion.otPiezaId, operacionId: registroOperacion.operacionId, fin: registroOperacion.fin }).from(registroOperacion).where(and(inArray(registroOperacion.otPiezaId, otPiezaIds), isNotNull(registroOperacion.fin))),
    db.select({ id: otPieza.id, enviada: otPieza.enviadaProduccionAt }).from(otPieza).where(inArray(otPieza.id, otPiezaIds)),
  ]);
  const hoy = hoyISO();
  return tareas.map((t) => {
    const pasos = plan.resultado.tareas.filter((x) => x.otPiezaId === t.otPiezaId);
    const anterior = pasos.find((x) => x.posicion === t.posicion - 1);
    let estado: EstadoProxima;
    let listaDesde: string | null = null;
    if (t.estado === "en_curso" || t.estado === "pausada") estado = "en_curso";
    else if (t.estado === "trabada") estado = "trabada";
    else if (t.estado === "futura") estado = "por_enviar";
    else if (pasos.some((x) => x.tipo === "compras" && x.estado !== "terminada")) estado = "material";
    else if (t.estado !== "lista") estado = "espera";
    else {
      // Lista desde que terminó el paso anterior o desde que se mandó a producción, lo último.
      const fines = cerrados.filter((r) => r.otPiezaId === t.otPiezaId && anterior && r.operacionId === anterior.operacionId).map((r) => fechaISO(r.fin!));
      const envio = enviadas.find((e) => e.id === t.otPiezaId)?.enviada;
      listaDesde = [...fines, envio ? fechaISO(envio) : null].filter((f): f is string => !!f).sort().at(-1) ?? null;
      estado = listaDesde && listaDesde < hoy ? "atrasada" : "lista";
    }
    return { tarea: t, estado, arranca: arranque.get(t.clave) ?? null, listaDesde, motivo: t.motivoTraba };
  });
}

export type DetalleTarea = {
  detalle: string | null;
  dispositivo: string | null;
  material: string | null;
  /** La barra de la que sale, si ingeniería la eligió en la ficha. */
  barraTipoId: string | null;
  setupMin: number;
  minPorUnidad: number;
  estimadoHoras: number;
  vieneDe: { paso: string; fin: string | null } | null;
  despues: string | null;
  planos: { nombre: string; url: string }[];
  notas: string[];
  /** Prueba 1 (05/11): el setup ya se terminó y la fabricación todavía no empezó (cuándo terminó el setup). */
  setupTerminado: Date | null;
  /** Prueba 19/11: el paso salió mal y el jefe decidió reprocesar esta misma pieza. */
  reproceso: boolean;
};

/**
 * Prueba 1 (05/11): "Terminé el setup" ya no arranca la fabricación. Si el último registro de este paso es un
 * setup cerrado y todavía no hay fabricación, la tarea queda esperando "Iniciar fabricación".
 */
export async function setupSinFabricar(otPiezaId: string, operacionId: string): Promise<Date | null> {
  const regs = await db
    .select({ tipo: registroOperacion.tipo, fin: registroOperacion.fin })
    .from(registroOperacion)
    .where(and(eq(registroOperacion.otPiezaId, otPiezaId), eq(registroOperacion.operacionId, operacionId)))
    .orderBy(desc(registroOperacion.inicio));
  if (regs.some((r) => r.tipo === "ejecucion")) return null;
  return regs[0]?.tipo === "setup" && regs[0].fin ? regs[0].fin : null;
}

/** La tarea de este operario con el setup hecho y sin empezar a fabricar, si la hay: es la que le toca seguir. */
export async function getSetupPendienteDe(usuarioId: string): Promise<{ otPiezaId: string; operacionId: string } | null> {
  const [ultimo] = await db
    .select({ otPiezaId: registroOperacion.otPiezaId, operacionId: registroOperacion.operacionId })
    .from(registroOperacion)
    .where(and(eq(registroOperacion.usuarioId, usuarioId), eq(registroOperacion.tipo, "setup"), isNotNull(registroOperacion.fin), sql`${registroOperacion.fin} > now() - interval '30 days'`))
    .orderBy(desc(registroOperacion.fin))
    .limit(1);
  if (!ultimo) return null;
  return (await setupSinFabricar(ultimo.otPiezaId, ultimo.operacionId)) ? ultimo : null;
}

/** Lo que muestra la tarjeta del operario (§3.2), en orden de importancia. */
export async function getDetalleTarea(t: Pick<Tarea, "otPiezaId" | "operacionId" | "piezaCodigo" | "cantidad" | "posicion">): Promise<DetalleTarea> {
  // La pieza es la de la orden, no la del código: las variantes (V1, V2…) y las versiones guardadas comparten código,
  // y con el código la tablet mostraba el material y la hoja de ruta de otra.
  const [deLaOrden] = await db.select({ piezaId: otPieza.piezaId }).from(otPieza).where(eq(otPieza.id, t.otPiezaId));
  const piezaId = deLaOrden?.piezaId ?? t.piezaCodigo;
  const [ruta, [pz], adj, notas] = await Promise.all([
    db
      .select({ o: operacion, nombre: proceso.nombre, ds: proceso.setupMin, dm: proceso.minPorUnidad, disp: dispositivo.nombre })
      .from(operacion)
      .innerJoin(proceso, eq(proceso.id, operacion.procesoId))
      .leftJoin(dispositivo, eq(dispositivo.id, operacion.dispositivoId))
      .where(eq(operacion.piezaId, piezaId))
      .orderBy(asc(operacion.secuencia)),
    db.select({ material: pieza.material, barraTipoId: pieza.barraTipoId }).from(pieza).where(eq(pieza.id, piezaId)),
    db.select().from(piezaAdjunto).where(and(eq(piezaAdjunto.piezaId, piezaId), inArray(piezaAdjunto.tipo, ["plano"]))),
    db
      .select()
      .from(piezaNota)
      .where(and(eq(piezaNota.piezaId, piezaId), sql`${piezaNota.createdAt} > now() - interval '60 days'`))
      .orderBy(desc(piezaNota.createdAt))
      .limit(2),
  ]);
  const i = ruta.findIndex((x) => x.o.id === t.operacionId);
  const actual = ruta[i];
  const anterior = i > 0 ? ruta[i - 1] : null;
  let finAnterior: string | null = null;
  if (anterior) {
    const [r] = await db
      .select({ fin: registroOperacion.fin })
      .from(registroOperacion)
      .where(and(eq(registroOperacion.otPiezaId, t.otPiezaId), eq(registroOperacion.operacionId, anterior.o.id), isNotNull(registroOperacion.fin)))
      .orderBy(desc(registroOperacion.fin))
      .limit(1);
    finAnterior = r?.fin ? fechaISO(r.fin) : null;
  }
  const [setupTerminado, reprocesos] = await Promise.all([setupSinFabricar(t.otPiezaId, t.operacionId), getClavesEnReproceso()]);
  const setup = actual?.o.setupMin ?? actual?.ds ?? 30;
  const porUnidad = actual?.o.minPorUnidad ?? actual?.dm ?? 15;
  const nombre = (x: (typeof ruta)[number] | null | undefined) => (x ? (x.o.descripcion ? `${x.nombre} · ${x.o.descripcion}` : x.nombre) : null);
  return {
    detalle: actual?.o.descripcion ?? null,
    dispositivo: actual?.disp ?? null,
    material: pz?.material ?? null,
    barraTipoId: pz?.barraTipoId ?? null,
    setupMin: setup,
    minPorUnidad: porUnidad,
    estimadoHoras: (setup + porUnidad * t.cantidad) / 60,
    vieneDe: anterior ? { paso: nombre(anterior)!, fin: finAnterior } : null,
    despues: nombre(ruta[i + 1]),
    planos: adj.map((a) => ({ nombre: a.nombreArchivo, url: urlDeAdjunto(a.pathname) })),
    notas: notas.map((n) => n.texto),
    setupTerminado,
    reproceso: reprocesos.has(`${t.otPiezaId}::${t.operacionId}`),
  };
}

/** Pieza y orden de un registro (para el "Listo. Ahora te toca…"). */
export async function getNombreDeRegistro(registroId: string): Promise<string | null> {
  const [r] = await db
    .select({ nombre: sql<string>`${pieza.nombre} || case when ${pieza.variante} is not null then coalesce(' · ' || ${pieza.material}, '') else '' end` })
    .from(registroOperacion)
    .innerJoin(otPieza, eq(otPieza.id, registroOperacion.otPiezaId))
    .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
    .where(eq(registroOperacion.id, registroId));
  return r?.nombre ?? null;
}

/**
 * La tarea de una pieza para la vista de planta: la del plan si la pieza está
 * en un proyecto activo; si no (una orden vieja, sin fecha), se arma con lo
 * que hay en la base para que el operario igual pueda trabajarla.
 */
export async function getTareaDePieza(otPiezaId: string, operacionId?: string): Promise<Tarea | null> {
  const plan = await getPlan();
  const delPlan = plan.resultado.tareas.filter((t) => t.otPiezaId === otPiezaId);
  const t = operacionId ? delPlan.find((x) => x.operacionId === operacionId) : delPlan.find((x) => x.estado !== "terminada");
  if (t) return t;
  const [op] = await db
    .select({ op: otPieza, nombre: sql<string>`${pieza.nombre} || case when ${pieza.variante} is not null then coalesce(' · ' || ${pieza.material}, '') else '' end`, codigo: pieza.codigo })
    .from(otPieza)
    .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
    .where(eq(otPieza.id, otPiezaId));
  if (!op || op.op.cantidadAFabricar <= 0) return null;
  const ruta = await db
    .select({ o: operacion, nombre: proceso.nombre, tipo: proceso.tipo, centro: proceso.centroTrabajoId })
    .from(operacion)
    .innerJoin(proceso, eq(proceso.id, operacion.procesoId))
    .where(eq(operacion.piezaId, op.op.piezaId))
    .orderBy(asc(operacion.secuencia));
  const cerrados = await db
    .select({ operacionId: registroOperacion.operacionId })
    .from(registroOperacion)
    .where(and(eq(registroOperacion.otPiezaId, otPiezaId), eq(registroOperacion.tipo, "ejecucion"), isNotNull(registroOperacion.fin)));
  const hechos = new Set(cerrados.map((c) => c.operacionId));
  const i = operacionId ? ruta.findIndex((x) => x.o.id === operacionId) : ruta.findIndex((x) => !hechos.has(x.o.id));
  const paso = ruta[i];
  if (!paso) return null;
  const hoy = hoyISO();
  return {
    clave: `${otPiezaId}::${paso.o.id}`, proyectoId: "", proyectoCodigo: "", proyectoTipo: "repuesto", conjuntoId: "", otPiezaId, operacionId: paso.o.id,
    piezaCodigo: op.codigo, piezaNombre: op.nombre, cantidad: op.op.cantidadAFabricar, paso: paso.o.descripcion || paso.nombre, posicion: i + 1, totalPasos: ruta.length,
    tipo: paso.tipo, centroId: paso.o.centroTrabajoId ?? paso.centro, horas: 0, dias: 1, fechaLimite: hoy, inicioMasTardio: hoy, holgura: 10, nivel: "en_plazo",
    estado: "lista", motivoTraba: null, estimado: true, plazoSupuesto: false, fechaPlan: null, finPlan: null, operarioId: null, fijada: false, movida: false, tarde: false, horasPorDia: {},
  };
}
