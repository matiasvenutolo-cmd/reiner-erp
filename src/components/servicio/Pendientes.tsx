import Link from "next/link";
import type { StPendiente } from "@/lib/db/schema";
import { fechaRelativa, formatearFecha } from "@/lib/formato";
import { PRIORIDAD_LABEL, type Prioridad } from "@/lib/servicio/reglas";
import { cerrarPendienteAction, ponerFechaAvisoAction } from "@/app/actions/servicio";

const TIPO_LABEL: Record<string, string> = { recomendacion: "Recomendación", hallazgo: "Hallazgo", recordatorio: "Recordatorio" };

/** Un pendiente con sus dos acciones: cerrarlo (con comentario) y elegir cuándo avisar. */
export function FilaPendiente({
  p,
  hoy,
  volverA,
  maquina,
  informeNumero,
  puedeEditar,
}: {
  p: StPendiente;
  hoy: string;
  volverA: string;
  maquina?: { id: string; nombre: string; clienteNombre: string };
  informeNumero?: string | null;
  puedeEditar: boolean;
}) {
  const vencido = p.fechaAviso && p.fechaAviso <= hoy;
  return (
    <li className="px-4 py-3 border-t border-border first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
            <span className="badge-estado bg-surface-muted text-foreground-muted">{TIPO_LABEL[p.tipo] ?? p.tipo}</span>
            {p.prioridad !== "normal" && (
              <span className={`badge-estado ${p.prioridad === "urgente" ? "bg-rojo-bg text-rojo-fg" : "bg-accent-soft text-accent-hover"}`}>{PRIORIDAD_LABEL[p.prioridad as Prioridad] ?? p.prioridad}</span>
            )}
            {p.conjunto && <span className="badge-estado bg-surface-muted text-foreground-muted font-mono">{p.conjunto}</span>}
            {p.fechaAviso && (
              <span className={`badge-estado ${vencido ? "bg-naranja-bg text-naranja-fg" : "bg-surface-muted text-foreground-muted"}`}>
                Avisar {fechaRelativa(p.fechaAviso, hoy)}
              </span>
            )}
          </div>
          <p className={p.estado === "cerrado" ? "text-foreground-muted line-through" : ""}>{p.texto}</p>
          <p className="text-xs text-foreground-muted mt-0.5">
            {maquina && (
              <>
                <Link href={`/servicio-tecnico/maquinas/${maquina.id}`} className="hover:underline text-accent">
                  {maquina.nombre}
                </Link>{" "}
                · {maquina.clienteNombre}
                {" · "}
              </>
            )}
            {informeNumero ? (
              <>
                Del informe <Link href={`/servicio-tecnico/informes/${p.informeId}`} className="hover:underline text-accent">{informeNumero}</Link>
              </>
            ) : (
              <>Agregado el {formatearFecha(p.createdAt.toISOString())}</>
            )}
            {p.estado === "cerrado" && p.comentarioCierre && <> · Cerrado: {p.comentarioCierre}</>}
          </p>
        </div>
        {puedeEditar && p.estado === "abierto" && (
          <div className="flex flex-wrap items-start gap-1">
            <details className="relative">
              <summary className="btn-texto btn-sm cursor-pointer list-none">{p.fechaAviso ? "Cambiar aviso" : "Avisarme"}</summary>
              <form action={ponerFechaAvisoAction} className="absolute right-0 z-10 mt-1 w-64 tarjeta p-3 space-y-2">
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="volverA" value={volverA} />
                <label className="etiqueta" htmlFor={`f-${p.id}`}>Que aparezca en el tablero el</label>
                <input id={`f-${p.id}`} type="date" name="fechaAviso" defaultValue={p.fechaAviso ?? ""} className="input w-full" />
                <div className="flex gap-2">
                  <button className="btn btn-sm">Guardar</button>
                  {p.fechaAviso && (
                    <button className="btn-texto btn-sm" name="quitar" value="1" formNoValidate>
                      Quitar
                    </button>
                  )}
                </div>
              </form>
            </details>
            <details className="relative">
              <summary className="btn-secundario btn-sm cursor-pointer list-none">Cerrar</summary>
              <form action={cerrarPendienteAction} className="absolute right-0 z-10 mt-1 w-72 tarjeta p-3 space-y-2">
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="volverA" value={volverA} />
                <label className="etiqueta" htmlFor={`c-${p.id}`}>¿Cómo se resolvió?</label>
                <input id={`c-${p.id}`} name="comentario" required className="input w-full" placeholder="Ej.: se cambió en el servicio 17-26" />
                <button className="btn btn-sm">Cerrar pendiente</button>
              </form>
            </details>
          </div>
        )}
      </div>
    </li>
  );
}
