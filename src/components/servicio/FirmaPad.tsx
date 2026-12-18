"use client";

import { useEffect, useRef, useState } from "react";

/** Firma con el dedo (o el mouse). Devuelve un PNG chico en base64 al soltar. */
export function FirmaPad({
  valor,
  onCambio,
  deshabilitado,
}: {
  valor: string | null;
  onCambio: (png: string | null) => void;
  deshabilitado?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dibujando = useRef(false);
  const ultimo = useRef<{ x: number; y: number } | null>(null);
  const [editando, setEditando] = useState(!valor);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !editando) return;
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * 2);
    c.height = Math.round(r.height * 2);
    const ctx = c.getContext("2d")!;
    ctx.scale(2, 2);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
  }, [editando]);

  const punto = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const terminar = () => {
    if (!dibujando.current) return;
    dibujando.current = false;
    ultimo.current = null;
    // Se achica para guardar: 600 px de ancho alcanzan para el PDF.
    const c = canvas.current!;
    const chico = document.createElement("canvas");
    chico.width = 600;
    chico.height = Math.round((c.height / c.width) * 600);
    chico.getContext("2d")!.drawImage(c, 0, 0, chico.width, chico.height);
    onCambio(chico.toDataURL("image/png"));
  };

  if (!editando && valor) {
    return (
      <div className="space-y-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={valor}
          alt="Firma"
          className="w-full h-32 object-contain rounded-lg border border-border bg-white"
        />
        {!deshabilitado && (
          <button
            type="button"
            className="btn-texto btn-sm"
            onClick={() => {
              onCambio(null);
              setEditando(true);
            }}
          >
            Borrar y volver a firmar
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <canvas
        ref={canvas}
        aria-label="Firmar acá con el dedo"
        className="w-full h-32 rounded-lg border-2 border-dashed border-border bg-white touch-none cursor-crosshair"
        onPointerDown={(e) => {
          if (deshabilitado) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          dibujando.current = true;
          ultimo.current = punto(e);
        }}
        onPointerMove={(e) => {
          if (!dibujando.current || !ultimo.current) return;
          const ctx = canvas.current!.getContext("2d")!;
          const p = punto(e);
          ctx.beginPath();
          ctx.moveTo(ultimo.current.x, ultimo.current.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ultimo.current = p;
        }}
        onPointerUp={terminar}
        onPointerCancel={terminar}
        onPointerLeave={terminar}
      />
      {valor && !deshabilitado && (
        <button
          type="button"
          className="btn-texto btn-sm"
          onClick={() => {
            const c = canvas.current;
            if (c) c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
            onCambio(null);
          }}
        >
          Borrar y volver a firmar
        </button>
      )}
    </div>
  );
}
