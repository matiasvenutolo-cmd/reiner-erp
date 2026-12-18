"use client";

import { useEffect, useRef } from "react";

/**
 * Valida el alta/edición de máquina antes de enviarla: si el servidor rechaza, la página se recarga y se pierde
 * todo lo escrito (ficha DNI incluida). También elige «cliente nuevo» solo cuando se escribe un nombre.
 */
export function ChequeoMaquina() {
  const ancla = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ancla.current?.closest("form");
    if (!form) return;
    const campo = (n: string) => form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | null;
    const alEscribirCliente = () => {
      const sel = campo("clienteId");
      if (sel && campo("clienteNuevo")?.value.trim()) sel.value = "_nuevo";
    };
    const alEnviar = (e: Event) => {
      const id = campo("identificacion") as HTMLInputElement | null;
      const nuevo = campo("clienteNuevo") as HTMLInputElement | null;
      id?.setCustomValidity("");
      nuevo?.setCustomValidity("");
      if (campo("clienteId")?.value === "_nuevo" && nuevo && !nuevo.value.trim()) {
        nuevo.setCustomValidity("Escribí el nombre del cliente nuevo.");
      } else if (!["identificacion", "numeroSerie", "modeloTexto"].some((n) => campo(n)?.value.trim())) {
        id?.setCustomValidity("Cargá al menos el ID de laboratorio, el número de serie o el modelo.");
      }
      if (!form.checkValidity()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        form.reportValidity();
      }
    };
    const limpiar = (e: Event) => (e.target as HTMLInputElement).setCustomValidity?.("");
    campo("clienteNuevo")?.addEventListener("input", alEscribirCliente);
    form.addEventListener("input", limpiar);
    form.addEventListener("submit", alEnviar, true);
    return () => {
      campo("clienteNuevo")?.removeEventListener("input", alEscribirCliente);
      form.removeEventListener("input", limpiar);
      form.removeEventListener("submit", alEnviar, true);
    };
  }, []);
  return <span ref={ancla} hidden />;
}
