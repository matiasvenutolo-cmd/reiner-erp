import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso, Vacio } from "@/components/ui/Aviso";
import { BotonEnviar } from "@/components/ui/BotonEnviar";
import {
  BadgeNivel,
  COLOR_NIVEL,
  Motivos,
} from "@/components/servicio/Semaforo";
import { FilaPendiente } from "@/components/servicio/Pendientes";
import { CamposMaquina } from "@/components/servicio/FormMaquina";
import { getMaquina } from "@/lib/data/servicio";
import { getClientes } from "@/lib/data/clientes";
import { db } from "@/lib/db/client";
import { modelo } from "@/lib/db/schema";
import { hoyISO } from "@/lib/fecha";
import { fechaRelativa, formatearFecha, plural } from "@/lib/formato";
import {
  CAMPOS_FICHA,
  ESTADO_MAQUINA_LABEL,
  FRECUENCIA_LABEL,
  PRIORIDAD_LABEL,
  contarRespuestas,
  type EstadoMaquina,
  type Ficha,
  type Frecuencia,
  type ItemPlantilla,
  type Prioridad,
} from "@/lib/servicio/reglas";
import { datosVacios, type DatosInforme } from "@/lib/servicio/documento";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import {
  actualizarMaquinaAction,
  agregarRecordatorioAction,
  eliminarMaquinaAction,
} from "@/app/actions/servicio";

const TIPO_CORTO: Record<string, string> = {
  diagnostico: "Diagnóstico",
  correctivo_urgente: "Correctivo urgente",
  mensual: "Mensual",
  trimestral: "Express / Trimestral",
  anual: "Completo / Anual",
};

export default async function HojaDeVidaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string; editar?: string }>;
}) {
  const { id } = await params;
  const { ok, error, editar } = await searchParams;
  const [h, clientes, modelos] = await Promise.all([
    getMaquina(id),
    getClientes(),
    db.select({ id: modelo.id, nombre: modelo.nombre }).from(modelo),
  ]);
  if (!h) notFound();
  const { maquina: m, semaforo: s } = h;
  const cliente = clientes.find((c) => c.id === m.clienteId);
  const hoy = hoyISO();
  const ficha = m.ficha as Ficha;
  const abiertos = h.pendientes.filter((p) => p.estado === "abierto");
  const cerrados = h.pendientes.filter((p) => p.estado === "cerrado");
  const volverA = `/servicio-tecnico/maquinas/${id}`;
  const numeroDe = new Map(h.informes.map((i) => [i.id, i.numero]));

  return (
    <div className="space-y-6">
      <PageHeader
        titulo={`${m.nombre} · ${m.clienteNombre}`}
        migas={[
          { href: "/servicio-tecnico/maquinas", label: "Parque instalado" },
          { label: m.nombre },
        ]}
        acciones={
          <Link
            href={`/servicio-tecnico/informes/nuevo?maquina=${id}`}
            className="btn"
          >
            + Nuevo informe
          </Link>
        }
      >
        <p className="text-sm text-foreground-muted -mt-1">
          {[
            m.modeloTexto || "Modelo a confirmar",
            m.numeroSerie ? `Serie ${m.numeroSerie}` : "Serie a confirmar",
            m.planta,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="text-sm text-foreground-muted">
          <Link
            href={`/servicio-tecnico/clientes/${m.clienteId}`}
            className="text-accent hover:underline"
          >
            Ficha de {m.clienteNombre}
          </Link>
          {[cliente?.contacto, cliente?.telefono]
            .filter(Boolean)
            .map((x) => ` · ${x}`)}
        </p>
      </PageHeader>
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      {s && (
        <section
          className={`tarjeta franja ${COLOR_NIVEL[s.nivel].borde} p-4 grid gap-4 sm:grid-cols-[1fr_auto]`}
        >
          <div>
            <div className="flex items-center gap-2 mb-2">
              <h2 className="text-sm font-semibold">Estado de la máquina</h2>
              <BadgeNivel nivel={s.nivel} />
              <span className="text-xs text-foreground-muted">
                {ESTADO_MAQUINA_LABEL[m.estado as EstadoMaquina] ?? m.estado}
              </span>
            </div>
            <Motivos motivos={s.motivos} />
          </div>
          <div className="text-sm sm:text-right space-y-0.5">
            <p className="text-foreground-muted">
              Servicio contratado:{" "}
              <span className="text-foreground">
                {FRECUENCIA_LABEL[m.frecuencia as Frecuencia]}
              </span>
            </p>
            <p className="text-foreground-muted">
              Último servicio:{" "}
              <span className="text-foreground">
                {formatearFecha(s.ultimoServicio, "ninguno")}
              </span>
            </p>
            {s.proximoServicio && (
              <p className="text-foreground-muted">
                Próximo:{" "}
                <span
                  className={
                    s.diasParaServicio! < 0
                      ? "text-rojo-fg font-medium"
                      : "text-foreground"
                  }
                >
                  {formatearFecha(s.proximoServicio)} (
                  {s.diasParaServicio! < 0
                    ? `vencido hace ${plural(-s.diasParaServicio!, "día")}`
                    : fechaRelativa(s.proximoServicio, hoy)}
                  )
                </span>
              </p>
            )}
            {!m.tieneDiagnostico && (
              <span className="badge-estado bg-estimado-bg text-estimado-fg">
                Sin diagnóstico previo
              </span>
            )}
          </div>
        </section>
      )}

      <section className="tarjeta p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold">
            Ficha de identificación (DNI)
          </h2>
          {!editar && (
            <Link
              href={`${volverA}?editar=1`}
              className="btn-secundario btn-sm"
            >
              Editar
            </Link>
          )}
        </div>
        {editar ? (
          <>
            <form action={actualizarMaquinaAction} className="space-y-4">
              <input type="hidden" name="id" value={m.id} />
              <CamposMaquina m={m} clientes={clientes} modelos={modelos} />
              <div className="flex justify-end gap-2">
                <Link href={volverA} className="btn-secundario">
                  Cancelar
                </Link>
                <BotonEnviar enviando="Guardando…">Guardar ficha</BotonEnviar>
              </div>
            </form>
            {h.informes.length === 0 && (
              <form
                action={eliminarMaquinaAction}
                className="mt-4 pt-4 border-t border-border flex flex-wrap items-center justify-between gap-2"
              >
                <input type="hidden" name="id" value={m.id} />
                <p className="text-xs text-foreground-muted">
                  ¿La diste de alta por error? Mientras no tenga informes se
                  puede eliminar.
                </p>
                <ConfirmarBoton
                  className="btn-peligro btn-sm"
                  mensaje={`¿Eliminar ${m.nombre}? Se borran también sus recordatorios.`}
                >
                  Eliminar máquina
                </ConfirmarBoton>
              </form>
            )}
          </>
        ) : (
          <>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3 text-sm">
              <Dato label="ID de laboratorio" valor={m.identificacion} />
              <Dato label="Número de serie" valor={m.numeroSerie} />
              <Dato
                label="Modelo"
                valor={[m.modeloTexto, m.fabricante && `(${m.fabricante})`]
                  .filter(Boolean)
                  .join(" ")}
              />
              {CAMPOS_FICHA.map((c) => (
                <Dato
                  key={c.campo}
                  label={c.etiqueta}
                  valor={
                    ficha[c.campo] === "si"
                      ? "Sí"
                      : ficha[c.campo] === "no"
                        ? "No"
                        : ficha[c.campo]
                  }
                />
              ))}
            </dl>
            {m.notas && (
              <p className="text-sm text-foreground-muted mt-3 border-t border-border pt-3">
                {m.notas}
              </p>
            )}
          </>
        )}
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-1">
          Pendientes de esta máquina
        </h2>
        <p className="text-xs text-foreground-muted mb-2">
          Recomendaciones y hallazgos de los informes, y recordatorios. Cada uno
          se cierra a mano, contando cómo se resolvió.
        </p>
        {abiertos.length === 0 ? (
          <Vacio>Nada pendiente.</Vacio>
        ) : (
          <ul className="tarjeta">
            {abiertos.map((p) => (
              <FilaPendiente
                key={p.id}
                p={p}
                hoy={hoy}
                volverA={volverA}
                informeNumero={p.informeId ? numeroDe.get(p.informeId) : null}
                puedeEditar
              />
            ))}
          </ul>
        )}
        <details className="mt-2">
          <summary className="text-sm text-accent cursor-pointer">
            + Agregar recordatorio
          </summary>
          <form
            action={agregarRecordatorioAction}
            className="tarjeta p-4 mt-2 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
          >
            <input type="hidden" name="maquinaId" value={m.id} />
            <div>
              <label className="etiqueta" htmlFor="texto">
                Qué hay que hacer
              </label>
              <input
                id="texto"
                name="texto"
                required
                className="input w-full"
                placeholder="Ej.: llamar por la cotización de la caja reductora"
              />
            </div>
            <div>
              <label className="etiqueta" htmlFor="fechaAviso">
                Avisar el
              </label>
              <input
                id="fechaAviso"
                name="fechaAviso"
                type="date"
                required
                className="input"
              />
            </div>
            <div>
              <label className="etiqueta" htmlFor="prioridad">
                Prioridad
              </label>
              <select
                id="prioridad"
                name="prioridad"
                className="input"
                defaultValue="normal"
              >
                <option value="normal">{PRIORIDAD_LABEL.normal}</option>
                <option value="urgente">{PRIORIDAD_LABEL.urgente}</option>
              </select>
            </div>
            <button className="btn">Agregar</button>
          </form>
        </details>
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-2">
          Historial de intervenciones
        </h2>
        {h.informes.length === 0 ? (
          <Vacio
            neutro
            accion={
              <Link
                href={`/servicio-tecnico/informes/nuevo?maquina=${id}`}
                className="btn-texto"
              >
                Hacer el primer informe
              </Link>
            }
          >
            Todavía no hay informes.
          </Vacio>
        ) : (
          <div className="space-y-3">
            {h.informes.map((inf) => {
              const d = datosVacios(inf.datos as Partial<DatosInforme>);
              const c = contarRespuestas(
                inf.items as ItemPlantilla[],
                d.respuestas,
              );
              const resumen =
                d.resumenServicio ||
                d.resumenDiagnostico ||
                d.correctivo.desperfecto_informado;
              return (
                <article key={inf.id} className="tarjeta p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="font-semibold">
                        Informe {inf.numero}
                      </span>
                      <span className="badge-estado bg-accent-soft text-accent-hover ml-2">
                        {TIPO_CORTO[inf.tipo] ?? inf.tipo}
                      </span>
                      {inf.estado === "borrador" && (
                        <span className="badge-estado bg-estimado-bg text-estimado-fg ml-1">
                          Borrador
                        </span>
                      )}
                      {inf.historico && (
                        <span className="badge-estado bg-surface-muted text-foreground-muted ml-1">
                          Cargado del papel
                        </span>
                      )}
                      <p className="text-xs text-foreground-muted mt-0.5">
                        {formatearFecha(inf.fecha, "Sin fecha")}
                        {inf.tecnicoNombre && ` · ${inf.tecnicoNombre}`}
                        {c.hechos > 0 &&
                          ` · ${c.hechos} de ${c.total} ítems relevados`}
                        {c.m > 0 && ` · ${c.m} en M`}
                        {c.r > 0 && ` · ${c.r} en R`}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Link
                        href={`/servicio-tecnico/informes/${inf.id}`}
                        className="btn-secundario btn-sm"
                      >
                        {inf.estado === "borrador"
                          ? "Seguir cargando"
                          : "Ver informe"}
                      </Link>
                      {inf.estado === "cerrado" && (
                        <Link
                          href={`/servicio-tecnico/informes/${inf.id}/imprimir`}
                          className="btn-secundario btn-sm"
                        >
                          PDF
                        </Link>
                      )}
                    </div>
                  </div>
                  {resumen && (
                    <p className="text-sm mt-2 whitespace-pre-line line-clamp-4">
                      {resumen}
                    </p>
                  )}
                  {d.hallazgos.some((x) => x.texto.trim()) && (
                    <ul className="mt-2 text-sm space-y-0.5">
                      {d.hallazgos.filter((x) => x.texto.trim()).map((x, i) => (
                        <li key={i} className="text-naranja-fg">
                          ▲ {x.texto}
                          {x.prioridad !== "normal" && (
                            <span className="text-xs">
                              {" "}
                              · {PRIORIDAD_LABEL[x.prioridad as Prioridad]}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-xs text-foreground-muted mt-2">
                    Repuestos:{" "}
                    {d.repuestos.length
                      ? d.repuestos
                          .map(
                            (r) =>
                              `${r.descripcion}${r.cantidad ? ` ×${r.cantidad}` : ""}${r.provistoCliente ? " (lo provee el cliente)" : ""}`,
                          )
                          .join(", ")
                      : "ninguno"}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-1">Evolución de mediciones</h2>
        <p className="text-xs text-foreground-muted mb-2">
          Valores de metrología de los últimos informes cerrados. La tolerancia
          se carga en la plantilla de checklist.
        </p>
        {h.mediciones.length === 0 ? (
          <Vacio neutro>Todavía no hay mediciones cargadas.</Vacio>
        ) : (
          <div className="tarjeta overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-foreground-muted text-xs">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Medición</th>
                  {h.columnasMediciones.map((c) => (
                    <th
                      key={c.id}
                      className="text-right px-4 py-2 font-medium whitespace-nowrap"
                    >
                      {c.numero}
                      <span className="block font-normal">
                        {formatearFecha(c.fecha, "sin fecha")}
                      </span>
                    </th>
                  ))}
                  <th className="text-right px-4 py-2 font-medium">
                    Tolerancia
                  </th>
                </tr>
              </thead>
              <tbody>
                {h.mediciones.map((x) => (
                  <tr key={x.itemId} className="border-t border-border">
                    <td className="px-4 py-2.5">{x.texto}</td>
                    {h.columnasMediciones.map((c) => (
                      <td
                        key={c.id}
                        className="px-4 py-2.5 text-right tabular-nums"
                      >
                        {x.valores[c.id] ?? "—"}
                      </td>
                    ))}
                    <td className="px-4 py-2.5 text-right text-foreground-muted">
                      {x.tolerancia || "a definir"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {cerrados.length > 0 && (
        <details>
          <summary className="text-sm text-accent cursor-pointer">
            Pendientes cerrados ({cerrados.length})
          </summary>
          <ul className="tarjeta mt-2">
            {cerrados.map((p) => (
              <FilaPendiente
                key={p.id}
                p={p}
                hoy={hoy}
                volverA={volverA}
                informeNumero={p.informeId ? numeroDe.get(p.informeId) : null}
                puedeEditar={false}
              />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Dato({ label, valor }: { label: string; valor?: string | null }) {
  return (
    <div>
      <dt className="text-xs text-foreground-muted">{label}</dt>
      <dd className={valor ? "" : "text-foreground-muted italic"}>
        {valor || "a confirmar"}
      </dd>
    </div>
  );
}
