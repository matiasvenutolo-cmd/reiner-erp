/**
 * Control de armado (Release 2, paquete 7 — pedido de Horacio: "que cuando
 * todas las piezas de un conjunto estén listas se habilite una sección de
 * control de armado, donde también podamos poner procedimientos de armado y
 * control en donde se asiente que todo el conjunto funciona bien" — ver
 * docs/05-backlog-release-2.md §3, §9). El gate ("¿están todas las piezas
 * terminadas?") se calcula donde ya se calculaba el estado del conjunto
 * (src/lib/data/ot.ts) — acá sólo se guarda y se lee el control en sí.
 */
import { codigoConVariante } from "@/lib/variante";
import { and, eq, desc, gt, inArray } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { controlArmado, procedimiento, usuario, otConjunto, otMaquina, otPieza, stockPieza, reservaStock, movimientoStock, stockConjunto, conjunto, proyectoEvento, pieza, piezaAdjunto } from "@/lib/db/schema";
import { getOtMaquinaDetalle } from "./ot";
import { piezasVigentes } from "./versiones";
import type { Procedimiento, ParteCerrada } from "@/lib/db/schema";

export async function getProcedimientos(): Promise<Procedimiento[]> {
  return db.select().from(procedimiento);
}

export type ControlArmadoConDetalle = {
  id: string;
  resultado: "ok" | "no_ok";
  observacion: string | null;
  fecha: Date;
  procedimientoCodigo: string | null;
  revisadoPorNombre: string;
};

/** Últimos controles de armado registrados para un conjunto — puede haber
 * más de uno si un NO OK se corrige y se vuelve a controlar. */
export async function getControlesArmado(otConjuntoId: string): Promise<ControlArmadoConDetalle[]> {
  const rows = await db
    .select({
      id: controlArmado.id,
      resultado: controlArmado.resultado,
      observacion: controlArmado.observacion,
      fecha: controlArmado.fecha,
      procedimientoCodigo: procedimiento.codigo,
      revisadoPorNombre: usuario.nombre,
    })
    .from(controlArmado)
    .innerJoin(usuario, eq(usuario.id, controlArmado.revisadoPorId))
    .leftJoin(procedimiento, eq(procedimiento.id, controlArmado.procedimientoId))
    .where(eq(controlArmado.otConjuntoId, otConjuntoId))
    .orderBy(desc(controlArmado.fecha));
  return rows;
}

export type RegistrarCierreInput = {
  otMaquinaId: string;
  resultados: { otConjuntoId: string; resultado: "ok" | "no_ok" }[];
  observacion: string;
  usuarioId: string;
};

/**
 * Registra el control final de uno o más conjuntos y, si con eso todo queda OK, cierra la orden.
 * Reunión 23/12: hay una sola observación de cierre, la de la orden, y se escribe antes de cerrar. Si algo dio NO OK,
 * el texto es el motivo: queda en ese control y no pasa al cierre siguiente.
 */
export async function registrarCierre(input: RegistrarCierreInput): Promise<{ cerrada: boolean }> {
  const [m] = await db.select({ estado: otMaquina.estadoProyecto, alcance: otMaquina.alcance }).from(otMaquina).where(eq(otMaquina.id, input.otMaquinaId));
  if (!m) throw new Error("No existe la orden.");
  if (m.estado === "terminado" || m.estado === "entregado") throw new Error("La orden ya está cerrada.");
  if (!input.resultados.length) throw new Error("Elegí el resultado del control.");
  const antes = await getCierreOrden(input.otMaquinaId);
  for (const r of input.resultados) {
    const c = antes.conjuntos.find((x) => x.otConjuntoId === r.otConjuntoId);
    if (!c || (r.resultado !== "ok" && r.resultado !== "no_ok")) throw new Error("Faltan datos o el resultado es inválido.");
    if (!c.terminado) throw new Error("Todavía hay piezas sin terminar en ese conjunto.");
    if (c.ok) throw new Error("Ese conjunto ya tiene su control OK.");
  }
  const texto = input.observacion.trim() || null;
  const hayNoOk = input.resultados.some((r) => r.resultado === "no_ok");
  await db.insert(controlArmado).values(
    input.resultados.map((r) => ({ otConjuntoId: r.otConjuntoId, resultado: r.resultado, observacion: r.resultado === "no_ok" ? texto : null, revisadoPorId: input.usuarioId })),
  );
  // Fallas 26/11: en una orden de una pieza el cierre es un control de calidad final; no arma ningún conjunto.
  if (m.alcance !== "pieza") for (const r of input.resultados) if (r.resultado === "ok") await entrarConjuntoAlStock(r.otConjuntoId, input.usuarioId);
  if (!hayNoOk) await db.update(otMaquina).set({ observacionesCierre: texto, updatedAt: new Date() }).where(eq(otMaquina.id, input.otMaquinaId));

  const cierre = await getCierreOrden(input.otMaquinaId);
  if (!cierre.completo) return { cerrada: false };
  // Comentarios 03/12: al cerrar queda guardada la lista de partes (planos y revisiones con que salió), para el
  // registro interno y la trazabilidad, aunque después ingeniería cambie las piezas.
  const listaPartes = await armarListaPartes(input.otMaquinaId);
  await db.update(otMaquina).set({ estadoProyecto: "terminado", listaPartes, listaPartesAt: new Date(), updatedAt: new Date() }).where(eq(otMaquina.id, input.otMaquinaId));
  await db.insert(proyectoEvento).values({ otMaquinaId: input.otMaquinaId, tipo: "terminado", texto: "Orden terminada: cierre registrado (control final OK)", usuarioId: input.usuarioId });
  return { cerrada: true };
}

/**
 * Comentarios 20/12 — «Marcar como entregada»: la orden terminada sale de planta. Lo que estaba en Productos
 * terminados reservado para ella deja el stock (los conjuntos armados y las piezas reservadas), con su movimiento.
 * Una orden para stock no se entrega: lo suyo queda libre en el stock.
 */
export async function marcarEntregada(otMaquinaId: string, fecha: string, usuarioId: string): Promise<{ conjuntos: number; piezas: number }> {
  const [m] = await db.select().from(otMaquina).where(eq(otMaquina.id, otMaquinaId));
  if (!m) throw new Error("No existe la orden.");
  if (m.estadoProyecto !== "terminado") throw new Error("Sólo se puede entregar una orden terminada (con el cierre registrado).");
  if (m.destino === "stock") throw new Error("Una orden para stock no se entrega: lo fabricado queda en el stock.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error("Falta la fecha de entrega.");
  return db.transaction(async (tx) => {
    let piezas = 0;
    const reservas = await tx.select().from(reservaStock).where(and(eq(reservaStock.otMaquinaId, otMaquinaId), gt(reservaStock.cantidad, 0)));
    for (const r of reservas) {
      const [st] = await tx.select().from(stockPieza).where(eq(stockPieza.piezaId, r.piezaId));
      const sale = Math.min(r.cantidad, st?.cantidadDisponible ?? 0);
      if (sale > 0) {
        await tx.update(stockPieza).set({ cantidadDisponible: st!.cantidadDisponible - sale, updatedAt: new Date() }).where(eq(stockPieza.piezaId, r.piezaId));
        await tx.insert(movimientoStock).values({ piezaId: r.piezaId, tipo: "egreso", cantidad: sale, usuarioId, observacion: `Entrega de la orden ${m.codigo}` });
        piezas += sale;
      }
      await tx.update(reservaStock).set({ cantidad: 0 }).where(eq(reservaStock.id, r.id));
    }
    const conjuntos = await tx.update(stockConjunto).set({ cantidad: 0 }).where(and(eq(stockConjunto.otMaquinaId, otMaquinaId), gt(stockConjunto.cantidad, 0))).returning({ id: stockConjunto.id });
    await tx.update(otMaquina).set({ estadoProyecto: "entregado", entregadaAt: fecha, entregadaPorId: usuarioId, updatedAt: new Date() }).where(eq(otMaquina.id, otMaquinaId));
    const [a, me, d] = fecha.split("-");
    await tx.insert(proyectoEvento).values({ otMaquinaId, tipo: "entregado", texto: `Orden entregada el ${d}/${me}/${a}`, usuarioId });
    return { conjuntos: conjuntos.length, piezas };
  });
}

export type CierreConjunto = { otConjuntoId: string; codigo: string; nombre: string; terminado: boolean; controles: ControlArmadoConDetalle[]; ok: ControlArmadoConDetalle | null };
export type CierreOrden = {
  /** Orden de una pieza: el cierre es un control de calidad final (no hay armado). */
  esPieza: boolean;
  /** Todas las piezas de la orden están terminadas: se puede hacer el cierre. */
  listo: boolean;
  /** Todos los conjuntos tienen su control final OK. */
  completo: boolean;
  conjuntos: CierreConjunto[];
};

/**
 * Fallas 26/11 — cierre de la orden (checkout): cuando todas las piezas están terminadas, el jefe de planta registra
 * el control final de cada conjunto (armado y funcionamiento) o, en una orden de una pieza, el control de calidad
 * final. Queda quién lo hizo y cuándo.
 */
export async function getCierreOrden(otMaquinaId: string): Promise<CierreOrden> {
  const d = await getOtMaquinaDetalle(otMaquinaId);
  if (!d) return { esPieza: false, listo: false, completo: false, conjuntos: [] };
  const nombres = new Map((await db.select({ id: conjunto.id, codigo: conjunto.codigo, nombre: conjunto.nombre }).from(conjunto)).map((c) => [c.id, c]));
  const conjuntos = await Promise.all(
    d.conjuntos.map(async (c) => {
      const controles = await getControlesArmado(c.otConjunto.id);
      const n = nombres.get(c.otConjunto.conjuntoId);
      return {
        otConjuntoId: c.otConjunto.id,
        codigo: n?.codigo ?? c.otConjunto.codigo,
        nombre: n?.nombre ?? "",
        terminado: c.estadoConjunto === "terminada",
        controles,
        ok: controles[0]?.resultado === "ok" ? controles[0] : null,
      };
    }),
  );
  const conPiezas = conjuntos.filter((c) => d.conjuntos.find((x) => x.otConjunto.id === c.otConjuntoId)!.piezas.length > 0);
  return {
    esPieza: d.otMaquina.alcance === "pieza",
    listo: conPiezas.length > 0 && conPiezas.every((c) => c.terminado),
    completo: conPiezas.length > 0 && conPiezas.every((c) => c.ok),
    conjuntos: conPiezas,
  };
}

/**
 * Tanda 2 (05/11): con el armado OK, el conjunto entra a Productos terminados (reservado para su orden, o libre si
 * la orden era para stock) y sus piezas salen del stock de piezas: dejan de figurar sueltas. Si el conjunto ya
 * había entrado (un segundo control OK), no se vuelve a sumar.
 */
async function entrarConjuntoAlStock(otConjuntoId: string, usuarioId: string): Promise<void> {
  const [oc] = await db
    .select({ oc: otConjunto, m: otMaquina })
    .from(otConjunto)
    .innerJoin(otMaquina, eq(otMaquina.id, otConjunto.otMaquinaId))
    .where(eq(otConjunto.id, otConjuntoId));
  if (!oc) return;
  const [ya] = await db.select({ id: stockConjunto.id }).from(stockConjunto).where(eq(stockConjunto.otConjuntoId, otConjuntoId));
  if (ya) return;
  // Comentarios 04/12: el stock y las reservas van sobre la pieza vigente aunque la orden siga con una versión guardada.
  const piezas = await db.select().from(otPieza).where(eq(otPieza.otConjuntoId, otConjuntoId)).then(async (ps) => {
    const vig = await piezasVigentes(ps.map((x) => x.piezaId));
    return ps.map((x) => ({ ...x, piezaId: vig.get(x.piezaId) ?? x.piezaId }));
  });
  const paraStock = oc.m.destino === "stock";
  await db.transaction(async (tx) => {
    for (const p of piezas) {
      const [st] = await tx.select().from(stockPieza).where(eq(stockPieza.piezaId, p.piezaId));
      const sale = Math.min(p.cantidadNecesaria, st?.cantidadDisponible ?? 0);
      if (sale <= 0) continue;
      await tx.update(stockPieza).set({ cantidadDisponible: (st?.cantidadDisponible ?? 0) - sale, updatedAt: new Date() }).where(eq(stockPieza.piezaId, p.piezaId));
      // Lo reservado para esta orden se consume primero.
      let resta = sale;
      const reservas = await tx.select().from(reservaStock).where(and(eq(reservaStock.otMaquinaId, oc.m.id), eq(reservaStock.piezaId, p.piezaId)));
      for (const r of reservas) {
        if (resta <= 0) break;
        const usa = Math.min(resta, r.cantidad);
        await tx.update(reservaStock).set({ cantidad: r.cantidad - usa }).where(eq(reservaStock.id, r.id));
        resta -= usa;
      }
      await tx.insert(movimientoStock).values({
        piezaId: p.piezaId,
        tipo: "egreso",
        cantidad: sale,
        otPiezaId: p.id,
        usuarioId,
        observacion: `Armado del conjunto — ${oc.oc.codigo}`,
      });
    }
    await tx.insert(stockConjunto).values({
      conjuntoId: oc.oc.conjuntoId,
      configuracionId: oc.m.configuracionId,
      otConjuntoId,
      otMaquinaId: paraStock ? null : oc.m.id,
      cantidad: 1,
    });
  });
}

/**
 * Comentarios 03/12 — lista de partes de la orden: cada pieza con su n.º de plano, revisión, material y foto. Al
 * cerrar la orden se guarda tal cual (ot_maquina.lista_partes); antes de cerrarla se arma con los datos de hoy.
 * El campo foto guarda el pathname del archivo (se arma la URL al mostrarlo).
 */
export async function armarListaPartes(otMaquinaId: string): Promise<ParteCerrada[]> {
  const filas = await db
    .select({ oc: otConjunto, conj: conjunto, op: otPieza, p: pieza })
    .from(otPieza)
    .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
    .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
    .leftJoin(conjunto, eq(conjunto.id, otConjunto.conjuntoId))
    .where(eq(otConjunto.otMaquinaId, otMaquinaId));
  const ids = [...new Set(filas.map((f) => f.p.id))];
  const fotos = ids.length
    ? await db.select({ piezaId: piezaAdjunto.piezaId, pathname: piezaAdjunto.pathname }).from(piezaAdjunto).where(and(inArray(piezaAdjunto.piezaId, ids), eq(piezaAdjunto.tipo, "foto"))).orderBy(desc(piezaAdjunto.createdAt))
    : [];
  const fotoDe = new Map<string, string>();
  for (const f of fotos) if (!fotoDe.has(f.piezaId)) fotoDe.set(f.piezaId, f.pathname);
  // La misma pieza dos veces en un conjunto (por ejemplo, sumada como pieza suelta) va en una sola fila.
  const unicas = new Map<string, ParteCerrada>();
  for (const f of filas) {
    // Comentarios 04/12: la variante que la orden no lleva quedó con cantidad 0.
    if (f.op.cantidadNecesaria <= 0) continue;
    const k = `${f.oc.id}|${f.p.id}`;
    const ya = unicas.get(k);
    if (ya) ya.cantidad += f.op.cantidadNecesaria;
    else
      unicas.set(k, {
      conjuntoCodigo: f.conj?.codigo ?? f.oc.codigo,
      conjuntoNombre: f.conj?.nombre ?? "",
      codigo: codigoConVariante(f.p.codigo, f.p.variante),
      nombre: f.p.nombre,
      cantidad: f.op.cantidadNecesaria,
      numeroPlano: f.p.numeroPlano,
      revision: f.p.revision,
      material: f.op.material ?? f.p.material,
      tipo: f.p.clase === "fabricada" ? "Se fabrica" : "Se compra",
      foto: fotoDe.get(f.p.id) ?? f.p.fotoPathname ?? null,
      });
  }
  return [...unicas.values()].sort((a, b) => a.conjuntoCodigo.localeCompare(b.conjuntoCodigo) || a.codigo.localeCompare(b.codigo));
}
