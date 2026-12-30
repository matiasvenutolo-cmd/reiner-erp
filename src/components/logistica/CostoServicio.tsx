"use client";

import { useState, useTransition } from "react";
import { guardarCostoAction } from "@/app/actions/servicios";
import { costosPorItem, escribirImporte, leerCampos, type CamposCosto, type ItemCosto, type Moneda } from "@/lib/costo-servicio";
import { formatearImporte } from "@/lib/formato";

export type OpcionProveedor = { id: string; nombre: string };
export type CostoActual = { proveedorId: string; total: number; moneda: Moneda } | null;

export function camposIniciales(items: ItemCosto[], actual: CostoActual): CamposCosto {
  const deCada = items.length > 1 && actual?.total ? costosPorItem(items, actual.total) : null;
  return { porPieza: !!deCada, total: escribirImporte(actual?.total), piezas: Object.fromEntries(items.map((i) => [i.id, escribirImporte(deCada?.get(i.id))])), moneda: actual?.moneda ?? "ARS" };
}

/** El costo, como venga: el total del remito o el de cada pieza (respuesta de Julián, 29/12). */
export function EntradaCosto({ items, valor, onChange, vacio }: { items: ItemCosto[]; valor: CamposCosto; onChange: (v: CamposCosto) => void; vacio: string }) {
  const leido = valor.porPieza ? leerCampos(valor, items) : null;
  return (
    <div className="space-y-2">
      {items.length > 1 && (
        <div role="group" aria-label="Cómo se carga el costo" className="flex gap-1">
          {([false, true] as const).map((p) => (
            <button
              key={String(p)}
              type="button"
              aria-pressed={valor.porPieza === p}
              onClick={() => onChange({ ...valor, porPieza: p })}
              className={`rounded-md border px-3 py-2 text-xs font-semibold ${valor.porPieza === p ? "bg-accent-soft text-accent-hover border-accent-borde" : "border-border text-foreground-muted hover:border-foreground-muted"}`}
            >
              {p ? "Costo por pieza" : "Sólo el total"}
            </button>
          ))}
        </div>
      )}
      {valor.porPieza && (
        <ul className="space-y-1.5">
          {items.map((i) => (
            <li key={i.id}>
              <label className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="flex-1 min-w-48">
                  {i.nombre} <span className="text-foreground-muted">{i.cantidad > 1 ? `× ${i.cantidad} · costo de las ${i.cantidad} juntas` : "× 1"}</span>
                </span>
                <input value={valor.piezas[i.id] ?? ""} onChange={(e) => onChange({ ...valor, piezas: { ...valor.piezas, [i.id]: e.target.value } })} inputMode="decimal" placeholder="0 si fue sin cargo" className="input w-40" />
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {valor.porPieza ? (
          <p className="text-sm pb-2">
            Total: <strong>{leido && !("error" in leido) ? formatearImporte(leido.total, valor.moneda) : "—"}</strong>
          </p>
        ) : (
          <label>
            <span className="etiqueta">Costo total del servicio</span>
            <input value={valor.total} onChange={(e) => onChange({ ...valor, total: e.target.value })} inputMode="decimal" placeholder={vacio} className="input w-52" />
          </label>
        )}
        <select value={valor.moneda} onChange={(e) => onChange({ ...valor, moneda: e.target.value as Moneda })} className="input w-28" aria-label="Moneda">
          <option value="ARS">Pesos</option>
          <option value="USD">Dólares</option>
          <option value="EUR">Euros</option>
        </select>
      </div>
      {items.length > 1 && !valor.porPieza && <p className="text-xs text-foreground-muted">El total queda en el remito. En el informe de cada orden figura como dato faltante hasta que se cargue por pieza.</p>}
    </div>
  );
}

/** Costo de un servicio de terceros, para cargarlo cuando se sabe o corregirlo (28/12). */
export function CostoServicio({ remitoId, items, proveedores, actual, proveedorSugerido }: { remitoId: string; items: ItemCosto[]; proveedores: OpcionProveedor[]; actual: CostoActual; proveedorSugerido: string | null }) {
  const [abierto, setAbierto] = useState(!actual);
  const [campos, setCampos] = useState(() => camposIniciales(items, actual));
  const [proveedorId, setProveedorId] = useState(actual?.proveedorId ?? proveedorSugerido ?? "");
  const [error, setError] = useState<string | null>(null);
  const [guardando, empezar] = useTransition();

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    const costo = leerCampos(campos, items) ?? { error: "Escribí el costo (0 si fue sin cargo)." };
    if ("error" in costo) return setError(costo.error);
    if (!proveedorId) return setError("Elegí el proveedor.");
    setError(null);
    empezar(async () => {
      const r = await guardarCostoAction({ remitoId, ...costo, moneda: campos.moneda, proveedorId });
      if (!r.ok) setError(r.error);
      else setAbierto(false);
    });
  }

  if (!abierto && actual) {
    const deCada = costosPorItem(items, actual.total);
    return (
      <div className="text-sm space-y-1">
        <p>
          Costo: <strong>{actual.total === 0 ? "sin cargo" : formatearImporte(actual.total, actual.moneda)}</strong> · {proveedores.find((p) => p.id === actual.proveedorId)?.nombre ?? "—"}{" "}
          <button type="button" onClick={() => setAbierto(true)} className="text-accent hover:underline py-1">
            Corregir
          </button>
        </p>
        {items.length > 1 && actual.total > 0 && deCada && (
          <ul className="text-xs text-foreground-muted">
            {items.map((i) => (
              <li key={i.id}>
                {i.nombre} × {i.cantidad}: {formatearImporte(deCada.get(i.id)!, actual.moneda)}
              </li>
            ))}
          </ul>
        )}
        {items.length > 1 && !deCada && (
          <p className="text-xs text-naranja-fg">
            Falta el costo por pieza: hasta cargarlo no se suma en las órdenes.{" "}
            <button
              type="button"
              onClick={() => {
                setCampos({ ...campos, porPieza: true });
                setAbierto(true);
              }}
              className="text-accent hover:underline py-1"
            >
              Cargarlo
            </button>
          </p>
        )}
      </div>
    );
  }
  return (
    <form onSubmit={guardar} className="space-y-2">
      <EntradaCosto items={items} valor={campos} onChange={setCampos} vacio="0 si fue sin cargo" />
      <div className="flex flex-wrap items-end gap-2">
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
        <button disabled={guardando} className="btn">
          {guardando ? "Guardando…" : "Guardar costo"}
        </button>
        {actual && (
          <button
            type="button"
            onClick={() => {
              setCampos(camposIniciales(items, actual));
              setError(null);
              setAbierto(false);
            }}
            className="btn-texto"
          >
            Cancelar
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-rojo-fg">
          {error}
        </p>
      )}
    </form>
  );
}
