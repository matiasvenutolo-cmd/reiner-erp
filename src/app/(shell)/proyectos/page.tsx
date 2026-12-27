import Link from "next/link";
import { Suspense } from "react";
import { EsqueletoBloques } from "@/components/ui/EsqueletoBloques";
import { hoyISO } from "@/lib/fecha";
import { db } from "@/lib/db/client";
import { otMaquina, configuracion, cliente, conjunto, pieza, controlArmado, otConjunto } from "@/lib/db/schema";
import { listarBorradores } from "@/lib/data/que-hace-falta";
import { descartarBorradorAction } from "@/app/actions/borrador";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { desc, eq, inArray, max } from "drizzle-orm";
import { getPlan } from "@/lib/planning/datos";
import { PageHeader } from "@/components/ui/PageHeader";
import { Etiqueta } from "@/components/ui/Etiqueta";
import { Aviso, Vacio } from "@/components/ui/Aviso";
import { fechaCorta, textoCausa } from "@/components/v2/Plan";
import { capitalizar, plural } from "@/lib/formato";
import { textoPedido } from "@/lib/asistente";
import type { ProyectoPlan } from "@/lib/planning/motor";

export const dynamic = "force-dynamic";

type Fila = { m: typeof otMaquina.$inferSelect; config: string | null; cliente: string | null };

// Mejoras 22/11: una sola pantalla, agrupada por tipo de orden y, dentro de cada tipo, por fecha de entrega.
const GRUPOS = [
  { tipo: "maquina", titulo: "Máquinas completas" },
  { tipo: "conjunto", titulo: "Conjuntos" },
  { tipo: "pieza", titulo: "Piezas" },
] as const;


/** Tarjeta de proyecto (§2.3): máquina y cliente en grande, avance en horas y la diferencia con la entrega. */
function TarjetaProyecto({ x, p, hoy }: { x: Fila; p: ProyectoPlan; hoy: string }) {
  const causa = p.causas[0] ? textoCausa(p.causas[0].causa, hoy) : null;
  return (
    <Link href={`/proyectos/${x.m.id}`} className="tarjeta p-4 block hover:border-accent transition-colors">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-lg font-bold leading-tight">{x.cliente ?? x.config ?? x.m.codigo}</div>
          <div className="text-sm text-foreground-muted">
            {[x.cliente ? x.config : null, textoPedido(x.m), x.m.codigo].filter(Boolean).join(" · ")}
            {x.m.esDemo && <span className="badge-estado bg-demo-bg text-demo-fg ml-2">demo</span>}
            {x.m.prioridad === "alta" && <span className="ml-2"><Etiqueta tono="naranja" sinIcono>prioridad alta</Etiqueta></span>}
          </div>
        </div>
        {/* Prueba 1 (05/11): se ve la fecha estimada, que se va corriendo; no un margen contra una entrega. */}
        <div className="text-right">
          <div className="text-xs text-foreground-muted">Fin estimado</div>
          <div className="font-semibold">{fechaCorta(p.finEstimado, hoy)}</div>
        </div>
      </div>
      <div className="flex items-center gap-3 mt-3 text-sm">
        <div className="h-2 flex-1 rounded-full bg-surface-muted overflow-hidden">
          <div className="h-full bg-accent rounded-full" style={{ width: `${p.avancePct}%` }} />
        </div>
        <span className="tabular-nums text-foreground-muted whitespace-nowrap">{p.avancePct}% en horas</span>
      </div>
      {causa && <div className="text-sm mt-2">Lo que más la corre: {causa.texto}.</div>}
    </Link>
  );
}

/** La máquina es un proyecto con fecha de entrega; los repuestos y las órdenes para stock usan el mismo modelo, con un solo nivel. */
export default async function ProyectosPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const { ok } = await searchParams;
  // Carga por bloques (simplificación §4.6): lo que no depende del plan se muestra enseguida.
  const [todos, borradores, configs, conjs, piezasB, clientes] = await Promise.all([
    db
      .select({ m: otMaquina, config: configuracion.nombre, cliente: cliente.razonSocial })
      .from(otMaquina)
      .leftJoin(configuracion, eq(configuracion.id, otMaquina.configuracionId))
      .leftJoin(cliente, eq(cliente.id, otMaquina.clienteId))
      .orderBy(desc(otMaquina.createdAt)),
    listarBorradores(),
    db.select({ id: configuracion.id, nombre: configuracion.nombre }).from(configuracion),
    db.select({ id: conjunto.id, codigo: conjunto.codigo, nombre: conjunto.nombre }).from(conjunto),
    db.select({ id: pieza.id, nombre: pieza.nombre }).from(pieza),
    db.select({ id: cliente.id, nombre: cliente.razonSocial }).from(cliente),
  ]);
  // Qué es cada borrador, en palabras: "Máquina RD estándar × 1 · Laboratorio X".
  const nom = <T extends { id: string }>(xs: T[], id: string | null) => (id ? xs.find((x) => x.id === id) : undefined);
  const describir = (b: (typeof borradores)[number]) => {
    const que =
      b.tipo === "maquina"
        ? `Máquina ${nom(configs, b.configuracionId)?.nombre ?? ""}`
        : b.tipo === "conjunto"
          ? `${nom(conjs, b.conjuntoId)?.codigo ?? ""} ${nom(conjs, b.conjuntoId)?.nombre ?? ""}`
          : capitalizar(nom(piezasB, b.piezaId)?.nombre ?? "Pieza");
    return `${que} × ${b.cantidad} · ${b.destino === "stock" ? "para stock" : (nom(clientes, b.clienteId)?.nombre ?? "cliente")}`;
  };
  const hoy = hoyISO();

  return (
    <div className="space-y-8">
      <PageHeader
        titulo="Órdenes"
        descripcion="Cada máquina es una orden con fecha de entrega; debajo, todo se descompone en tareas con fecha. Los repuestos y las órdenes para stock funcionan igual, con un solo nivel."
        acciones={
          <Link href="/ot/nueva" className="btn">
            + Generar orden
          </Link>
        }
      >
      </PageHeader>

      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {borradores.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Borradores ({borradores.length})</h2>
          <p className="text-sm text-foreground-muted">Órdenes que se empezaron a cargar y todavía no se confirmaron: no reservan stock ni piden nada.</p>
          <ul className="tarjeta divide-y divide-border">
            {borradores.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="font-semibold">{describir(b)}</span>
                  <span className="text-sm text-foreground-muted"> · creado el {fechaCorta(b.createdAt.toISOString().slice(0, 10), hoy)}</span>
                </span>
                <span className="flex gap-2 shrink-0">
                  <Link href={`/ot/nueva?borrador=${b.id}`} className="btn btn-sm">
                    Seguir →
                  </Link>
                  <form action={descartarBorradorAction}>
                    <input type="hidden" name="id" value={b.id} />
                    <ConfirmarBoton mensaje="¿Descartar el borrador? No queda nada reservado ni pedido." className="btn-peligro btn-sm">
                      Descartar
                    </ConfirmarBoton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Suspense fallback={<EsqueletoBloques />}>
        <OrdenesDelPlan todos={todos} />
      </Suspense>
    </div>
  );
}

/** Lo que depende del plan: qué orden está activa, su margen y su fecha estimada. */
async function OrdenesDelPlan({ todos }: { todos: { m: typeof otMaquina.$inferSelect; config: string | null; cliente: string | null }[] }) {
  const plan = await getPlan();
  const hoy = plan.entrada.hoy;
  const planDe = new Map(plan.resultado.proyectos.map((p) => [p.id, p]));
  const activos = todos.filter((x) => planDe.has(x.m.id));
  const paraActivar = todos.filter((x) => !planDe.has(x.m.id) && ["borrador", "pausado", "activo"].includes(x.m.estadoProyecto));
  // Reunión 23/12: por fecha de cierre, la última arriba. Las cerradas antes del 03/12 no la tienen guardada en la
  // orden: sale de su último control final.
  const otras = todos.filter((x) => ["terminado", "entregado"].includes(x.m.estadoProyecto));
  const sinFecha = otras.filter((x) => !x.m.listaPartesAt).map((x) => x.m.id);
  const deControl = new Map(
    sinFecha.length
      ? (
          await db
            .select({ id: otConjunto.otMaquinaId, fecha: max(controlArmado.fecha) })
            .from(controlArmado)
            .innerJoin(otConjunto, eq(otConjunto.id, controlArmado.otConjuntoId))
            .where(inArray(otConjunto.otMaquinaId, sinFecha))
            .groupBy(otConjunto.otMaquinaId)
        ).map((f) => [f.id, f.fecha])
      : [],
  );
  const cerrados = otras
    .map((x) => ({ ...x, cierre: x.m.listaPartesAt ?? deControl.get(x.m.id) ?? null }))
    .sort((a, b) => (b.cierre?.getTime() ?? 0) - (a.cierre?.getTime() ?? 0));
  const dia = (d: Date) => d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });
  return (
    <div className="space-y-8">
      {paraActivar.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Para activar ({paraActivar.length})</h2>
          <p className="text-sm text-foreground-muted">Cargá la fecha de entrega para que el sistema arme sus tareas y compras.</p>
          <ul className="tarjeta divide-y divide-border">
            {paraActivar.map((x) => (
              <li key={x.m.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span>
                  <span className="font-semibold">{x.cliente ?? x.config}</span>
                  <span className="text-sm text-foreground-muted">
                    {" "}
                    · {x.m.codigo}
                    {x.m.plazoEntrega ? ` · plazo "${x.m.plazoEntrega}"` : ""}
                    {x.m.estadoProyecto === "pausado" ? " · pausado" : ""}
                  </span>
                </span>
                <Link href={`/proyectos/${x.m.id}`} className="btn btn-sm">
                  {x.m.estadoProyecto === "pausado" ? "Reactivar" : "Cargar fecha"} →
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {activos.length === 0 && <Vacio neutro>No hay órdenes activas.</Vacio>}
      {GRUPOS.map((g) => {
        const tipoDe = (m: typeof otMaquina.$inferSelect) => (m.tipo === "maquina" ? "maquina" : m.alcance === "pieza" ? "pieza" : "conjunto");
        const lista = activos.filter((x) => tipoDe(x.m) === g.tipo);
        if (!lista.length) return null;
        return (
          <section key={g.tipo} className="space-y-2">
            <h2 className="text-lg font-semibold">
              {g.titulo} ({lista.length})
            </h2>
            <div className="grid md:grid-cols-2 gap-3">
              {lista
                .sort((a, b) => (a.m.fechaEntrega ?? "9999").localeCompare(b.m.fechaEntrega ?? "9999"))
                .map((x) => (
                  <TarjetaProyecto key={x.m.id} x={x} p={planDe.get(x.m.id)!} hoy={hoy} />
                ))}
            </div>
          </section>
        );
      })}

      {cerrados.length > 0 && (
        <details className="tarjeta px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold">Terminados y entregados ({plural(cerrados.length, "orden", "órdenes")})</summary>
          <ul className="mt-2 divide-y divide-border text-sm">
            {cerrados.map((x) => (
              <li key={x.m.id} className="py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <Link href={`/proyectos/${x.m.id}`} className="font-medium hover:text-accent hover:underline">
                  {[x.m.destino === "stock" ? "Para stock" : (x.cliente ?? x.config), x.m.codigo].filter(Boolean).join(" · ")}
                </Link>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-foreground-muted">
                  <span className="tabular-nums">Cerrada el {x.cierre ? dia(x.cierre) : "—"}</span>
                  {x.m.estadoProyecto === "entregado" ? (
                    <span className="badge-estado bg-verde text-white">Entregada{x.m.entregadaAt ? ` el ${x.m.entregadaAt.split("-").reverse().join("/")}` : ""}</span>
                  ) : (
                    <span className="badge-estado bg-verde-bg text-verde-fg">Terminada</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
