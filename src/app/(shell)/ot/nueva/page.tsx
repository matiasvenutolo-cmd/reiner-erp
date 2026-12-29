import Link from "next/link";
import { asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { configuracion, conjunto, pieza, piezaConfiguracion, cliente, montajeConjunto } from "@/lib/db/schema";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso } from "@/components/ui/Aviso";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { BotonEnviar } from "@/components/ui/BotonEnviar";
import { Paso1, type DatosPaso1, type PiezaDeMaquina } from "@/components/asistente/Paso1";
import { siguienteCodigoSuelta } from "@/lib/data/codigos";
import { QueHaceFalta } from "@/components/asistente/QueHaceFalta";
import { Opciones } from "@/components/asistente/Opciones";
import { FaltaModelo, Resumen } from "@/components/asistente/Resumen";
import { getBorrador, queHaceFaltaDeBorrador } from "@/lib/data/que-hace-falta";
import { resolverPedido, usaAsistente } from "@/lib/data/asistente";
import { hayPreguntas, textoPedido } from "@/lib/asistente";
import { modeloCompleto } from "@/lib/modelo-pieza";
import { getUsuarioActual } from "@/lib/session";
import { puedeEditarMaestros } from "@/lib/permisos";
import { descartarBorradorAction, stockRevisadoAction, confirmarBorradorAction } from "@/app/actions/borrador";
import { previaConfirmacion } from "@/lib/data/confirmar-orden";
import { cuandoPuedeEstar } from "@/lib/planning/cuando-puede-estar";
import { capitalizar, fechaCorta, numero, plural } from "@/lib/formato";

export const dynamic = "force-dynamic";

const PASOS = [
  [1, "Qué"],
  [2, "Opciones"],
  [3, "Resumen"],
  [4, "Qué hace falta"],
  [5, "Cuándo"],
] as const;

/** `saltea`: los pasos que este pedido no tiene (una pieza suelta no tiene nada para elegir). `hasta`: el último que ya se puede abrir. */
function Indicador({ paso, borradorId, saltea, hasta }: { paso: number; borradorId?: string; saltea: number[]; hasta: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-2 text-sm mt-3" aria-label="Pasos">
      {PASOS.filter(([n]) => !saltea.includes(n)).map(([n, l], i, todos) => {
        const actual = n === paso;
        const contenido = (
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 border ${actual ? "border-accent bg-accent text-accent-foreground font-semibold" : n < paso ? "border-accent text-accent" : "border-border text-foreground-muted"}`}>
            <span className="tabular-nums">{i + 1}</span> {l}
          </span>
        );
        return (
          <li key={l} className="flex items-center gap-2">
            {borradorId && !actual && n <= hasta ? <Link href={`/ot/nueva?borrador=${borradorId}&paso=${n}`}>{contenido}</Link> : contenido}
            {i < todos.length - 1 && <span className="text-foreground-muted" aria-hidden>›</span>}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * "+ Generar orden" como asistente (simplificación §1 y reunión 23/12): 1 Qué · 2 Opciones (120/124, con o sin
 * instrumentar, opcionales y grupos) · 3 Resumen · 4 Qué hace falta · 5 Cuándo. Hasta confirmar, la orden es un borrador: no
 * reserva stock, no genera compras y no entra al plan. Se puede volver atrás
 * sin perder lo cargado.
 */
export default async function GenerarOrdenPage({
  searchParams,
}: {
  searchParams: Promise<{ borrador?: string; paso?: string; error?: string; ver?: string; tipo?: string; destino?: string; pieza?: string; cantidad?: string }>;
}) {
  const sp = await searchParams;
  const borrador = sp.borrador ? await getBorrador(sp.borrador) : null;
  // Hasta dónde se puede llegar: sin contestar todo, hasta Opciones; con piezas sin Modelo, hasta el Resumen.
  const pedido = borrador && !borrador.otMaquinaId && usaAsistente(borrador) ? await resolverPedido(borrador) : null;
  const saltea = !borrador ? [] : !pedido ? [2, 3] : hayPreguntas(pedido) ? [] : [2];
  const hasta = !borrador ? 1 : !pedido ? 5 : pedido.faltan ? 2 : pedido.sinModelo.length ? 3 : 5;
  const pedidoPaso = Math.min(hasta, Math.max(1, Number(sp.paso) || 4));
  const paso = saltea.includes(pedidoPaso) ? (pedido ? 3 : 4) : pedidoPaso;
  const borradorId = borrador && !borrador.otMaquinaId ? borrador.id : undefined;

  const header = (
    <PageHeader
      migas={[{ href: "/proyectos", label: "Órdenes" }, { label: "Generar orden" }]}
      titulo={borrador ? "Orden en borrador" : "Generar orden"}
      acciones={
        <>
          {/* Reorganización 30/10 §2.4: una pieza que no está en los maestros se carga y se ordena en un solo paso. */}
          {!borrador && (
            <Link href="/ot/nueva/a-medida" className="btn-secundario btn-sm">
              Pieza nueva a medida
            </Link>
          )}
        </>
      }
    >
      <Indicador paso={paso} borradorId={borradorId} saltea={saltea} hasta={hasta} />
    </PageHeader>
  );

  if (borrador?.otMaquinaId)
    return (
      <div className="space-y-4">
        {header}
        <Aviso tipo="info">
          Este borrador ya se confirmó.{" "}
          <Link href={`/proyectos/${borrador.otMaquinaId}`} className="underline">
            Ver la orden
          </Link>
        </Aviso>
      </div>
    );

  // ── Paso 1 ──
  if (paso === 1) {
    const [configs, conjRowsTodos, piezasTodas, piezaCfgTodos, clientes, montaje] = await Promise.all([
      db.select().from(configuracion).where(eq(configuracion.archivada, false)).orderBy(configuracion.codigo),
      db
        .selectDistinct({ cfg: piezaConfiguracion.configuracionId, id: conjunto.id, codigo: conjunto.codigo, nombre: conjunto.nombre })
        .from(piezaConfiguracion)
        .innerJoin(pieza, eq(pieza.id, piezaConfiguracion.piezaId))
        .innerJoin(conjunto, eq(conjunto.id, pieza.conjuntoId))
        .where(isNull(piezaConfiguracion.archivadaAt))
        .orderBy(asc(conjunto.codigo)),
      db.select({ id: pieza.id, codigo: pieza.codigo, nombre: pieza.nombre }).from(pieza).where(isNull(pieza.versionDe)).orderBy(pieza.nombre),
      db
        .select({
          cfg: piezaConfiguracion.configuracionId,
          id: pieza.id,
          codigo: pieza.codigo,
          // Comentarios 03/12: una versión anterior se puede pedir como repuesto; se marca en el nombre.
          // Comentarios 04/12: dos piezas con el mismo código se distinguen por el material.
          nombre: sql<string>`${pieza.nombre} || case when ${pieza.variante} is not null then coalesce(' · ' || ${pieza.material}, '') else '' end || case when ${piezaConfiguracion.archivadaAt} is null then '' else ' (versión anterior)' end`,
          conjunto: conjunto.nombre,
          conjuntoCodigo: conjunto.codigo,
          conjuntoId: conjunto.id,
          archivada: sql<boolean>`${piezaConfiguracion.archivadaAt} is not null`,
        })
        .from(piezaConfiguracion)
        .innerJoin(pieza, eq(pieza.id, piezaConfiguracion.piezaId))
        .innerJoin(conjunto, eq(conjunto.id, pieza.conjuntoId))
        .orderBy(asc(conjunto.codigo), asc(pieza.nombre)),
      db.select({ id: cliente.id, nombre: cliente.razonSocial }).from(cliente).orderBy(cliente.razonSocial),
      db.select({ cfg: montajeConjunto.configuracionId, orden: montajeConjunto.orden, codigo: conjunto.codigo, nombre: conjunto.nombre }).from(montajeConjunto).innerJoin(conjunto, eq(conjunto.id, montajeConjunto.conjuntoId)),
    ]);
    // Configuraciones archivadas (§6.1): ni sus conjuntos ni sus piezas se ofrecen. Las piezas que no están en
    // ninguna configuración (por ejemplo, una pieza a medida) sí.
    const visibles = new Set(configs.map((c) => c.id));
    const conjRows = conjRowsTodos.filter((c) => visibles.has(c.cfg));
    const piezaCfg = piezaCfgTodos.filter((c) => visibles.has(c.cfg));
    const enAlguna = new Set(piezaCfgTodos.map((x) => x.id));
    const enVisible = new Set(piezaCfg.map((x) => x.id));
    const piezas = piezasTodas.filter((x) => enVisible.has(x.id) || !enAlguna.has(x.id));
    // Conjuntos alternativos: los que ocupan el mismo lugar en la secuencia de montaje de una configuración.
    const alternativos: Record<string, string[]> = {};
    for (const [clave, grupo] of Map.groupBy(montaje, (x) => `${x.cfg}|${x.orden}`)) {
      if (grupo.length < 2) continue;
      (alternativos[clave.split("|")[0]] ??= []).push(grupo.map((x) => `${x.codigo} ${x.nombre}`).join(" o "));
    }
    const nombreCfg = new Map(configs.map((c) => [c.id, c.nombre]));
    const piezasPorConfig: Record<string, PiezaDeMaquina[]> = {};
    for (const r of piezaCfg)
      (piezasPorConfig[r.cfg] ??= []).push({
        id: r.id,
        codigo: r.codigo,
        nombre: r.nombre,
        conjunto: `${r.conjuntoCodigo} ${r.conjunto}`,
        conjuntoId: r.conjuntoId,
        archivada: r.archivada,
      });
    // Prefill desde "Fabricar para stock" (ficha de stock) o la alerta de mínimo.
    const inicial: DatosPaso1 = borrador
      ? {
          id: borrador.id,
          tipo: borrador.tipo as DatosPaso1["tipo"],
          configuracionId: borrador.configuracionId,
          conjunto: borrador.conjuntoId ? `${borrador.configuracionId}|${borrador.conjuntoId}` : null,
          piezaId: borrador.piezaId,
          cantidad: borrador.cantidad,
          destino: borrador.destino as DatosPaso1["destino"],
          clienteId: borrador.clienteId,
          fechaCliente: borrador.fechaCliente,
          numeroSerie: borrador.numeroSerie,
          ordenCompra: borrador.ordenCompra,
          motivoStock: borrador.motivoStock,
          excluidas: borrador.excluidas ?? [],
        }
      : {
          tipo: sp.pieza ? "pieza" : "maquina",
          piezaId: sp.pieza ?? null,
          cantidad: Number(sp.cantidad) > 0 ? Number(sp.cantidad) : 1,
          destino: sp.destino === "stock" ? "stock" : "cliente",
          excluidas: [],
        };
    return (
      <div className="space-y-4">
        {header}
        {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
        <Paso1
          inicial={inicial}
          configuraciones={configs.map((c) => ({ id: c.id, codigo: c.codigo, nombre: c.nombre }))}
          conjuntos={conjRows.map((c) => ({ valor: `${c.cfg}|${c.id}`, etiqueta: `${c.codigo} ${c.nombre} — ${nombreCfg.get(c.cfg) ?? c.cfg}` }))}
          piezas={piezas}
          piezasPorConfig={piezasPorConfig}
          clientes={clientes}
          alternativos={alternativos}
        />
      </div>
    );
  }

  // Lo que se cargó en el paso 1, en una línea.
  const [[cfg], [conj], [pz], [cli]] = await Promise.all([
    borrador!.configuracionId ? db.select({ nombre: configuracion.nombre }).from(configuracion).where(eq(configuracion.id, borrador!.configuracionId)) : Promise.resolve([]),
    borrador!.conjuntoId ? db.select({ codigo: conjunto.codigo, nombre: conjunto.nombre }).from(conjunto).where(eq(conjunto.id, borrador!.conjuntoId)) : Promise.resolve([]),
    borrador!.piezaId ? db.select({ codigo: pieza.codigo, nombre: pieza.nombre }).from(pieza).where(eq(pieza.id, borrador!.piezaId)) : Promise.resolve([]),
    borrador!.clienteId ? db.select({ nombre: cliente.razonSocial }).from(cliente).where(eq(cliente.id, borrador!.clienteId)) : Promise.resolve([]),
  ]);
  const que =
    borrador!.tipo === "maquina" ? `Máquina ${cfg?.nombre ?? ""}` : borrador!.tipo === "conjunto" ? `Conjunto ${conj?.codigo ?? ""} ${conj?.nombre ?? ""} · ${cfg?.nombre ?? ""}` : `${capitalizar(pz?.nombre ?? "")} (${pz?.codigo ?? ""})`;
  const modelo = pedido && textoPedido({ tamano: pedido.preguntaTamano ? borrador!.eleccion.tamano : null, instrumentacion: pedido.preguntaInstrumentacion ? borrador!.eleccion.instrumentacion : null });
  const resumen = (
    <div className="tarjeta px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="font-semibold">
          {que}
          {modelo && paso > 2 ? ` · ${modelo}` : ""} × {numero(borrador!.cantidad)}
        </div>
        <div className="text-sm text-foreground-muted">
          {borrador!.destino === "stock" ? `Para stock · ${borrador!.motivoStock ?? ""}` : `Para ${cli?.nombre ?? "el cliente"}`}
          {` · borrador del ${fechaCorta(borrador!.createdAt.toISOString().slice(0, 10))}`}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={`/ot/nueva?borrador=${borrador!.id}&paso=1`} className="btn-secundario btn-sm">
          ← Cambiar lo que se pide
        </Link>
        <form action={descartarBorradorAction}>
          <input type="hidden" name="id" value={borrador!.id} />
          <ConfirmarBoton mensaje="¿Descartar el borrador? No queda nada reservado ni pedido." className="btn-peligro btn-sm">
            Descartar
          </ConfirmarBoton>
        </form>
      </div>
    </div>
  );

  // ── Paso 2 — Opciones, y paso 3 — Resumen (reunión 23/12) ──
  if (pedido && (paso === 2 || paso === 3)) {
    const puedeCompletar = puedeEditarMaestros((await getUsuarioActual()).rol);
    // En Opciones se avisa de entrada por todas; en el Resumen, ya sólo por las que van.
    const sinModelo = paso === 3 ? pedido.sinModelo : pedido.opciones.conModelo ? pedido.items.filter((p) => !modeloCompleto(p)) : [];
    return (
      <div className="space-y-4">
        {header}
        {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
        {resumen}
        <FaltaModelo piezas={sinModelo} configuracionId={borrador!.configuracionId!} puedeCompletar={puedeCompletar} />
        {paso === 2 ? (
          <Opciones borradorId={borrador!.id} items={pedido.items} inicial={borrador!.eleccion} opciones={pedido.opciones} />
        ) : (
          <>
            <Resumen pedido={pedido} eleccion={borrador!.eleccion} borradorId={borrador!.id} cantidad={borrador!.cantidad} conOpciones={!saltea.includes(2)} />
            <div className="flex flex-wrap justify-between gap-2 max-w-3xl">
              <Link href={`/ot/nueva?borrador=${borrador!.id}&paso=${saltea.includes(2) ? 1 : 2}`} className="btn-secundario">
                ← Volver
              </Link>
              {!pedido.sinModelo.length && pedido.lleva.length > 0 && (
                <Link href={`/ot/nueva?borrador=${borrador!.id}&paso=4`} className="btn">
                  Está bien: ver qué hace falta →
                </Link>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  // ── Paso 4 — Qué hace falta ──
  if (paso === 4) {
    const datos = await queHaceFaltaDeBorrador(borrador!);
    // Si el stock cambió desde la última vez, se avisa y se marcan las piezas.
    const visto = borrador!.stockVisto ?? {};
    const cambiaron = new Set(Object.entries(datos.stockActual).filter(([id, n]) => id in visto && visto[id] !== n).map(([id]) => id));
    const base = `/ot/nueva?borrador=${borrador!.id}&paso=4`;
    return (
      <div className="space-y-4">
        {header}
        {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
        {resumen}
        {cambiaron.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-naranja-borde bg-naranja-tenue px-4 py-3 text-sm text-naranja-fg">
            <span>
              <strong>El stock cambió desde la última vez:</strong> revisá las piezas marcadas ({cambiaron.size}).
            </span>
            <form action={stockRevisadoAction}>
              <input type="hidden" name="id" value={borrador!.id} />
              <button className="btn-secundario btn-sm">Ya lo revisé</button>
            </form>
          </div>
        )}
        <QueHaceFalta datos={datos} tipo={borrador!.tipo as "maquina" | "conjunto" | "pieza"} borradorId={borrador!.id} ver={sp.ver} base={base} cambiaron={cambiaron} />
        <div className="flex flex-wrap justify-between gap-2">
          <Link href={`/ot/nueva?borrador=${borrador!.id}&paso=${pedido ? 3 : 1}`} className="btn-secundario">
            ← Volver
          </Link>
          <Link href={`/ot/nueva?borrador=${borrador!.id}&paso=5`} className="btn">
            Ver cuándo puede estar →
          </Link>
        </div>
      </div>
    );
  }

  // ── Paso 5 — Cuándo puede estar (simplificación §3): la fecha es un resultado ──
  const [previa, cuando] = await Promise.all([previaConfirmacion(borrador!), cuandoPuedeEstar(borrador!)]);
  const hoy = cuando.hoy;
  const esMaquina = borrador!.tipo === "maquina";
  const variasMaquinas = esMaquina && borrador!.cantidad > 1;
  // Comentarios 11/12: las sueltas se numeran solas; la referencia es una descripción opcional.
  const sugerida = borrador!.numeroSerie ?? "";
  const proximoCodigo = esMaquina ? null : await siguienteCodigoSuelta();
  const demoras = cuando.demoras;
  const lineas = [
    previa.reservadas > 0 && `Se reservan ${plural(previa.reservadas, "pieza")} del stock para esta orden.`,
    previa.compras > 0 && `${plural(previa.compras, "compra")} pasa${previa.compras === 1 ? "" : "n"} a Compras, con esta orden como origen.`,
    previa.noComprar > 0 && `${plural(previa.noComprar, "compra")} marcada${previa.noComprar === 1 ? "" : "s"} "No comprar": no se pide${previa.noComprar === 1 ? "" : "n"}.`,
    previa.alPlan > 0 && `${plural(previa.alPlan, "pieza")} con material entra${previa.alPlan === 1 ? "" : "n"} al plan.`,
    previa.esperanPlano > 0 && `${plural(previa.esperanPlano, "pieza")} con material espera${previa.esperanPlano === 1 ? "" : "n"} el plano: entra${previa.esperanPlano === 1 ? "" : "n"} al plan cuando ingeniería lo cargue.`,
    previa.manual && previa.paraEnviar > 0 && `${plural(previa.paraEnviar, "pieza")} con material queda${previa.paraEnviar === 1 ? "" : "n"} lista${previa.paraEnviar === 1 ? "" : "s"} para mandar a producción desde Gestión.`,
    previa.esperanMaterial > 0 && `${plural(previa.esperanMaterial, "pieza")} queda${previa.esperanMaterial === 1 ? "" : "n"} esperando material: cuando llegue, se ${previa.esperanMaterial === 1 ? "puede" : "pueden"} mandar a producción${previa.manual ? " desde Gestión" : ""}.`,
  ].filter(Boolean) as string[];
  return (
    <div className="space-y-4">
      {header}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {resumen}
      <form action={confirmarBorradorAction} className="tarjeta p-5 space-y-5 max-w-3xl">
        <input type="hidden" name="id" value={borrador!.id} />
        <input type="hidden" name="temprana" value={cuando.fecha} />
        <div>
          <div className="text-sm text-foreground-muted">Cuándo puede estar</div>
          <div className="text-2xl sm:text-[32px] font-bold leading-tight">Puede estar el {fechaCorta(cuando.fecha, hoy)}</div>
          {demoras.length > 0 && <p className="text-sm mt-1">Lo que más demora: {demoras.join(" y ")}.</p>}
          <p className="text-xs text-foreground-muted mt-1">Calculado hacia adelante desde hoy, con la carga actual del taller: las órdenes activas van primero.</p>
        </div>

        {/* Prueba 1 (05/11): sin "el cliente la quiere para" ni fecha a comprometer. La orden queda con la fecha
            estimada, que después se recalcula sola a medida que avanza el trabajo. */}
        <input type="hidden" name="fechaEntrega" value={cuando.fecha} />

        <div className="grid sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="etiqueta">Prioridad</span>
            <select name="prioridad" defaultValue="normal" className="input">
              <option value="normal">Normal</option>
              <option value="alta">Alta</option>
            </select>
          </label>
          <label className="block">
            <span className="etiqueta">{esMaquina ? "Número de serie" : "Referencia (opcional)"}</span>
            <input name="referencia" defaultValue={sugerida} required={esMaquina} placeholder={esMaquina ? "" : "ej. Repuesto Cliente X"} className="input" />
            <span className="block text-xs text-foreground-muted mt-1">
              {esMaquina ? "Queda como código de la orden: OTM + número de serie." : <>El código se asigna solo: esta orden va a ser la <b>{proximoCodigo}</b>.</>}
            </span>
          </label>
        </div>
        <div className="rounded-lg border border-border bg-surface-muted px-4 py-3 text-sm space-y-1">
          <div className="font-semibold">Al confirmar, y recién ahí:</div>
          <ul className="list-disc pl-5 space-y-0.5">
            {lineas.map((l) => (
              <li key={l}>{l}</li>
            ))}
            <li>La orden queda activa con la fecha estimada, que se va corriendo sola según cómo avance el trabajo.</li>
          </ul>
          <div className="text-foreground-muted">Mientras no confirmes, el borrador no reserva ni pide nada.</div>
        </div>
        {variasMaquinas && <Aviso tipo="error">Cada máquina es una orden con su propio número de serie: volvé al paso 1 y dejá cantidad 1.</Aviso>}
        <div className="flex flex-wrap justify-between gap-2">
          <Link href={`/ot/nueva?borrador=${borrador!.id}&paso=4`} className="btn-secundario">
            ← Volver a Qué hace falta
          </Link>
          <span className="flex flex-wrap gap-2">
            {/* El borrador ya está guardado: "Dejar en borrador" vuelve a Órdenes sin confirmar nada. */}
            <Link href={`/proyectos?ok=${encodeURIComponent("Quedó en borrador: no reserva ni pide nada hasta que la confirmes.")}`} className="btn-secundario">
              Dejar en borrador
            </Link>
            <BotonEnviar disabled={variasMaquinas} enviando="Confirmando: reservando stock y armando el plan…">
              Confirmar orden
            </BotonEnviar>
          </span>
        </div>
      </form>
    </div>
  );
}
