import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso } from "@/components/ui/Aviso";
import { getPlantilla } from "@/lib/data/servicio";
import { CONDICION_LABEL, type Seccion } from "@/lib/servicio/reglas";
import semilla from "@/lib/servicio/semilla.json";
import { actualizarItemAction, agregarItemAction } from "@/app/actions/servicio";

const SECCIONES: { id: Seccion; label: string; respuesta: string }[] = [
  { id: "diagnostico", label: "Diagnóstico", respuesta: "BRM" },
  { id: "metrologia", label: "Metrología", respuesta: "VALOR+BM" },
  { id: "servicio", label: "Servicio", respuesta: "SI_NO" },
];
const NIVEL = ["", "1 · mensual", "2 · trimestral", "3 · anual"];

/**
 * Plantilla maestra de checklist (18/12). Editar un ítem no cambia los informes ya creados: cada informe guarda
 * los ítems con los que se armó. Acá se cargan también las tolerancias de metrología.
 */
export default async function PlantillaPage({ searchParams }: { searchParams: Promise<{ seccion?: string; grupo?: string; ok?: string; error?: string }> }) {
  const { seccion: s, grupo: grupoNuevo, ok, error } = await searchParams;
  const seccion = SECCIONES.find((x) => x.id === s) ?? SECCIONES[0];
  const items = (await getPlantilla(true)).filter((i) => i.seccion === seccion.id);
  const grupos = [...new Set(items.map((i) => i.grupo))];

  return (
    <div>
      <PageHeader
        titulo="Plantilla de checklist"
        descripcion="Los ítems con los que se arma cada informe: nivel (mensual, trimestral, anual), conjunto, cuándo no aplica y tolerancia. Los informes ya creados no cambian."
        migas={[{ href: "/servicio-tecnico/maquinas", label: "Parque instalado" }, { label: "Plantilla de checklist" }]}
      />
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      <div className="flex gap-2 mb-4">
        {SECCIONES.map((x) => (
          <Link key={x.id} href={`/servicio-tecnico/plantilla?seccion=${x.id}`} className={`rounded-full px-4 py-1.5 text-sm font-medium border ${x.id === seccion.id ? "bg-accent text-accent-foreground border-accent" : "bg-surface border-border"}`}>
            {x.label}
          </Link>
        ))}
      </div>

      {/* Reunión 23/12: arriba y como botón; al pie nadie lo encontraba. Se abre solo si vino de "Agregar acá". */}
      <details key={`${seccion.id}-${grupoNuevo ?? ""}`} id="agregar" open={!!grupoNuevo} className="mb-4 scroll-mt-20">
        <summary className="btn cursor-pointer list-none">+ Agregar ítem a {seccion.label}</summary>
        <form action={agregarItemAction} className="tarjeta p-4 mt-3 grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="seccion" value={seccion.id} />
          <input type="hidden" name="tipoRespuesta" value={seccion.respuesta} />
          <div className="sm:col-span-2">
            <label className="etiqueta" htmlFor="nuevo-texto">Qué se controla *</label>
            <input id="nuevo-texto" name="texto" required className="input w-full" />
          </div>
          <div>
            <label className="etiqueta" htmlFor="nuevo-grupo">Grupo *</label>
            <input id="nuevo-grupo" name="grupo" list="grupos-plantilla" required defaultValue={grupoNuevo ?? ""} placeholder="Elegí uno o escribí uno nuevo" className="input w-full" autoComplete="off" />
            <datalist id="grupos-plantilla">
              {grupos.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="etiqueta" htmlFor="nuevo-nivel">Nivel</label>
            <select id="nuevo-nivel" name="nivel" className="input w-full">
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {NIVEL[n]}
                </option>
              ))}
            </select>
          </div>
          {seccion.id === "metrologia" && (
            <div>
              <label className="etiqueta" htmlFor="nuevo-tol">Tolerancia</label>
              <input id="nuevo-tol" name="tolerancia" placeholder="Ej.: 13,0 a 14,5 mm" className="input w-full" />
            </div>
          )}
          <div className="sm:col-span-2 flex justify-end">
            <button className="btn">Agregar ítem</button>
          </div>
        </form>
      </details>

      <div className="space-y-4">
        {grupos.map((g) => (
          <section key={g} className="tarjeta overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-surface-muted border-b border-border">
              <h2 className="font-semibold">{g}</h2>
              <Link href={`/servicio-tecnico/plantilla?seccion=${seccion.id}&grupo=${encodeURIComponent(g)}#agregar`} className="text-sm text-accent hover:underline whitespace-nowrap">
                + Agregar acá
              </Link>
            </div>
            <ul>
              {items
                .filter((i) => i.grupo === g)
                .map((it) => (
                  <li key={it.id} className="border-t border-border first:border-t-0">
                    <details>
                      <summary className="px-4 py-2.5 flex flex-wrap items-center gap-2 cursor-pointer list-none hover:bg-surface-muted">
                        <span className={`flex-1 min-w-0 ${it.activo ? "" : "line-through text-foreground-muted"}`}>{it.texto}</span>
                        <span className="badge-estado bg-surface-muted text-foreground-muted">Nivel {it.nivel}</span>
                        {it.conjuntoCodigo && <span className="badge-estado bg-surface-muted text-foreground-muted">{it.conjuntoCodigo} {it.conjuntoNombre}</span>}
                        {it.condicion && <span className="badge-estado bg-estimado-bg text-estimado-fg">Se oculta si {CONDICION_LABEL[it.condicion as keyof typeof CONDICION_LABEL]}</span>}
                        {seccion.id === "metrologia" && <span className="badge-estado bg-accent-soft text-accent-hover">Tol. {it.tolerancia || "a definir"}</span>}
                        {!it.activo && <span className="badge-estado bg-gris-bg text-gris-fg">Desactivado</span>}
                      </summary>
                      <form action={actualizarItemAction} className="px-4 pb-4 pt-1 grid gap-3 sm:grid-cols-2">
                        <input type="hidden" name="id" value={it.id} />
                        <input type="hidden" name="seccion" value={seccion.id} />
                        <div className="sm:col-span-2">
                          <label className="etiqueta" htmlFor={`t-${it.id}`}>Texto</label>
                          <input id={`t-${it.id}`} name="texto" defaultValue={it.texto} className="input w-full" required />
                        </div>
                        <div>
                          <label className="etiqueta" htmlFor={`n-${it.id}`}>Nivel</label>
                          <select id={`n-${it.id}`} name="nivel" defaultValue={it.nivel} className="input w-full">
                            {[1, 2, 3].map((n) => (
                              <option key={n} value={n}>
                                {NIVEL[n]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="etiqueta" htmlFor={`c-${it.id}`}>Conjunto</label>
                          <select id={`c-${it.id}`} name="conjunto" defaultValue={it.conjuntoCodigo ? `${it.conjuntoCodigo}|${it.conjuntoNombre}` : ""} className="input w-full">
                            <option value="">Sin conjunto</option>
                            {semilla.conjuntos.map((c) => (
                              <option key={c.codigo} value={`${c.codigo}|${c.nombre}`}>
                                {c.codigo} {c.nombre}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="etiqueta" htmlFor={`d-${it.id}`}>No aplica cuando</label>
                          <select id={`d-${it.id}`} name="condicion" defaultValue={it.condicion} className="input w-full">
                            <option value="">Aplica siempre</option>
                            <option value="requiere_hidraulica">La máquina no tiene hidráulica</option>
                            <option value="requiere_celda_carga">La máquina no tiene celda de carga</option>
                          </select>
                        </div>
                        <div>
                          <label className="etiqueta" htmlFor={`v-${it.id}`}>Tolerancia</label>
                          <input id={`v-${it.id}`} name="tolerancia" defaultValue={it.tolerancia} className="input w-full" placeholder={seccion.id === "metrologia" ? "Ej.: 13,0 a 14,5 mm" : "Sólo para mediciones"} />
                        </div>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="activo" defaultChecked={it.activo} className="w-5 h-5" />
                          Activo (desmarcado, deja de aparecer en los informes nuevos)
                        </label>
                        <div className="sm:col-span-2 flex justify-end">
                          <button className="btn btn-sm">Guardar ítem</button>
                        </div>
                      </form>
                    </details>
                  </li>
                ))}
            </ul>
          </section>
        ))}

      </div>
    </div>
  );
}
