/* Setup, fabricación y paradas por separado (16/12): node --import tsx --test src/lib/planning/*.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIN_DEL_DIA, resumirHistorialPorOperacion } from "../tiempos";
import type { Parada, RegistroOperacion } from "@/lib/db/schema";

const h = (n: number) => new Date(Date.UTC(2026, 11, 15, 0) + n * 3600_000);
const reg = (tipo: "setup" | "ejecucion", desde: number, hasta: number | null, o: Partial<RegistroOperacion> = {}) =>
  ({ id: `${tipo}${desde}`, operacionId: "op", usuarioId: "u", tipo, inicio: h(desde), fin: hasta === null ? null : h(hasta), duracionSeg: hasta === null ? null : (hasta - desde) * 3600, ...o }) as RegistroOperacion;
const par = (desde: number, hasta: number | null, tipoParadaId = "otra") => ({ tipoParadaId, inicio: h(desde), fin: hasta === null ? null : h(hasta), duracionSeg: hasta === null ? null : (hasta - desde) * 3600 }) as Parada;
const horas = (n: number | null | undefined) => (n == null ? n : n / 3600);

test("separa setup, fabricación y paradas, y suman el total", () => {
  const r = resumirHistorialPorOperacion([
    { registro: reg("setup", 0, 4), paradas: [par(1, 2)] },
    { registro: reg("ejecucion", 4, 24), paradas: [par(6, 20)] },
  ]).get("op")!;
  assert.deepEqual([horas(r.setupSeg), horas(r.fabricacionSeg), horas(r.paradasSeg), horas(r.totalSeg), r.enCurso], [3, 6, 15, 24, false]);
});

test("sin setup queda vacío, no en cero", () => {
  const r = resumirHistorialPorOperacion([{ registro: reg("ejecucion", 0, 1), paradas: [] }]).get("op")!;
  assert.equal(r.setupSeg, null);
});

test("en curso y parada ahora: cuenta hasta ahora, sin sumar la parada como trabajo", () => {
  const r = resumirHistorialPorOperacion([{ registro: reg("ejecucion", 0, null), paradas: [par(2, null)] }], h(10)).get("op")!;
  assert.deepEqual([horas(r.fabricacionSeg), horas(r.paradasSeg), r.enCurso], [2, 8, true]);
});

test("un paso de Compras (cerrado sin duración) no suma tiempo", () => {
  const r = resumirHistorialPorOperacion([{ registro: reg("ejecucion", 0, 0, { duracionSeg: null }), paradas: [] }]).get("op")!;
  assert.equal(r.totalSeg, null);
});

test("Fin del día no es trabajo ni parada, y no entra en el total", () => {
  const r = resumirHistorialPorOperacion([{ registro: reg("ejecucion", 0, 24), paradas: [par(1, 2), par(5, 20, FIN_DEL_DIA)] }]).get("op")!;
  assert.deepEqual([horas(r.fabricacionSeg), horas(r.paradasSeg), horas(r.totalSeg), r.paradas.length], [8, 1, 9, 1]);
});
