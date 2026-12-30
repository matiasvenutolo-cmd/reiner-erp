/**
 * Informe de una orden (comentarios 28/12): las horas reales de cada pieza, paso por paso, y lo que costó en compras y
 * servicios de terceros. Sale de lo registrado, no del plan —el plan sólo tiene las órdenes abiertas—, así que sirve
 * igual para una orden en curso, terminada o entregada.
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { conjunto, operacion, otConjunto, otPieza, parada, pedidoCompra, pieza, proceso, registroOperacion, servicioItem, solicitudCompra, usuario } from "@/lib/db/schema";
import { costosPorItem } from "@/lib/costo-servicio";
import { formatearImporte } from "@/lib/formato";
import { resumirHistorialPorOperacion, type ResumenOperacion } from "@/lib/tiempos";
import { listarSolicitudes, type SolicitudDetalle } from "./gestion-compras";
import { getRemitosDeOrdenSinServicio } from "./servicios";

export type PasoInforme = {
  operacionId: string;
  posicion: number;
  nombre: string;
  tipo: "interno" | "tercerizado" | "compras";
  resumen: ResumenOperacion | null;
  /** Quién lo hizo (o recibió la vuelta), y el día del último registro. */
  quien: string[];
  fecha: Date | null;
};
export type PiezaInforme = {
  id: string;
  codigo: string;
  piezaCodigo: string;
  nombre: string;
  cantidad: number;
  comprada: boolean;
  conjunto: string;
  terminada: boolean;
  pasos: PasoInforme[];
  setupSeg: number;
  fabricacionSeg: number;
  paradasSeg: number;
};
export type CostoInforme = { id: string; numero: number | null; descripcion: string; proveedor: string | null; /** null = no está cargado. */ pesos: number | null; original: string | null; nota: string | null; href: string | null };
export type InformeOrden = { piezas: PiezaInforme[]; compras: CostoInforme[]; servicios: CostoInforme[] };

export async function getInformeOrden(otMaquinaId: string): Promise<InformeOrden> {
  const piezas = await db
    .select({ id: otPieza.id, codigo: otPieza.codigo, piezaId: otPieza.piezaId, piezaCodigo: pieza.codigo, nombre: pieza.nombre, cantidad: otPieza.cantidadAFabricar, necesaria: otPieza.cantidadNecesaria, tipo: pieza.tipo, fechaFin: otPieza.fechaFin, conjunto: conjunto.nombre, conjuntoCodigo: conjunto.codigo })
    .from(otPieza)
    .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
    .innerJoin(conjunto, eq(conjunto.id, otConjunto.conjuntoId))
    .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
    .where(eq(otConjunto.otMaquinaId, otMaquinaId))
    .orderBy(asc(conjunto.codigo), asc(otPieza.codigo));
  if (!piezas.length) return { piezas: [], compras: [], servicios: [] };
  const ids = piezas.map((p) => p.id);

  const [ruta, registros, personas, solicitudes, itemsServicio, pedidos, viejos] = await Promise.all([
    db
      .select({ id: operacion.id, piezaId: operacion.piezaId, secuencia: operacion.secuencia, descripcion: operacion.descripcion, proceso: proceso.nombre, tipo: proceso.tipo })
      .from(operacion)
      .innerJoin(proceso, eq(proceso.id, operacion.procesoId))
      .where(inArray(operacion.piezaId, [...new Set(piezas.map((p) => p.piezaId))]))
      .orderBy(asc(operacion.secuencia)),
    db.select().from(registroOperacion).where(inArray(registroOperacion.otPiezaId, ids)).orderBy(asc(registroOperacion.inicio)),
    db.select({ id: usuario.id, nombre: usuario.nombre }).from(usuario),
    listarSolicitudes(),
    db.select({ solicitudId: servicioItem.solicitudId }).from(servicioItem).where(inArray(servicioItem.otPiezaId, ids)),
    // Lo que se pidió directo desde Stock no pasó por Compras: no tiene precio en ningún lado.
    db
      .select({ id: pedidoCompra.id, otPiezaId: pedidoCompra.otPiezaId, cantidad: pedidoCompra.cantidad, solicitud: solicitudCompra.id })
      .from(pedidoCompra)
      .leftJoin(solicitudCompra, eq(solicitudCompra.pedidoCompraId, pedidoCompra.id))
      .where(and(inArray(pedidoCompra.otPiezaId, ids), isNull(solicitudCompra.id))),
    getRemitosDeOrdenSinServicio(ids),
  ]);
  const paradas = registros.length ? await db.select().from(parada).where(inArray(parada.registroOperacionId, registros.map((r) => r.id))) : [];
  const nombre = new Map(personas.map((u) => [u.id, u.nombre]));

  const filas = piezas.map((p): PiezaInforme => {
    const suyos = registros.filter((r) => r.otPiezaId === p.id);
    const resumen = resumirHistorialPorOperacion(suyos.map((registro) => ({ registro, paradas: paradas.filter((x) => x.registroOperacionId === registro.id) })));
    const pasos = ruta
      .filter((o) => o.piezaId === p.piezaId)
      .map((o, i): PasoInforme => {
        const r = resumen.get(o.id) ?? null;
        const ultimo = suyos.filter((x) => x.operacionId === o.id).at(-1);
        return { operacionId: o.id, posicion: i + 1, nombre: o.descripcion?.trim() || o.proceso, tipo: o.tipo as PasoInforme["tipo"], resumen: r, quien: (r?.usuarioIds ?? []).map((u) => nombre.get(u)).filter((x): x is string => !!x), fecha: ultimo ? (ultimo.fin ?? ultimo.inicio) : null };
      });
    const suma = (f: (r: ResumenOperacion) => number | null) => [...resumen.values()].reduce((n, r) => n + (f(r) ?? 0), 0);
    return {
      id: p.id,
      codigo: p.codigo,
      piezaCodigo: p.piezaCodigo,
      nombre: p.nombre,
      cantidad: p.cantidad || p.necesaria,
      comprada: p.tipo === "comprada",
      conjunto: `${p.conjuntoCodigo} ${p.conjunto}`,
      terminada: !!p.fechaFin,
      pasos,
      setupSeg: suma((r) => r.setupSeg),
      fabricacionSeg: suma((r) => r.fabricacionSeg),
      paradasSeg: suma((r) => r.paradasSeg),
    };
  });

  /** `costo` en la moneda de la cotización; a pesos, con el tipo de cambio que se guardó con ella. */
  const importe = (s: SolicitudDetalle, costo: number | null) => {
    const total = s.elegida?.importe;
    if (!total || costo === null) return { pesos: null, original: null };
    const pesos = total.total === costo ? total.enPesos : total.enPesos === null ? null : Math.round((total.enPesos / total.total) * costo * 100) / 100;
    return { pesos, original: total.moneda === "ARS" ? null : formatearImporte(costo, total.moneda) };
  };
  const activas = solicitudes.filter((s) => s.estado !== "anulada").sort((a, b) => a.numero - b.numero);
  const deEsta = new Set(ids);
  const codigoDe = new Map(piezas.map((p) => [p.id, p]));
  const estadoCosto = (s: SolicitudDetalle, pendiente: string) => (!s.elegida ? pendiente : s.elegida.importe.enPesos === null ? "sin tipo de cambio" : !s.confirmadaAt ? "todavía no se confirmó" : null);

  const compras: CostoInforme[] = [
    ...activas
      .filter((s) => s.origen === "orden_trabajo" && s.otPiezaId && deEsta.has(s.otPiezaId))
      .map((s) => ({ id: s.id, numero: s.numero, descripcion: s.descripcion, proveedor: s.elegida?.proveedorNombre ?? null, ...importe(s, s.elegida?.importe.total ?? null), nota: estadoCosto(s, "sin cotización elegida"), href: `/compras/${s.id}` })),
    ...pedidos.map((p) => ({ id: p.id, numero: null, descripcion: `${codigoDe.get(p.otPiezaId)!.nombre} (${codigoDe.get(p.otPiezaId)!.piezaCodigo}) × ${p.cantidad}`, proveedor: null, pesos: null, original: null, nota: "se pidió desde Stock, sin precio", href: null })),
  ];
  const idsServicio = new Set(itemsServicio.map((i) => i.solicitudId));
  const servicios: CostoInforme[] = [
    // Una línea por pieza de esta orden (29/12). Si del remito se sabe sólo el total, no se reparte: figura como faltante.
    ...activas
      .filter((s) => s.servicio && idsServicio.has(s.id))
      .flatMap((s) => {
        const { items, remito } = s.servicio!;
        const costos = costosPorItem(items, s.elegida?.importe.total ?? null);
        const total = s.elegida && !costos ? `falta el costo de esta pieza: del remito se sabe sólo el total, ${formatearImporte(s.elegida.importe.total, s.elegida.moneda)}` : null;
        const proceso = s.descripcion.replace(/ de \d+ piezas?$/, "");
        return items
          .filter((i) => i.otPiezaId && deEsta.has(i.otPiezaId))
          .map((i) => ({
            id: i.id,
            numero: s.numero,
            descripcion: `${proceso} · ${i.descripcion} × ${i.cantidad}${remito ? ` · remito Nº ${remito.numero}` : ""}`,
            proveedor: s.elegida?.proveedorNombre ?? remito?.destino ?? null,
            ...importe(s, costos?.get(i.id) ?? null),
            nota: total ?? estadoCosto(s, "falta cargar el costo"),
            href: remito ? `/remitos/${remito.id}` : `/compras/${s.id}`,
          }));
      }),
    ...viejos.map((r) => ({ id: r.id, numero: null, descripcion: `${r.tratamientos.join(" y ") || "Servicio"} · remito Nº ${r.numero}`, proveedor: r.destino, pesos: null, original: null, nota: "falta cargar el costo", href: `/remitos/${r.id}` })),
  ];
  return { piezas: filas, compras, servicios };
}
