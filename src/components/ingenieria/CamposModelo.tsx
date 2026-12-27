import { INSTRUMENTACIONES, TAMANOS } from "@/lib/modelo-pieza";

/** Los dos datos del Modelo (reunión 23/12): tamaño e instrumentación. Obligatorios en las piezas de una máquina PS. */
export function CamposModelo({ tamano, instrumentacion, obligatorio }: { tamano?: string | null; instrumentacion?: string | null; obligatorio: boolean }) {
  return (
    <>
      <label className="block text-sm">
        <span className="etiqueta">Modelo · tamaño{obligatorio ? " *" : ""}</span>
        <select name="tamano" defaultValue={tamano ?? ""} required={obligatorio} className="input">
          <option value="">Elegí…</option>
          {TAMANOS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="etiqueta">Modelo · instrumentación{obligatorio ? " *" : ""}</span>
        <select name="instrumentacion" defaultValue={instrumentacion ?? ""} required={obligatorio} className="input">
          <option value="">Elegí…</option>
          {INSTRUMENTACIONES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
