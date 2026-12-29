"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { registrarVueltaAction } from "@/app/actions/servicios";
import { formatearImporte } from "@/lib/formato";
import { leerImporte, MonedaSelect, type CostoActual, type OpcionProveedor } from "./CostoServicio";

export type PiezaAfuera = {
  otPiezaId: string;
  operacionId: string;
  nombre: string;
  codigo: string;
  otPiezaCodigo: string;
  /** Link a la OT de pieza; null si el perfil no entra al detalle de las órdenes. */
  href: string | null;
  proceso: string;
  enviadas: number;
  volvieron: number;
  aviso: string | null;
};

/**
 * La vuelta de un remito, toda junta (28/12): cuántas volvieron de cada pieza con su control, y el costo del servicio.
 * El costo es del remito entero y no es obligatorio: si todavía no se sabe, la vuelta se registra igual y se carga después.
 */
export function VueltaRemito({ remitoId, piezas, proveedores, proveedorSugerido, costo }: { remitoId: string; piezas: PiezaAfuera[]; proveedores: OpcionProveedor[]; proveedorSugerido: string | null; costo: CostoActual }) {
  const [filas, setFilas] = useState<Record<string, { cantidad: string; control: "" | "ok" | "no_ok" }>>(() => Object.fromEntries(piezas.map((p) => [p.otPiezaId, { cantidad: String(p.enviadas - p.volvieron), control: "" as const }])));
  const [proveedorId, setProveedorId] = useState(costo?.proveedorId ?? proveedorSugerido ?? "");
  const [total, setTotal] = useState("");
  const [moneda, setMoneda] = useState<"ARS" | "USD" | "EUR">("ARS");
  const [observacion, setObservacion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, empezar] = useTransition();
  const poner = (id: string, campo: Partial<{ cantidad: string; control: "" | "ok" | "no_ok" }>) => setFilas((f) => ({ ...f, [id]: { ...f[id], ...campo } }));

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    const vuelven = piezas.filter((p) => filas[p.otPiezaId].control);
    if (!vuelven.length) return setError("Marcá OK o NO OK en las piezas que volvieron. Las que no volvieron dejalas sin marcar.");
    const n = total.trim() ? leerImporte(total) : null;
    if (total.trim() && n === null) return setError("El costo va en números (0 si fue sin cargo), o dejalo vacío para cargarlo después.");
    if (n !== null && !proveedorId) return setError("Para cargar el costo, elegí el proveedor.");
    setError(null);
    empezar(async () => {
      const r = await registrarVueltaAction({
        remitoId,
        piezas: vuelven.map((p) => ({ otPiezaId: p.otPiezaId, operacionId: p.operacionId, cantidad: Number(filas[p.otPiezaId].cantidad), control: filas[p.otPiezaId].control as "ok" | "no_ok" })),
        proveedorId,
        observacion,
        costo: n === null ? null : { total: n, moneda },
      });
      if (!r.ok) setError(r.error);
    });
  }

  return (
    <form onSubmit={guardar} className="space-y-3">
      <ul className="divide-y divide-border">
        {piezas.map((p) => {
          const f = filas[p.otPiezaId];
          return (
            <li key={p.otPiezaId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 text-sm">
              <div className="flex-1 min-w-56">
                <div>{p.nombre}</div>
                <div className="text-xs text-foreground-muted">
                  <span className="font-mono">{p.codigo}</span> ·{" "}
                  {p.href ? (
                    <Link href={p.href} className="font-mono text-accent hover:underline">
                      {p.otPiezaCodigo}
                    </Link>
                  ) : (
                    <span className="font-mono">{p.otPiezaCodigo}</span>
                  )}{" "}
                  · {p.proceso}
                </div>
                <div className="text-xs text-foreground-muted">
                  Enviadas {p.enviadas}
                  {p.volvieron > 0 && ` · ya volvieron ${p.volvieron}`}
                  {p.aviso && <span className="font-semibold text-rojo-fg"> · {p.aviso}</span>}
                </div>
              </div>
              <label className="flex items-center gap-2">
                <span className="text-xs text-foreground-muted">Volvieron</span>
                <input type="number" min={1} max={p.enviadas - p.volvieron} step={1} required value={f.cantidad} onChange={(e) => poner(p.otPiezaId, { cantidad: e.target.value })} className="input w-20" />
              </label>
              <div role="group" aria-label={`Control de ${p.nombre}`} className="flex gap-1">
                {(["ok", "no_ok"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={f.control === c}
                    onClick={() => poner(p.otPiezaId, { control: f.control === c ? "" : c })}
                    className={`rounded-md border px-3 py-2 text-xs font-semibold ${f.control === c ? (c === "ok" ? "bg-verde-bg text-verde-fg border-verde-borde" : "bg-rojo-bg text-rojo-fg border-rojo-borde") : "border-border text-foreground-muted hover:border-foreground-muted"}`}
                  >
                    {c === "ok" ? "OK" : "NO OK"}
                  </button>
                ))}
              </div>
              {/* Un paso se cierra con la primera vuelta OK: la pieza sigue con las que volvieron. */}
              {f.control === "ok" && Number(f.cantidad) > 0 && Number(f.cantidad) < p.enviadas - p.volvieron && (
                <p className="basis-full text-xs text-naranja-fg">
                  Con esta vuelta la pieza sigue a su próximo paso con {f.cantidad}. Las otras {p.enviadas - p.volvieron - Number(f.cantidad)} no se van a poder registrar después: si van a volver, esperá a que estén todas.
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
        <label>
          <span className="etiqueta">Proveedor</span>
          <select value={proveedorId} onChange={(e) => setProveedorId(e.target.value)} className="input w-44">
            <option value="">Elegí…</option>
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        {costo ? (
          <p className="text-sm pb-2">
            Costo: <strong>{costo.total === 0 ? "sin cargo" : formatearImporte(costo.total, costo.moneda)}</strong>{" "}
            <Link href={`/remitos/${remitoId}`} className="text-accent hover:underline">
              Corregir
            </Link>
          </p>
        ) : (
          <>
            <label>
              <span className="etiqueta">Costo total del servicio</span>
              <input value={total} onChange={(e) => setTotal(e.target.value)} inputMode="decimal" placeholder="Se puede cargar después" className="input w-52" />
            </label>
            <MonedaSelect value={moneda} onChange={setMoneda} />
          </>
        )}
        <input value={observacion} onChange={(e) => setObservacion(e.target.value)} placeholder="Observación (opcional)" aria-label="Observación" className="input flex-1 min-w-40 w-auto" />
        <button disabled={guardando} className="btn">
          {guardando ? "Guardando…" : "Registrar vuelta"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-rojo-fg">
          {error}
        </p>
      )}
    </form>
  );
}
