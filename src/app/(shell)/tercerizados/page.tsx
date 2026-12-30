import { Aviso } from "@/components/ui/Aviso";
import { PageHeader } from "@/components/ui/PageHeader";
import { PestanasTercerizados } from "@/components/ui/PestanasSecciones";
import Link from "next/link";
import { getProveedores, listarMovimientos } from "@/lib/data/logistica";
import { getPiezasAfueraTercerizado } from "@/lib/data/produccion";
import { OBS_VUELTA_TERCERIZADO } from "@/lib/data/compras";
import { AvisoProximos, type ProximoTercerizado } from "@/components/logistica/AvisoProximos";
import { TipoMovimientoSelect } from "@/components/TipoMovimientoSelect";
import { MovimientosTabla } from "@/components/MovimientosTabla";
import { VueltaRemito } from "@/components/logistica/VueltaRemito";
import { CostoServicio } from "@/components/logistica/CostoServicio";
import { faltaCostoPorPieza, itemsDeCosto, listarSolicitudes, type SolicitudDetalle } from "@/lib/data/gestion-compras";
import { getServiciosSinMandar } from "@/lib/data/servicios";
import { proveedorDe } from "@/lib/envios";
import { rutaPermitida } from "@/lib/nav";
import { capitalizar, formatearFecha, formatearImporte, plural } from "@/lib/formato";
import { fechaISO } from "@/lib/fecha";
import { ArmadoRemito, type SugerenciaProceso } from "@/components/logistica/ArmadoRemito";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { operacion, proceso, proveedor, proveedorServicio } from "@/lib/db/schema";
import { Icono } from "@/components/ui/Icono";
import type { MovimientoStock } from "@/lib/db/schema";
import { getUsuarioActual } from "@/lib/session";
import { getPlan } from "@/lib/planning/datos";
import { habilesEntre, sumarHabiles } from "@/lib/planning/calendario";
import { fechaCorta } from "@/components/v2/Plan";

export const dynamic = "force-dynamic";

/**
 * Servicios de terceros, gestionados como una compra (comentarios 28/12): cada envío es un servicio con su
 * proveedor, su costo y su pago. En el orden del circuito: mandar (con o sin cotización previa) → afuera →
 * vuelta con control → costo → pago. El remito, la salida y la vuelta son los de siempre. El egreso manual se sacó (devolución del socio:
 * "no se debería poder registrar un egreso, se autocarga cuando generás el
 * remito"); el ingreso suelto queda plegado al final para casos sin pedido.
 */
export default async function TercerizadosPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tipo?: string; ok?: string; error?: string; desde?: string }>;
}) {
  const { q, tipo, ok, error, desde } = await searchParams;
  const tipoFiltro = (tipo ?? "") as MovimientoStock["tipo"] | "";

  const [proveedores, enPasoTercerizado, movimientos, usuario, plan, solicitudes, sinMandar] = await Promise.all([
    getProveedores(),
    getPiezasAfueraTercerizado(),
    listarMovimientos(tipoFiltro || undefined),
    getUsuarioActual(),
    getPlan(),
    listarSolicitudes(),
    getServiciosSinMandar(),
  ]);
  const { resultado: r, entrada } = plan;
  const hoy = entrada.hoy;
  const tareaDe = new Map(r.tareas.map((t) => [t.clave, t]));
  const provPorNombre = new Map(proveedores.map((p) => [p.razonSocial.toLowerCase(), p]));
  const afuera = enPasoTercerizado
    .filter((a) => a.remito && a.afuera > 0)
    .map((a) => {
      const t = tareaDe.get(`${a.otPiezaId}::${a.operacionId}`);
      const vuelta = t?.finPlan ?? null;
      return { ...a, t, vuelta, atraso: vuelta && vuelta <= hoy && t?.estado !== "terminada" ? habilesEntre(vuelta, hoy, entrada.calendario) : 0, prov: a.remito ? provPorNombre.get(a.remito.destino.toLowerCase()) : undefined };
    })
    .sort((x, y) => y.atraso - x.atraso || (x.vuelta ?? "").localeCompare(y.vuelta ?? ""));
  // Para mandar, según el plan: paso anterior terminado, ordenadas por "mandar antes del…".
  const enTresDias = sumarHabiles(hoy, 3, entrada.calendario);
  const terc = r.tareas.filter((t) => t.tipo === "tercerizado" && !afuera.some((a) => a.otPiezaId === t.otPiezaId && a.operacionId === t.operacionId));
  const pronto = terc.filter((t) => t.estado === "liberada" && t.fechaPlan && t.fechaPlan <= enTresDias);
  // El proveedor habitual de cada proceso se propone solo al armar el remito; y cuántas piezas más llegan en 3 días.
  const habituales = await db
    .select({ proceso: proceso.nombre, proveedor: proveedor.razonSocial, plazo: proveedorServicio.plazoDias })
    .from(proveedorServicio)
    .innerJoin(proceso, eq(proceso.id, proveedorServicio.procesoId))
    .innerJoin(proveedor, eq(proveedor.id, proveedorServicio.proveedorId))
    .where(eq(proveedorServicio.habitual, true));
  const paraMandar = enPasoTercerizado.filter((a) => a.enPlanta > 0);
  // El proveedor de cada paso (de la hoja de ruta, reorganización 30/10 §6.2) manda sobre el habitual del proceso.
  const delPaso = paraMandar.length
    ? await db
        .select({ id: operacion.id, proveedor: proveedor.razonSocial, plazo: operacion.plazoTercerizadoDias })
        .from(operacion)
        .innerJoin(proveedor, eq(proveedor.id, operacion.proveedorId))
        .where(inArray(operacion.id, [...new Set(paraMandar.map((a) => a.operacionId))]))
    : [];
  // Tanda 2 (05/11): los proveedores que hacen cada servicio (Proveedores → servicios), para elegir de una lista.
  const quienHace = await db
    .select({ proceso: proceso.nombre, proveedor: proveedor.razonSocial })
    .from(proveedorServicio)
    .innerJoin(proceso, eq(proceso.id, proveedorServicio.procesoId))
    .innerJoin(proveedor, eq(proveedor.id, proveedorServicio.proveedorId));
  const elegiblesDe = (proc: string) => [...new Set(quienHace.filter((x) => x.proceso === proc).map((x) => x.proveedor))];
  // "Importante": lo que se estima que va a estar listo para mandar en las próximas dos semanas.
  const enDosSemanas = sumarHabiles(hoy, 10, entrada.calendario);
  const proximos: ProximoTercerizado[] = terc
    .filter((t) => t.estado === "liberada" && t.fechaPlan && t.fechaPlan <= enDosSemanas)
    .sort((a, b) => (a.fechaPlan ?? "").localeCompare(b.fechaPlan ?? ""))
    .map((t) => ({ clave: t.clave, servicio: t.paso, pieza: t.piezaNombre.charAt(0).toUpperCase() + t.piezaNombre.slice(1), cantidad: t.cantidad, orden: t.proyectoCodigo, fechaTexto: fechaCorta(t.fechaPlan!, hoy) }));
  const sugerencias: Record<string, SugerenciaProceso> = {};
  for (const a of paraMandar) {
    const h = habituales.find((x) => x.proceso === a.procesoNombre);
    // Si todas las piezas de ese proceso tienen el mismo proveedor en su paso, se propone ése.
    const grupo = paraMandar.filter((x) => x.procesoNombre === a.procesoNombre).map((x) => delPaso.find((d) => d.id === x.operacionId));
    const propio = grupo.every((d) => d && d.proveedor === grupo[0]?.proveedor) ? grupo[0] : undefined;
    sugerencias[a.procesoNombre] = { proveedor: propio?.proveedor ?? h?.proveedor ?? null, plazo: propio ? (propio.plazo ?? h?.plazo ?? null) : (h?.plazo ?? null), proximas: pronto.filter((t) => t.paso === a.procesoNombre).length, elegibles: elegiblesDe(a.procesoNombre) };
  }

  // Los servicios, por paso. Lo que está afuera sale de los remitos; el resto, de la gestión como compra.
  const servicios = solicitudes.filter((s) => s.servicio && s.estado !== "anulada");
  const cotizando = servicios.filter((s) => !s.servicio!.remito);
  const remitosAfuera = [...Map.groupBy(afuera, (a) => a.remito!.id)].map(([id, piezas]) => ({ id, piezas, remito: piezas[0].remito!, servicio: servicios.find((s) => s.remitoId === id) ?? null }));
  const idsAfuera = new Set(remitosAfuera.map((g) => g.id));
  const volvieron = servicios.filter((s) => s.servicio!.remito && !idsAfuera.has(s.servicio!.remito.id));
  const sinCosto = volvieron.filter((s) => !s.elegida);
  const sinPagar = volvieron.filter((s) => (s.saldo ?? 0) > 0);
  const opciones = proveedores.map((p) => ({ id: p.id, nombre: p.razonSocial }));
  const veCompras = rutaPermitida(usuario.rol, "/compras");
  const pasos = [
    { id: "mandar", titulo: "Listas para mandar", n: paraMandar.length },
    { id: "cotizando", titulo: "Cotizándose", n: cotizando.length },
    { id: "esperando", titulo: "En el proveedor", n: remitosAfuera.length },
    { id: "costo", titulo: "Volvieron, falta el costo", n: sinCosto.length },
    { id: "pagar", titulo: "Falta pagar", n: sinPagar.length },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        titulo="Tercerizados"
        descripcion="Servicios de terceros (Cromado, Pavonado, Anodizado…), gestionados como una compra: se cotizan si hace falta, las piezas salen con remito, vuelven con su control y se carga el costo y el pago."
      >
        <PestanasTercerizados actual="/tercerizados" />
      </PageHeader>

      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      <ol className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {pasos.map((p, i) => (
          <li key={p.id}>
            <a href={`#${p.id}`} className={`tarjeta block px-3 py-2.5 h-full hover:border-accent ${p.n > 0 ? "" : "opacity-60"}`}>
              <div className="text-[11px] font-semibold text-foreground-muted">PASO {i + 1}</div>
              <div className="text-2xl font-semibold tabular-nums">{p.n}</div>
              <div className="text-xs leading-tight">{p.titulo}</div>
            </a>
          </li>
        ))}
      </ol>

      <AvisoProximos proximos={proximos} />

      <div id="mandar" className="scroll-mt-6">
        <h2 className="text-lg font-semibold mb-1">Para mandar — armar remito</h2>
        <p className="text-sm text-foreground-muted mb-2">Elegí el servicio: aparecen las piezas que ya están listas para mandar y los proveedores que lo hacen. Podés mandarlas directo con el remito o pedir cotización primero.</p>
        <ArmadoRemito
          usuarioNombre={usuario.nombre}
          sugerencias={sugerencias}
          proveedores={proveedores.map((p) => p.razonSocial)}
          paraMandar={paraMandar.map((a) => ({
            mandarAntes: tareaDe.get(`${a.otPiezaId}::${a.operacionId}`)?.inicioMasTardio ?? null,
            mandarAntesTexto: tareaDe.get(`${a.otPiezaId}::${a.operacionId}`) ? fechaCorta(tareaDe.get(`${a.otPiezaId}::${a.operacionId}`)!.inicioMasTardio, hoy) : null,
            atrasada: (tareaDe.get(`${a.otPiezaId}::${a.operacionId}`)?.inicioMasTardio ?? "9999") < hoy,
            enServicio: sinMandar.get(a.otPiezaId)?.numero ?? null,
            otPiezaId: a.otPiezaId,
            otPiezaCodigo: a.otPiezaCodigo,
            piezaId: a.piezaId,
            piezaCodigo: a.piezaCodigo,
            piezaNombre: a.piezaNombre,
            procesoNombre: a.procesoNombre,
            cantidad: a.enPlanta,
          }))}
        />
      </div>

      {cotizando.length > 0 && (
        <Bloque id="cotizando" titulo={`Cotizándose (${cotizando.length})`} ayuda="Todavía no salieron. Al hacer el remito con esas piezas, el servicio pasa solo al proveedor.">
          <ListaServicios servicios={cotizando} href={veCompras ? (s) => `/compras/${s.id}` : null} accion="Ver cotizaciones" />
        </Bloque>
      )}

      <Bloque id="esperando" titulo={`En el proveedor (${remitosAfuera.length})`} ayuda="Al registrar la vuelta con control OK, la pieza pasa sola a su siguiente paso. El costo se puede cargar en ese momento o después.">
        {remitosAfuera.length === 0 ? (
          <p className="text-sm text-foreground-muted">No hay piezas afuera en este momento.</p>
        ) : (
          <div className="space-y-3">
            {remitosAfuera.map((g) => {
              const vuelta = g.piezas.map((a) => a.vuelta).filter((x): x is string => !!x).sort().at(-1) ?? null;
              const atraso = Math.max(...g.piezas.map((a) => a.atraso));
              const faltan = !vuelta ? null : atraso > 0 ? -atraso : habilesEntre(hoy, vuelta, entrada.calendario);
              const prov = g.piezas[0].prov;
              return (
                <section key={g.id} className={`tarjeta p-4 space-y-2 ${atraso > 0 ? "bg-rojo-tenue" : ""}`}>
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div>
                      <h3 className="font-semibold">{g.remito.destino}</h3>
                      <p className="text-xs text-foreground-muted">
                        Salió el {formatearFecha(fechaISO(g.remito.fecha))} ·{" "}
                        <Link href={`/remitos/${g.id}`} className="text-accent hover:underline">
                          Remito Nº {g.remito.numero}
                        </Link>
                        {g.servicio && veCompras && (
                          <>
                            {" · "}
                            <Link href={`/compras/${g.servicio.id}`} className="text-accent hover:underline">
                              Servicio Nº {g.servicio.numero}
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      {vuelta && faltan !== null && (
                        <span className="text-right">
                          Vuelta prevista: {fechaCorta(vuelta, hoy)}
                          <span className={`block text-xs font-semibold ${faltan < 0 ? "text-rojo-fg" : faltan <= 1 ? "text-naranja-fg" : "text-verde-fg"}`}>
                            {faltan < 0 ? `${plural(-faltan, "día")} de atraso` : faltan === 0 ? "vuelve hoy" : faltan === 1 ? "falta 1 día" : `faltan ${faltan} días`}
                          </span>
                        </span>
                      )}
                      {prov?.telefono && (
                        <>
                          <a href={`https://wa.me/${prov.telefono.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className="text-accent" aria-label={`WhatsApp a ${prov.razonSocial}`} title="WhatsApp">
                            <Icono nombre="whatsapp" className="w-4 h-4" />
                          </a>
                          <a href={`tel:${prov.telefono}`} className="text-accent" aria-label={`Llamar a ${prov.razonSocial}`} title="Llamar">
                            <Icono nombre="telefono" className="w-4 h-4" />
                          </a>
                        </>
                      )}
                      {prov?.email && (
                        <a href={`mailto:${prov.email}`} className="text-accent" aria-label={`Mail a ${prov.razonSocial}`} title="Mail">
                          <Icono nombre="mail" className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </div>
                  <VueltaRemito
                    key={g.piezas.map((a) => `${a.otPiezaId}:${a.cantidadRecibida}`).join() + (g.servicio?.cotizacionElegidaId ?? "")}
                    remitoId={g.id}
                    items={g.servicio ? itemsDeCosto(g.servicio.servicio!) : []}
                    proveedores={opciones}
                    proveedorSugerido={proveedorDe(proveedores, g.remito.destino)}
                    costo={g.servicio?.elegida ? { proveedorId: g.servicio.elegida.proveedorId, total: g.servicio.elegida.importe.total, moneda: g.servicio.elegida.moneda } : null}
                    piezas={g.piezas.map((a) => ({
                      otPiezaId: a.otPiezaId,
                      operacionId: a.operacionId,
                      nombre: capitalizar(a.piezaNombre),
                      codigo: a.piezaCodigo,
                      otPiezaCodigo: a.otPiezaCodigo,
                      // Compras gestiona los envíos pero no entra al detalle de las órdenes (§5.1).
                      href: usuario.rol === "compras" ? null : `/ot/${a.otMaquinaId}/pieza/${a.otPiezaId}`,
                      proceso: a.procesoNombre,
                      enviadas: a.cantidadEnviada,
                      volvieron: a.cantidadRecibida,
                      aviso: a.t?.tarde ? "vuelve después de su fecha límite" : null,
                    }))}
                  />
                </section>
              );
            })}
          </div>
        )}
      </Bloque>

      {sinCosto.length > 0 && (
        <Bloque id="costo" titulo={`Volvieron, falta el costo (${sinCosto.length})`} ayuda="Cargalo cuando llegue la factura: entra en Gastos futuros y en el informe de la orden.">
          <div className="space-y-3">
            {sinCosto.map((s) => (
              <section key={s.id} className="tarjeta p-4 space-y-2">
                <TituloServicio s={s} />
                <CostoServicio remitoId={s.servicio!.remito!.id} items={itemsDeCosto(s.servicio!)} proveedores={opciones} actual={null} proveedorSugerido={proveedorDe(proveedores, s.servicio!.remito!.destino)} />
              </section>
            ))}
          </div>
        </Bloque>
      )}

      {sinPagar.length > 0 && (
        <Bloque id="pagar" titulo={`Falta pagar (${sinPagar.length})`} ayuda="Volvieron y tienen el costo cargado. Están en Compras → Gastos futuros hasta que se registre el pago.">
          <ListaServicios servicios={sinPagar} href={veCompras ? (s) => `/compras/${s.id}` : null} accion="Registrar pago" />
        </Bloque>
      )}

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 className="text-lg font-semibold">Movimientos</h2>
          <form className="flex flex-wrap items-center gap-2">
            {q && <input type="hidden" name="q" value={q} />}
            <label className="text-xs text-foreground-muted flex items-center gap-1">
              Desde
              <input type="date" name="desde" defaultValue={desde ?? ""} className="input text-xs py-1 w-36" />
            </label>
            <TipoMovimientoSelect valorActual={tipo ?? ""} />
            <button className="btn-secundario btn-sm">Filtrar</button>
          </form>
        </div>
        {/* Tanda 2 (05/11): acá sólo salidas a terceros (con remito) y sus vueltas; el resto del stock está en Stock → Movimientos. */}
        <MovimientosTabla movimientos={movimientos.filter((m) => (m.remitoId || m.observacion?.startsWith(OBS_VUELTA_TERCERIZADO)) && (!desde || new Date(m.fecha).toISOString().slice(0, 10) >= desde))} />
      </div>

    </div>
  );
}

function Bloque({ id, titulo, ayuda, children }: { id: string; titulo: string; ayuda: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6">
      <h2 className="text-lg font-semibold mb-1">{titulo}</h2>
      <p className="text-sm text-foreground-muted mb-2">{ayuda}</p>
      {children}
    </section>
  );
}

function TituloServicio({ s }: { s: SolicitudDetalle }) {
  const r = s.servicio!.remito;
  return (
    <div className="text-sm">
      <div className="font-medium">{s.descripcion}</div>
      <div className="text-xs text-foreground-muted">
        Servicio Nº {s.numero}
        {r && (
          <>
            {" · "}
            {r.destino} ·{" "}
            <Link href={`/remitos/${r.id}`} className="text-accent hover:underline">
              Remito Nº {r.numero}
            </Link>
          </>
        )}
      </div>
      <div className="text-xs text-foreground-muted">{s.servicio!.items.map((i) => `${i.descripcion} × ${i.cantidad}`).join(" · ")}</div>
      {r && faltaCostoPorPieza(s) && (
        <div className="text-xs text-naranja-fg">
          Falta el costo por pieza ·{" "}
          <Link href={`/remitos/${r.id}`} className="text-accent hover:underline">
            Cargarlo
          </Link>
        </div>
      )}
    </div>
  );
}

function ListaServicios({ servicios, href, accion }: { servicios: SolicitudDetalle[]; href: ((s: SolicitudDetalle) => string) | null; accion: string }) {
  return (
    <ul className="tarjeta divide-y divide-border">
      {servicios.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <div className="flex-1 min-w-60">
            <TituloServicio s={s} />
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-right">
              {s.elegida ? (
                <>
                  <strong>{formatearImporte(s.saldo, s.elegida.moneda)}</strong>
                  <span className="block text-xs text-foreground-muted">{s.elegida.proveedorNombre}</span>
                </>
              ) : (
                <span className="text-xs text-foreground-muted">{s.cotizaciones.length ? plural(s.cotizaciones.length, "cotización", "cotizaciones") : "Sin cotizaciones"}</span>
              )}
            </span>
            {href && (
              <Link href={href(s)} className="btn-secundario btn-sm">
                {accion} →
              </Link>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
