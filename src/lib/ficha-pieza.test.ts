import { test } from "node:test";
import assert from "node:assert/strict";
import { compararPasos, leerNumero, type PasoFicha } from "./ficha-pieza";
import { faltaDeBarra } from "./barra-texto";

const n = { proceso: (id: string) => id, centro: (id: string) => id, dispositivo: (id: string) => id };
const p = (id: string, x: Partial<PasoFicha> = {}): PasoFicha => ({ id, procesoId: "Torno", centroTrabajoId: "", descripcion: "", dispositivoId: "", ops: "", setupMin: "", minPorUnidad: "", proveedorId: "", plazoDias: "", ...x });

test("sin cambios no hay nada para guardar; 2,5 y 2.50 son lo mismo", () => {
  assert.deepEqual(compararPasos([p("a", { minPorUnidad: "2,5" })], [p("a", { minPorUnidad: "2.50" })], n), { hoja: [], datos: [], quitados: [], otroProceso: [] });
});
test("los tiempos no cambian la hoja de ruta", () => {
  const r = compararPasos([p("a", { setupMin: "10" })], [p("a", { setupMin: "20", ops: "2" })], n);
  assert.deepEqual(r.hoja, []);
  assert.deepEqual(r.datos, ["paso 1 OPS — → 2", "paso 1 setup 10 → 20"]);
});
test("agregar, quitar, reordenar y cambiar el proceso", () => {
  const a = p("a"), b = p("b", { procesoId: "Fresa" }), c = p("c", { procesoId: "Pulido" });
  assert.deepEqual(compararPasos([a, b, c], [a, c], n).hoja, ["paso eliminado (paso 2 · Fresa)"]);
  assert.deepEqual(compararPasos([a, b], [b, a], n).hoja, ["orden de los pasos: Fresa → Torno"]);
  const r = compararPasos([a, b], [{ ...a, procesoId: "Rosca" }, b, p("nuevo-1")], n);
  assert.deepEqual(r.hoja, ["paso 1 · Torno → Rosca", "paso agregado (paso 3 · Torno)"]);
  assert.deepEqual(r.otroProceso, ["a"]);
});
test("números de la ficha", () => {
  assert.equal(leerNumero(" 12,5 ", "x"), 12.5);
  assert.equal(leerNumero("", "x"), null);
  assert.throws(() => leerNumero("12a", "Setup"), /Setup/);
  assert.throws(() => leerNumero("-1", "x"));
  assert.throws(() => leerNumero("1,5", "x", { entero: true }), /entero/);
});
test("si la barra alcanza para lo que se corta", () => {
  assert.equal(faltaDeBarra([{ largoMm: 100, cantidad: 10 }], [1200]), null);
  assert.match(faltaDeBarra([{ largoMm: 100, cantidad: 10 }], [500, 80])!, /hacen falta 1 m y hay 0,5 m/);
  assert.match(faltaDeBarra([{ largoMm: 0, cantidad: 10 }], [])!, /no hay en stock/);
  assert.equal(faltaDeBarra([{ largoMm: 0, cantidad: 10 }], [500]), null);
});
