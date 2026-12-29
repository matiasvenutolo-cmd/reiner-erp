"use client";

import { useState, useTransition } from "react";
import { guardarCostoAction } from "@/app/actions/servicios";
import { formatearImporte } from "@/lib/formato";

type Moneda = "ARS" | "USD" | "EUR";
export type OpcionProveedor = { id: string; nombre: string };
export type CostoActual = { proveedorId: string; total: number; moneda: Moneda } | null;

/** Importe que se escribe a mano: con coma o punto decimal. null = no es un número. */
export function leerImporte(texto: string): number | null {
  const t = texto.trim().replace(/\s|\$/g, "");
  // "1.250.000,50" y "1250000.50" son lo mismo; "1.250.000" también son miles.
  const limpio = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  return /^\d+(\.\d+)?$/.test(limpio) ? Number(limpio) : null;
}

export function MonedaSelect({ value, onChange }: { value: Moneda; onChange: (m: Moneda) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as Moneda)} className="input w-28" aria-label="Moneda">
      <option value="ARS">Pesos</option>
      <option value="USD">Dólares</option>
      <option value="EUR">Euros</option>
    </select>
  );
}

/** Costo de un servicio de terceros, para cargarlo cuando se sabe o corregirlo (28/12). */
export function CostoServicio({ remitoId, proveedores, actual, proveedorSugerido }: { remitoId: string; proveedores: OpcionProveedor[]; actual: CostoActual; proveedorSugerido: string | null }) {
  const [abierto, setAbierto] = useState(!actual);
  const [total, setTotal] = useState(actual ? String(actual.total).replace(".", ",") : "");
  const [moneda, setMoneda] = useState<Moneda>(actual?.moneda ?? "ARS");
  const [proveedorId, setProveedorId] = useState(actual?.proveedorId ?? proveedorSugerido ?? "");
  const [error, setError] = useState<string | null>(null);
  const [guardando, empezar] = useTransition();

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    const n = leerImporte(total);
    if (n === null) return setError("El costo va en números (0 si fue sin cargo).");
    if (!proveedorId) return setError("Elegí el proveedor.");
    setError(null);
    empezar(async () => {
      const r = await guardarCostoAction({ remitoId, total: n, moneda, proveedorId });
      if (!r.ok) setError(r.error);
      else setAbierto(false);
    });
  }

  if (!abierto)
    return (
      <p className="text-sm">
        Costo: <strong>{leerImporte(total) === 0 ? "sin cargo" : formatearImporte(leerImporte(total), moneda)}</strong> · {proveedores.find((p) => p.id === proveedorId)?.nombre ?? "—"}{" "}
        <button type="button" onClick={() => setAbierto(true)} className="text-accent hover:underline py-1">
          Corregir
        </button>
      </p>
    );
  return (
    <form onSubmit={guardar} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label>
          <span className="etiqueta">Costo total del servicio</span>
          <input value={total} onChange={(e) => setTotal(e.target.value)} inputMode="decimal" placeholder="0 si fue sin cargo" className="input w-40" />
        </label>
        <MonedaSelect value={moneda} onChange={setMoneda} />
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
          <button type="button" onClick={() => setAbierto(false)} className="btn-texto">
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
