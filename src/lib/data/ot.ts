/**
 * Generación y consulta de Órdenes de Trabajo (RF-01 a RF-04, RF-09).
 *
 * La explosión máquina → conjunto → pieza reproduce el circuito del
 * PI-04 (ver docs/01-analisis.md §4): la cantidad a fabricar se PROPONE
 * como `cantidad_necesaria − stock_disponible` y sólo se genera una OT de
 * pieza cuando esa propuesta es mayor a cero — igual que la macro real,
 * que exige `Cant a Fab > 0`. La cantidad queda siempre editable.
 */
import { gruposDeEleccion, piezasFijas } from "@/lib/eleccion";
import { siguienteCodigoSuelta } from "./codigos";
import { resolverPedido, usaAsistente } from "./asistente";
import { ordenNoArchivada } from "./archivo";
import { controlaMateriaPrima, pasosQueBloquean } from "./materia-prima";
import { eq, inArray, and, desc, asc, isNull, isNotNull, ne, or } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { avancePasos, getPasosConLote } from "./produccion";
import { otMaquina, otConjunto, otPieza, registroOperacion, cliente, operacion, proceso, configuracion, pieza, necesidadCompraOrden, pedidoCompra, ordenBorrador } from "@/lib/db/schema";
import type { OtMaquina, OtPieza } from "@/lib/db/schema";
import {
  getConjuntos,
  getPiezasPorConfiguracion,
  getConfiguracion,
  getRoutingPieza,
  type OperacionConDetalle,
} from "./maestros";
import { getStockDisponible, reservarStockLibre } from "./stock";

export type NuevaOtMaquinaInput = {
  configuracionId: string;
  numeroSerie: string;
  clienteId: string;
  ordenCompra?: string;
  plazoEntrega?: string;
  emitidoPor: string;
  pais?: string;
};

export type EstadoCalculado = "pendiente" | "en_curso" | "terminada";

export type EstadoYOperacion = {
  estado: EstadoCalculado;
  sinRouting: boolean;
  /** Primer paso de la hoja de ruta sin un registro de ejecución cerrado — null si terminada o sin routing. */
  operacionActual: OperacionConDetalle | null;
  /** Hoja de ruta completa, ya cargada — evita que el caller la vuelva a pedir. */
  routing: OperacionConDetalle[];
  /** v2 — pasos que se pueden empezar ya (con lotes, puede haber más de uno). */
  operacionesDisponibles?: OperacionConDetalle[];
};

/** Estado + operación actual de una OT de pieza, derivados siempre del
 * histórico de `registro_operacion` (nunca de `ot_pieza.estado`, que sólo se
 * escribe al crear la fila y después queda desactualizado — ver
 * docs/05-backlog-release-2.md §9). Único lugar que hace este cálculo: antes
 * vivía duplicado acá y en /taller/[otPiezaId]. */
export async function getEstadoYOperacionActual(pieza: OtPieza): Promise<EstadoYOperacion> {
  const [routing, registros, lotes, mp] = await Promise.all([
    getRoutingPieza(pieza.piezaId),
    db
      .select()
      .from(registroOperacion)
      .where(and(eq(registroOperacion.otPiezaId, pieza.id), eq(registroOperacion.tipo, "ejecucion"))),
    getPasosConLote([pieza]),
    controlaMateriaPrima(),
  ]);
  // Sin control de materia prima (§2.2), el paso de Compras es informativo: no frena el siguiente.
  const flujo = pasosQueBloquean(routing, (r) => r.proceso.tipo, mp);
  if (routing.length === 0) {
    return { estado: "pendiente", sinRouting: true, operacionActual: null, routing };
  }

  // v2 — con lotes, un paso se completa por cantidad y el siguiente puede arrancar con el lote terminado.
  const conLote = lotes.get(pieza.id) ?? new Set<string>();
  const { completados: operacionesCompletadas, disponibles } = avancePasos(
    flujo.map((r) => r.id),
    pieza.cantidadAFabricar,
    registros.filter((r) => r.fin),
    conLote,
  );
  const hayAbierto = registros.some((r) => !r.fin);
  const operacionActual = flujo.find((op) => !operacionesCompletadas.has(op.id)) ?? null;

  const estado: EstadoCalculado =
    operacionesCompletadas.size >= flujo.length ? "terminada" : operacionesCompletadas.size > 0 || hayAbierto ? "en_curso" : "pendiente";

  return { estado, sinRouting: false, operacionActual, routing, operacionesDisponibles: flujo.filter((r) => disponibles.includes(r.id)) };
}

async function estadoDePieza(pieza: OtPieza): Promise<{ estado: EstadoCalculado; sinRouting: boolean }> {
  const { estado, sinRouting } = await getEstadoYOperacionActual(pieza);
  return { estado, sinRouting };
}

/**
 * Igual que `getEstadoYOperacionActual`, pero para muchas OT de pieza a la
 * vez, en 2 queries en vez de 2 por pieza. `listarOtMaquinas` y
 * `getOtMaquinaDetalle` llamaban a `estadoDePieza` una por una dentro de un
 * `Promise.all` — con ~450 piezas × varias OT de máquina sembradas, eso
 * tardaba 15-35s por carga de `/avance` (encontrado probando en el
 * navegador, mismo tipo de bug que ya había tumbado el build de
 * /centros-trabajo — ver docs/05-backlog-release-2.md §9).
 */
/** Un paso de la hoja de ruta con su nombre, para mostrar qué es cada
 * segmento de ProgresoOperaciones sin tener que clickear (pedido de
 * Matías, docs/06-backlog-release-3.md). */
export type PasoOperacion = { id: string; nombre: string; completado: boolean; tipo?: string };
export type EstadoBatchItem = { estado: EstadoCalculado; sinRouting: boolean; pasos: PasoOperacion[] };

async function getEstadosBatch(piezas: OtPieza[]): Promise<Map<string, EstadoBatchItem>> {
  const resultado = new Map<string, EstadoBatchItem>();
  if (piezas.length === 0) return resultado;

  const piezaIds = [...new Set(piezas.map((p) => p.piezaId))];
  const otPiezaIds = piezas.map((p) => p.id);

  const [operaciones, registros, lotes, mp, sinCompra, compradas, recibidas] = await Promise.all([
    db
      .select({
        piezaId: operacion.piezaId,
        id: operacion.id,
        secuencia: operacion.secuencia,
        procesoNombre: proceso.nombre,
        descripcion: operacion.descripcion,
        tipo: proceso.tipo,
      })
      .from(operacion)
      .innerJoin(proceso, eq(proceso.id, operacion.procesoId))
      .where(inArray(operacion.piezaId, piezaIds))
      .orderBy(asc(operacion.piezaId), asc(operacion.secuencia)),
    db
      .select({ otPiezaId: registroOperacion.otPiezaId, operacionId: registroOperacion.operacionId, fin: registroOperacion.fin, piezasOk: registroOperacion.piezasOk, piezasRechazadas: registroOperacion.piezasRechazadas })
      .from(registroOperacion)
      .where(and(inArray(registroOperacion.otPiezaId, otPiezaIds), eq(registroOperacion.tipo, "ejecucion"))),
    getPasosConLote(piezas),
    controlaMateriaPrima(),
    // "No comprar" al generar la orden: igual que en el plan, su paso de Compras queda dado por hecho.
    db
      .select({ otPiezaId: necesidadCompraOrden.otPiezaId })
      .from(necesidadCompraOrden)
      .where(and(inArray(necesidadCompraOrden.otPiezaId, otPiezaIds), eq(necesidadCompraOrden.omitida, true)))
      .then((r) => new Set(r.map((x) => x.otPiezaId))),
    // Reunión 20/11 — igual que el plan: una pieza que se compra hecha está lista cuando Compras la recibe.
    db
      .select({ id: pieza.id })
      .from(pieza)
      .where(and(inArray(pieza.id, piezaIds), or(ne(pieza.clase, "fabricada"), eq(pieza.tipo, "comprada"))))
      .then((r) => new Set(r.map((x) => x.id))),
    db
      .select({ otPiezaId: pedidoCompra.otPiezaId })
      .from(pedidoCompra)
      .where(and(inArray(pedidoCompra.otPiezaId, otPiezaIds), isNotNull(pedidoCompra.recibidoAt)))
      .then((r) => new Set(r.map((x) => x.otPiezaId))),
  ]);

  const rutaPorPieza = new Map<string, { id: string; nombre: string; tipo: string }[]>();
  for (const o of operaciones) {
    const arr = rutaPorPieza.get(o.piezaId) ?? [];
    arr.push({ id: o.id, nombre: o.descripcion?.trim() || o.procesoNombre, tipo: o.tipo });
    rutaPorPieza.set(o.piezaId, arr);
  }

  const completadasPorOtPieza = new Map<string, Set<string>>();
  const abiertaPorOtPieza = new Set<string>();
  for (const r of registros) {
    if (r.fin) {
      const set = completadasPorOtPieza.get(r.otPiezaId) ?? new Set<string>();
      set.add(r.operacionId);
      completadasPorOtPieza.set(r.otPiezaId, set);
    } else {
      abiertaPorOtPieza.add(r.otPiezaId);
    }
  }

  for (const p of piezas) {
    const ruta = rutaPorPieza.get(p.piezaId) ?? [];
    if (compradas.has(p.piezaId) && (recibidas.has(p.id) || sinCompra.has(p.id))) {
      resultado.set(p.id, { estado: "terminada", sinRouting: ruta.length === 0, pasos: ruta.map((r) => ({ id: r.id, nombre: r.nombre, completado: true, tipo: r.tipo })) });
      continue;
    }
    if (ruta.length === 0) {
      resultado.set(p.id, { estado: "pendiente", sinRouting: true, pasos: [] });
      continue;
    }
    // Misma regla que el plan (`avancePasos`): un paso que salió mal (0 OK con rechazos) no cuenta como hecho.
    const completadasSet = avancePasos(ruta.map((r) => r.id), p.cantidadAFabricar, registros.filter((r) => r.otPiezaId === p.id && r.fin), lotes.get(p.id) ?? new Set<string>()).completados;
    if (sinCompra.has(p.id)) for (const r of ruta) if (r.tipo === "compras") completadasSet.add(r.id);
    const pasos = ruta.map((r) => ({ id: r.id, nombre: r.nombre, completado: completadasSet.has(r.id), tipo: r.tipo }));
    // Sin control de materia prima (§2.2) el paso de Compras no cuenta para terminar ni para empezar.
    const flujo = pasosQueBloquean(ruta, (r) => r.tipo, mp);
    const completadas = flujo.filter((x) => completadasSet.has(x.id)).length;
    const abierta = abiertaPorOtPieza.has(p.id);
    // Reunión 20/11: una pieza sin nada para fabricar (la vieja de un "Scrap y rehacer", o destildada) no frena el
    // cierre del conjunto.
    const estado: EstadoCalculado = completadas >= flujo.length || p.cantidadAFabricar === 0 ? "terminada" : completadas > 0 || abierta ? "en_curso" : "pendiente";
    resultado.set(p.id, { estado, sinRouting: false, pasos });
  }
  return resultado;
}

function agregarEstados(estados: EstadoCalculado[]): EstadoCalculado {
  if (estados.length === 0) return "pendiente";
  if (estados.every((e) => e === "terminada")) return "terminada";
  if (estados.some((e) => e === "en_curso" || e === "terminada")) return "en_curso";
  return "pendiente";
}

export async function generarOtMaquina(input: NuevaOtMaquinaInput): Promise<string> {
  const configuracion = await getConfiguracion(input.configuracionId);
  if (!configuracion) throw new Error("Configuración inválida");

  const codigoMaquina = `OTM${input.numeroSerie}`;
  const [existente] = await db.select({ id: otMaquina.id }).from(otMaquina).where(eq(otMaquina.codigo, codigoMaquina));
  if (existente) {
    throw new Error(`Ya existe una OT de máquina con el número de serie ${input.numeroSerie} (${codigoMaquina})`);
  }

  const [nuevaOt] = await db
    .insert(otMaquina)
    .values({
      codigo: codigoMaquina,
      numeroSerie: input.numeroSerie,
      configuracionId: configuracion.id,
      clienteId: input.clienteId,
      ordenCompra: input.ordenCompra,
      emitidoPor: input.emitidoPor,
      fechaEmision: new Date(),
      plazoEntrega: input.plazoEntrega,
      pais: input.pais ?? "Argentina",
      estado: "pendiente",
    })
    .returning();

  const [conjuntosDelModelo, todosLosConjuntos, piezasConfig] = await Promise.all([
    getConjuntos(configuracion.modeloId),
    getConjuntos(),
    // Comentarios 11/12: las opcionales no entran salvo que se elijan (eso se hace en el asistente de Nueva orden).
    // Reunión 23/12: ni los conjuntos opcionales ni las opciones de un grupo de selección.
    getPiezasPorConfiguracion(configuracion.id).then((ps) => piezasFijas(ps)),
  ]);
  // Además de los conjuntos vinculados al modelo, todo conjunto que tenga
  // piezas en la lista de esta configuración: la migración del Excel dejó
  // conjuntos sin vincular a ningún modelo (Dosificacion, Tolva Carga
  // Forzada, Descartador...) y sus piezas quedaban fuera de toda OT.
  const idsConjunto = new Set([...conjuntosDelModelo.map((c) => c.id), ...piezasConfig.map((p) => p.conjuntoId)]);
  const conjuntos = todosLosConjuntos.filter((c) => idsConjunto.has(c.id));

  const conjuntosAInsertar = conjuntos.map((c) => ({
    codigo: `${codigoMaquina}${c.codigo}`,
    otMaquinaId: nuevaOt.id,
    conjuntoId: c.id,
    estado: "pendiente" as const,
  }));
  const conjuntosCreados = conjuntosAInsertar.length
    ? await db.insert(otConjunto).values(conjuntosAInsertar).returning()
    : [];

  const piezasAInsertar: (typeof otPieza.$inferInsert)[] = [];
  const conjuntoIdsCreados = new Set(conjuntosCreados.map((c) => c.conjuntoId));
  const cobertura = await reservarStockLibre({
    otMaquinaId: nuevaOt.id,
    piezas: piezasConfig.filter((p) => conjuntoIdsCreados.has(p.conjuntoId)).map((p) => ({ piezaId: p.id, necesaria: p.cantidadNecesaria })),
  });
  for (const otc of conjuntosCreados) {
    const piezasDelConjunto = piezasConfig.filter((p) => p.conjuntoId === otc.conjuntoId);
    let seq = 0;
    for (const pieza of piezasDelConjunto) {
      const stockDisponible = cobertura.get(pieza.id)?.cubre ?? 0;
      const propuesta = Math.max(pieza.cantidadNecesaria - stockDisponible, 0);
      if (propuesta <= 0) continue; // igual que el PI-04: sólo se genera OT de pieza si Cant a Fab > 0
      seq += 1;
      piezasAInsertar.push({
        codigo: `${otc.codigo}P${seq}`,
        otConjuntoId: otc.id,
        piezaId: pieza.id,
        material: pieza.material,
        cantidadNecesaria: pieza.cantidadNecesaria,
        stockAlGenerar: stockDisponible,
        cantidadAFabricar: propuesta,
        estado: "pendiente",
      });
    }
  }
  if (piezasAInsertar.length) {
    await db.insert(otPieza).values(piezasAInsertar);
  }

  return nuevaOt.id;
}

/**
 * OT de conjunto o de pieza sueltas, COLGADA DE UNA MÁQUINA YA EXISTENTE
 * (Release 2, paquete 6 — pedido de Horacio: "que se puedan generar OT tanto
 * de conjuntos y de piezas, no solo OT de máquina"). Decisión de diseño, no
 * confirmada con Julián (ver docs/05-backlog-release-2.md §9): preserva la
 * trazabilidad por máquina que el propio proyecto se propone (docs/01-
 * análisis.md §5.1) sin tocar el esquema de códigos ni requerir una tabla
 * nueva. Límite que quedó anotado acá mismo y que la devolución de Release 3
 * confirmó como caso real ("a veces les compran o necesitan para un
 * mantenimiento producir sólo un conjunto o una pieza para un cliente", sin
 * que eso sea parte de ninguna máquina ya registrada): ver
 * `generarOrdenSuelta` más abajo, que cubre justamente esa otra situación
 * creando su propia fila en `ot_maquina` (con `tipo = "suelta"`) en vez de
 * reutilizar una existente.
 *
 * A nivel de conjunto no hace falta "crear" nada: `generarOtMaquina` ya
 * inserta una fila en `ot_conjunto` para TODOS los conjuntos del modelo, no
 * sólo los que terminan con piezas a fabricar — los que el stock cubría
 * quedan con la fila pero sin piezas (`conjuntosSinFabricar` en
 * `/ot/[id]`). Por eso "generar OT de conjunto suelta" es, en los hechos,
 * volver a correr la explosión de piezas sobre ese `ot_conjunto` ya
 * existente, no crear uno nuevo.
 */

export type NuevaOrdenSueltaInput = {
  configuracionId: string;
  referencia: string; // reemplaza al número de serie — texto libre (ej. "Repuesto — Cliente X")
  clienteId: string | null; // v2: null en una orden para stock
  /** v2 — orden para stock: no reserva stock libre para sí misma. */
  paraStock?: boolean;
  ordenCompra?: string;
  plazoEntrega?: string;
  emitidoPor: string;
} & ({ tipo: "conjunto"; conjuntoId: string } | { tipo: "pieza"; piezaId: string; cantidad: number });

/**
 * Orden suelta INDEPENDIENTE: un conjunto completo o una pieza puntual para
 * un cliente, sin fabricar ninguna máquina (Release 3, devolución del
 * cliente — ver el comentario de arriba). Sigue creando una fila en
 * `ot_maquina` para no duplicar el esquema de códigos ni el cálculo de
 * estado (`getEstadoYOperacionActual` ya sabe leer cualquier `ot_pieza` sin
 * importar de qué cuelga), pero con `tipo = "suelta"` y prefijo de código
 * "OTS" en vez de "OTM" — para que no se confunda con una máquina real en
 * ningún listado ni remito. `numeroSerie` pasa a ser la referencia libre que
 * cargó quien la pidió.
 */
export async function generarOrdenSuelta(input: NuevaOrdenSueltaInput): Promise<string> {
  const configuracionData = await getConfiguracion(input.configuracionId);
  if (!configuracionData) throw new Error("Configuración inválida");

  // Comentarios 11/12: numeración automática (OTS0001…); la referencia queda como descripción.
  const codigoOrden = await siguienteCodigoSuelta();

  const conjuntoId = input.tipo === "conjunto" ? input.conjuntoId : undefined;
  // Comentarios 03/12: una pieza suelta puede ser una versión anterior (repuesto); un conjunto, sólo lo vigente.
  const piezasConfig = (await getPiezasPorConfiguracion(input.configuracionId, { incluirArchivadas: input.tipo === "pieza" })).filter((p) => input.tipo === "pieza" || !p.archivadaAt);
  const piezaSuelta = input.tipo === "pieza" ? piezasConfig.find((p) => p.id === input.piezaId) : undefined;
  if (input.tipo === "pieza" && !piezaSuelta) throw new Error("Esa pieza no aplica a la máquina elegida.");
  const conjuntoIdFinal = conjuntoId ?? piezaSuelta!.conjuntoId;

  const [nuevaOt] = await db
    .insert(otMaquina)
    .values({
      codigo: codigoOrden,
      tipo: "suelta",
      alcance: input.tipo,
      numeroSerie: input.referencia || codigoOrden,
      configuracionId: configuracionData.id,
      clienteId: input.clienteId,
      ordenCompra: input.ordenCompra,
      emitidoPor: input.emitidoPor,
      fechaEmision: new Date(),
      plazoEntrega: input.plazoEntrega,
      estado: "pendiente",
    })
    .returning();

  const [nuevoConjunto] = await db
    .insert(otConjunto)
    .values({
      codigo: `${codigoOrden}C01`,
      otMaquinaId: nuevaOt.id,
      conjuntoId: conjuntoIdFinal,
      estado: "pendiente",
    })
    .returning();

  if (input.tipo === "pieza") {
    const stockDisponible = await getStockDisponible(piezaSuelta!.id);
    await db.insert(otPieza).values({
      codigo: `${nuevoConjunto.codigo}P1`,
      otConjuntoId: nuevoConjunto.id,
      piezaId: piezaSuelta!.id,
      material: piezaSuelta!.material,
      cantidadNecesaria: input.cantidad,
      stockAlGenerar: stockDisponible,
      cantidadAFabricar: input.cantidad,
      estado: "pendiente",
    });
  } else {
    const delConjunto = piezasConfig.filter((p) => p.conjuntoId === conjuntoIdFinal);
    if (gruposDeEleccion(delConjunto).length) throw new Error("Este conjunto tiene piezas para elegir: armá la orden desde «Generar orden».");
    const piezasDelConjunto = piezasFijas(delConjunto, { conConjuntosOpcionales: true });
    const piezasAInsertar: (typeof otPieza.$inferInsert)[] = [];
    let seq = 0;
    const cobertura = input.paraStock
      ? new Map<string, { cubre: number }>()
      : await reservarStockLibre({
          otMaquinaId: nuevaOt.id,
          piezas: piezasDelConjunto.map((p) => ({ piezaId: p.id, necesaria: p.cantidadNecesaria })),
        });
    for (const pieza of piezasDelConjunto) {
      const stockDisponible = cobertura.get(pieza.id)?.cubre ?? 0;
      const propuesta = Math.max(pieza.cantidadNecesaria - stockDisponible, 0);
      if (propuesta <= 0) continue;
      seq += 1;
      piezasAInsertar.push({
        codigo: `${nuevoConjunto.codigo}P${seq}`,
        otConjuntoId: nuevoConjunto.id,
        piezaId: pieza.id,
        material: pieza.material,
        cantidadNecesaria: pieza.cantidadNecesaria,
        stockAlGenerar: stockDisponible,
        cantidadAFabricar: propuesta,
        estado: "pendiente",
      });
    }
    if (piezasAInsertar.length) await db.insert(otPieza).values(piezasAInsertar);
  }

  return nuevaOt.id;
}

/** Reunión 23/12: a una orden terminada o entregada no se le agregan piezas. */
async function exigirOrdenAbierta(otMaquinaId: string): Promise<void> {
  const [m] = await db.select({ estado: otMaquina.estadoProyecto }).from(otMaquina).where(eq(otMaquina.id, otMaquinaId));
  if (m?.estado === "terminado" || m?.estado === "entregado") throw new Error("La orden ya está cerrada: no se le agregan piezas.");
}

/**
 * Vuelve a correr la explosión de piezas de un conjunto que quedó sin
 * fabricar (el `ot_conjunto` ya existe desde que se generó la OT de máquina
 * — TODOS los conjuntos del modelo la tienen, sólo que algunos quedan sin
 * piezas si el stock alcanzaba en ese momento). Re-chequea el stock actual,
 * no lo fuerza: si otras OT consumieron stock desde entonces, esto puede
 * generar piezas que antes no hacían falta — mismo cálculo y misma regla
 * que `generarOtMaquina` (PI-04 §4.2.1).
 */
export async function completarOtConjunto(otConjuntoId: string): Promise<number> {
  const [otc] = await db.select().from(otConjunto).where(eq(otConjunto.id, otConjuntoId));
  if (!otc) throw new Error("OT de conjunto inexistente.");
  await exigirOrdenAbierta(otc.otMaquinaId);

  const existentes = await db.select({ id: otPieza.id }).from(otPieza).where(eq(otPieza.otConjuntoId, otConjuntoId));
  if (existentes.length > 0) {
    throw new Error("Este conjunto ya tiene piezas a fabricar — para sumar una puntual, agregá una pieza suelta.");
  }

  const [maquina] = await db.select().from(otMaquina).where(eq(otMaquina.id, otc.otMaquinaId));
  if (!maquina) throw new Error("OT de máquina inexistente.");

  let delConjunto = maquina.configuracionId ? (await getPiezasPorConfiguracion(maquina.configuracionId)).filter((p) => p.conjuntoId === otc.conjuntoId) : [];
  // Reunión 23/12: si la orden salió del asistente, lleva lo que se eligió ahí (120/124, I/S, opcionales y grupos).
  const [borrador] = await db.select().from(ordenBorrador).where(eq(ordenBorrador.otMaquinaId, maquina.id));
  if (borrador && usaAsistente(borrador)) {
    const lleva = new Set((await resolverPedido(borrador)).lleva.map((p) => p.id));
    delConjunto = delConjunto.filter((p) => lleva.has(p.id)).map((p) => ({ ...p, opcional: false, cantidadNecesaria: p.cantidadNecesaria * Math.max(1, borrador.cantidad) }));
  }
  const piezasConfig = piezasFijas(delConjunto, { conConjuntosOpcionales: true });
  const piezasAInsertar: (typeof otPieza.$inferInsert)[] = [];
  let seq = 0;
  const cobertura = await reservarStockLibre({
    otMaquinaId: maquina.id,
    piezas: piezasConfig.map((p) => ({ piezaId: p.id, necesaria: p.cantidadNecesaria })),
  });
  for (const pieza of piezasConfig) {
    const stockDisponible = cobertura.get(pieza.id)?.cubre ?? 0;
    const propuesta = Math.max(pieza.cantidadNecesaria - stockDisponible, 0);
    if (propuesta <= 0) continue;
    seq += 1;
    piezasAInsertar.push({
      codigo: `${otc.codigo}P${seq}`,
      otConjuntoId: otc.id,
      piezaId: pieza.id,
      material: pieza.material,
      cantidadNecesaria: pieza.cantidadNecesaria,
      stockAlGenerar: stockDisponible,
      cantidadAFabricar: propuesta,
      estado: "pendiente",
    });
  }
  if (piezasAInsertar.length) await db.insert(otPieza).values(piezasAInsertar);

  return piezasAInsertar.length;
}

/** Agrega una pieza suelta a una OT de conjunto ya existente (repuesto,
 * pieza rota a refabricar, etc.) — la cantidad la decide quien la pide, no
 * sale de ningún cálculo de BOM. */
export async function generarOtPiezaSuelta(input: { otConjuntoId: string; piezaId: string; cantidadAFabricar: number }): Promise<string> {
  const [otc] = await db.select().from(otConjunto).where(eq(otConjunto.id, input.otConjuntoId));
  if (!otc) throw new Error("OT de conjunto inexistente.");
  await exigirOrdenAbierta(otc.otMaquinaId);

  const piezasExistentes = await db.select({ id: otPieza.id }).from(otPieza).where(eq(otPieza.otConjuntoId, input.otConjuntoId));
  const stockDisponible = await getStockDisponible(input.piezaId);

  const [nueva] = await db
    .insert(otPieza)
    .values({
      codigo: `${otc.codigo}P${piezasExistentes.length + 1}`,
      otConjuntoId: otc.id,
      piezaId: input.piezaId,
      cantidadNecesaria: input.cantidadAFabricar,
      stockAlGenerar: stockDisponible,
      cantidadAFabricar: input.cantidadAFabricar,
      estado: "pendiente",
    })
    .returning();

  return nueva.id;
}

export async function listarOtMaquinas() {
  const maquinas = await db
    .select({ otMaquina, clienteNombre: cliente.razonSocial })
    .from(otMaquina)
    .leftJoin(cliente, eq(cliente.id, otMaquina.clienteId))
    .where(ordenNoArchivada)
    .orderBy(desc(otMaquina.createdAt));
  if (maquinas.length === 0) return [];

  const maquinaIds = maquinas.map((m) => m.otMaquina.id);
  const conjuntosTodos = await db.select().from(otConjunto).where(inArray(otConjunto.otMaquinaId, maquinaIds));
  const conjuntoIdsPorMaquina = new Map<string, string[]>();
  for (const c of conjuntosTodos) {
    const arr = conjuntoIdsPorMaquina.get(c.otMaquinaId) ?? [];
    arr.push(c.id);
    conjuntoIdsPorMaquina.set(c.otMaquinaId, arr);
  }

  const conjuntoIdsTodos = conjuntosTodos.map((c) => c.id);
  const piezasTodas = conjuntoIdsTodos.length ? await db.select().from(otPieza).where(inArray(otPieza.otConjuntoId, conjuntoIdsTodos)) : [];
  const piezasPorConjunto = new Map<string, OtPieza[]>();
  for (const p of piezasTodas) {
    const arr = piezasPorConjunto.get(p.otConjuntoId) ?? [];
    arr.push(p);
    piezasPorConjunto.set(p.otConjuntoId, arr);
  }

  const [estados, configs, conjuntosMaestro] = await Promise.all([
    getEstadosBatch(piezasTodas),
    (async () => {
      const configIds = [...new Set(maquinas.map((m) => m.otMaquina.configuracionId).filter((x): x is string => !!x))];
      const rows = configIds.length ? await db.select().from(configuracion).where(inArray(configuracion.id, configIds)) : [];
      return new Map(rows.map((c) => [c.id, c]));
    })(),
    getConjuntos().then((todos) => new Map(todos.map((c) => [c.id, c]))),
  ]);

  const conjuntosPorMaquina = new Map<string, typeof conjuntosTodos>();
  for (const c of conjuntosTodos) {
    const arr = conjuntosPorMaquina.get(c.otMaquinaId) ?? [];
    arr.push(c);
    conjuntosPorMaquina.set(c.otMaquinaId, arr);
  }

  // Nombre de la pieza de cada orden de pieza suelta — para listarla como "OT Piezas" en /ot.
  const idsPiezaUnica = maquinas
    .filter((m) => m.otMaquina.alcance === "pieza")
    .flatMap((m) => (conjuntoIdsPorMaquina.get(m.otMaquina.id) ?? []).flatMap((cid) => piezasPorConjunto.get(cid) ?? []))
    .map((p) => p.piezaId);
  const piezasUnicas = idsPiezaUnica.length
    ? new Map((await db.select().from(pieza).where(inArray(pieza.id, idsPiezaUnica))).map((p) => [p.id, p]))
    : new Map<string, typeof pieza.$inferSelect>();

  return maquinas.map(({ otMaquina: m, clienteNombre }) => {
    const conjuntoIds = conjuntoIdsPorMaquina.get(m.id) ?? [];
    const piezas = conjuntoIds.flatMap((cid) => piezasPorConjunto.get(cid) ?? []);
    const estadosPieza = piezas.map((p) => estados.get(p.id)?.estado ?? "pendiente");
    const estado = piezas.length > 0 ? agregarEstados(estadosPieza) : "pendiente";

    // Avance por sección (Release 3, pedido del cliente —
    // docs/06-backlog-release-3.md §9: "no tiene sentido que el seguimiento
    // cotidiano esté centrado únicamente en visualizar órdenes por
    // máquina" porque venden 2-3 máquinas/año — el movimiento real del día
    // a día está en qué conjunto está avanzando y cuál está frenado.
    const secciones = (conjuntosPorMaquina.get(m.id) ?? [])
      .map((oc) => {
        const piezasSeccion = piezasPorConjunto.get(oc.id) ?? [];
        const estadosSeccion = piezasSeccion.map((p) => estados.get(p.id)?.estado ?? "pendiente");
        return {
          otConjuntoId: oc.id,
          nombre: conjuntosMaestro.get(oc.conjuntoId)?.nombre ?? oc.codigo,
          total: piezasSeccion.length,
          terminadas: estadosSeccion.filter((e) => e === "terminada").length,
          estado: piezasSeccion.length > 0 ? agregarEstados(estadosSeccion) : "pendiente",
        };
      })
      .filter((s) => s.total > 0);

    return {
      ...m,
      clienteNombre,
      configuracion: m.configuracionId ? configs.get(m.configuracionId) : undefined,
      totalPiezasAFabricar: piezas.length,
      piezasTerminadas: estadosPieza.filter((e) => e === "terminada").length,
      estadoCalculado: estado,
      secciones,
      piezaUnica:
        m.alcance === "pieza" && piezas[0]
          ? {
              otPiezaId: piezas[0].id,
              nombre: piezasUnicas.get(piezas[0].piezaId)?.nombre ?? piezas[0].piezaId,
              codigo: piezas[0].piezaId,
              cantidad: piezas[0].cantidadAFabricar,
              enviada: !!piezas[0].enviadaProduccionAt,
            }
          : null,
      piezasSinEnviar: piezas.filter((p) => !p.enviadaProduccionAt).length,
    };
  });
}

export async function getOtMaquinaDetalle(id: string) {
  const [row] = await db
    .select({ otMaquina, clienteNombre: cliente.razonSocial })
    .from(otMaquina)
    .leftJoin(cliente, eq(cliente.id, otMaquina.clienteId))
    .where(eq(otMaquina.id, id));
  if (!row) return null;
  // Simplificación §4.6: lo que no depende entre sí va en paralelo (antes eran 5 consultas en fila).
  const [configuracion, conjuntosOt, piezasTodas, conjuntosMaestro] = await Promise.all([
    row.otMaquina.configuracionId ? getConfiguracion(row.otMaquina.configuracionId) : Promise.resolve(undefined),
    db.select().from(otConjunto).where(eq(otConjunto.otMaquinaId, id)),
    db
      .select({ p: otPieza })
      .from(otPieza)
      .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
      .where(eq(otConjunto.otMaquinaId, id))
      .then((r) => r.map((x) => x.p)),
    getConjuntos().then((todos) => new Map(todos.map((c) => [c.id, c]))),
  ]);
  const estados = await getEstadosBatch(piezasTodas);

  const piezasPorConjuntoOt = new Map<string, OtPieza[]>();
  for (const p of piezasTodas) {
    const arr = piezasPorConjuntoOt.get(p.otConjuntoId) ?? [];
    arr.push(p);
    piezasPorConjuntoOt.set(p.otConjuntoId, arr);
  }

  const conjuntos = conjuntosOt.map((otc) => {
    const piezasOt = piezasPorConjuntoOt.get(otc.id) ?? [];
    const piezasConEstado = piezasOt.map((pieza) => ({
      otPieza: pieza,
      estado: estados.get(pieza.id)?.estado ?? ("pendiente" as EstadoCalculado),
      sinRouting: estados.get(pieza.id)?.sinRouting ?? true,
      pasos: estados.get(pieza.id)?.pasos ?? [],
    }));
    const estadoConjunto = agregarEstados(piezasConEstado.map((p) => p.estado));
    return { otConjunto: otc, conjunto: conjuntosMaestro.get(otc.conjuntoId), piezas: piezasConEstado, estadoConjunto };
  });
  const estadoMaquina = agregarEstados(conjuntos.flatMap((c) => c.piezas.map((p) => p.estado)));

  return { otMaquina: row.otMaquina, clienteNombre: row.clienteNombre, configuracion, conjuntos, estadoCalculado: estadoMaquina };
}

export async function getOtPieza(id: string): Promise<OtPieza | null> {
  const [row] = await db.select().from(otPieza).where(eq(otPieza.id, id));
  return row ?? null;
}

/** OT máquina + cliente detrás de una OT de pieza — usado para la impresión
 * de la OT de pieza (docs/06-backlog-release-3.md §20): el papel que usa
 * taller hoy trae el cliente y el Nº de orden de compra a nivel de la
 * máquina, no de la pieza. */
export async function getContextoOtPieza(otPiezaId: string) {
  const piezaRow = await getOtPieza(otPiezaId);
  if (!piezaRow) return null;
  const [conjuntoRow] = await db.select().from(otConjunto).where(eq(otConjunto.id, piezaRow.otConjuntoId));
  if (!conjuntoRow) return null;
  const [row] = await db
    .select({ otMaquina, clienteNombre: cliente.razonSocial })
    .from(otMaquina)
    .leftJoin(cliente, eq(cliente.id, otMaquina.clienteId))
    .where(eq(otMaquina.id, conjuntoRow.otMaquinaId));
  if (!row) return null;
  return { otConjunto: conjuntoRow, otMaquina: row.otMaquina, clienteNombre: row.clienteNombre };
}

/**
 * Pedido de fabricación: ingeniería envía a producción una o varias OT de
 * pieza. Recién ahí aparecen en Planificación, en las colas de los centros de
 * trabajo y en /taller. Las que ya estaban enviadas no se tocan.
 */
export async function enviarAProduccion(otPiezaIds: string[], usuarioId: string): Promise<number> {
  if (otPiezaIds.length === 0) return 0;
  const enviadas = await db
    .update(otPieza)
    .set({ enviadaProduccionAt: new Date(), enviadaProduccionPorId: usuarioId, updatedAt: new Date() })
    .where(and(inArray(otPieza.id, otPiezaIds), isNull(otPieza.enviadaProduccionAt)))
    .returning({ id: otPieza.id });
  return enviadas.length;
}

/** OT de pieza todavía no enviadas a producción de un conjunto o de toda una OT. */
export async function getOtPiezaIdsSinEnviar(filtro: { otConjuntoId?: string; otMaquinaId?: string }): Promise<string[]> {
  const conjuntoIds = filtro.otConjuntoId
    ? [filtro.otConjuntoId]
    : (await db.select({ id: otConjunto.id }).from(otConjunto).where(eq(otConjunto.otMaquinaId, filtro.otMaquinaId!))).map((c) => c.id);
  if (conjuntoIds.length === 0) return [];
  const rows = await db
    .select({ id: otPieza.id })
    .from(otPieza)
    .where(and(inArray(otPieza.otConjuntoId, conjuntoIds), isNull(otPieza.enviadaProduccionAt)));
  return rows.map((r) => r.id);
}

export async function actualizarCantidadAFabricar(otPiezaId: string, cantidad: number): Promise<void> {
  // Reunión 20/11: la cantidad se decide al lanzar la orden. Ya lanzada, para sumar se agrega una pieza suelta.
  const [o] = await db
    .select({ estado: otMaquina.estadoProyecto })
    .from(otPieza)
    .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
    .innerJoin(otMaquina, eq(otMaquina.id, otConjunto.otMaquinaId))
    .where(eq(otPieza.id, otPiezaId));
  if (o && o.estado !== "borrador") throw new Error("La orden ya está lanzada: para sumar piezas, agregá una pieza suelta al pie del conjunto.");
  await db
    .update(otPieza)
    .set({ cantidadAFabricar: Math.max(0, Math.floor(cantidad)), updatedAt: new Date() })
    .where(eq(otPieza.id, otPiezaId));
}

export { estadoDePieza };

export type OtPiezaListado = {
  otPiezaId: string;
  codigo: string;
  piezaCodigo: string;
  piezaNombre: string;
  conjuntoNombre: string;
  otMaquinaId: string;
  otMaquinaCodigo: string;
  tipoOrden: "maquina" | "suelta";
  cantidadAFabricar: number;
  estado: EstadoCalculado;
  operacionActual: string | null;
  enviada: boolean;
};

/** Todas las OT de pieza, de cualquier orden — /ot/piezas: verlas sin entrar a cada máquina. */
export async function listarOtPiezas(): Promise<OtPiezaListado[]> {
  const filas = await db
    .select({ otPieza, piezaNombre: pieza.nombre, conjuntoId: otConjunto.conjuntoId, otMaquinaId: otMaquina.id, otMaquinaCodigo: otMaquina.codigo, tipoOrden: otMaquina.tipo })
    .from(otPieza)
    .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
    .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
    .innerJoin(otMaquina, eq(otMaquina.id, otConjunto.otMaquinaId))
    .where(ordenNoArchivada)
    .orderBy(asc(otMaquina.codigo), asc(otPieza.codigo));
  const [estados, conjuntos] = await Promise.all([
    getEstadosBatch(filas.map((f) => f.otPieza)),
    getConjuntos().then((todos) => new Map(todos.map((c) => [c.id, c.nombre]))),
  ]);
  return filas.map((f) => {
    const info = estados.get(f.otPieza.id);
    return {
      otPiezaId: f.otPieza.id,
      codigo: f.otPieza.codigo,
      piezaCodigo: f.otPieza.piezaId,
      piezaNombre: f.piezaNombre,
      conjuntoNombre: conjuntos.get(f.conjuntoId) ?? "",
      otMaquinaId: f.otMaquinaId,
      otMaquinaCodigo: f.otMaquinaCodigo,
      tipoOrden: f.tipoOrden,
      cantidadAFabricar: f.otPieza.cantidadAFabricar,
      estado: info?.estado ?? "pendiente",
      operacionActual: info?.pasos.find((p) => !p.completado)?.nombre ?? null,
      enviada: !!f.otPieza.enviadaProduccionAt,
    };
  });
}
