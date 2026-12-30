/**
 * Servicios de terceros como compras (comentarios 28/12). El circuito de siempre —remito, salida, vuelta con control—
 * no cambia; ahora cada envío es además un servicio con número, proveedor, costo y pago:
 *
 *   pieza lista para mandar → (cotizar, si hace falta) → sale con remito → vuelve con control → costo → pago
 *
 * Es una solicitud de compra más (origen "servicio"), así que usa las mismas cotizaciones, gastos futuros y pagos.
 * El costo se puede cargar al registrar la vuelta o después; mientras falte, el servicio queda en "Falta el costo".
 */
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { cotizacionCompra, pagoCompra, pieza, proveedor, remito, remitoItem, servicioItem, solicitudCompra } from "@/lib/db/schema";
import { sumarCostos, type CostoPorItem } from "@/lib/costo-servicio";
import { hoyISO } from "@/lib/fecha";
import { capitalizar, plural } from "@/lib/formato";
import { exigirSolicitud, MONEDAS, siguienteNumero, tipoCambioPara, type Moneda } from "./gestion-compras";
import { getPiezasAfueraTercerizado } from "./produccion";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Marca la cotización que se cargó como costo final (se puede corregir sin tocar lo que cotizó el proveedor). */
export const OBS_COSTO = "Costo final del servicio";

const descripcionPieza = (nombre: string, codigo: string) => `${capitalizar(nombre)} (${codigo})`;
const tituloServicio = (procesos: string[], cantidad: number) => `${[...new Set(procesos)].join(" y ") || "Servicio"} de ${plural(cantidad, "pieza")}`;

/** El proveedor cuyo nombre es el destino del remito, si está cargado en Proveedores. */
async function proveedorDeDestino(tx: Pick<Tx, "select">, destino: string): Promise<string | null> {
  const [p] = await tx
    .select({ id: proveedor.id })
    .from(proveedor)
    .where(and(ne(proveedor.estadoProveedor, "archivado"), sql`lower(trim(${proveedor.razonSocial})) = ${destino.trim().toLowerCase()}`));
  return p?.id ?? null;
}

const bloquearNumeros = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('solicitud_compra_numero'))`);

/** Los servicios abiertos que todavía no salieron, por pieza de la orden (para no pedir dos veces lo mismo). */
export async function getServiciosSinMandar(): Promise<Map<string, { id: string; numero: number }>> {
  const filas = await db
    .select({ otPiezaId: servicioItem.otPiezaId, id: solicitudCompra.id, numero: solicitudCompra.numero })
    .from(servicioItem)
    .innerJoin(solicitudCompra, eq(solicitudCompra.id, servicioItem.solicitudId))
    .where(and(isNull(solicitudCompra.remitoId), isNull(solicitudCompra.anuladaAt)));
  return new Map(filas.filter((f) => f.otPiezaId).map((f) => [f.otPiezaId!, { id: f.id, numero: f.numero }]));
}

/** Pedir cotización de un servicio antes de mandar las piezas. */
export async function crearServicio(otPiezaIds: string[], usuarioId: string): Promise<string> {
  const ids = [...new Set(otPiezaIds)];
  if (!ids.length) throw new Error("Elegí al menos una pieza para cotizar.");
  const [enPaso, abiertos] = await Promise.all([getPiezasAfueraTercerizado(), getServiciosSinMandar()]);
  const piezas = ids.map((id) => enPaso.find((p) => p.otPiezaId === id && p.enPlanta > 0));
  if (piezas.some((p) => !p)) throw new Error("Una de las piezas ya no está lista para mandar: actualizá la pantalla.");
  const elegidas = piezas.map((p) => p!);
  const repetida = elegidas.find((p) => abiertos.has(p.otPiezaId));
  if (repetida) throw new Error(`${repetida.otPiezaCodigo} ya está en el servicio Nº ${abiertos.get(repetida.otPiezaId)!.numero}.`);
  if (new Set(elegidas.map((p) => p.procesoNombre)).size > 1) throw new Error("Cotizá un servicio por vez: elegiste piezas de procesos distintos.");
  const cantidad = elegidas.reduce((n, p) => n + p.enPlanta, 0);
  return db.transaction(async (tx) => {
    await bloquearNumeros(tx);
    const [s] = await tx
      .insert(solicitudCompra)
      .values({ numero: await siguienteNumero(tx), origen: "servicio", descripcion: tituloServicio([elegidas[0].procesoNombre], cantidad), cantidad, unidad: "piezas", creadoPorId: usuarioId })
      .returning({ id: solicitudCompra.id });
    await tx.insert(servicioItem).values(elegidas.map((p) => ({ solicitudId: s.id, otPiezaId: p.otPiezaId, operacionId: p.operacionId, descripcion: descripcionPieza(p.piezaNombre, p.piezaCodigo), cantidad: p.enPlanta })));
    return s.id;
  });
}

export type ItemEnviado = { /** El de la pieza en el remito, para un remito que ya existía. */ id?: string; otPiezaId: string | null; operacionId: string | null; piezaId: string; tratamiento: string | null; cantidad: number };

/**
 * Al generar un remito: si esas piezas ya se estaban cotizando, ese servicio pasa a "En el proveedor" con las que
 * salieron de verdad y la cotización del proveedor al que fueron; si no, se crea el servicio, sin costo todavía.
 */
export async function vincularRemito(tx: Tx, r: { id: string; numero: number; destino: string; fecha: Date }, items: ItemEnviado[], usuarioId: string): Promise<string> {
  const nombres = new Map((await tx.select({ id: pieza.id, codigo: pieza.codigo, nombre: pieza.nombre }).from(pieza).where(inArray(pieza.id, items.map((i) => i.piezaId)))).map((p) => [p.id, p]));
  const cantidad = items.reduce((n, i) => n + i.cantidad, 0);
  const datos = { descripcion: tituloServicio(items.map((i) => i.tratamiento).filter((x): x is string => !!x), cantidad), cantidad, unidad: "piezas", confirmadaAt: r.fecha, remitoId: r.id };
  const proveedorId = await proveedorDeDestino(tx, r.destino);

  const ids = items.map((i) => i.otPiezaId).filter((x): x is string => !!x);
  const abiertos = ids.length
    ? await tx
        .select({ id: solicitudCompra.id, elegidaId: solicitudCompra.cotizacionElegidaId, otPiezaId: servicioItem.otPiezaId })
        .from(solicitudCompra)
        .innerJoin(servicioItem, eq(servicioItem.solicitudId, solicitudCompra.id))
        .where(and(inArray(servicioItem.otPiezaId, ids), isNull(solicitudCompra.remitoId), isNull(solicitudCompra.anuladaAt)))
    : [];
  let solicitudId: string;
  if (abiertos.length) {
    // Si se cotizaron por separado, manda el servicio que más piezas de este envío tiene.
    const [[, filas]] = [...Map.groupBy(abiertos, (a) => a.id)].sort((a, b) => b[1].length - a[1].length);
    solicitudId = filas[0].id;
    const cots = await tx.select({ id: cotizacionCompra.id, proveedorId: cotizacionCompra.proveedorId }).from(cotizacionCompra).where(eq(cotizacionCompra.solicitudId, solicitudId)).orderBy(cotizacionCompra.createdAt);
    const suyas = cots.filter((c) => c.proveedorId === proveedorId);
    // Con un pago hecho (un anticipo) la cotización elegida no se cambia.
    const [pago] = await tx.select({ id: pagoCompra.id }).from(pagoCompra).where(eq(pagoCompra.solicitudId, solicitudId)).limit(1);
    const elegida = (pago ? cots : suyas).find((c) => c.id === filas[0].elegidaId) ?? (suyas.length === 1 ? suyas[0] : null);
    await tx.update(solicitudCompra).set({ ...datos, cotizacionElegidaId: elegida?.id ?? null }).where(eq(solicitudCompra.id, solicitudId));
    // Las que salieron dejan de estar en cualquier otro servicio sin mandar; uno que se quede sin piezas se anula.
    await tx.delete(servicioItem).where(eq(servicioItem.solicitudId, solicitudId));
    const otros = [...new Set(abiertos.map((a) => a.id))].filter((x) => x !== solicitudId);
    if (otros.length) {
      await tx.delete(servicioItem).where(and(inArray(servicioItem.solicitudId, otros), inArray(servicioItem.otPiezaId, ids)));
      const conPiezas = new Set((await tx.select({ id: servicioItem.solicitudId }).from(servicioItem).where(inArray(servicioItem.solicitudId, otros))).map((x) => x.id));
      const vacios = otros.filter((x) => !conPiezas.has(x));
      if (vacios.length) await tx.update(solicitudCompra).set({ anuladaAt: r.fecha }).where(inArray(solicitudCompra.id, vacios));
    }
  } else {
    await bloquearNumeros(tx);
    const [s] = await tx
      .insert(solicitudCompra)
      .values({ numero: await siguienteNumero(tx), origen: "servicio", ...datos, creadoPorId: usuarioId })
      .returning({ id: solicitudCompra.id });
    solicitudId = s.id;
  }
  await tx.insert(servicioItem).values(
    items.map((i) => ({ ...(i.id ? { id: i.id } : {}), solicitudId, otPiezaId: i.otPiezaId, operacionId: i.operacionId, descripcion: descripcionPieza(nombres.get(i.piezaId)?.nombre ?? "Pieza", nombres.get(i.piezaId)?.codigo ?? i.piezaId), cantidad: i.cantidad })),
  );
  return solicitudId;
}

/** El servicio de un remito. Los remitos de antes del 28/12 no lo tienen: se crea al cargarles el costo. */
export async function servicioDeRemito(remitoId: string, usuarioId: string): Promise<string> {
  return db.transaction(async (tx) => {
    // Dos personas cargando el costo del mismo remito a la vez no crean dos servicios.
    const [r] = await tx.select().from(remito).where(eq(remito.id, remitoId)).for("update");
    if (!r) throw new Error("Ese remito no existe.");
    const [ya] = await tx.select({ id: solicitudCompra.id }).from(solicitudCompra).where(eq(solicitudCompra.remitoId, remitoId));
    if (ya) return ya.id;
    const items = await tx.select().from(remitoItem).where(eq(remitoItem.remitoId, remitoId));
    return vincularRemito(tx, r, items.map((i) => ({ ...i, operacionId: null })), usuarioId);
  });
}

/** Remitos de estas piezas que todavía no tienen servicio (los de antes del 28/12): les falta el costo. */
export async function getRemitosDeOrdenSinServicio(otPiezaIds: string[]): Promise<{ id: string; numero: number; destino: string; tratamientos: string[] }[]> {
  if (!otPiezaIds.length) return [];
  const filas = await db
    .select({ id: remito.id, numero: remito.numero, destino: remito.destino, tratamiento: remitoItem.tratamiento })
    .from(remitoItem)
    .innerJoin(remito, eq(remito.id, remitoItem.remitoId))
    .leftJoin(solicitudCompra, eq(solicitudCompra.remitoId, remito.id))
    .where(and(inArray(remitoItem.otPiezaId, otPiezaIds), isNull(solicitudCompra.id)))
    .orderBy(remito.numero);
  return [...Map.groupBy(filas, (f) => f.id).values()].map((fs) => ({ id: fs[0].id, numero: fs[0].numero, destino: fs[0].destino, tratamientos: [...new Set(fs.map((f) => f.tratamiento).filter((x): x is string => !!x))] }));
}

/** `porItem` = lo que costó cada pieza del remito (el total es la suma); null = sólo se sabe el total. */
export type DatosCosto = { proveedorId?: string | null; total: number; moneda: Moneda; porItem: CostoPorItem | null };

/** Lo que se puede revisar antes de registrar nada (el costo se carga junto con la vuelta). */
export function validarCosto(d: DatosCosto): void {
  if (!Number.isFinite(d.total) || d.total < 0) throw new Error("El costo del servicio va en números (0 si fue sin cargo).");
  if (!MONEDAS.includes(d.moneda)) throw new Error("Moneda inválida.");
  if (!d.porItem) return;
  if (d.porItem.some((i) => !Number.isFinite(i.costo) || i.costo < 0)) throw new Error("El costo de cada pieza va en números (0 si fue sin cargo).");
  if (sumarCostos(d.porItem.map((i) => i.costo)) !== Math.round(d.total * 100) / 100) throw new Error("El total no coincide con la suma de las piezas.");
}

/** Carga o corrige el costo de un servicio que ya salió, total o por pieza. Lo que cotizó el proveedor queda para comparar. */
export async function guardarCostoServicio(solicitudId: string, d: DatosCosto, usuarioId: string): Promise<void> {
  validarCosto(d);
  const s = await exigirSolicitud(solicitudId);
  if (s.origen !== "servicio" || !s.servicio) throw new Error("Esa compra no es un servicio.");
  if (!s.servicio.remito) throw new Error("El costo se carga cuando las piezas ya salieron: antes, cargá la cotización.");
  const proveedorId = d.proveedorId || s.elegida?.proveedorId || (await proveedorDeDestino(db, s.servicio.remito.destino));
  if (!proveedorId) throw new Error(`Elegí el proveedor del servicio: «${s.servicio.remito.destino}» no está cargado en Proveedores.`);
  if (s.pagado > 0 && s.elegida && (s.elegida.moneda !== d.moneda || s.elegida.proveedorId !== proveedorId)) throw new Error("Ya hay pagos registrados: el proveedor y la moneda no se cambian.");
  if (s.pagado > d.total) throw new Error("El costo no puede ser menor a lo que ya se pagó.");
  const costoDe = d.porItem && new Map(d.porItem.map((i) => [i.id, i.costo]));
  if (costoDe && (costoDe.size !== s.servicio.items.length || s.servicio.items.some((i) => !costoDe.has(i.id)))) throw new Error("Las piezas de este remito cambiaron: actualizá la pantalla.");
  const total = Math.round(d.total * 100) / 100;
  const hoy = hoyISO();
  const tc = await tipoCambioPara(d.moneda, hoy);
  const valores = {
    proveedorId,
    cantidad: 1,
    precioUnitario: total,
    moneda: d.moneda,
    tipoCambio: tc?.valor ?? null,
    tipoCambioMoneda: tc?.moneda ?? null,
    tipoCambioFecha: tc?.fecha ?? null,
    tipoCambioFuente: tc?.fuente ?? null,
    fecha: hoy,
    usuarioId,
  };
  const costo = s.cotizaciones.find((c) => c.observaciones === OBS_COSTO);
  await db.transaction(async (tx) => {
    const id = costo
      ? (await tx.update(cotizacionCompra).set(valores).where(eq(cotizacionCompra.id, costo.id)).returning({ id: cotizacionCompra.id }))[0].id
      : (await tx.insert(cotizacionCompra).values({ solicitudId, observaciones: OBS_COSTO, ...valores }).returning({ id: cotizacionCompra.id }))[0].id;
    await tx.update(solicitudCompra).set({ cotizacionElegidaId: id }).where(eq(solicitudCompra.id, solicitudId));
    // Con sólo el total se borran los de cada pieza: eran del costo anterior.
    if (!costoDe) await tx.update(servicioItem).set({ costo: null }).where(eq(servicioItem.solicitudId, solicitudId));
    else for (const [itemId, costoItem] of costoDe) await tx.update(servicioItem).set({ costo: costoItem }).where(eq(servicioItem.id, itemId));
  });
}
