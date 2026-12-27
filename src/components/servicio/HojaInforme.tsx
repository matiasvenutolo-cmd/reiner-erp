/* eslint-disable @next/next/no-img-element */
import type { InformeCompleto } from "@/lib/data/servicio";
import { formatearFecha } from "@/lib/formato";
import { CAMPOS_FICHA, ESTADO_MAQUINA_LABEL, FIRMAS, PRIORIDAD_LABEL, TIPO_CORRECTIVO, contarRespuestas, lineas, type EstadoMaquina, type ItemPlantilla, type Prioridad, type Seccion } from "@/lib/servicio/reglas";

/**
 * Informe de servicio para imprimir o guardar como PDF, con el formato del Excel "PS 01 - Informe de servicio
 * tecnico": una hoja por parte, encabezado REINER · título · hoja N de M. Sólo las partes del tipo de servicio.
 */
export function HojaInforme({ inf, baseFotos, cuestionario, conjuntos }: { inf: InformeCompleto; baseFotos: string; cuestionario: string[]; conjuntos: Record<string, string> }) {
  const d = inf.datosDoc;
  const items = inf.itemsDoc;
  const tiene = (p: string) => inf.partes.includes(p);
  const total = contarRespuestas(items, d.respuestas);
  const seccion = (s: Seccion) => items.filter((i) => i.seccion === s);
  const conRespuestas = (s: Seccion) => contarRespuestas(seccion(s), d.respuestas).hechos > 0;
  // En los informes cargados del papel sólo se pasaron algunas respuestas: no se imprimen checklists vacíos.
  const mostrarChecklist = (s: Seccion) => seccion(s).length > 0 && (!inf.historico || conRespuestas(s));

  const hojas: { titulo: string; cuerpo: React.ReactNode }[] = [];
  if (tiene("dni"))
    hojas.push({
      titulo: "DNI · Ficha de identificación",
      cuerpo: (
        <table className="t">
          <tbody>
            <Fila k="ID de laboratorio" v={d.identificacion || inf.maquina.identificacion} />
            <Fila k="Número de serie" v={d.numeroSerie || inf.maquina.numeroSerie} />
            {CAMPOS_FICHA.map((c) => (
              <Fila key={c.campo} k={c.etiqueta} v={d.ficha[c.campo] === "si" ? "Sí" : d.ficha[c.campo] === "no" ? "No" : d.ficha[c.campo]} />
            ))}
          </tbody>
        </table>
      ),
    });
  if (inf.tipo === TIPO_CORRECTIVO)
    hojas.push({
      titulo: "Servicio técnico · Correctivo",
      cuerpo: (
        <table className="t">
          <tbody>
            <Fila k="Solicitado por" v={d.correctivo.solicitado_por} />
            <Fila k="Desperfecto o requerimiento informado" v={d.correctivo.desperfecto_informado} />
            <Fila k="Estado en que se encontró la máquina" v={d.correctivo.estado_encontrado?.join(", ")} />
            <Fila k="Estado luego del trabajo" v={d.correctivo.estado_final} />
            <Fila k="Hora de salida del taller" v={d.correctivo.hora_salida_taller} />
            <Fila k="Tiempo en el laboratorio" v={d.correctivo.tiempo_en_laboratorio} />
            <Fila k="Hora de regreso al taller" v={d.correctivo.hora_regreso_taller} />
          </tbody>
        </table>
      ),
    });
  if (tiene("informe_diagnostico")) hojas.push({ titulo: "Informe diagnóstico", cuerpo: <Renglones titulo="Resumen" texto={d.resumenDiagnostico} min={14} /> });
  if (tiene("cuestionario"))
    hojas.push({
      titulo: "Cuestionario",
      cuerpo: (
        <div className="space-y-3">
          {cuestionario.map((q, i) => (
            <div key={i}>
              <p className="font-semibold text-[11px]">
                {i + 1}. {q}
              </p>
              <p className="renglon min-h-[2.2em] whitespace-pre-line">{d.cuestionario[i] || " "}</p>
            </div>
          ))}
        </div>
      ),
    });
  if (tiene("checklist_diagnostico") && mostrarChecklist("diagnostico"))
    hojas.push({ titulo: "Checklist de diagnóstico", cuerpo: <TablaChecklist items={seccion("diagnostico")} r={d.respuestas} columnas={["B", "R", "M"]} notas={d.notasDiagnostico} /> });
  if (tiene("checklist_metrologia") && mostrarChecklist("metrologia"))
    hojas.push({ titulo: "Checklist metrología", cuerpo: <TablaChecklist items={seccion("metrologia")} r={d.respuestas} columnas={["V", "B", "M"]} /> });
  if (tiene("informe_servicio"))
    hojas.push({
      titulo: "Informe servicio",
      cuerpo: (
        <div className="space-y-4">
          <Renglones titulo={inf.tipo === TIPO_CORRECTIVO ? "Trabajo realizado" : "Resumen"} texto={d.resumenServicio} min={8} />
          <Renglones titulo="Recomendaciones" texto={lineas(d.recomendaciones).map((l) => `- ${l}`).join("\n")} min={4} />
          <div>
            <p className="font-bold text-[11px] uppercase">Repuestos utilizados:</p>
            {d.repuestos.length ? (
              d.repuestos.map((r, i) => (
                <p key={i} className="renglon">
                  {r.descripcion}
                  {r.cantidad && ` × ${r.cantidad}`}
                  {r.provistoCliente && " (lo provee el cliente)"}
                </p>
              ))
            ) : (
              <p className="renglon">Ninguno</p>
            )}
          </div>
        </div>
      ),
    });
  if (tiene("checklist_servicio") && mostrarChecklist("servicio"))
    hojas.push({ titulo: "Check list servicio", cuerpo: <TablaChecklist items={seccion("servicio")} r={d.respuestas} columnas={["SI", "NO"]} notas={d.notasServicio} /> });
  if (tiene("hallazgos") || tiene("logbook"))
    hojas.push({
      titulo: tiene("hallazgos") ? "Hallazgos · fuera de alcance" : "Logbook",
      cuerpo: (
        <div className="space-y-4">
          {tiene("hallazgos") && (
            <div>
              <p className="font-bold text-[11px] uppercase">Hallazgos:</p>
              {d.hallazgos.some((h) => h.texto.trim()) ? (
                d.hallazgos.filter((h) => h.texto.trim()).map((h, i) => (
                  <p key={i} className="renglon">
                    - {h.texto}
                    {h.conjunto && ` · ${h.conjunto} ${conjuntos[h.conjunto] ?? ""}`}
                    {h.prioridad !== "normal" && ` · ${PRIORIDAD_LABEL[h.prioridad as Prioridad]}`}
                  </p>
                ))
              ) : (
                <p className="renglon">Sin hallazgos.</p>
              )}
            </div>
          )}
          {tiene("logbook") && (
            <div>
              <p className="font-bold text-[11px] uppercase">Revisión del logbook:</p>
              <p className="renglon">{d.logbook.estado === "sin_novedades" ? "Revisado sin novedades." : d.logbook.estado === "novedades" ? d.logbook.texto || "Con novedades." : "No se registró."}</p>
            </div>
          )}
        </div>
      ),
    });
  const fotos = d.fotos;
  if (fotos.length)
    hojas.push({
      titulo: "Anexo · fotos",
      cuerpo: (
        <div className="grid grid-cols-2 gap-3">
          {fotos.map((f) => (
            <figure key={f.pathname} className="break-inside-avoid">
              <img src={`${baseFotos}/${f.pathname}`} alt="" className="w-full h-56 object-cover border border-black" />
              <figcaption className="text-[10px] mt-0.5">{items.find((i) => i.id === f.itemId)?.texto ?? "General"}</figcaption>
            </figure>
          ))}
        </div>
      ),
    });

  const n = hojas.length + 1;
  return (
    <div className="informe-st text-black bg-white">
      <style>{`
        .informe-st { font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: 12px; }
        .informe-st .hoja { width: 186mm; min-height: 270mm; margin: 0 auto 8mm; padding: 6mm; border: 1px solid #ddd; background: white; }
        .informe-st .t { width: 100%; border-collapse: collapse; }
        .informe-st .t td, .informe-st .t th { border: 1.5px solid #222; padding: 3px 6px; vertical-align: top; }
        .informe-st .t th { font-style: italic; text-transform: uppercase; font-size: 11px; background: #f3f3f3; }
        .informe-st .renglon { border-bottom: 1px solid #555; padding: 2px 2px; min-height: 1.6em; }
        .informe-st .c-verde { background: #c6efce; color: #0b5d1e; }
        .informe-st .c-amarillo { background: #ffeb9c; color: #7a5200; }
        .informe-st .c-rojo { background: #ffc7ce; color: #9c0006; }
        .informe-st .c-gris { background: #d9d9d9; color: #333; }
        /* El navegador saca los fondos al imprimir si no se le pide lo contrario. */
        .informe-st td, .informe-st th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        @media print {
          @page { size: A4; margin: 10mm; }
          body { background: white !important; }
          main { padding: 0 !important; }
          .informe-st .hoja { border: none; margin: 0; padding: 0; min-height: auto; break-after: page; }
          .informe-st .hoja:last-child { break-after: auto; }
        }
      `}</style>

      {/* Carátula */}
      <section className="hoja">
        <div className="border-2 border-black mx-auto w-[70%] p-3 text-center">
          <img src="/reiner-logo.png" alt="REINER" className="mx-auto h-14 object-contain" />
          <p className="text-lg text-gray-600 mt-1">Tailor-made pharma solutions</p>
        </div>
        <h1 className="border-2 border-black text-center text-2xl font-bold italic py-2 mt-8">INFORME SERVICIO TÉCNICO</h1>
        <table className="t mt-6 text-[14px]">
          <tbody>
            <Fila k="Número de servicio" v={inf.numero} grande />
            <Fila k="Tipo de servicio" v={inf.tipoNombre} grande />
            <Fila k="Identificación" v={inf.maquina.nombre} grande />
            <Fila k="Estado de la máquina" v={ESTADO_MAQUINA_LABEL[inf.estadoMaquina as EstadoMaquina] ?? inf.estadoMaquina} grande color={COLOR_ESTADO[inf.estadoMaquina as EstadoMaquina]} />
            <Fila k="Fecha de intervención" v={formatearFecha(inf.fecha, "")} grande />
            <Fila k="Laboratorio" v={[inf.maquina.clienteNombre, inf.maquina.planta].filter(Boolean).join(" · ")} grande />
            <Fila k="Técnico responsable" v={inf.tecnicoNombre} grande />
          </tbody>
        </table>
        <div className="grid grid-cols-2 gap-x-10 gap-y-8 mt-10">
          {FIRMAS.map((f) => {
            const x = d.firmas[f.rol];
            return (
              <div key={f.rol} className="text-center">
                <div className="h-20 flex items-end justify-center">{x?.imagen && <img src={x.imagen} alt="" className="max-h-20 object-contain" />}</div>
                <div className="border-t-2 border-black pt-1 font-bold italic text-[12px] uppercase">Firma del {f.etiqueta.replace(" (Reiner)", "").toLowerCase()}</div>
                {x?.imagen && (
                  <p className="text-[10px]">
                    {[x.nombre, x.fecha && new Date(x.fecha).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" })].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-[10px] text-gray-600 mt-10 text-center">
          {inf.historico
            ? "Informe cargado en el sistema a partir del original en papel."
            : `${total.total ? `Se relevaron ${total.hechos} de ${total.total} ítems de checklist. ` : ""}${inf.estado === "cerrado" ? "Informe cerrado" : "BORRADOR · sin cerrar"}.`}
        </p>
      </section>

      {hojas.map((h, i) => (
        <section key={h.titulo} className="hoja">
          <table className="t mb-3">
            <tbody>
              <tr>
                <td className="w-[28%] text-center">
                  <img src="/reiner-logo.png" alt="REINER" className="mx-auto h-7 object-contain" />
                  <span className="text-[9px] text-gray-600">Tailor-made pharma solutions</span>
                </td>
                <td className="text-center text-lg font-bold italic uppercase align-middle">{h.titulo}</td>
                <td className="w-[18%] text-[10px] font-bold text-center p-0">
                  <div className="border-b-[1.5px] border-[#222] py-1">HOJA {i + 2} de {n}</div>
                  <div className="py-1">N° Inf: {inf.numero}</div>
                </td>
              </tr>
            </tbody>
          </table>
          {h.cuerpo}
        </section>
      ))}
    </div>
  );
}

/** Reunión 23/12: los estados salen en color, los mismos que en la carga del informe. */
const COLOR_RESPUESTA: Record<string, string> = { B: "c-verde", SI: "c-verde", R: "c-amarillo", M: "c-rojo", NO: "c-gris" };
const COLOR_ESTADO: Record<EstadoMaquina, string> = { operativa: "c-verde", con_observaciones: "c-amarillo", detenida: "c-rojo", fuera_de_servicio: "c-rojo" };

function Fila({ k, v, grande, color }: { k: string; v?: string | null; grande?: boolean; color?: string }) {
  return (
    <tr>
      <td className={`w-1/2 font-bold italic uppercase ${grande ? "text-center py-2" : "text-[11px]"}`}>{k}</td>
      <td className={`${grande ? "text-center py-2" : ""} ${v && color ? `font-bold ${color}` : ""}`}>{v || ""}</td>
    </tr>
  );
}

function Renglones({ titulo, texto, min }: { titulo: string; texto: string; min: number }) {
  const ls = (texto || "").split("\n");
  return (
    <div>
      <p className="font-bold text-[11px] uppercase">{titulo}:</p>
      {[...ls, ...Array(Math.max(0, min - ls.length)).fill("")].map((l, i) => (
        <p key={i} className="renglon">
          {l || " "}
        </p>
      ))}
    </div>
  );
}

function TablaChecklist({ items, r, columnas, notas }: { items: ItemPlantilla[]; r: Record<string, { v?: string; valor?: string; obs?: string }>; columnas: string[]; notas?: string }) {
  const grupos = [...new Set(items.map((i) => i.grupo))];
  return (
    <>
      <table className="t text-[11px]">
        {grupos.map((g) => (
          <tbody key={g}>
            <tr>
              <th className="text-left">{g}</th>
              {columnas.map((c) => (
                <th key={c} className="w-9 text-center">
                  {c === "SI" ? "SÍ" : c}
                </th>
              ))}
              <th className="w-[38%]">Observaciones</th>
            </tr>
            {items
              .filter((i) => i.grupo === g)
              .map((it) => {
                const x = r[it.id] ?? {};
                return (
                  <tr key={it.id}>
                    <td className="uppercase italic">{it.texto}</td>
                    {columnas.map((c) => (
                      <td key={c} className={`text-center font-bold tabular-nums ${c !== "V" && x.v === c ? (COLOR_RESPUESTA[c] ?? "") : ""}`}>
                        {c === "V" ? (x.valor ?? "") : x.v === c ? "X" : ""}
                      </td>
                    ))}
                    <td>{x.obs ?? ""}</td>
                  </tr>
                );
              })}
          </tbody>
        ))}
      </table>
      {notas ? (
        <div className="mt-3">
          <Renglones titulo="Notas" texto={notas} min={2} />
        </div>
      ) : null}
    </>
  );
}
