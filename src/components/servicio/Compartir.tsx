"use client";

import { useState } from "react";

/** Comparte el link del informe (WhatsApp, mail…) con el menú del dispositivo; en la compu, lo copia. */
export function CompartirInforme({ ruta, numero, laboratorio }: { ruta: string; numero: string; laboratorio: string }) {
  const [copiado, setCopiado] = useState(false);
  const texto = `Informe de servicio técnico ${numero} de REINER · ${laboratorio}`;
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        className="btn-secundario"
        onClick={async () => {
          const u = `${window.location.origin}${ruta}`;
          if (navigator.share) {
            try {
              await navigator.share({ title: texto, text: texto, url: u });
              return;
            } catch {
              /* cancelado: no hace nada */
              return;
            }
          }
          try {
            await navigator.clipboard.writeText(u);
          } catch {
            // Sin permiso de portapapeles: se muestra para copiarlo a mano.
            window.prompt("Copiá el link del informe:", u);
            return;
          }
          setCopiado(true);
          setTimeout(() => setCopiado(false), 2500);
        }}
      >
        {copiado ? "Link copiado ✓" : "Compartir link"}
      </button>
      <button type="button" className="btn-secundario" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`${texto}: ${window.location.origin}${ruta}`)}`, "_blank", "noreferrer")}>
        WhatsApp
      </button>
    </div>
  );
}
