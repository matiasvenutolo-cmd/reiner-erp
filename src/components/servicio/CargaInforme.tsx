"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { guardarBorradorAction, subirFotoAction, cerrarInformeAction } from "@/app/actions/servicio";
import { FirmaPad } from "./FirmaPad";
import {
  CAMPOS_FICHA,
  ESTADOS_MAQUINA,
  ESTADO_MAQUINA_LABEL,
  FIRMAS,
  PRIORIDAD_LABEL,
  TIPO_CORRECTIVO,
  contarRespuestas,
  faltaParaCerrar,
  type ItemPlantilla,
  type Parte,
  type Respuesta,
  type Seccion,
  type Valor,
} from "@/lib/servicio/reglas";
import { ESTADO_ENCONTRADO, ESTADO_FINAL, type DatosInforme, type Foto } from "@/lib/servicio/documento";

type Props = {
  id: string;
  numero: string;
  tipo: string;
  tipoNombre: string;
  maquina: { nombre: string; clienteNombre: string; planta: string };
  partes: Parte[];
  items: ItemPlantilla[];
  ocultos: { id: string; texto: string; motivo: string }[];
  inicial: { datos: DatosInforme; estadoMaquina: string; fecha: string; tecnicoNombre: string; version: number };
  anteriores: Record<string, string>;
  cuestionario: string[];
  conjuntos: { codigo: string; nombre: string }[];
  baseFotos: string;
};

type Pestana = "caratula" | "cuestionario" | Seccion | "informe" | "hallazgos" | "logbook" | "firmas";
type Local = { doc: Doc; version: number; sucio: boolean; fotosPendientes: FotoPendiente[] };
type Doc = Props["inicial"];
type FotoPendiente = { id: string; itemId: string | null; dataUrl: string };
type EstadoSync = "sincronizado" | "guardando" | "sin_senal" | "error";

const clave = (id: string) => `reiner-st-informe-${id}`;

/**
 * Carga del informe en la tablet (18/12). Cada cambio se guarda en la tablet al instante y se manda al servidor
 * a los segundos; sin señal queda "Guardado en la tablet" y se sincroniza solo al volver la conexión.
 */
export function CargaInforme(p: Props) {
  const router = useRouter();
  const [doc, setDoc] = useState<Doc>(p.inicial);
  const [version, setVersion] = useState(p.inicial.version);
  const [sucio, setSucio] = useState(false);
  const [sync, setSync] = useState<EstadoSync>("sincronizado");
  const [aviso, setAviso] = useState<string | null>(null);
  const [fotosPendientes, setFotosPendientes] = useState<FotoPendiente[]>([]);
  const [cerrando, setCerrando] = useState(false);
  const versionRef = useRef(version);
  const docRef = useRef(doc);
  const enVuelo = useRef(false);
  const subiendoFotos = useRef(false);
  const ultimoError = useRef<string | null>(null);
  const fotosPendientesRef = useRef(fotosPendientes);
  useEffect(() => {
    versionRef.current = version;
    docRef.current = doc;
    fotosPendientesRef.current = fotosPendientes;
  });

  // Al abrir: si la tablet tiene cambios que no llegaron al servidor, se usan esos. Se lee una sola vez y
  // después de hidratar (en el servidor no hay localStorage), por eso el setState va dentro del efecto.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(clave(p.id));
      if (!raw) return;
      const local = JSON.parse(raw) as Local;
      if (local.fotosPendientes?.length) setFotosPendientes(local.fotosPendientes);
      if (local.sucio) {
        setDoc(local.doc);
        setSucio(true);
        if (p.inicial.version > local.version) setAviso("Había cambios en esta tablet que no se habían enviado y alguien más guardó este informe mientras tanto: quedan los de esta tablet.");
      }
    } catch {
      /* localStorage lleno o deshabilitado: se sigue sólo con el servidor */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const guardarLocal = useCallback(
    (d: Doc, s: boolean, fotos: FotoPendiente[]) => {
      try {
        localStorage.setItem(clave(p.id), JSON.stringify({ doc: d, version: versionRef.current, sucio: s, fotosPendientes: fotos } satisfies Local));
      } catch {
        setAviso("La tablet no tiene más lugar para guardar sin señal. Conectate para que se envíe lo cargado.");
      }
    },
    [p.id],
  );

  const cambiar = useCallback(
    (f: (d: Doc) => Doc) => {
      setDoc((prev) => {
        const nuevo = f(prev);
        guardarLocal(nuevo, true, fotosPendientesRef.current);
        return nuevo;
      });
      setSucio(true);
    },
    [guardarLocal],
  );
  const cambiarDatos = useCallback((f: (d: DatosInforme) => DatosInforme) => cambiar((d) => ({ ...d, datos: f(d.datos) })), [cambiar]);

  // Envío al servidor: a los 1,5 s del último cambio, y reintento al volver la señal o cada 20 s.
  const enviar = useCallback(async (): Promise<boolean> => {
    if (enVuelo.current) return false;
    enVuelo.current = true;
    ultimoError.current = null;
    const d = docRef.current;
    setSync("guardando");
    try {
      const r = await guardarBorradorAction(p.id, { datos: d.datos, estadoMaquina: d.estadoMaquina, fecha: d.fecha, tecnicoNombre: d.tecnicoNombre }, versionRef.current);
      if (!r.ok) {
        setSync("error");
        setAviso(r.error);
        ultimoError.current = r.error;
        return false;
      }
      versionRef.current = r.version;
      setVersion(r.version);
      if (r.pisoOtro) setAviso("Otra persona había guardado este informe: quedó lo de esta tablet.");
      const sigueIgual = docRef.current === d;
      setSucio(!sigueIgual);
      if (sigueIgual) guardarLocal(d, false, fotosPendientesRef.current);
      setSync("sincronizado");
      return sigueIgual;
    } catch {
      // Sin respuesta del servidor: puede ser falta de señal o la sesión vencida (el pedido se redirige al login).
      if (await sesionVencida()) {
        setSync("error");
        const msg = "Se cerró la sesión: entrá de nuevo al sistema (en otra pestaña) y volvé acá. Lo cargado quedó guardado en la tablet.";
        setAviso(msg);
        ultimoError.current = msg;
      } else setSync("sin_senal");
      return false;
    } finally {
      enVuelo.current = false;
    }
  }, [p.id, guardarLocal]);

  useEffect(() => {
    if (!sucio) return;
    const t = setTimeout(() => void enviar(), 1500);
    return () => clearTimeout(t);
  }, [doc, sucio, enviar]);

  // Fotos sacadas sin señal: se suben cuando vuelve.
  const subirPendientes = useCallback(async () => {
    // Una sola subida a la vez: dos fotos seguidas (o el reintento cada 20 s) no deben subir la misma dos veces.
    if (subiendoFotos.current) return;
    subiendoFotos.current = true;
    const intentadas = new Set<string>();
    try {
      // Toma también las fotos que se sacan mientras se sube otra.
      for (let f: FotoPendiente | undefined = fotosPendientesRef.current[0]; f; f = fotosPendientesRef.current.find((x) => !intentadas.has(x.id))) {
        intentadas.add(f.id);
        try {
          const blob = await (await fetch(f.dataUrl)).blob();
          const fd = new FormData();
          fd.set("foto", new File([blob], "foto.jpg", { type: "image/jpeg" }));
          fd.set("informeId", p.id);
          const r = await subirFotoAction(fd);
          if (!r.ok) {
            setAviso(r.error);
            continue;
          }
          // Si la quitaron mientras se subía, no se agrega.
          if (!fotosPendientesRef.current.some((x) => x.id === f!.id)) continue;
          const restantes = fotosPendientesRef.current.filter((x) => x.id !== f!.id);
          setFotosPendientes(restantes);
          fotosPendientesRef.current = restantes;
          const itemId = f.itemId;
          cambiarDatos((d) => ({ ...d, fotos: [...d.fotos, { pathname: r.pathname, itemId, nombre: "" }] }));
        } catch {
          setSync("sin_senal");
          return;
        }
      }
    } finally {
      subiendoFotos.current = false;
    }
  }, [p.id, cambiarDatos]);

  useEffect(() => {
    const reintentar = () => {
      if (sucio) void enviar();
      if (fotosPendientesRef.current.length) void subirPendientes();
    };
    // Al volver a la pestaña (por ejemplo, después de entrar de nuevo al sistema en otra) también reintenta.
    window.addEventListener("online", reintentar);
    window.addEventListener("focus", reintentar);
    const iv = setInterval(() => {
      if (sync === "sin_senal" || (sync === "error" && sucio) || fotosPendientesRef.current.length) reintentar();
    }, 20000);
    return () => {
      window.removeEventListener("online", reintentar);
      window.removeEventListener("focus", reintentar);
      clearInterval(iv);
    };
  }, [sucio, sync, enviar, subirPendientes]);

  useEffect(() => {
    const salir = (e: BeforeUnloadEvent) => {
      if (sucio || fotosPendientes.length) e.preventDefault();
    };
    window.addEventListener("beforeunload", salir);
    return () => window.removeEventListener("beforeunload", salir);
  }, [sucio, fotosPendientes.length]);

  const agregarFoto = async (archivo: File, itemId: string | null) => {
    let dataUrl: string;
    try {
      dataUrl = await comprimir(archivo);
    } catch {
      setAviso("No se pudo leer la foto. Probá sacarla de nuevo.");
      return;
    }
    const pendiente = { id: crypto.randomUUID(), itemId, dataUrl };
    const lista = [...fotosPendientesRef.current, pendiente];
    setFotosPendientes(lista);
    fotosPendientesRef.current = lista;
    guardarLocal(docRef.current, sucio, lista);
    void subirPendientes();
  };

  const quitarFoto = (cual: { pathname?: string; pendienteId?: string }) => {
    if (!window.confirm("¿Quitar esta foto del informe?")) return;
    if (cual.pendienteId) {
      const lista = fotosPendientesRef.current.filter((x) => x.id !== cual.pendienteId);
      setFotosPendientes(lista);
      fotosPendientesRef.current = lista;
      guardarLocal(docRef.current, sucio, lista);
    } else if (cual.pathname) {
      cambiarDatos((d) => ({ ...d, fotos: d.fotos.filter((f) => f.pathname !== cual.pathname) }));
    }
  };

  // ── Pestañas ──
  const porSeccion = useMemo(() => {
    const out: Record<Seccion, ItemPlantilla[]> = { diagnostico: [], metrologia: [], servicio: [] };
    for (const it of p.items) out[it.seccion].push(it);
    return out;
  }, [p.items]);
  const tiene = (x: Parte) => p.partes.includes(x);
  const pestanas: { id: Pestana; label: string }[] = [
    { id: "caratula", label: tiene("dni") ? "Carátula y DNI" : "Carátula" },
    ...(tiene("cuestionario") ? [{ id: "cuestionario" as const, label: "Cuestionario" }] : []),
    ...(["diagnostico", "metrologia", "servicio"] as Seccion[])
      .filter((s) => porSeccion[s].length)
      .map((s) => {
        const c = contarRespuestas(porSeccion[s], doc.datos.respuestas);
        return { id: s, label: `${s === "diagnostico" ? "Checklist diagnóstico" : s === "metrologia" ? "Metrología" : "Checklist servicio"} · ${c.hechos}/${c.total}` };
      }),
    { id: "informe", label: p.tipo === TIPO_CORRECTIVO ? "Trabajo y repuestos" : "Informe y repuestos" },
    ...(tiene("hallazgos") ? [{ id: "hallazgos" as const, label: `Hallazgos${doc.datos.hallazgos.length ? ` · ${doc.datos.hallazgos.length}` : ""}` }] : []),
    ...(tiene("logbook") ? [{ id: "logbook" as const, label: "Logbook" }] : []),
    { id: "firmas", label: "Firmas y cierre" },
  ];
  const [pestana, setPestana] = useState<Pestana>("caratula");
  const total = contarRespuestas(p.items, doc.datos.respuestas);
  const falta = faltaParaCerrar(doc.datos.firmas);

  const responder = (itemId: string, cambio: Partial<Respuesta>) =>
    cambiarDatos((d) => {
      const r = { ...d.respuestas[itemId], ...cambio };
      const respuestas = { ...d.respuestas };
      if (!r.v && !r.valor && !r.obs) delete respuestas[itemId];
      else respuestas[itemId] = r;
      return { ...d, respuestas };
    });

  const cerrar = async () => {
    if (falta) return setAviso(falta);
    if (!window.confirm(`¿Cerrar el informe ${p.numero}? Queda de solo lectura y sus recomendaciones y hallazgos pasan a pendientes de la máquina.`)) return;
    setCerrando(true);
    if (fotosPendientesRef.current.length) await subirPendientes();
    if (fotosPendientesRef.current.length) {
      setCerrando(false);
      return setAviso("Hay fotos que todavía no se subieron. Para cerrar hace falta señal.");
    }
    // Si justo se está enviando un guardado, se espera a que termine.
    for (let i = 0; i < 40 && enVuelo.current; i++) await new Promise((ok) => setTimeout(ok, 250));
    if (sucio && !(await enviar())) {
      // Reintento: el último cambio pudo llegar mientras se enviaba el anterior.
      if (!(await enviar())) {
        setCerrando(false);
        return setAviso(ultimoError.current ?? "No hay señal para cerrar. Lo cargado quedó guardado en la tablet: cerralo cuando vuelva la conexión.");
      }
    }
    try {
      const r = await cerrarInformeAction(p.id);
      if (!r.ok) {
        setCerrando(false);
        return setAviso(r.error);
      }
      localStorage.removeItem(clave(p.id));
      router.push(`/servicio-tecnico/informes/${p.id}?ok=${encodeURIComponent(`Informe ${r.numero} cerrado. Ya podés descargar el PDF o compartirlo.`)}`);
      router.refresh();
    } catch {
      setCerrando(false);
      setAviso("No hay señal para cerrar. Lo cargado quedó guardado en la tablet.");
    }
  };

  const d = doc.datos;
  return (
    <div className="planta-st space-y-4 pb-24">
      <header className="tarjeta p-4 sticky top-0 z-20">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold">Informe {p.numero}</h1>
          <span className="badge-estado bg-accent-soft text-accent-hover">{p.tipoNombre}</span>
          <EstadoGuardado sync={sync} sucio={sucio} fotos={fotosPendientes.length} />
          <span className="ml-auto text-sm text-foreground-muted">
            {p.maquina.nombre} · {p.maquina.clienteNombre}
          </span>
        </div>
        {total.total > 0 && (
          <div className="mt-3 flex items-center gap-3">
            <div className="flex-1 h-2 rounded-full bg-surface-muted overflow-hidden">
              <div className="h-full bg-accent transition-all" style={{ width: `${(total.hechos / total.total) * 100}%` }} />
            </div>
            <span className="text-xs text-foreground-muted tabular-nums">
              {total.hechos} de {total.total} ítems
            </span>
          </div>
        )}
      </header>

      {aviso && (
        <div role="alert" className="rounded-lg border border-naranja-borde bg-naranja-tenue text-naranja-fg px-3 py-2.5 text-sm flex items-start justify-between gap-2">
          <span>{aviso}</span>
          <button type="button" className="btn-texto btn-sm" onClick={() => setAviso(null)}>
            Entendido
          </button>
        </div>
      )}

      <nav className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" aria-label="Partes del informe">
        {pestanas.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => {
              setPestana(x.id);
              window.scrollTo({ top: 0 });
            }}
            className={`shrink-0 rounded-full px-4 min-h-[44px] text-sm font-semibold border ${pestana === x.id ? "bg-accent text-accent-foreground border-accent" : "bg-surface border-border"}`}
          >
            {x.label}
          </button>
        ))}
      </nav>

      {pestana === "caratula" && (
        <div className="space-y-4">
          <section className="tarjeta p-4 grid gap-4 sm:grid-cols-2">
            <Dato label="Número de servicio" valor={`${p.numero} (automático)`} />
            <Dato label="Laboratorio" valor={`${p.maquina.clienteNombre}${p.maquina.planta ? ` · ${p.maquina.planta}` : ""}`} />
            <Campo label="Fecha de intervención">
              <input type="date" className="input w-full" value={doc.fecha} onChange={(e) => cambiar((x) => ({ ...x, fecha: e.target.value }))} />
            </Campo>
            <Campo label="Técnico responsable">
              <input className="input w-full" value={doc.tecnicoNombre} onChange={(e) => cambiar((x) => ({ ...x, tecnicoNombre: e.target.value }))} />
            </Campo>
            <Campo label="Estado de la máquina (cómo queda)">
              <select className="input w-full" value={doc.estadoMaquina} onChange={(e) => cambiar((x) => ({ ...x, estadoMaquina: e.target.value }))}>
                {ESTADOS_MAQUINA.map((e) => (
                  <option key={e} value={e}>
                    {ESTADO_MAQUINA_LABEL[e]}
                  </option>
                ))}
              </select>
            </Campo>
          </section>

          {tiene("dni") && (
            <section className="tarjeta p-4">
              <h2 className="font-semibold mb-1">Ficha de identificación (DNI)</h2>
              <p className="text-xs text-foreground-muted mb-3">Al cerrar el informe, estos datos pasan a la ficha de la máquina.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo label="ID de laboratorio">
                  <input className="input w-full" value={d.identificacion} onChange={(e) => cambiarDatos((x) => ({ ...x, identificacion: e.target.value }))} />
                </Campo>
                <Campo label="Número de serie">
                  <input className="input w-full" value={d.numeroSerie} onChange={(e) => cambiarDatos((x) => ({ ...x, numeroSerie: e.target.value }))} />
                </Campo>
                {CAMPOS_FICHA.map((c) => (
                  <Campo key={c.campo} label={c.etiqueta}>
                    {c.tipo === "si_no" || c.tipo === "bd" ? (
                      <Opciones
                        opciones={c.tipo === "si_no" ? [["si", "Sí"], ["no", "No"]] : [["B", "B"], ["D", "D"]]}
                        valor={d.ficha[c.campo] ?? ""}
                        onCambio={(v) => cambiarDatos((x) => ({ ...x, ficha: { ...x.ficha, [c.campo]: v } }))}
                      />
                    ) : (
                      <input
                        className="input w-full"
                        inputMode={c.tipo === "numero" ? "numeric" : undefined}
                        value={d.ficha[c.campo] ?? ""}
                        onChange={(e) => cambiarDatos((x) => ({ ...x, ficha: { ...x.ficha, [c.campo]: e.target.value } }))}
                      />
                    )}
                  </Campo>
                ))}
              </div>
            </section>
          )}

          {p.tipo === TIPO_CORRECTIVO && (
            <section className="tarjeta p-4 space-y-3">
              <h2 className="font-semibold">Datos del correctivo (F-ST-101)</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo label="Solicitado por">
                  <input className="input w-full" value={d.correctivo.solicitado_por ?? ""} onChange={(e) => cambiarDatos((x) => ({ ...x, correctivo: { ...x.correctivo, solicitado_por: e.target.value } }))} />
                </Campo>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["hora_salida_taller", "Salida del taller", "time"],
                      ["tiempo_en_laboratorio", "Horas en el lab", "text"],
                      ["hora_regreso_taller", "Regreso al taller", "time"],
                    ] as const
                  ).map(([k, l, tipo]) => (
                    <Campo key={k} label={l}>
                      <input type={tipo} className="input w-full" value={d.correctivo[k] ?? ""} onChange={(e) => cambiarDatos((x) => ({ ...x, correctivo: { ...x.correctivo, [k]: e.target.value } }))} />
                    </Campo>
                  ))}
                </div>
              </div>
              <Campo label="Desperfecto o requerimiento informado por el cliente">
                <textarea rows={3} className="input w-full" value={d.correctivo.desperfecto_informado ?? ""} onChange={(e) => cambiarDatos((x) => ({ ...x, correctivo: { ...x.correctivo, desperfecto_informado: e.target.value } }))} />
              </Campo>
              <Campo label="Estado en que se encontró la máquina">
                <div className="flex flex-wrap gap-2">
                  {ESTADO_ENCONTRADO.map((e) => {
                    const sel = !!d.correctivo.estado_encontrado?.includes(e);
                    return (
                      <button
                        key={e}
                        type="button"
                        aria-pressed={sel}
                        onClick={() =>
                          cambiarDatos((x) => {
                            const prev = x.correctivo.estado_encontrado ?? [];
                            return { ...x, correctivo: { ...x.correctivo, estado_encontrado: sel ? prev.filter((y) => y !== e) : [...prev, e] } };
                          })
                        }
                        className={`rounded-lg border px-3 min-h-[44px] text-sm ${sel ? "bg-accent text-accent-foreground border-accent" : "bg-surface border-border"}`}
                      >
                        {e}
                      </button>
                    );
                  })}
                </div>
              </Campo>
              <Campo label="Estado luego del trabajo">
                <Opciones opciones={ESTADO_FINAL.map((e) => [e, e])} valor={d.correctivo.estado_final ?? ""} onCambio={(v) => cambiarDatos((x) => ({ ...x, correctivo: { ...x.correctivo, estado_final: v } }))} />
              </Campo>
            </section>
          )}
        </div>
      )}

      {pestana === "cuestionario" && (
        <section className="tarjeta p-4 space-y-4">
          <h2 className="font-semibold">Entrevista previa con el operario</h2>
          {p.cuestionario.map((q, i) => (
            <Campo key={i} label={`${i + 1}. ${q}`}>
              <textarea
                rows={2}
                className="input w-full"
                value={d.cuestionario[i] ?? ""}
                onChange={(e) =>
                  cambiarDatos((x) => {
                    const c = [...x.cuestionario];
                    c[i] = e.target.value;
                    return { ...x, cuestionario: c };
                  })
                }
              />
            </Campo>
          ))}
        </section>
      )}

      {(pestana === "diagnostico" || pestana === "metrologia" || pestana === "servicio") && (
        <Checklist
          items={porSeccion[pestana]}
          respuestas={d.respuestas}
          anteriores={p.anteriores}
          fotos={d.fotos}
          pendientes={fotosPendientes}
          baseFotos={p.baseFotos}
          onResponder={responder}
          onFoto={agregarFoto}
          onQuitarFoto={quitarFoto}
          ocultos={p.ocultos.filter((o) => o.id.startsWith(pestana === "diagnostico" ? "DIA" : pestana === "metrologia" ? "MET" : "SER"))}
          notas={pestana === "diagnostico" ? d.notasDiagnostico : pestana === "servicio" ? d.notasServicio : null}
          onNotas={(v) => cambiarDatos((x) => (pestana === "diagnostico" ? { ...x, notasDiagnostico: v } : { ...x, notasServicio: v }))}
        />
      )}

      {pestana === "informe" && (
        <section className="tarjeta p-4 space-y-4">
          {tiene("informe_diagnostico") && (
            <Campo label="Resumen del diagnóstico">
              <textarea rows={4} className="input w-full" value={d.resumenDiagnostico} onChange={(e) => cambiarDatos((x) => ({ ...x, resumenDiagnostico: e.target.value }))} />
            </Campo>
          )}
          {tiene("informe_servicio") && (
            <Campo label={p.tipo === TIPO_CORRECTIVO ? "Trabajo realizado" : "Resumen del servicio (trabajos realizados)"}>
              <textarea rows={5} className="input w-full" value={d.resumenServicio} onChange={(e) => cambiarDatos((x) => ({ ...x, resumenServicio: e.target.value }))} />
            </Campo>
          )}
          <Campo label="Recomendaciones (una por línea)">
            <textarea rows={3} className="input w-full" value={d.recomendaciones} onChange={(e) => cambiarDatos((x) => ({ ...x, recomendaciones: e.target.value }))} />
            <p className="text-xs text-foreground-muted mt-1">Cada recomendación queda como pendiente en la hoja de vida de la máquina.</p>
          </Campo>
          <div>
            <p className="etiqueta">Fotos generales</p>
            <p className="text-xs text-foreground-muted mb-2">Para fotos que no son de un ítem del checklist (la falla, la placa, el lugar). Van al anexo del PDF.</p>
            <div className="flex flex-wrap items-center gap-2">
              {d.fotos
                .filter((f) => !f.itemId)
                .map((f) => (
                  <MiniFoto key={f.pathname} src={`${p.baseFotos}/${f.pathname}`} onQuitar={() => quitarFoto({ pathname: f.pathname })} />
                ))}
              {fotosPendientes
                .filter((f) => !f.itemId)
                .map((f) => (
                  <MiniFoto key={f.id} src={f.dataUrl} pendiente onQuitar={() => quitarFoto({ pendienteId: f.id })} />
                ))}
              <label className="btn-secundario cursor-pointer min-h-[48px]">
                📷 Sacar foto
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void agregarFoto(f, null);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>
          <div>
            <p className="etiqueta">Repuestos utilizados</p>
            <div className="space-y-2">
              {d.repuestos.map((r, i) => (
                <div key={i} className="grid grid-cols-[1fr_5rem_auto_auto] gap-2 items-center">
                  <input className="input" placeholder="Repuesto" value={r.descripcion} onChange={(e) => cambiarDatos((x) => ({ ...x, repuestos: x.repuestos.map((y, j) => (j === i ? { ...y, descripcion: e.target.value } : y)) }))} />
                  <input className="input" placeholder="Cant." inputMode="decimal" value={r.cantidad} onChange={(e) => cambiarDatos((x) => ({ ...x, repuestos: x.repuestos.map((y, j) => (j === i ? { ...y, cantidad: e.target.value } : y)) }))} />
                  <label className="flex items-center gap-1.5 text-sm min-h-[44px]">
                    <input type="checkbox" className="w-5 h-5" checked={r.provistoCliente} onChange={(e) => cambiarDatos((x) => ({ ...x, repuestos: x.repuestos.map((y, j) => (j === i ? { ...y, provistoCliente: e.target.checked } : y)) }))} />
                    Lo provee el cliente
                  </label>
                  <button type="button" className="btn-peligro btn-sm" onClick={() => cambiarDatos((x) => ({ ...x, repuestos: x.repuestos.filter((_, j) => j !== i) }))}>
                    Quitar
                  </button>
                </div>
              ))}
              <button type="button" className="btn-secundario btn-sm" onClick={() => cambiarDatos((x) => ({ ...x, repuestos: [...x.repuestos, { descripcion: "", cantidad: "", provistoCliente: false }] }))}>
                + Agregar repuesto
              </button>
            </div>
          </div>
        </section>
      )}

      {pestana === "hallazgos" && (
        <section className="tarjeta p-4 space-y-3">
          <h2 className="font-semibold">Hallazgos fuera de alcance</h2>
          <p className="text-xs text-foreground-muted">Lo que se encontró y no entra en este servicio. Al cerrar, cada hallazgo queda como pendiente; los urgentes ponen la máquina en Crítica en el tablero.</p>
          {d.hallazgos.map((h, i) => (
            <div key={i} className="rounded-lg border border-border p-3 space-y-2">
              <textarea rows={2} className="input w-full" placeholder="Qué se encontró" value={h.texto} onChange={(e) => cambiarDatos((x) => ({ ...x, hallazgos: x.hallazgos.map((y, j) => (j === i ? { ...y, texto: e.target.value } : y)) }))} />
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <select className="input" value={h.conjunto} onChange={(e) => cambiarDatos((x) => ({ ...x, hallazgos: x.hallazgos.map((y, j) => (j === i ? { ...y, conjunto: e.target.value } : y)) }))}>
                  <option value="">Conjunto (opcional)</option>
                  {p.conjuntos.map((c) => (
                    <option key={c.codigo} value={c.codigo}>
                      {c.codigo} {c.nombre}
                    </option>
                  ))}
                </select>
                <Opciones
                  opciones={(["urgente", "proximo_servicio", "anual"] as const).map((x) => [x, PRIORIDAD_LABEL[x]])}
                  valor={h.prioridad}
                  onCambio={(v) => cambiarDatos((x) => ({ ...x, hallazgos: x.hallazgos.map((y, j) => (j === i ? { ...y, prioridad: (v || "normal") as typeof h.prioridad } : y)) }))}
                />
              </div>
              <button type="button" className="btn-peligro btn-sm" onClick={() => cambiarDatos((x) => ({ ...x, hallazgos: x.hallazgos.filter((_, j) => j !== i) }))}>
                Quitar hallazgo
              </button>
            </div>
          ))}
          <button type="button" className="btn-secundario" onClick={() => cambiarDatos((x) => ({ ...x, hallazgos: [...x.hallazgos, { texto: "", conjunto: "", prioridad: "proximo_servicio" }] }))}>
            + Agregar hallazgo
          </button>
        </section>
      )}

      {pestana === "logbook" && (
        <section className="tarjeta p-4 space-y-3">
          <h2 className="font-semibold">Revisión del logbook de la máquina</h2>
          <Opciones
            opciones={[
              ["sin_novedades", "Revisado sin novedades"],
              ["novedades", "Hay novedades"],
            ]}
            valor={d.logbook.estado}
            onCambio={(v) => cambiarDatos((x) => ({ ...x, logbook: { ...x.logbook, estado: v as DatosInforme["logbook"]["estado"] } }))}
          />
          {d.logbook.estado === "novedades" && (
            <textarea rows={3} className="input w-full" placeholder="Fallas, paradas, ajustes o cambios anotados por el laboratorio" value={d.logbook.texto} onChange={(e) => cambiarDatos((x) => ({ ...x, logbook: { ...x.logbook, texto: e.target.value } }))} />
          )}
        </section>
      )}

      {pestana === "firmas" && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {FIRMAS.map((f) => {
              const firma = d.firmas[f.rol];
              return (
                <section key={f.rol} className="tarjeta p-4 space-y-2">
                  <h3 className="text-sm font-semibold">
                    {f.etiqueta} {f.rol === "tecnico_responsable" && <span className="text-rojo-fg">*</span>}
                  </h3>
                  <input
                    className="input w-full"
                    placeholder="Nombre y apellido"
                    value={firma?.nombre ?? ""}
                    onChange={(e) => cambiarDatos((x) => ({ ...x, firmas: { ...x.firmas, [f.rol]: { imagen: x.firmas[f.rol]?.imagen ?? "", fecha: x.firmas[f.rol]?.fecha ?? "", nombre: e.target.value } } }))}
                  />
                  <FirmaPad
                    valor={firma?.imagen || null}
                    onCambio={(png) =>
                      cambiarDatos((x) => {
                        const firmas = { ...x.firmas };
                        const nombre = x.firmas[f.rol]?.nombre ?? "";
                        if (png) firmas[f.rol] = { nombre, imagen: png, fecha: new Date().toISOString() };
                        // Al borrar el dibujo se conserva el nombre escrito.
                        else if (nombre) firmas[f.rol] = { nombre, imagen: "", fecha: "" };
                        else delete firmas[f.rol];
                        return { ...x, firmas };
                      })
                    }
                  />
                  {firma?.fecha && <p className="text-xs text-foreground-muted">Firmado el {new Date(firma.fecha).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" })}</p>}
                </section>
              );
            })}
          </div>
          <section className="tarjeta p-4 space-y-3">
            <p className="text-sm">
              Se relevaron <strong>{total.hechos}</strong> de {total.total} ítems. Ningún ítem es obligatorio: el PDF muestra cuántos se relevaron.
            </p>
            <p className="text-sm text-foreground-muted">Para cerrar hace falta la firma del técnico de Reiner y al menos una del laboratorio. Al cerrar se genera el PDF con el formato de Reiner.</p>
            {falta && <p className="text-sm text-naranja-fg">{falta}</p>}
            <button type="button" className="btn btn-lg" disabled={cerrando || !!falta} onClick={cerrar}>
              {cerrando ? "Cerrando…" : "Cerrar informe y generar PDF"}
            </button>
          </section>
        </div>
      )}

      <div className="flex justify-between gap-2">
        {(() => {
          const i = pestanas.findIndex((x) => x.id === pestana);
          return (
            <>
              <button type="button" className="btn-secundario" disabled={i <= 0} onClick={() => { setPestana(pestanas[i - 1].id); window.scrollTo({ top: 0 }); }}>
                ← {i > 0 ? pestanas[i - 1].label.split(" · ")[0] : ""}
              </button>
              {i < pestanas.length - 1 && (
                <button type="button" className="btn" onClick={() => { setPestana(pestanas[i + 1].id); window.scrollTo({ top: 0 }); }}>
                  {pestanas[i + 1].label.split(" · ")[0]} →
                </button>
              )}
            </>
          );
        })()}
      </div>
    </div>
  );
}

function EstadoGuardado({ sync, sucio, fotos }: { sync: EstadoSync; sucio: boolean; fotos: number }) {
  const [texto, estilo] =
    sync === "sin_senal"
      ? ["Sin señal · guardado en la tablet", "bg-naranja-bg text-naranja-fg"]
      : sync === "error"
        ? ["No se pudo guardar", "bg-rojo-bg text-rojo-fg"]
        : sync === "guardando" || sucio
          ? ["Guardando…", "bg-surface-muted text-foreground-muted"]
          : ["Borrador · sincronizado", "bg-verde-bg text-verde-fg"];
  return (
    <span className={`badge-estado ${estilo}`} role="status">
      {texto}
      {fotos > 0 && ` · ${fotos} ${fotos === 1 ? "foto" : "fotos"} por subir`}
    </span>
  );
}

const VALORES: Record<ItemPlantilla["tipoRespuesta"], Valor[]> = { BRM: ["B", "R", "M"], "VALOR+BM": ["B", "M"], SI_NO: ["SI", "NO"] };
const COLOR_VALOR: Record<Valor, string> = {
  B: "bg-verde text-white border-verde",
  SI: "bg-verde text-white border-verde",
  R: "bg-[#eab308] text-white border-[#eab308]",
  M: "bg-rojo text-white border-rojo",
  NO: "bg-gris text-white border-gris",
};

function Checklist({
  items,
  respuestas,
  anteriores,
  fotos,
  pendientes,
  baseFotos,
  onResponder,
  onFoto,
  onQuitarFoto,
  ocultos,
  notas,
  onNotas,
}: {
  items: ItemPlantilla[];
  respuestas: Record<string, Respuesta>;
  anteriores: Record<string, string>;
  fotos: Foto[];
  pendientes: FotoPendiente[];
  baseFotos: string;
  onResponder: (id: string, c: Partial<Respuesta>) => void;
  onFoto: (f: File, itemId: string) => void;
  onQuitarFoto: (c: { pathname?: string; pendienteId?: string }) => void;
  ocultos: { id: string; texto: string; motivo: string }[];
  notas: string | null;
  onNotas: (v: string) => void;
}) {
  const grupos = [...new Set(items.map((i) => i.grupo))];
  return (
    <div className="space-y-4">
      {ocultos.length > 0 && (
        <p className="text-sm text-foreground-muted">
          {ocultos.length === 1 ? "No se muestra 1 ítem" : `No se muestran ${ocultos.length} ítems`} porque {[...new Set(ocultos.map((o) => o.motivo))].join(" y ")}: {ocultos.map((o) => o.texto).join(", ")}.
        </p>
      )}
      {grupos.map((g) => {
        const del = items.filter((i) => i.grupo === g);
        const c = contarRespuestas(del, respuestas);
        return (
          <section key={g} className="tarjeta overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-surface-muted border-b border-border">
              <h2 className="text-sm font-semibold">{g}</h2>
              <span className="text-xs text-foreground-muted tabular-nums">
                {c.hechos} de {c.total}
              </span>
            </div>
            <ul>
              {del.map((it) => {
                const r = respuestas[it.id] ?? {};
                const susFotos = fotos.filter((f) => f.itemId === it.id);
                const susPendientes = pendientes.filter((f) => f.itemId === it.id);
                return (
                  <li key={it.id} className="px-4 py-3 border-t border-border first:border-t-0 grid gap-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
                    <div className="min-w-0">
                      <p className="font-medium">{it.texto}</p>
                      <div className="flex flex-wrap gap-1.5 mt-0.5">
                        {it.conjuntoCodigo && (
                          <span className="badge-estado bg-surface-muted text-foreground-muted">
                            {it.conjuntoCodigo} {it.conjuntoNombre}
                          </span>
                        )}
                        {it.tipoRespuesta === "VALOR+BM" && (
                          <span className="text-xs text-foreground-muted">
                            {anteriores[it.id] ? `Anterior: ${anteriores[it.id]} · ` : ""}Tolerancia: {it.tolerancia || "a definir"}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {it.tipoRespuesta === "VALOR+BM" && (
                        <input
                          className="input w-24 min-h-[44px] tabular-nums"
                          inputMode="decimal"
                          placeholder="Valor"
                          aria-label={`Valor de ${it.texto}`}
                          value={r.valor ?? ""}
                          onChange={(e) => onResponder(it.id, { valor: e.target.value })}
                        />
                      )}
                      {VALORES[it.tipoRespuesta].map((v) => (
                        <button
                          key={v}
                          type="button"
                          aria-pressed={r.v === v}
                          aria-label={`${v} · ${it.texto}`}
                          onClick={() => onResponder(it.id, { v: r.v === v ? undefined : v })}
                          className={`min-w-[52px] min-h-[48px] rounded-lg border text-base font-bold ${r.v === v ? COLOR_VALOR[v] : "bg-surface border-border text-foreground"}`}
                        >
                          {v === "SI" ? "SÍ" : v}
                        </button>
                      ))}
                      <label className="min-w-[48px] min-h-[48px] rounded-lg border border-border bg-surface flex items-center justify-center cursor-pointer" title="Sacar foto">
                        <span aria-hidden>📷</span>
                        <span className="sr-only">Foto de {it.texto}</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) onFoto(f, it.id);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    <input
                      className="input w-full md:col-span-2 text-sm"
                      placeholder="Observación"
                      value={r.obs ?? ""}
                      onChange={(e) => onResponder(it.id, { obs: e.target.value })}
                    />
                    {(susFotos.length > 0 || susPendientes.length > 0) && (
                      <div className="flex flex-wrap gap-2 md:col-span-2">
                        {susFotos.map((f) => (
                          <MiniFoto key={f.pathname} src={`${baseFotos}/${f.pathname}`} onQuitar={() => onQuitarFoto({ pathname: f.pathname })} />
                        ))}
                        {susPendientes.map((f) => (
                          <MiniFoto key={f.id} src={f.dataUrl} pendiente onQuitar={() => onQuitarFoto({ pendienteId: f.id })} />
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {notas !== null && (
        <section className="tarjeta p-4">
          <label className="etiqueta" htmlFor="notas-check">Notas</label>
          <textarea id="notas-check" rows={3} className="input w-full" value={notas} onChange={(e) => onNotas(e.target.value)} />
        </section>
      )}
    </div>
  );
}

function MiniFoto({ src, pendiente, onQuitar }: { src: string; pendiente?: boolean; onQuitar: () => void }) {
  return (
    <div className="relative">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className={`w-20 h-20 object-cover rounded-md ${pendiente ? "border-2 border-dashed border-naranja" : "border border-border"}`} title={pendiente ? "Se sube cuando vuelva la señal" : undefined} />
      <button type="button" onClick={onQuitar} aria-label="Quitar foto" className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-surface border border-border text-sm leading-none shadow">
        ✕
      </button>
    </div>
  );
}

function Opciones({ opciones, valor, onCambio }: { opciones: (readonly [string, string])[] | [string, string][]; valor: string; onCambio: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {opciones.map(([v, l]) => (
        <button
          key={v}
          type="button"
          aria-pressed={valor === v}
          onClick={() => onCambio(valor === v ? "" : v)}
          className={`rounded-lg border px-4 min-h-[44px] text-sm font-medium ${valor === v ? "bg-accent text-accent-foreground border-accent" : "bg-surface border-border"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="etiqueta">{label}</span>
      {children}
    </label>
  );
}

function Dato({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <p className="etiqueta">{label}</p>
      <p className="font-medium">{valor}</p>
    </div>
  );
}

/** true si el servidor responde pero manda al login; false si no hay señal. */
async function sesionVencida(): Promise<boolean> {
  try {
    const r = await fetch(window.location.pathname, { method: "HEAD", redirect: "manual", cache: "no-store" });
    return r.type === "opaqueredirect" || r.status === 401 || r.status === 403;
  } catch {
    return false;
  }
}

/** Achica la foto antes de subirla (lado mayor 1600 px, JPEG 0,75): de 4 MB a unos 250 KB. */
async function comprimir(archivo: File): Promise<string> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = mal;
      i.src = url;
    });
    const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * escala);
    c.height = Math.round(img.height * escala);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.75);
  } finally {
    URL.revokeObjectURL(url);
  }
}
