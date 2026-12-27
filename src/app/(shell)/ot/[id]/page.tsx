import Link from "next/link";
import { Suspense } from "react";
import { EsqueletoBloques } from "@/components/ui/EsqueletoBloques";
import { PageHeader } from "@/components/ui/PageHeader";
import { notFound } from "next/navigation";
import { getOtMaquinaDetalle } from "@/lib/data/ot";
import { getPiezasPorIds, getPiezasPorConfiguracion } from "@/lib/data/maestros";
import { getControlesArmado, getProcedimientos } from "@/lib/data/armado";
import { getOtPiezaIdsConRevisionPendiente } from "@/lib/data/revision";
import { EstadoBadge } from "@/components/EstadoBadge";
import { ConjuntosView } from "@/components/ot/ConjuntosView";
import type { ConjuntoData } from "@/components/ot/ConjuntoAccordion";
import { completarOtConjuntoAction } from "@/app/actions/ot";

/** Detalle de la orden (vista anterior). Carga por bloques (simplificación §4.6): se ve el marco enseguida y el detalle, cuando llega. */
export default async function OtMaquinaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <PageHeader migas={[{ href: "/proyectos", label: "Órdenes" }, { label: "Detalle de la orden" }]} titulo="Detalle de la orden" />
          <EsqueletoBloques bloques={5} />
        </div>
      }
    >
      <DetalleOrden id={id} />
    </Suspense>
  );
}

async function DetalleOrden({ id }: { id: string }) {
  const detalle = await getOtMaquinaDetalle(id);
  if (!detalle) notFound();
  const { otMaquina, clienteNombre, configuracion, conjuntos, estadoCalculado } = detalle;
  // Reunión 23/12: en una orden cerrada esto es sólo consulta: sin progreso, sin "a fabricar" y sin agregar piezas.
  const cerrada = otMaquina.estadoProyecto === "terminado" || otMaquina.estadoProyecto === "entregado";

  const piezaIds = conjuntos.flatMap((c) => c.piezas.map((p) => p.otPieza.piezaId));
  const [piezasPorId, piezasConfigTodas, procedimientos, otPiezaIdsConRevision] = await Promise.all([
    getPiezasPorIds(piezaIds),
    configuracion ? getPiezasPorConfiguracion(configuracion.id) : Promise.resolve([]),
    getProcedimientos(),
    getOtPiezaIdsConRevisionPendiente(otMaquina.id),
  ]);
  const piezasConfigPorConjunto = new Map<string, typeof piezasConfigTodas>();
  for (const p of piezasConfigTodas) {
    const arr = piezasConfigPorConjunto.get(p.conjuntoId) ?? [];
    arr.push(p);
    piezasConfigPorConjunto.set(p.conjuntoId, arr);
  }

  const conjuntosConPiezas: ConjuntoData[] = await Promise.all(
    conjuntos
      .filter((c) => c.piezas.length > 0)
      .map(async (c) => ({
        otConjuntoId: c.otConjunto.id,
        otConjuntoCodigo: c.otConjunto.codigo,
        conjuntoNombre: c.conjunto?.nombre ?? c.otConjunto.codigo,
        estadoConjunto: c.estadoConjunto,
        filas: c.piezas.map(({ otPieza, estado, sinRouting, pasos }) => ({
          otPieza,
          estado,
          sinRouting,
          pasos,
          pieza: piezasPorId.get(otPieza.piezaId),
          tieneRevisionPendiente: otPiezaIdsConRevision.has(otPieza.id),
        })),
        piezasParaAgregar: (piezasConfigPorConjunto.get(c.otConjunto.conjuntoId) ?? []).map((p) => ({
          id: p.id,
          codigo: p.codigo,
          nombre: p.nombre,
        })),
        // Control de armado (docs/05-backlog-release-2.md §3, §9): sólo tiene
        // sentido cuando el conjunto está terminado — ahí se habilita.
        controlesArmado: c.estadoConjunto === "terminada" ? await getControlesArmado(c.otConjunto.id) : [],
        procedimientos,
      })),
  );
  const sinPiezas = conjuntos.filter((c) => c.piezas.length === 0);
  // Lo que se compra hecho no se manda a producción: sólo cuentan las piezas a fabricar.
  const sinEnviar = conjuntos.reduce((n, c) => n + c.piezas.filter((p) => !p.otPieza.enviadaProduccionAt && piezasPorId.get(p.otPieza.piezaId)?.tipo !== "comprada" && !(p.pasos.length > 0 && p.pasos.every((x) => x.tipo === "compras"))).length, 0);
  // Cubierto por stock ≠ sin piezas en la lista de la configuración (ej. Lubricación en una PS):
  // el texto anterior decía "el stock cubría la necesidad" para los dos casos.
  const conjuntosSinFabricar = sinPiezas.filter((c) => (piezasConfigPorConjunto.get(c.otConjunto.conjuntoId) ?? []).length > 0);
  const conjuntosVacios = sinPiezas.filter((c) => (piezasConfigPorConjunto.get(c.otConjunto.conjuntoId) ?? []).length === 0);

  return (
    <div className="space-y-6">
      <PageHeader
        migas={[{ href: "/proyectos", label: "Órdenes" }, { href: `/proyectos/${otMaquina.id}`, label: otMaquina.codigo }, { label: cerrada ? "Detalle de fabricación" : "Detalle" }]}
        titulo={
          <span className="flex flex-wrap items-center gap-2">
            {otMaquina.codigo}
            {cerrada ? <span className="badge-estado bg-verde-bg text-verde-fg">{otMaquina.estadoProyecto === "entregado" ? "Entregada" : "Terminada"}</span> : <EstadoBadge estado={estadoCalculado} />}
            {otMaquina.tipo === "suelta" && (
              <span className="badge-estado bg-surface-muted text-foreground-muted">
                {otMaquina.alcance === "pieza" ? "Orden de pieza" : "Orden de conjunto"}
              </span>
            )}
          </span>
        }
        descripcion={[configuracion?.nombre, otMaquina.tipo === "suelta" ? otMaquina.numeroSerie : `Serie ${otMaquina.numeroSerie}`, clienteNombre]
          .filter(Boolean)
          .join(" · ")}
        acciones={
          cerrada ? (
            <Link href={`/proyectos/${otMaquina.id}`} className="btn-secundario">
              ← Cierre y entrega
            </Link>
          ) : (
            <Link href={`/ot/${otMaquina.id}/que-hace-falta`} className="btn">
              Ver qué hace falta
            </Link>
          )
        }
      />

      {/* Prueba 1 (05/11): se manda a producción sólo desde Gestión; acá sólo se ve el estado. */}
      {!cerrada && sinEnviar > 0 && (
        <div className="bg-accent-soft rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            {sinEnviar} pieza{sinEnviar === 1 ? "" : "s"} esperando el envío a producción. Se mandan desde Gestión.
          </span>
          <Link href="/gestion" className="btn-secundario btn-sm">
            Ir a Gestión →
          </Link>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Emitido por" value={otMaquina.emitidoPor ?? "—"} />
        <Metric label="Orden de compra" value={otMaquina.ordenCompra ?? "—"} />
        <Metric label="Plazo de entrega" value={otMaquina.plazoEntrega ?? "—"} />
        <Metric label={cerrada ? "Conjuntos" : "Conjuntos a fabricar"} value={String(conjuntosConPiezas.length)} />
      </div>

      <ConjuntosView otMaquinaId={otMaquina.id} conjuntos={conjuntosConPiezas} lanzada={otMaquina.estadoProyecto !== "borrador"} cerrada={cerrada} />

      {!cerrada && conjuntosSinFabricar.length > 0 && (
        <div className="text-sm">
          <h2 className="text-sm font-semibold mb-2 text-foreground-muted">
            {conjuntosSinFabricar.length} conjunto{conjuntosSinFabricar.length === 1 ? "" : "s"} sin piezas a
            fabricar (el stock cubría la necesidad al generar la OT)
          </h2>
          <ul className="space-y-1.5">
            {conjuntosSinFabricar.map((c) => (
              <li key={c.otConjunto.id} className="flex items-center justify-between bg-surface border border-border rounded-md px-3 py-2">
                <span>{c.conjunto?.nombre}</span>
                <form action={completarOtConjuntoAction}>
                  <input type="hidden" name="otMaquinaId" value={otMaquina.id} />
                  <input type="hidden" name="otConjuntoId" value={c.otConjunto.id} />
                  <button type="submit" className="text-xs text-accent hover:underline whitespace-nowrap">
                    Generar OT de todas formas →
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!cerrada && conjuntosVacios.length > 0 && (
        <p className="text-xs text-foreground-muted">
          Sin piezas cargadas para esta máquina en Maestros: {conjuntosVacios.map((c) => c.conjunto?.nombre).join(", ")}.
        </p>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface border border-border rounded-lg px-3 py-2">
      <div className="text-xs text-foreground-muted">{label}</div>
      <div className="font-semibold truncate">{value}</div>
    </div>
  );
}
