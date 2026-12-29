"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { guardarFichaAction } from "@/app/actions/maestros";
import { Aviso } from "@/components/ui/Aviso";
import { enMetros } from "@/lib/barra-texto";
import { esNuevo, firmaFicha, NUEVO, UNIDADES, type Ficha, type PasoFicha } from "@/lib/ficha-pieza";
import { INSTRUMENTACIONES, TAMANOS } from "@/lib/modelo-pieza";
import { plural } from "@/lib/formato";

type Opcion = { id: string; nombre: string };
export type ProcesoFicha = Opcion & { tipo: string; centroId: string | null; setupMin: number | null; minPorUnidad: number | null; plazoDias: number | null };
export type BarraFicha = Opcion & { largosMm: number[] };

const CLASES = [
  ["fabricada", "Fabricada", "Se hace en REINER con su hoja de ruta."],
  ["a_medida", "A medida", "La fabrica un proveedor con plano de REINER."],
  ["comercial", "Comercial", "Se compra hecha (motor, reductor, rodamiento…)."],
] as const;

const SALIR = "Hay cambios sin guardar en esta pieza. Si seguís, se pierden.";

/**
 * Comentarios 28/12 — la ficha de la pieza: todos los datos se editan acá y se guardan juntos, con el botón de arriba a
 * la derecha, que queda a la vista al bajar. `editable` en falso la muestra igual, sin poder tocarla.
 */
export function FichaPieza({
  piezaId, inicial, editable, conModelo, enGrupo, ordenes, procesos, centros, dispositivos, proveedores, conjuntos, barras, ok, error: errorInicial, children,
}: {
  piezaId: string;
  inicial: Ficha;
  editable: boolean;
  conModelo: boolean;
  /** En un grupo de selección la pieza no se puede cambiar de conjunto. */
  enGrupo: boolean;
  ordenes: string[];
  procesos: ProcesoFicha[];
  centros: Opcion[];
  dispositivos: Opcion[];
  proveedores: Opcion[];
  conjuntos: (Opcion & { codigo: string })[];
  barras: BarraFicha[];
  ok?: string;
  error?: string;
  children?: React.ReactNode;
}) {
  const [f, setF] = useState(inicial);
  const [error, setError] = useState<string | null>(errorInicial ?? null);
  const [aviso, setAviso] = useState(ok);
  const [guardando, empezar] = useTransition();
  const firma = firmaFicha(inicial);
  const cambio = firmaFicha(f) !== firma;
  const poner = (d: Partial<Ficha>) => setF((x) => ({ ...x, ...d }));
  const paso = (id: string, d: Partial<PasoFicha>) => setF((x) => ({ ...x, pasos: x.pasos.map((p) => (p.id === id ? { ...p, ...d } : p)) }));
  const mover = (i: number, a: number) =>
    setF((x) => {
      const pasos = [...x.pasos];
      [pasos[i], pasos[a]] = [pasos[a], pasos[i]];
      return { ...x, pasos };
    });

  // Irse de la página, o usar otro formulario que lleva a otra, no se lleva puesto lo que falta guardar.
  useEffect(() => {
    if (!cambio || guardando) return;
    const cerrar = (e: BeforeUnloadEvent) => e.preventDefault();
    const frenar = (e: Event) => {
      if (window.confirm(SALIR)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const clic = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.("a[href]");
      if (a && !a.getAttribute("target") && !a.getAttribute("href")!.startsWith("#") && !e.metaKey && !e.ctrlKey) frenar(e);
    };
    const envio = (e: SubmitEvent) => {
      if ((e.target as HTMLElement).dataset.sale) frenar(e);
    };
    window.addEventListener("beforeunload", cerrar);
    document.addEventListener("click", clic, true);
    document.addEventListener("submit", envio, true);
    return () => {
      window.removeEventListener("beforeunload", cerrar);
      document.removeEventListener("click", clic, true);
      document.removeEventListener("submit", envio, true);
    };
  }, [cambio, guardando]);

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cambio || guardando) return;
    setError(null);
    empezar(async () => {
      try {
        const r = await guardarFichaAction(piezaId, firma, f);
        if (r?.error) setError(r.error);
      } catch (x) {
        // La redirección de cuando sale bien también llega por acá: la maneja Next.
        unstable_rethrow(x);
        setError("No se pudo guardar: revisá la conexión y probá de nuevo. Lo que cargaste sigue acá.");
      }
    });
  };

  const barra = f.materialDeStock ? barras.find((b) => b.id === f.barraTipoId) : undefined;
  const elegirBarra = (id: string) => {
    const b = barras.find((x) => x.id === id);
    if (!b) return poner({ barraTipoId: "" });
    const n = Number(f.materialCantidad.replace(",", "."));
    // El largo va en milímetros: lo que estaba en metros se convierte; un peso no sirve.
    const largo = f.materialUnidad === "mm" ? f.materialCantidad : f.materialUnidad === "m" && n ? String(Math.round(n * 1000)) : "";
    poner({ barraTipoId: id, material: b.nombre, materialUnidad: "mm", materialCantidad: largo });
  };
  const ejemplo = (t: string) => (editable ? t : "");
  const proc = new Map(procesos.map((p) => [p.id, p]));
  const centro = new Map(centros.map((c) => [c.id, c.nombre]));
  const opciones = (xs: Opcion[]) => xs.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>);
  // Casi ninguna pieza lleva dispositivo: la columna aparece sólo en las que tienen uno.
  const conDispositivo = inicial.pasos.some((p) => p.dispositivoId);

  return (
    <div className="space-y-6">
      {editable && (
        <div className="sticky top-0 z-30 -mx-4 px-4 md:-mx-8 md:px-8 py-2 bg-background/95 backdrop-blur space-y-2">
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="mr-auto text-sm min-w-0 truncate">
              <span className="font-semibold">{f.nombre || "Sin nombre"}</span> <span className="font-mono text-[13px] text-foreground-muted">{f.codigo}</span>
            </span>
            {cambio && <span className="text-sm text-naranja-fg font-medium">Cambios sin guardar</span>}
            {cambio && !guardando && (
              <button type="button" className="btn-texto" onClick={() => window.confirm("¿Descartar los cambios y volver a lo último guardado?") && (setF(inicial), setError(null), setAviso(undefined))}>
                Descartar
              </button>
            )}
            <button type="submit" form="ficha-pieza" disabled={!cambio || guardando} className="btn">
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
          {error && <Aviso tipo="error">{error}</Aviso>}
        </div>
      )}
      {aviso && !cambio && !error && <Aviso tipo="ok">{aviso}</Aviso>}
      {children}

      <form id="ficha-pieza" onSubmit={guardar}>
        <fieldset disabled={!editable || guardando} className="space-y-6 min-w-0">
          <section className="tarjeta p-4">
            <h2 className="text-sm font-semibold mb-3">Datos de la pieza</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <Campo label="Nombre *" className="sm:col-span-2">
                <input value={f.nombre} onChange={(e) => poner({ nombre: e.target.value })} required className="input" />
              </Campo>
              <Campo label="Conjunto">
                <select value={f.conjuntoId} onChange={(e) => poner({ conjuntoId: e.target.value })} disabled={enGrupo} className="input">
                  {conjuntos.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo} · {c.nombre}
                    </option>
                  ))}
                </select>
                {enGrupo && editable && <Nota>Está en un grupo de selección: para cambiarla de conjunto, sacala del grupo.</Nota>}
              </Campo>
              <Campo label="Código *">
                <input value={f.codigo} onChange={(e) => poner({ codigo: e.target.value })} required className="input font-mono" />
              </Campo>
              <Campo label="Versión (letra y número)">
                <input value={f.revision} onChange={(e) => poner({ revision: e.target.value })} placeholder={ejemplo("ej. A1")} className="input" />
              </Campo>
              <Campo label="Nº de plano">
                <input value={f.numeroPlano} onChange={(e) => poner({ numeroPlano: e.target.value })} placeholder={ejemplo("ej. PL-0234")} className="input" />
              </Campo>
              <Campo label={`Modelo · tamaño${conModelo ? " *" : ""}`}>
                <select value={f.tamano} onChange={(e) => poner({ tamano: e.target.value })} className="input">
                  <option value="">{conModelo ? "Falta cargar" : "—"}</option>
                  {TAMANOS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo label={`Modelo · instrumentación${conModelo ? " *" : ""}`}>
                <select value={f.instrumentacion} onChange={(e) => poner({ instrumentacion: e.target.value })} className="input">
                  <option value="">{conModelo ? "Falta cargar" : "—"}</option>
                  {INSTRUMENTACIONES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            {editable && <p className="mt-3 text-xs text-foreground-muted">Si cambiás el código o la versión, lo anterior queda guardado en «Versiones anteriores».</p>}
          </section>

          <section className="tarjeta p-4 space-y-3 text-sm">
            <h2 className="text-sm font-semibold">Tipo y materia prima</h2>
            <div className="grid sm:grid-cols-3 gap-2">
              {CLASES.map(([v, l, ayuda]) => (
                <label key={v} className="flex gap-2 rounded-md border border-border p-2.5 cursor-pointer has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
                  <input type="radio" name="clase" value={v} checked={f.clase === v} onChange={() => poner({ clase: v })} className="mt-0.5" />
                  <span>
                    <span className="font-medium block">{l}</span>
                    <span className="text-xs text-foreground-muted">{ayuda}</span>
                  </span>
                </label>
              ))}
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={f.materialDeStock} onChange={(e) => poner(e.target.checked ? { materialDeStock: true } : { materialDeStock: false, barraTipoId: "" })} /> La materia prima sale de stock (no hay que comprarla para cada orden)
            </label>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
              {f.materialDeStock && (
                <Campo label="¿De qué barra sale?" className="sm:col-span-2">
                  <select value={f.barraTipoId} onChange={(e) => elegirBarra(e.target.value)} className="input">
                    <option value="">Otro material (no es una barra)</option>
                    {barras.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.nombre} · {b.largosMm.length ? `${enMetros(sumaM(b.largosMm))} en stock` : "sin barras en stock"}
                      </option>
                    ))}
                  </select>
                  {barra && <Nota>{alcance(barra, f.materialCantidad)}</Nota>}
                  {!barras.length && <Nota>Todavía no hay barras cargadas en Stock → Materia prima.</Nota>}
                </Campo>
              )}
              {!barra && (
                <Campo label="Material" className="sm:col-span-2">
                  <input value={f.material} onChange={(e) => poner({ material: e.target.value })} placeholder={ejemplo("ej. Barra SAE 1045 Ø50")} className="input" />
                </Campo>
              )}
              <Campo label={barra ? "Largo por pieza (mm)" : "Cantidad por pieza"}>
                <input value={f.materialCantidad} onChange={(e) => poner({ materialCantidad: e.target.value })} inputMode="decimal" className="input" />
              </Campo>
              {!barra && (
                <Campo label="Unidad">
                  <select value={f.materialUnidad} onChange={(e) => poner({ materialUnidad: e.target.value })} className="input">
                    <option value="">—</option>
                    {[...new Set([...UNIDADES, ...(f.materialUnidad ? [f.materialUnidad] : [])])].map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </Campo>
              )}
              <Campo label="Proveedor habitual" className="sm:col-span-2">
                <select value={f.proveedorHabitualId} onChange={(e) => poner({ proveedorHabitualId: e.target.value })} className="input">
                  <option value="">—</option>
                  {opciones(proveedores)}
                </select>
              </Campo>
              <Campo label="Plazo de compra (días hábiles)">
                <input value={f.plazoCompraDias} onChange={(e) => poner({ plazoCompraDias: e.target.value })} inputMode="numeric" placeholder={ejemplo("el del proveedor")} className="input" />
              </Campo>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold">
              Hoja de ruta{inicial.revision ? <span className="font-normal text-foreground-muted"> · versión {inicial.revision}</span> : null}
            </h2>
            {editable && ordenes.length > 0 && (
              <Aviso tipo="atencion">
                Esta pieza está en {ordenes.length === 1 ? "una orden lanzada" : `${ordenes.length} órdenes lanzadas`} ({ordenes.join(", ")}). Si cambiás la hoja de ruta, el material o la versión, esas órdenes siguen con la
                versión con que se lanzaron y Gestión pregunta si aplica el cambio donde la pieza todavía no arrancó.
              </Aviso>
            )}
            {f.pasos.length === 0 && <div className="badge-estado badge-alerta">Sin pasos cargados{editable ? ": agregá el primero abajo." : "."}</div>}
            {f.pasos.length > 0 && (
              <div className="bg-surface border border-border rounded-lg overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-muted text-foreground-muted text-xs">
                    <tr>
                      <Th>#</Th>
                      <Th>Proceso</Th>
                      <Th>Centro o proveedor</Th>
                      <Th>Detalle</Th>
                      {conDispositivo && <Th>Dispositivo</Th>}
                      <Th>OPS</Th>
                      <Th>Setup (min)</Th>
                      <Th>Min por unidad</Th>
                      {editable && <Th> </Th>}
                    </tr>
                  </thead>
                  <tbody>
                    {f.pasos.map((p, i) => {
                      const pr = proc.get(p.procesoId);
                      const n = i + 1;
                      return (
                        <tr key={p.id} className="border-t border-border align-top">
                          <td className="px-2 py-3.5 text-foreground-muted">{n}</td>
                          <td className="px-1.5 py-2 min-w-[9rem]">
                            <select aria-label={`Proceso del paso ${n}`} value={p.procesoId} onChange={(e) => paso(p.id, { procesoId: e.target.value, centroTrabajoId: "", proveedorId: "", plazoDias: "" })} className="input text-sm">
                              {opciones(procesos)}
                            </select>
                          </td>
                          <td className="px-1.5 py-2 min-w-[13rem]">
                            {pr?.tipo === "interno" ? (
                              <select aria-label={`Centro del paso ${n}`} value={p.centroTrabajoId} onChange={(e) => paso(p.id, { centroTrabajoId: e.target.value })} className="input text-sm">
                                <option value="">{pr.centroId ? `${centro.get(pr.centroId) ?? pr.centroId} (del proceso)` : "Sin centro asignado"}</option>
                                {opciones(centros)}
                              </select>
                            ) : pr?.tipo === "tercerizado" ? (
                              <select aria-label={`Proveedor del paso ${n}`} value={p.proveedorId} onChange={(e) => paso(p.id, { proveedorId: e.target.value })} className="input text-sm">
                                <option value="">Tercerizado: el habitual</option>
                                {opciones(proveedores)}
                              </select>
                            ) : (
                              <span className="block py-2 text-xs text-foreground-muted">Compra</span>
                            )}
                          </td>
                          <td className="px-1.5 py-2 min-w-[9rem] w-full">
                            <input aria-label={`Detalle del paso ${n}`} value={p.descripcion} onChange={(e) => paso(p.id, { descripcion: e.target.value })} placeholder={ejemplo("ej. Roscado")} className="input text-sm" />
                          </td>
                          {conDispositivo && (
                            <td className="px-1.5 py-2 min-w-[7.5rem]">
                              <select aria-label={`Dispositivo del paso ${n}`} value={p.dispositivoId} onChange={(e) => paso(p.id, { dispositivoId: e.target.value })} className="input text-sm">
                                <option value="">—</option>
                                {opciones(dispositivos)}
                              </select>
                            </td>
                          )}
                          <td className="px-1.5 py-2 min-w-[4rem]">
                            <input aria-label={`OPS del paso ${n}`} value={p.ops} onChange={(e) => paso(p.id, { ops: e.target.value })} inputMode="numeric" className="input text-sm text-right" />
                          </td>
                          {pr?.tipo === "interno" ? (
                            <>
                              <td className="px-1.5 py-2 min-w-[4.5rem]">
                                <input aria-label={`Setup del paso ${n}`} value={p.setupMin} onChange={(e) => paso(p.id, { setupMin: e.target.value })} placeholder={estimado(pr.setupMin)} inputMode="numeric" className="input text-sm text-right" />
                              </td>
                              <td className="px-1.5 py-2 min-w-[4.5rem]">
                                <input aria-label={`Minutos por unidad del paso ${n}`} value={p.minPorUnidad} onChange={(e) => paso(p.id, { minPorUnidad: e.target.value })} placeholder={estimado(pr.minPorUnidad)} inputMode="decimal" className="input text-sm text-right" />
                              </td>
                            </>
                          ) : (
                            <td colSpan={2} className="px-1.5 py-2 min-w-[9rem]">
                              {pr?.tipo === "tercerizado" && (
                                <span className="flex items-center gap-2">
                                  <input aria-label={`Plazo en días del paso ${n}`} value={p.plazoDias} onChange={(e) => paso(p.id, { plazoDias: e.target.value })} placeholder={estimado(pr.plazoDias)} inputMode="numeric" className="input text-sm text-right" />
                                  <span className="text-xs text-foreground-muted whitespace-nowrap">días de plazo</span>
                                </span>
                              )}
                            </td>
                          )}
                          {editable && (
                            <td className="px-1.5 py-2">
                              <span className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                                <button type="button" disabled={i === 0} onClick={() => mover(i, i - 1)} aria-label={`Subir el paso ${n}`} className="text-foreground-muted hover:text-foreground disabled:opacity-30 px-1.5 py-2">
                                  ↑
                                </button>
                                <button type="button" disabled={i === f.pasos.length - 1} onClick={() => mover(i, i + 1)} aria-label={`Bajar el paso ${n}`} className="text-foreground-muted hover:text-foreground disabled:opacity-30 px-1.5 py-2">
                                  ↓
                                </button>
                                <button type="button" onClick={() => setF((x) => ({ ...x, pasos: x.pasos.filter((y) => y.id !== p.id) }))} aria-label={`Quitar el paso ${n}`} className="text-xs text-rojo-fg hover:underline px-1.5 py-2">
                                  Quitar
                                </button>
                              </span>
                              {esNuevo(p) && <span className="block text-right text-xs text-naranja-fg">nuevo</span>}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {f.pasos.length > 0 && (
              <p className="text-xs text-foreground-muted">
                Lo que aparece en gris es el valor del proceso: se usa mientras no cargues el propio. Para editar varias piezas a la vez, usá la{" "}
                <Link href="/maestros/tiempos" className="text-accent hover:underline">
                  grilla de tiempos
                </Link>
                .
              </p>
            )}
            {editable && (
              <Campo label="Agregar un paso al final" className="max-w-xs">
                <select
                  value=""
                  onChange={(e) =>
                    e.target.value &&
                    setF((x) => ({ ...x, pasos: [...x.pasos, { id: `${NUEVO}${crypto.randomUUID()}`, procesoId: e.target.value, centroTrabajoId: "", descripcion: "", dispositivoId: "", ops: "", setupMin: "", minPorUnidad: "", proveedorId: "", plazoDias: "" }] }))
                  }
                  className="input"
                >
                  <option value="">Elegí el proceso…</option>
                  {opciones(procesos)}
                </select>
              </Campo>
            )}
          </section>
        </fieldset>
      </form>
    </div>
  );
}

const estimado = (n: number | null) => (n == null ? "" : String(n).replace(".", ","));
const sumaM = (mm: number[]) => mm.reduce((n, x) => n + x, 0) / 1000;

/** "Hay 3 barras, 4,2 m. Alcanza para unas 28 piezas." */
function alcance(b: BarraFicha, largo: string): string {
  if (!b.largosMm.length) return "Hoy no hay barras de este tipo en stock.";
  const hay = `Hay ${plural(b.largosMm.length, "barra")}, ${enMetros(sumaM(b.largosMm))}.`;
  const l = Number(largo.trim().replace(",", "."));
  if (!(l > 0)) return `${hay} Cargá el largo por pieza para saber para cuántas alcanza.`;
  const n = b.largosMm.reduce((t, x) => t + Math.floor(x / l), 0);
  return n ? `${hay} Alcanza para unas ${plural(n, "pieza")}.` : `${hay} Ninguna llega a ese largo.`;
}

const Th = ({ children }: { children: React.ReactNode }) => <th className="text-left px-2 py-2 font-medium">{children}</th>;
const Nota = ({ children }: { children: React.ReactNode }) => <span className="block mt-1 text-xs text-foreground-muted">{children}</span>;
function Campo({ label, className = "", children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className="etiqueta">{label}</span>
      {children}
    </label>
  );
}
