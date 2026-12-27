import Link from "next/link";
import { Suspense } from "react";
import { EsqueletoBloques } from "@/components/ui/EsqueletoBloques";
import { notFound } from "next/navigation";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { otMaquina, otConjunto, otPieza, pieza, conjunto, configuracion, cliente, proyectoEvento, usuario, pedidoCompra, proveedor } from "@/lib/db/schema";
import { getPlan } from "@/lib/planning/datos";
import { habilesEntre } from "@/lib/planning/calendario";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso } from "@/components/ui/Aviso";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { Holgura, fechaCorta, Estimado, CausaRaiz, textoCausa } from "@/components/v2/Plan";
import { EstadoPiezaChip } from "@/components/v2/EstadoPieza";
import { estadoDePieza, type EstadoDePieza, type EstadoVisible } from "@/lib/estado-pieza";
import { getEsperaMaterialDeOrden, getNoComprarDeOrden } from "@/lib/data/gestion-compras";
import { controlaMateriaPrima } from "@/lib/data/materia-prima";
import { getProveedoresAfuera, getPasosInformativos } from "@/lib/data/orden-detalle";
import { tildarPasoInformativoAction, eliminarOrdenAction } from "@/app/actions/orden";
import { getUsuarioActual } from "@/lib/session";
import { CierreOrden } from "@/components/orden/CierreOrden";
import { AvisosRuta } from "@/components/orden/AvisosRuta";
import { Etiqueta } from "@/components/ui/Etiqueta";
import { capitalizar, diasHabiles, numero, plural } from "@/lib/formato";
import { textoPedido } from "@/lib/asistente";
import { activarProyectoAction, pausarProyectoAction } from "@/app/actions/v2";
import type { Causa } from "@/lib/planning/motor";

export const dynamic = "force-dynamic";

const TIPO = { maquina: "Máquina", repuesto: "Repuesto", stock: "Stock" } as const;

/** "4 meses" / "8 semanas" / "30 días" → fecha de emisión + ese plazo, como sugerencia (no se aplica sola). */
function sugerirEntrega(emision: Date | null, plazo: string | null): string {
  const d = new Date(emision ?? new Date());
  const m = /(\d+)\s*(mes|semana|d[ií]a)/i.exec(plazo ?? "");
  if (m) {
    const k = Number(m[1]);
    if (m[2].toLowerCase().startsWith("mes")) d.setMonth(d.getMonth() + k);
    else if (m[2].toLowerCase().startsWith("semana")) d.setDate(d.getDate() + 7 * k);
    else d.setDate(d.getDate() + k);
  } else d.setMonth(d.getMonth() + 3);
  return d.toISOString().slice(0, 10);
}

// Un estado por pieza, de cinco (simplificación §4.2): lo que frena primero.
const ORDEN_ESTADO: EstadoVisible[] = ["trabada", "falta_material", "por_enviar", "afuera", "en_curso", "lista", "terminada", "no_se_compra"];
const LABEL_ESTADO: Record<EstadoVisible, string> = { trabada: "Trabadas", falta_material: "Falta material", afuera: "Afuera", en_curso: "En curso", lista: "Listas", terminada: "Terminadas", no_se_compra: "No se compran", por_enviar: "Por enviar" };

type PiezaOrden = { id: string; otConjuntoId: string; nombre: string; cant: number; e: EstadoDePieza; informativo?: { operacionId: string; nombre: string } | null };

/** Una pieza con su estado y su paso actual. El margen se muestra sólo si es urgente o está atrasada. */
function FilaPieza({ x, hoy, volver }: { x: PiezaOrden; hoy: string; volver: string }) {
  const a = x.e.actual;
  return (
    <li className="flex flex-wrap items-center gap-2 text-xs">
      <span className="font-medium">
        {capitalizar(x.nombre)} × {numero(x.cant)}
      </span>
      <EstadoPiezaChip estado={x.e.estado} />
      {x.e.motivo && <span className={x.e.estado === "trabada" ? "text-rojo-fg" : "text-foreground-muted"}>{x.e.motivo}</span>}
      {a && x.e.estado !== "terminada" && x.e.estado !== "no_se_compra" && (
        <span className="text-foreground-muted">
          paso {a.posicion}/{a.totalPasos}: {a.paso}
          {a.fechaPlan ? ` · plan ${fechaCorta(a.fechaPlan, hoy)}` : ""}
        </span>
      )}
      {a && (a.nivel === "atrasada" || a.nivel === "urgente") && <Holgura nivel={a.nivel} dias={a.holgura} corto />}
      {/* Sin control de materia prima (§2.2) el paso de Compras es informativo: se tilda cuando está. */}
      {x.informativo && (
        <form action={tildarPasoInformativoAction} className="inline">
          <input type="hidden" name="otPiezaId" value={x.id} />
          <input type="hidden" name="operacionId" value={x.informativo.operacionId} />
          <input type="hidden" name="volver" value={volver} />
          <button className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-foreground-muted hover:text-foreground hover:border-accent" title="Paso informativo: no frena la pieza">
            <span aria-hidden>☐</span> {x.informativo.nombre}
          </button>
        </form>
      )}
    </li>
  );
}

type Params = { ok?: string; error?: string; temprana?: string; entrega?: string; prioridad?: string; causas?: string; quitar?: string; descartarVariantes?: string };

/**
 * Detalle de una orden. Carga por bloques (simplificación §4.6): el encabezado sale de una consulta
 * rápida y se muestra enseguida; lo que depende del plan aparece cuando el plan está listo.
 */
export default async function ProyectoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Params> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [[fila], eventos, yo] = await Promise.all([
    db
      .select({ m: otMaquina, config: configuracion.nombre, cliente: cliente.razonSocial })
      .from(otMaquina)
      .leftJoin(configuracion, eq(configuracion.id, otMaquina.configuracionId))
      .leftJoin(cliente, eq(cliente.id, otMaquina.clienteId))
      .where(eq(otMaquina.id, id)),
    db.select({ e: proyectoEvento, nombre: usuario.nombre }).from(proyectoEvento).leftJoin(usuario, eq(usuario.id, proyectoEvento.usuarioId)).where(eq(proyectoEvento.otMaquinaId, id)).orderBy(desc(proyectoEvento.fecha)),
    getUsuarioActual(),
  ]);
  if (!fila) notFound();
  const m = fila.m;
  const tipo = TIPO[m.destino as keyof typeof TIPO] ?? m.destino;
  const cerrada = m.estadoProyecto === "terminado" || m.estadoProyecto === "entregado";

  const header = (
    <PageHeader
      migas={[{ href: "/proyectos", label: "Órdenes" }, { label: m.codigo }]}
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          {m.codigo}
          <span className="badge-estado bg-surface-muted text-foreground">{tipo}</span>
          {textoPedido(m) && <span className="badge-estado bg-surface-muted text-foreground">{textoPedido(m)}</span>}
          {cerrada && <span className={`badge-estado ${m.estadoProyecto === "entregado" ? "bg-verde text-white" : "bg-verde-bg text-verde-fg"}`}>{m.estadoProyecto === "entregado" ? "Entregada" : "Terminada"}</span>}
          {m.esDemo && <span className="badge-estado bg-demo-bg text-demo-fg">demo</span>}
          {m.prioridad === "alta" && <span className="badge-estado badge-alerta">Prioridad alta</span>}
          {/* Comprometida antes de la fecha más temprana (simplificación §3): queda marcada desde el inicio. */}
          {!cerrada && eventos.some(({ e }) => e.texto.includes("en riesgo desde el inicio")) && <span className="badge-estado bg-naranja-bg text-naranja-fg">En riesgo desde el inicio</span>}
        </span>
      }
      descripcion={[fila.cliente, fila.config, m.tipo === "suelta" ? m.numeroSerie : `Serie ${m.numeroSerie}`].filter(Boolean).join(" · ")}
      acciones={
        <>
          {/* Reunión 23/12: una orden cerrada es historia; lo de fabricación queda en el segundo nivel, abajo. */}
          {!cerrada && (
            <>
              <Link href={`/ot/${m.id}/que-hace-falta`} className="btn">
                Ver qué hace falta
              </Link>
              <Link href={`/ot/${m.id}`} className="btn-secundario">
                Detalle de la orden
              </Link>
              {/* Tanda 2 (05/11): cómo viene cada pieza en su hoja de ruta, para imprimir. */}
              <Link href={`/proyectos/${m.id}/informe`} className="btn-secundario">
                Informe para imprimir
              </Link>
              {/* Reunión 23/12: antes del cierre la lista de partes la imprime sólo ingeniería. */}
              {yo.rol === "ingenieria" && (
                <Link href={`/proyectos/${m.id}/lista-de-partes`} className="btn-secundario">
                  Lista de partes
                </Link>
              )}
            </>
          )}
          {/* Prueba 1 (05/11): eliminar una orden, sólo dirección. */}
          {yo.rol === "direccion" && (
            <form action={eliminarOrdenAction}>
              <input type="hidden" name="otMaquinaId" value={m.id} />
              <ConfirmarBoton
                mensaje={`¿Eliminar la orden ${m.codigo}? Se borra con todo lo que tiene cargado (piezas, tareas, registros del taller, reservas y pedidos a Compras). No se puede deshacer.`}
                className="btn-peligro"
              >
                Eliminar orden
              </ConfirmarBoton>
            </form>
          )}
        </>
      }
    />
  );

  return (
    <div className="space-y-6">
      {header}
      <Suspense fallback={<EsqueletoBloques />}>
        <CuerpoOrden id={id} sp={sp} fila={fila} eventos={eventos} puedeCerrar={yo.rol === "taller"} />
      </Suspense>
    </div>
  );
}

type FilaOrden = { m: typeof otMaquina.$inferSelect; config: string | null; cliente: string | null };
type Evento = { e: typeof proyectoEvento.$inferSelect; nombre: string | null };

async function CuerpoOrden({ id, sp, fila, eventos, puedeCerrar }: { id: string; sp: Params; fila: FilaOrden; eventos: Evento[]; puedeCerrar: boolean }) {
  const { ok, error, temprana, entrega: entregaPedida, prioridad: prioridadPedida, causas: causasTexto, quitar, descartarVariantes } = sp;
  const plan = await getPlan();
  const m = fila.m;
  const p = plan.resultado.proyectos.find((x) => x.id === id);
  const cal = plan.entrada.calendario;
  const hoy = plan.entrada.hoy;

  // ── Terminada (fallas 26/11): con el cierre registrado sale del plan; se ve el cierre y el detalle ──
  if (m.estadoProyecto === "terminado" || m.estadoProyecto === "entregado") {
    return (
      <div className="space-y-6 max-w-4xl">
        {ok && <Aviso tipo="ok">{ok}</Aviso>}
        {error && <Aviso tipo="error">{error}</Aviso>}
        {/* Reunión 23/12: primero el control, la observación y la entrega; la fabricación, en un segundo nivel. */}
        <CierreOrden otMaquinaId={id} puedeRegistrar={puedeCerrar} />
        <section className="tarjeta p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Detalle de fabricación</h2>
            <p className="text-sm text-foreground-muted">Las piezas de la orden, sus pasos y los tiempos.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/ot/${id}`} className="btn-secundario btn-sm">
              Ver las piezas
            </Link>
            <Link href={`/proyectos/${id}/informe`} className="btn-secundario btn-sm">
              Informe para imprimir
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // ── Borrador: activar ──────────────────────────────────────────────────
  if (!p) {
    const piezas = await db
      .select({
        id: otPieza.id,
        codigo: pieza.codigo,
        variante: pieza.variante,
        material: pieza.material,
        nombre: pieza.nombre,
        cant: otPieza.cantidadAFabricar,
        necesaria: otPieza.cantidadNecesaria,
        otConjuntoId: otPieza.otConjuntoId,
        conjunto: conjunto.nombre,
        conjuntoCodigo: conjunto.codigo,
      })
      .from(otPieza)
      .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
      .innerJoin(conjunto, eq(conjunto.id, otConjunto.conjuntoId))
      .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
      .where(eq(otConjunto.otMaquinaId, id));
    // Comentarios 04/12: un código con varias variantes (V1, V2…) en el mismo conjunto: hay que elegir cuál lleva.
    const gruposVariante = [...Map.groupBy(piezas.filter((x) => x.variante && x.necesaria > 0), (x) => `${x.otConjuntoId}__${x.codigo}`)].filter(([, xs]) => xs.length > 1);
    const enGrupo = new Set(gruposVariante.flatMap(([, xs]) => xs.map((x) => x.id)));
    const aFabricar = piezas.filter((x) => x.cant > 0 && !enGrupo.has(x.id));
    const porConjunto = new Map<string, typeof aFabricar>();
    for (const x of aFabricar) porConjunto.set(`${x.conjuntoCodigo} ${x.conjunto}`, [...(porConjunto.get(`${x.conjuntoCodigo} ${x.conjunto}`) ?? []), x]);
    return (
      <div className="space-y-6 max-w-4xl">
        {error && <Aviso tipo="error">{error}</Aviso>}
        {temprana && entregaPedida && (
          // Plan factible (§1.4): antes de activar con una fecha que no llega, se pregunta.
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-label="La fecha no llega">
            <Link href={`/proyectos/${id}`} className="absolute inset-0 bg-black/30" aria-label="Cerrar" />
            <div className="relative tarjeta max-w-lg w-full p-6 space-y-4">
              <h2 className="text-lg font-bold">Con los plazos actuales, la entrega más temprana es el {fechaCorta(temprana, hoy)}.</h2>
              <p>¿Mantenés el {fechaCorta(entregaPedida, hoy)} o la cambiás?</p>
              {(() => {
                let lista: Causa[] = [];
                try {
                  lista = JSON.parse(causasTexto ?? "[]");
                } catch {}
                return lista.length ? (
                  <div>
                    <div className="text-sm font-semibold mb-1">Por qué no llega:</div>
                    <ul className="text-sm list-disc pl-5 space-y-1">
                      {lista.map((c, i) => (
                        <li key={i}>{capitalizar(textoCausa(c, hoy).texto)}.</li>
                      ))}
                    </ul>
                  </div>
                ) : null;
              })()}
              <div className="flex flex-wrap gap-2 justify-end">
                {[entregaPedida, temprana].map((f, i) => (
                  <form key={f} action={activarProyectoAction}>
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="fechaEntrega" value={f} />
                    <input type="hidden" name="prioridad" value={prioridadPedida ?? "normal"} />
                    <input type="hidden" name="quitar" value={quitar ?? ""} />
                    <input type="hidden" name="descartarVariantes" value={descartarVariantes ?? ""} />
                    <input type="hidden" name="confirmado" value="1" />
                    <button className={i === 0 ? "btn-secundario" : "btn"}>{i === 0 ? `Mantener el ${fechaCorta(f, hoy)}` : `Cambiar al ${fechaCorta(f, hoy)}`}</button>
                  </form>
                ))}
              </div>
            </div>
          </div>
        )}
        {m.estadoProyecto === "pausado" ? (
          <form action={pausarProyectoAction} className="tarjeta p-5 space-y-3">
            <input type="hidden" name="id" value={m.id} />
            <input type="hidden" name="pausar" value="0" />
            <Aviso tipo="atencion">Esta orden está pausada: sus tareas no entran en el plan.</Aviso>
            <button className="btn">Reactivar la orden</button>
          </form>
        ) : (
          <form action={activarProyectoAction} className="tarjeta p-5 space-y-4">
            <input type="hidden" name="id" value={m.id} />
            <div>
              <h2 className="text-lg font-semibold">Activar la orden</h2>
              <p className="text-sm text-foreground-muted">
                Al activarlo el sistema arma todas las tareas y compras con fecha, a partir de la entrega. Hasta entonces es un borrador.
              </p>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="block">
                <span className="etiqueta">Fecha de entrega comprometida *</span>
                <input type="date" name="fechaEntrega" required defaultValue={m.fechaEntrega ?? sugerirEntrega(m.fechaEmision, m.plazoEntrega)} className="input" />
                {m.plazoEntrega && <span className="text-xs text-foreground-muted">Sugerida: emisión + &ldquo;{m.plazoEntrega}&rdquo;. Confirmala.</span>}
              </label>
              <label className="block">
                <span className="etiqueta">Prioridad</span>
                <select name="prioridad" defaultValue={m.prioridad} className="input">
                  <option value="normal">Normal</option>
                  <option value="alta">Alta (desempata cuando compite por un centro)</option>
                </select>
              </label>
              <div>
                <span className="etiqueta">Cubiertas con stock</span>
                <p className="text-sm">
                  {piezas.filter((x) => !enGrupo.has(x.id)).length - aFabricar.length} de {piezas.filter((x) => !enGrupo.has(x.id)).length} piezas ya están en el almacén y no generan tareas.
                </p>
              </div>
            </div>
            {gruposVariante.length > 0 && (
              <div className="border border-accent rounded-lg p-3 space-y-3">
                <div>
                  <div className="text-sm font-semibold">¿Qué variante lleva esta orden?</div>
                  <p className="text-xs text-foreground-muted">Estas piezas tienen más de una variante (mismo código y plano, otro material). Elegí una por pieza.</p>
                </div>
                {gruposVariante.map(([clave, xs]) => (
                  <fieldset key={clave} className="text-sm">
                    <legend className="font-medium">
                      {capitalizar(xs[0].nombre)} <span className="font-mono text-xs text-foreground-muted">{xs[0].codigo}</span>{" "}
                      <span className="text-xs text-foreground-muted">· {xs[0].conjuntoCodigo} {xs[0].conjunto}</span>
                    </legend>
                    <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1">
                      {xs
                        .sort((a, b) => (a.variante ?? "").localeCompare(b.variante ?? ""))
                        .map((x) => (
                          <label key={x.id} className="flex items-center gap-2">
                            <input type="radio" name={`variante__${clave}`} value={x.id} required className="accent-accent" />
                            <span>
                              <b>{x.variante}</b>
                              {x.material ? ` · ${x.material}` : ""}
                            </span>
                          </label>
                        ))}
                    </div>
                  </fieldset>
                ))}
              </div>
            )}
            {aFabricar.length > 0 && (
              <details className="border border-border rounded-lg p-3">
                <summary className="cursor-pointer text-sm font-semibold">Elegir variantes: destildá las piezas que este pedido no lleva ({aFabricar.length} a fabricar)</summary>
                <div className="grid sm:grid-cols-2 gap-x-6 gap-y-3 mt-3 max-h-96 overflow-y-auto">
                  {[...porConjunto].map(([c, ps]) => (
                    <div key={c}>
                      <div className="text-xs font-semibold text-foreground-muted mb-1">{c}</div>
                      {ps.map((x) => (
                        <label key={x.id} className="flex items-center gap-2 text-sm py-0.5">
                          <input type="checkbox" name="quitarOtPiezaId" value={x.id} className="accent-rojo" />
                          <span>
                            {x.nombre} × {x.cant} <span className="text-xs text-foreground-muted">{x.codigo}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-foreground-muted mt-2">Tildado = no lo lleva este pedido (por ejemplo, otra variante del Cabezal).</p>
              </details>
            )}
            <ConfirmarBoton mensaje="¿Activar la orden? Se generan sus tareas y compras con fecha.">Activar la orden</ConfirmarBoton>
          </form>
        )}
      </div>
    );
  }

  // ── Activo ─────────────────────────────────────────────────────────────
  const tareas = plan.resultado.tareas.filter((t) => t.proyectoId === id);
  const [filasPiezas, esperaMaterial, llegadas, noComprar, controlaMP, proveedoresAfuera, informativos] = await Promise.all([
    db
      .select({ id: otPieza.id, otConjuntoId: otPieza.otConjuntoId, nombre: pieza.nombre, cant: otPieza.cantidadAFabricar, necesaria: otPieza.cantidadNecesaria, conjunto: conjunto.nombre, conjuntoCodigo: conjunto.codigo, clase: pieza.clase, tipoPieza: pieza.tipo })
      .from(otPieza)
      .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
      .innerJoin(conjunto, eq(conjunto.id, otConjunto.conjuntoId))
      .innerJoin(pieza, eq(pieza.id, otPieza.piezaId))
      .where(eq(otConjunto.otMaquinaId, id)),
    getEsperaMaterialDeOrden(id),
    db
      .select({ id: pedidoCompra.id, otPiezaId: pedidoCompra.otPiezaId, recibidoAt: pedidoCompra.recibidoAt, cantidad: pedidoCompra.cantidad, proveedor: proveedor.razonSocial })
      .from(pedidoCompra)
      .innerJoin(otPieza, eq(otPieza.id, pedidoCompra.otPiezaId))
      .innerJoin(otConjunto, eq(otConjunto.id, otPieza.otConjuntoId))
      .leftJoin(proveedor, eq(proveedor.id, pedidoCompra.proveedorId))
      .where(and(eq(otConjunto.otMaquinaId, id), isNotNull(pedidoCompra.recibidoAt))),
    getNoComprarDeOrden(id),
    controlaMateriaPrima(),
    getProveedoresAfuera(id),
    getPasosInformativos(id),
  ]);
  const compraDePieza = new Map(plan.resultado.compras.filter((c) => c.proyectoId === id).map((c) => [c.otPiezaId, c]));
  // Sin control de materia prima (§2.2/§2.5) los artículos comerciales no son piezas con estado: se ven en las
  // compras de la orden.
  const soloCompras = (id: string) => {
    const ts = tareas.filter((t) => t.otPiezaId === id);
    return ts.length > 0 && ts.every((t) => t.tipo === "compras");
  };
  const esComercial = (x: (typeof filasPiezas)[number]) => x.clase !== "fabricada" || x.tipoPieza === "comprada" || soloCompras(x.id);
  const piezasOrden: PiezaOrden[] = filasPiezas
    .filter((x) => x.cant > 0 && (controlaMP || !esComercial(x)))
    .map((x) => ({
      ...x,
      e: estadoDePieza(tareas.filter((t) => t.otPiezaId === x.id), compraDePieza.get(x.id), esperaMaterial.get(x.id), noComprar.has(x.id), proveedoresAfuera.get(x.id)),
      informativo: controlaMP ? null : (informativos.get(x.id) ?? null),
    }));
  // Las que ya tienen material y esperan que el jefe de planta las mande (las otras esperan el material).
  const porEnviar = piezasOrden.filter((x) => x.e.estado === "por_enviar").length;
  const cuenta = (ps: PiezaOrden[]) => Object.fromEntries(ORDEN_ESTADO.map((e) => [e, ps.filter((x) => x.e.estado === e).length])) as Record<EstadoVisible, number>;

  // ── Pieza o conjunto suelto: pantalla simple (simplificación §4.1) ─────
  if (m.tipo === "suelta") {
    const comprasOrden = plan.resultado.compras.filter((c) => c.proyectoId === id);
    const nombreDe = new Map(filasPiezas.map((x) => [x.id, x.nombre]));
    // Qué y cuánto (§4.1): la pieza con su cantidad, o el conjunto.
    const que =
      m.alcance === "pieza" && filasPiezas[0]
        ? `${capitalizar(filasPiezas[0].nombre)} × ${numero(filasPiezas[0].necesaria)}`
        : m.alcance === "conjunto" && filasPiezas[0]
          ? `Conjunto ${filasPiezas[0].conjuntoCodigo} ${filasPiezas[0].conjunto}`
          : m.numeroSerie;
    return (
      <div className="space-y-6 max-w-4xl">
        {ok && <Aviso tipo="ok">{ok}</Aviso>}
        {error && <Aviso tipo="error">{error}</Aviso>}
        <section className="tarjeta p-5">
          <div className="text-lg font-semibold mb-3">{que}</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <Grande titulo="Para" valor={fila.cliente ?? (m.destino === "stock" ? "Stock" : "—")} />
            {/* Prueba 1 (05/11): la fecha que importa es la estimada, que se va corriendo con el trabajo real. */}
            <Grande titulo="Fin estimado" valor={fechaCorta(p.finEstimado, hoy)} />
            <Grande titulo="Avance" valor={`${p.avancePct}%`} />
          </div>
          {p.causas.length > 0 && (
            <div className="mt-4">
              <CausaRaiz codigo={p.codigo} causas={p.causas} hoy={hoy} />
            </div>
          )}
        </section>
        <AvisosRuta otMaquinaId={id} volver={`/proyectos/${id}`} />
      <CierreOrden otMaquinaId={id} puedeRegistrar={puedeCerrar} />

        <section className="tarjeta p-4">
          <h2 className="font-semibold mb-2">{piezasOrden.length === 1 ? "La pieza" : `Las piezas (${piezasOrden.length})`}</h2>
          {piezasOrden.length === 0 ? (
            <p className="text-sm text-foreground-muted">Todo sale del stock: no hay nada para fabricar ni comprar.</p>
          ) : (
            <ul className="space-y-2">
              {[...piezasOrden]
                .sort((a, b) => ORDEN_ESTADO.indexOf(a.e.estado) - ORDEN_ESTADO.indexOf(b.e.estado))
                .map((x) => (
                  <FilaPieza key={x.id} x={x} hoy={hoy} volver={`/proyectos/${id}`} />
                ))}
            </ul>
          )}
          {/* Prueba 1 (05/11): se manda a producción sólo desde Gestión; acá sólo se ve el estado. */}
          {porEnviar > 0 && (
            <p className="mt-3 text-sm text-foreground-muted">
              {plural(porEnviar, "pieza")} con material, esperando el envío a producción.{" "}
              <Link href="/gestion" className="text-accent hover:underline">
                Se mandan desde Gestión →
              </Link>
            </p>
          )}
        </section>

        <section className="tarjeta p-4">
          <h2 className="font-semibold mb-2">Compras de la orden</h2>
          {comprasOrden.length + llegadas.length === 0 ? (
            <p className="text-sm text-foreground-muted">Esta orden no necesita compras.</p>
          ) : (
            <ul className="text-sm divide-y divide-border">
              {comprasOrden.map((c) => (
                <li key={c.clave} className="py-1.5 flex flex-wrap justify-between gap-2">
                  <span>
                    {c.esMaterial ? "Material para " : ""}
                    {c.piezaNombre} × {c.cantidad}
                  </span>
                  {c.pedido ? (
                    <Etiqueta tono="azul">Pedida{c.llegadaPrevista ? ` · llega el ${fechaCorta(c.llegadaPrevista, hoy)}` : ""}</Etiqueta>
                  ) : c.pedirYa ? (
                    <Etiqueta tono="naranja">Pedir ya</Etiqueta>
                  ) : c.pedirAntes < hoy ? (
                    <Etiqueta tono="rojo">Vencida · era el {fechaCorta(c.pedirAntes, hoy)}</Etiqueta>
                  ) : (
                    <span className="text-xs text-foreground-muted">Falta pedir · antes del {fechaCorta(c.pedirAntes, hoy)}</span>
                  )}
                </li>
              ))}
              {llegadas.map((l) => (
                <li key={l.id} className="py-1.5 flex flex-wrap justify-between gap-2">
                  <span>
                    {capitalizar(nombreDe.get(l.otPiezaId) ?? "")} × {l.cantidad}
                    {l.proveedor ? <span className="text-foreground-muted"> · {l.proveedor}</span> : null}
                  </span>
                  <Etiqueta tono="verde">Llegó el {fechaCorta(l.recibidoAt!.toISOString().slice(0, 10), hoy)}</Etiqueta>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-wrap gap-2 items-start">
          <details className="tarjeta px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold">Pausar</summary>
            <form action={pausarProyectoAction} className="mt-2 flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="pausar" value="1" />
              <input name="motivo" required placeholder="Motivo" className="input w-64" />
              <ConfirmarBoton mensaje="¿Pausar la orden? Sus tareas salen del plan hasta reactivarla." className="btn-peligro btn-sm">
                Pausar
              </ConfirmarBoton>
            </form>
          </details>
          <details className="tarjeta px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold">Bitácora ({eventos.length})</summary>
            <ul className="text-sm mt-2 space-y-1.5">
              {eventos.map(({ e, nombre }) => (
                <li key={e.id}>
                  <span className="text-xs text-foreground-muted">
                    {e.fecha.toLocaleDateString("es-AR")} · {nombre ?? e.usuarioId}
                  </span>
                  <div>{e.texto}</div>
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>
    );
  }

  // ── Máquina completa: conjunto por conjunto ────────────────────────────
  const inicioEje = [hoy, ...p.conjuntos.map((c) => c.fabricacionDesde ?? hoy)].sort()[0];
  const finEje = p.finEstimado;
  const total = Math.max(1, habilesEntre(inicioEje, finEje, cal));
  const x = (f: string) => `${Math.min(100, Math.max(0, (habilesEntre(inicioEje, f, cal) / total) * 100))}%`;
  const ancho = (a: string, b: string) => `${Math.max(0.8, (habilesEntre(a, b, cal) / total) * 100)}%`;
  const comprasP = plan.resultado.compras.filter((c) => c.proyectoId === id && !c.pedido);
  // Conjuntos con problemas arriba y desplegados; los que están en plazo, colapsados (§2.3).
  const conPiezas = p.conjuntos.filter((c) => c.piezas.total > 0);
  const sinPiezas = p.conjuntos.filter((c) => c.piezas.total === 0);
  const piezasDe = (otConjuntoId: string) => piezasOrden.filter((x) => x.otConjuntoId === otConjuntoId);
  const conAtraso = conPiezas.filter((c) => c.atrasoDias > 0 || piezasDe(c.id).some((x) => x.e.estado === "trabada"));
  const enPlazo = conPiezas.filter((c) => !conAtraso.includes(c));
  const filaConjunto = (c: (typeof p.conjuntos)[number], abierto: boolean) => {
            const delConjunto = piezasDe(c.id);
            const grupos = new Map<EstadoVisible, PiezaOrden[]>();
            for (const x of delConjunto) grupos.set(x.e.estado, [...(grupos.get(x.e.estado) ?? []), x]);
            return (
              <details key={c.id} className="group border-t border-border" open={abierto && !c.esperaA}>
                <summary className="flex items-center cursor-pointer py-1.5 list-none">
                  <div className="w-48 shrink-0 pr-2 text-sm">
                    <span className="text-foreground-muted group-open:rotate-90 inline-block transition-transform mr-1">›</span>
                    <span className="font-medium">{c.codigo}</span> {c.nombre}
                    <BarraEstados piezas={cuenta(delConjunto)} total={delConjunto.length} />
                    <div className="text-[11px] pl-3">
                      {c.esperaA ? (
                        <span className="text-gris">Espera a {c.esperaA.codigo} {c.esperaA.nombre}</span>
                      ) : c.atrasoDias > 0 ? (
                        <span className="text-rojo-fg font-semibold">
                          +{diasHabiles(c.atrasoDias)}
                          {c.causa ? `: ${textoCausa(c.causa, hoy).texto}` : ""}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex-1 relative h-6">
                    {c.fabricacionDesde && c.piezas.total > 0 && (
                      <div className="absolute top-1.5 h-3 rounded bg-accent/25" style={{ left: x(c.fabricacionDesde), width: ancho(c.fabricacionDesde, c.piezasListas) }} />
                    )}
                    <div
                      className={`absolute top-1 h-4 rounded ${c.atrasoDias > 0 ? "bg-rojo" : "bg-accent"}`}
                      style={{ left: x(c.montajeInicioEstimado), width: ancho(c.montajeInicioEstimado, c.montajeFinEstimado) }}
                      title={`Montaje ${fechaCorta(c.montajeInicioEstimado)} → ${fechaCorta(c.montajeFinEstimado)}`}
                    />
                    <div className="absolute top-0 h-6 w-0.5 bg-foreground" style={{ left: x(c.montajeInicioLimite) }} title={`Debería empezar el montaje el ${fechaCorta(c.montajeInicioLimite)}`} />
                  </div>
                </summary>
                <div className="pl-48 pb-3 space-y-2">
                  <div className="text-xs text-foreground-muted">
                    Montaje: debería empezar el {fechaCorta(c.montajeInicioLimite)} · estimado {fechaCorta(c.montajeInicioEstimado)} → {fechaCorta(c.montajeFinEstimado)} · piezas listas el {fechaCorta(c.piezasListas)}
                  </div>
                  {ORDEN_ESTADO.filter((e) => grupos.get(e)?.length).map((e) => (
                    <details key={e} className="text-sm">
                      <summary className="cursor-pointer">
                        {LABEL_ESTADO[e]} ({grupos.get(e)!.length})
                      </summary>
                      <ul className="mt-1 ml-4 space-y-1">
                        {grupos.get(e)!.map((x) => (
                          <FilaPieza key={x.id} x={x} hoy={hoy} volver={`/proyectos/${id}`} />
                        ))}
                      </ul>
                    </details>
                  ))}
                </div>
              </details>
            );
            };

  return (
    <div className="space-y-6">
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      <section className="tarjeta p-5 space-y-4">
        {/* Prueba 1 (05/11): la fecha que importa es la estimada, que se va corriendo con el trabajo real. */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <Grande titulo="Fin estimado" valor={fechaCorta(p.finEstimado, hoy)} />
          <Grande titulo="Avance" valor={`${p.avancePct}%`} />
        </div>
        <CausaRaiz codigo={p.codigo} causas={p.causas} hoy={hoy} />
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-foreground-muted border-t border-border pt-3">
          <span>
            Avance: <strong className="text-foreground">{p.avancePct}%</strong> en horas ({numero(Math.round(p.horasHechas))} de {numero(Math.round(p.horasTotales))} h)
          </span>
          <span>Estado: {m.estadoProyecto === "en_montaje" ? "En montaje" : "Activo"}</span>
          {p.piezasCubiertasConStock > 0 && <span>{plural(p.piezasCubiertasConStock, "pieza")} cubierta{p.piezasCubiertasConStock === 1 ? "" : "s"} con stock</span>}
        </div>
      </section>
      <AvisosRuta otMaquinaId={id} volver={`/proyectos/${id}`} />
      <CierreOrden otMaquinaId={id} puedeRegistrar={puedeCerrar} />

      {porEnviar > 0 && (
        <Aviso tipo="info">
          {plural(porEnviar, "pieza")} con material, esperando el envío a producción.{" "}
          <Link href="/gestion" className="text-accent hover:underline">
            Se mandan desde Gestión →
          </Link>
        </Aviso>
      )}
      <div className="flex flex-wrap gap-2 items-start">
        <details className="tarjeta px-3 py-2">
          <summary className="cursor-pointer text-sm font-semibold">Pausar</summary>
          <form action={pausarProyectoAction} className="mt-2 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="pausar" value="1" />
            <input name="motivo" required placeholder="Motivo" className="input w-64" />
            <ConfirmarBoton mensaje="¿Pausar la orden? Sus tareas salen del plan hasta reactivarla." className="btn-peligro btn-sm">
              Pausar
            </ConfirmarBoton>
          </form>
        </details>
        <span className="ml-auto self-center">
          <Estimado pct={p.pctEstimado} />
        </span>
      </div>

      {/* Gantt por conjunto */}
      <section className="tarjeta p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <h2 className="font-semibold">Conjunto por conjunto</h2>
          <div className="flex gap-3 text-xs text-foreground-muted">
            <span className="flex items-center gap-1"><span className="w-4 h-2 rounded bg-accent/25" /> fabricación de sus piezas</span>
            <span className="flex items-center gap-1"><span className="w-4 h-2 rounded bg-accent" /> montaje estimado</span>
            <span className="flex items-center gap-1"><span className="w-0.5 h-3 bg-foreground" /> debería empezar el montaje</span>
          </div>
        </div>
        <div className="relative">
          <div className="absolute inset-y-0 w-px bg-accent/50" style={{ left: `calc(12rem + (100% - 12rem) * ${parseFloat(x(hoy)) / 100})` }} title="Hoy" />
          <div className="flex text-[11px] text-foreground-muted mb-1">
            <div className="w-48 shrink-0" />
            <div className="flex-1 flex justify-between">
              <span>{fechaCorta(inicioEje)}</span>
              <span>{fechaCorta(finEje)}</span>
            </div>
          </div>
          {conAtraso.length > 0 && <div className="text-xs font-semibold text-rojo-fg pt-1">Con atraso ({conAtraso.length})</div>}
          {conAtraso.map((c) => filaConjunto(c, true))}
          {enPlazo.length > 0 && (
            <details className="border-t border-border">
              <summary className="cursor-pointer py-2 text-sm text-foreground-muted list-none">
                <span className="mr-1">›</span>
                {plural(enPlazo.length, "conjunto")} en plazo
              </summary>
              {enPlazo.map((c) => filaConjunto(c, false))}
            </details>
          )}
          {sinPiezas.length > 0 && (
            <p className="border-t border-border py-2 text-xs text-gris">
              Sin piezas cargadas: {sinPiezas.map((c) => `${c.codigo} ${c.nombre}`).join(" · ")}
            </p>
          )}
          <div className="flex items-center border-t border-border py-1.5">
            <div className="w-48 shrink-0 text-sm font-medium">Montaje final y pruebas</div>
            <div className="flex-1 text-xs text-foreground-muted">
              debería empezar el {fechaCorta(p.montajeFinalLimite)} · termina {fechaCorta(p.finEstimado)}
            </div>
          </div>
        </div>
      </section>

      <div className="grid lg:grid-cols-2 gap-4 [&>*]:min-w-0">
        <section className="tarjeta p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold">Compras sin pedir ({comprasP.length})</h2>
            <Link href="/compras" className="text-sm text-accent hover:underline">
              Ir a Compras →
            </Link>
          </div>
          <ul className="text-sm mt-2 divide-y divide-border max-h-72 overflow-y-auto">
            {comprasP
              .sort((a, b) => a.pedirAntes.localeCompare(b.pedirAntes))
              .slice(0, 3)
              .map((c) => (
                <li key={c.clave} className="py-1.5 flex flex-wrap justify-between gap-2">
                  <span>
                    {c.esMaterial ? "Material para " : ""}
                    {c.piezaNombre} × {c.cantidad}
                  </span>
                  {c.pedirYa ? <Etiqueta tono="naranja">Pedir ya</Etiqueta> : <span className={`text-xs ${c.pedirAntes < hoy ? "text-rojo-fg font-semibold" : "text-foreground-muted"}`}>pedir antes del {fechaCorta(c.pedirAntes, hoy)}</span>}
                </li>
              ))}
          </ul>
        </section>
        <section className="tarjeta p-4">
          <h2 className="font-semibold">Bitácora de la orden</h2>
          {eventos.length === 0 ? (
            <p className="text-sm text-foreground-muted mt-2">Sin cambios registrados.</p>
          ) : (
            <ul className="text-sm mt-2 space-y-1.5">
              {eventos.map(({ e, nombre }) => (
                <li key={e.id}>
                  <span className="text-xs text-foreground-muted">
                    {e.fecha.toLocaleDateString("es-AR")} · {nombre ?? e.usuarioId}
                  </span>
                  <div>{e.texto}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Grande({ titulo, valor, color }: { titulo: string; valor: string; color?: string }) {
  return (
    <div>
      <div className="text-sm text-foreground-muted">{titulo}</div>
      <div className={`text-2xl sm:text-[32px] font-bold leading-tight ${color ?? ""}`}>{valor}</div>
    </div>
  );
}

/** Barra de piezas del conjunto por estado, con los cinco estados de pieza. */
function BarraEstados({ piezas, total }: { piezas: Record<EstadoVisible, number>; total: number }) {
  const tramos: [EstadoVisible, string][] = [
    ["terminada", "bg-verde"],
    ["no_se_compra", "bg-gris"],
    ["en_curso", "bg-accent-hover"],
    ["afuera", "bg-accent"],
    ["lista", "bg-accent/50"],
    ["falta_material", "bg-naranja"],
    ["por_enviar", "bg-border"],
    ["trabada", "bg-rojo"],
  ];
  if (!total) return null;
  const titulo = tramos.filter(([k]) => piezas[k]).map(([k]) => `${piezas[k]} ${LABEL_ESTADO[k].toLowerCase()}`).join(" · ");
  return (
    <div className="pl-3 mt-0.5 flex items-center gap-1.5" title={titulo}>
      <div className="flex h-1.5 w-24 rounded-full overflow-hidden bg-surface-muted">
        {tramos.map(([k, c]) => (piezas[k] ? <div key={k} className={c} style={{ width: `${(piezas[k] / total) * 100}%` }} /> : null))}
      </div>
      <span className="text-[11px] text-foreground-muted">
        {piezas.terminada}/{total - (piezas.no_se_compra ?? 0)}
      </span>
    </div>
  );
}
