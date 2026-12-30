import type { Cliente, StMaquina } from "@/lib/db/schema";
import { CAMPOS_FICHA, FRECUENCIA_LABEL, type Ficha } from "@/lib/servicio/reglas";
import { ChequeoMaquina } from "./ChequeoMaquina";

/** Datos de la máquina y ficha DNI: el mismo formulario para el alta y para editar desde la hoja de vida. */
export function CamposMaquina({ m, clientes, modelos, clienteId }: { m?: StMaquina; clientes: Cliente[]; modelos: { id: string; nombre: string }[]; /** Cliente ya elegido (alta desde su ficha). */ clienteId?: string }) {
  const ficha = (m?.ficha ?? {}) as Ficha;
  return (
    <div className="space-y-5">
      <ChequeoMaquina />
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="etiqueta" htmlFor="clienteId">Cliente</label>
          <select id="clienteId" name="clienteId" defaultValue={m?.clienteId ?? clienteId ?? ""} required className="input w-full">
            <option value="" disabled>
              Elegí el cliente
            </option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.razonSocial}
              </option>
            ))}
            {!m && <option value="_nuevo">Otro: cliente nuevo…</option>}
          </select>
          {!m && <input name="clienteNuevo" className="input w-full mt-2" placeholder="Si es un cliente nuevo, escribí su nombre acá" />}
        </div>
        <Campo label="ID de laboratorio" name="identificacion" valor={m?.identificacion} ayuda="Ej.: R-1-2. Vacío si todavía no está identificada." />
        <Campo label="Número de serie" name="numeroSerie" valor={m?.numeroSerie} />
        <Campo label="Modelo" name="modeloTexto" valor={m?.modeloTexto} ayuda="Como lo nombra el cliente (ej.: Riva con precompresión)." />
        <Campo label="Fabricante" name="fabricante" valor={m?.fabricante} ayuda="Reiner, Riva, Fette…" />
        <div>
          <label className="etiqueta" htmlFor="modeloId">Modelo de Reiner (si la fabricamos)</label>
          <select id="modeloId" name="modeloId" defaultValue={m?.modeloId ?? ""} className="input w-full">
            <option value="">No es de fabricación propia</option>
            {modelos.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nombre}
              </option>
            ))}
          </select>
        </div>
        <Campo label="Laboratorio / planta" name="planta" valor={m?.planta} />
        <div>
          <label className="etiqueta" htmlFor="frecuencia">Servicio contratado</label>
          <select id="frecuencia" name="frecuencia" defaultValue={m?.frecuencia ?? ""} className="input w-full">
            {Object.entries(FRECUENCIA_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <p className="text-xs text-foreground-muted mt-1">Con esto el tablero avisa cuándo vence el próximo servicio.</p>
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold mb-2">Ficha de identificación (DNI)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {CAMPOS_FICHA.map((c) =>
            c.tipo === "si_no" || c.tipo === "bd" ? (
              <div key={c.campo}>
                <label className="etiqueta" htmlFor={`ficha_${c.campo}`}>{c.etiqueta}</label>
                <select id={`ficha_${c.campo}`} name={`ficha_${c.campo}`} defaultValue={ficha[c.campo] ?? ""} className="input w-full">
                  <option value="">A confirmar</option>
                  {c.tipo === "si_no" ? (
                    <>
                      <option value="si">Sí</option>
                      <option value="no">No</option>
                    </>
                  ) : (
                    <>
                      <option value="B">B</option>
                      <option value="D">D</option>
                    </>
                  )}
                </select>
              </div>
            ) : (
              <Campo key={c.campo} label={c.etiqueta} name={`ficha_${c.campo}`} valor={ficha[c.campo]} tipo={c.tipo === "numero" ? "number" : "text"} />
            ),
          )}
        </div>
        <p className="text-xs text-foreground-muted mt-2">Sin hidráulica o sin celda de carga, los informes no muestran los ítems de esas partes.</p>
      </fieldset>

      <div>
        <label className="etiqueta" htmlFor="notas">Notas</label>
        <textarea id="notas" name="notas" defaultValue={m?.notas ?? ""} rows={2} className="input w-full" />
      </div>
    </div>
  );
}

function Campo({ label, name, valor, ayuda, tipo = "text" }: { label: string; name: string; valor?: string | null; ayuda?: string; tipo?: string }) {
  return (
    <div>
      <label className="etiqueta" htmlFor={name}>{label}</label>
      <input id={name} name={name} type={tipo} defaultValue={valor ?? ""} className="input w-full" />
      {ayuda && <p className="text-xs text-foreground-muted mt-1">{ayuda}</p>}
    </div>
  );
}
