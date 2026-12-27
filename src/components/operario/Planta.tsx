"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { Icono } from "@/components/ui/Icono";
import {
  empezarAction, terminarSetupAction, pararAction, seguirAction, terminarAction, deshacerTerminarAction, noPuedoAction, avisarAction, adelantarAction, usarBarraAction,
} from "@/app/actions/operario";

/**
 * Piezas de la vista de planta (mejoras de usabilidad §3): botones de 56 px,
 * motivos en botones grandes (sin teclado), cronómetro y cola sin conexión.
 */

const ACCIONES = {
  empezar: empezarAction,
  terminarSetup: terminarSetupAction,
  parar: pararAction,
  seguir: seguirAction,
  terminar: terminarAction,
  deshacer: deshacerTerminarAction,
  noPuedo: noPuedoAction,
  avisar: avisarAction,
  adelantar: adelantarAction,
  usarBarra: usarBarraAction,
} as const;
export type AccionPlanta = keyof typeof ACCIONES;

// ── Sin conexión momentánea (§3.8): los toques se guardan y se envían al volver el wifi ──

const COLA = "planta-cola-sin-conexion";
type Pendiente = { accion: AccionPlanta; campos: Record<string, string> };
const leerCola = (): Pendiente[] => {
  try {
    return JSON.parse(localStorage.getItem(COLA) ?? "[]");
  } catch {
    return [];
  }
};
const guardarCola = (c: Pendiente[]) => {
  try {
    localStorage.setItem(COLA, JSON.stringify(c));
    window.dispatchEvent(new Event("planta-cola"));
  } catch {}
};
const suscribirConexion = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  window.addEventListener("planta-cola", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
    window.removeEventListener("planta-cola", cb);
  };
};

/** Franja de conexión + reenvío de lo que se tocó sin wifi. Va una sola vez en la pantalla del operario. */
export function ConexionPlanta() {
  const enLinea = useSyncExternalStore(suscribirConexion, () => navigator.onLine, () => true);
  const pendientes = useSyncExternalStore(suscribirConexion, () => leerCola().length, () => 0);
  const [, startTransition] = useTransition();
  useEffect(() => {
    if (!enLinea || !pendientes) return;
    const cola = leerCola();
    guardarCola([]);
    startTransition(async () => {
      for (const p of cola) {
        const fd = new FormData();
        for (const [k, v] of Object.entries(p.campos)) fd.set(k, v);
        try {
          await ACCIONES[p.accion](fd);
        } catch {
          /* la acción redirige: es lo esperado */
        }
      }
    });
  }, [enLinea, pendientes]);
  if (enLinea && !pendientes) return null;
  return (
    <div role="status" className="rounded-xl border-2 border-naranja bg-naranja-tenue px-4 py-3 text-naranja-fg font-semibold">
      {enLinea ? "Enviando lo que quedó guardado…" : `Sin conexión: se guarda y se envía después${pendientes ? ` (${pendientes} pendiente${pendientes === 1 ? "" : "s"})` : ""}.`}
    </div>
  );
}

/**
 * Formulario de planta: con conexión se envía normal; sin conexión guarda el
 * toque con su hora real y lo manda cuando vuelve el wifi.
 */
export function FormPlanta({ accion, campos, children, className }: { accion: AccionPlanta; campos: Record<string, string>; children: React.ReactNode; className?: string }) {
  return (
    <form
      action={ACCIONES[accion]}
      className={className}
      onSubmit={(e) => {
        if (navigator.onLine) return;
        e.preventDefault();
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        const todos: Record<string, string> = {};
        fd.forEach((v, k) => (todos[k] = String(v)));
        todos.cuando = new Date().toISOString();
        guardarCola([...leerCola(), { accion, campos: todos }]);
      }}
    >
      {Object.entries(campos).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
    </form>
  );
}

// ── Cronómetro ──

const fmt = (seg: number) => {
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(s).padStart(2, "0")}`;
};
const suscribirReloj = (cb: () => void) => {
  const id = setInterval(cb, 1000);
  return () => clearInterval(id);
};

/** Cronómetro que sigue corriendo aunque se recargue la tablet (cuenta desde la hora guardada). */
export function Cronometro({ desde, tono = "neutro", estimadoMin }: { desde: string; tono?: "neutro" | "naranja"; estimadoMin?: number }) {
  const ahora = useSyncExternalStore(suscribirReloj, () => Math.floor(Date.now() / 1000), () => 0);
  const seg = ahora ? Math.max(0, ahora - Math.floor(new Date(desde).getTime() / 1000)) : 0;
  const conEstimado = estimadoMin != null && estimadoMin > 0;
  const pasado = conEstimado && seg > estimadoMin * 60;
  return (
    <div className="text-center">
      <div className={`text-[40px] font-bold tabular-nums leading-none ${tono === "naranja" ? "text-naranja-fg" : pasado ? "text-naranja-fg" : "text-foreground"}`}>{ahora ? fmt(seg) : "—"}</div>
      {conEstimado && <div className="text-[15px] text-foreground-muted mt-1">Estimado: {estimadoMin < 60 ? `${Math.round(estimadoMin)} min` : `${(Math.round(estimadoMin / 6) / 10).toString().replace(".", ",")} h`}</div>}
    </div>
  );
}

// ── Motivos en botones grandes ──

type Motivo = { valor: string; label: string; /** Ocupa el renglón entero. */ ancho?: boolean };

/** Botón secundario que abre los motivos en botones grandes; cada motivo envía el formulario. */
export function Motivos({
  accion, campos, nombre, motivos, boton, titulo, conTexto, principal,
}: { accion: AccionPlanta; campos: Record<string, string>; nombre: string; motivos: Motivo[]; boton: React.ReactNode; titulo: string; conTexto?: string; principal?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  if (!abierto)
    return (
      <button type="button" onClick={() => setAbierto(true)} className={`${principal ? "btn" : "btn-secundario"} w-full`}>
        {boton}
      </button>
    );
  return (
    <FormPlanta accion={accion} campos={campos} className="rounded-xl border-2 border-border p-3 space-y-3">
      <div className="flex items-center justify-between">
        <div className="font-semibold">{titulo}</div>
        <button type="button" onClick={() => setAbierto(false)} className="btn-texto" aria-label="Cancelar">
          <Icono nombre="cerrar" className="w-5 h-5" /> Cancelar
        </button>
      </div>
      {conTexto && <input name="texto" placeholder={conTexto} className="input text-lg" />}
      <div className="grid grid-cols-2 gap-3">
        {motivos.map((m) => (
          <button key={m.valor} name={nombre} value={m.valor} className={`btn-secundario min-h-14 whitespace-normal text-base ${m.ancho ? "col-span-2" : ""}`}>
            {m.label}
          </button>
        ))}
      </div>
    </FormPlanta>
  );
}

// ── Terminar: cantidades con + y − (sin teclado) ──

function Contador({ label, valor, set, max }: { label: string; valor: number; set: (n: number) => void; max: number }) {
  return (
    <div className="rounded-xl border-2 border-border p-3">
      <div className="text-[15px] font-semibold text-foreground-muted">{label}</div>
      <div className="flex items-center justify-between gap-3 mt-1">
        <button type="button" onClick={() => set(Math.max(0, valor - 1))} className="btn-secundario w-16 min-h-14" aria-label={`Menos ${label}`}>
          <Icono nombre="menos" className="w-6 h-6" />
        </button>
        <span className="text-[40px] font-bold tabular-nums">{valor}</span>
        <button type="button" onClick={() => set(Math.min(max, valor + 1))} className="btn-secundario w-16 min-h-14" aria-label={`Más ${label}`}>
          <Icono nombre="mas" className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
}

const MOTIVOS_RECHAZO: Motivo[] = [
  { valor: "medida", label: "Medida" },
  { valor: "terminacion", label: "Terminación" },
  { valor: "material", label: "Material" },
  { valor: "otro", label: "Otro" },
];

/** Botón "Terminar" → cantidad OK (precargada con lo pedido) y rechazadas → motivo si hay rechazos → Confirmar. */
export function Terminar({ campos, disponibles }: { campos: Record<string, string>; disponibles: number }) {
  const [abierto, setAbierto] = useState(false);
  const [ok, setOk] = useState(disponibles);
  const [rech, setRech] = useState(0);
  const [motivo, setMotivo] = useState("");
  if (!abierto)
    return (
      <button type="button" onClick={() => setAbierto(true)} className="btn w-full text-lg">
        <Icono nombre="ok" className="w-6 h-6" /> Terminar
      </button>
    );
  // Tanda 2 (05/11): las rechazadas se suman aparte. Si había que hacer 1 y la primera salió mal, se termina con
  // 1 OK y 1 rechazada: lo hecho puede pasar lo pedido; las OK, no.
  return (
    <FormPlanta accion="terminar" campos={campos} className="space-y-3">
      <Contador label="Piezas OK" valor={ok} set={(n) => setOk(Math.min(n, disponibles))} max={disponibles} />
      <Contador label="Rechazadas" valor={rech} set={setRech} max={99} />
      <input type="hidden" name="piezasOk" value={ok} />
      <input type="hidden" name="piezasRechazadas" value={rech} />
      <input type="hidden" name="motivoRechazo" value={motivo} />
      {rech > 0 && (
        <div>
          <div className="font-semibold mb-2">¿Por qué se rechazaron?</div>
          <div className="grid grid-cols-2 gap-3">
            {MOTIVOS_RECHAZO.map((m) => (
              <button key={m.valor} type="button" onClick={() => setMotivo(m.valor)} className={`min-h-14 rounded-xl border-2 font-semibold ${motivo === m.valor ? "border-accent bg-accent-soft text-accent-hover" : "border-border bg-surface"}`}>
                {m.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="text-[15px] text-foreground-muted">Hacían falta {disponibles}. Si alguna salió mal y la volviste a hacer, sumala en Rechazadas.</p>
      <button disabled={rech > 0 && !motivo} className="btn w-full text-lg">
        Confirmar
      </button>
      <button type="button" onClick={() => setAbierto(false)} className="btn-texto w-full">
        Volver
      </button>
    </FormPlanta>
  );
}

/** "Listo. Ahora te toca: …" con "Deshacer" visible 10 segundos (§3.4). */
export function Listo({ registroId, terminada, campos }: { registroId: string; terminada: string | null; campos: Record<string, string> }) {
  const [restan, setRestan] = useState(10);
  useEffect(() => {
    const id = setInterval(() => setRestan((r) => (r > 0 ? r - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, []);
  if (restan <= 0) return null;
  return (
    <div role="status" className="flex items-center justify-between gap-3 rounded-xl bg-verde-bg border-2 border-verde-borde px-4 py-3 text-verde-fg">
      <span className="font-semibold">
        <Icono nombre="okCirculo" className="w-5 h-5 inline -mt-1 mr-1" />
        Listo{terminada ? `: ${terminada}` : ""}.
      </span>
      <FormPlanta accion="deshacer" campos={{ ...campos, registroId }}>
        <button className="btn-secundario">
          <Icono nombre="deshacer" className="w-5 h-5" /> Deshacer ({restan})
        </button>
      </FormPlanta>
    </div>
  );
}

// ── Barras por metro (15/12): qué barra usó y cuánto quedó ──

export type BarrasParaUsar = { id: string; nombre: string; delMaterial: boolean; barras: { id: string; codigo: string; largoMm: number }[] }[];

const mm = (n: number) => `${n.toLocaleString("es-AR")} mm`;

/** "Usé una barra" → material y diámetro → barra → cuánto quedó (o a scrap). */
export function UsarBarra({ campos, tipos, pide }: { campos: Record<string, string>; tipos: BarrasParaUsar; pide: string | null }) {
  const [abierto, setAbierto] = useState(false);
  const [tipoId, setTipoId] = useState<string | null>(null);
  const [barraId, setBarraId] = useState<string | null>(null);
  const cerrar = () => {
    setAbierto(false);
    setTipoId(null);
    setBarraId(null);
  };
  if (!abierto)
    return (
      <button type="button" onClick={() => setAbierto(true)} className="btn-secundario w-full">
        Usé una barra
      </button>
    );
  const tipo = tipos.find((t) => t.id === tipoId);
  const barra = tipo?.barras.find((b) => b.id === barraId);
  return (
    <div className="rounded-xl border-2 border-border p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold">{!tipo ? "¿Qué barra usaste?" : !barra ? `${tipo.nombre}: ¿cuál?` : `Barra ${barra.codigo} · ${tipo.nombre}`}</div>
        <button type="button" onClick={cerrar} className="btn-texto">
          <Icono nombre="cerrar" className="w-5 h-5" /> Cancelar
        </button>
      </div>
      {!tipo && (
        <div className="grid grid-cols-2 gap-3">
          {tipos.map((t) => (
            <button key={t.id} type="button" onClick={() => setTipoId(t.id)} className={`btn-secundario min-h-14 whitespace-normal text-base ${t.delMaterial ? "border-accent" : ""}`}>
              {t.nombre}
            </button>
          ))}
        </div>
      )}
      {tipo && pide && !tipo.delMaterial && <div className="rounded-xl bg-naranja-tenue border border-naranja-borde px-3 py-2 text-[15px] font-semibold text-naranja-fg">Ojo: esta pieza pide {pide}.</div>}
      {tipo && !barra && (
        <div className="grid grid-cols-2 gap-3">
          {tipo.barras.map((b) => (
            <button key={b.id} type="button" onClick={() => setBarraId(b.id)} className="btn-secundario min-h-14 flex-col text-base">
              <span className="font-mono font-bold">{b.codigo}</span>
              <span className="text-[15px] font-normal">{mm(b.largoMm)}</span>
            </button>
          ))}
        </div>
      )}
      {barra && <CuantoQuedo key={barra.id} campos={campos} barra={barra} />}
    </div>
  );
}

/** "Tenía 1.250 mm. ¿Cuánto quedó?": el mismo formulario en la tarea y en la pestaña Barras. */
function CuantoQuedo({ campos, barra }: { campos: Record<string, string>; barra: BarrasParaUsar[number]["barras"][number] }) {
  const [queda, setQueda] = useState("");
  const quedaNum = queda === "" ? null : Number(queda);
  const valido = quedaNum != null && Number.isInteger(quedaNum) && quedaNum >= 0 && quedaNum < barra.largoMm;
  return (
    <FormPlanta accion="usarBarra" campos={{ ...campos, barraId: barra.id, vistoMm: String(barra.largoMm) }} className="space-y-3">
      <label className="block">
        <span className="text-[15px] text-foreground-muted">Tenía {mm(barra.largoMm)}. ¿Cuánto quedó, en milímetros?</span>
        <input name="quedaMm" type="number" inputMode="numeric" min={0} value={queda} onChange={(e) => setQueda(e.target.value)} className="input text-2xl font-bold tabular-nums mt-1" />
      </label>
      <p className="text-[15px]" aria-live="polite">
        {queda === "" ? "Si se terminó, poné 0." : valido ? `Usaste ${mm(barra.largoMm - quedaNum!)}.` : `Tiene que ser menos de ${mm(barra.largoMm)}.`}
      </p>
      <button disabled={!valido} className="btn w-full text-lg">
        Guardar
      </button>
      {/* Lo que quedó no sirve: sale del stock. El largo, si lo midió, queda como descarte. */}
      <button name="scrap" value="1" className="btn-secundario w-full">
        Lo que quedó no sirve: a scrap
      </button>
    </FormPlanta>
  );
}

/**
 * Pestaña Barras de la tablet (reunión 23/12): el operario ve todas las barras y anota cuánto quedó de una aunque no
 * tenga ninguna pieza asignada. No da de alta ni corrige: eso sigue en Stock.
 */
export function BarrasOperario({ campos, tipos }: { campos: Record<string, string>; tipos: BarrasParaUsar }) {
  const [barraId, setBarraId] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      {tipos.map((t) => (
        <section key={t.id} className="tarjeta p-4 space-y-3">
          <h2 className="font-semibold text-lg">{t.nombre}</h2>
          <ul className="space-y-3">
            {t.barras.map((b) => {
              const abierta = b.id === barraId;
              return (
                <li key={b.id} className={abierta ? "rounded-xl border-2 border-accent p-3 space-y-3" : ""}>
                  <button
                    type="button"
                    aria-expanded={abierta}
                    onClick={() => setBarraId(abierta ? null : b.id)}
                    className={abierta ? "w-full flex items-center justify-between min-h-10 text-left" : "btn-secundario w-full min-h-14 justify-between"}
                  >
                    <span className="font-mono font-bold">{b.codigo}</span>
                    <span>{abierta ? "Cancelar" : mm(b.largoMm)}</span>
                  </button>
                  {abierta && <CuantoQuedo campos={campos} barra={b} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
