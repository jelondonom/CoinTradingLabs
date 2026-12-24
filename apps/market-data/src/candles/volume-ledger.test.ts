import { describe, expect, it } from 'vitest';
import { VolumeLedger } from './volume-ledger.js';

const minute = 60_000;
const hour = 60 * minute;
/** 2026-12-05 10:00 UTC. */
const ten = Date.UTC(2026, 11, 5, 10);

describe('VolumeLedger', () => {
  it('suma los minutos en las velas mayores que los contienen', () => {
    const ledger = new VolumeLedger();
    ledger.record('BTCUSD', ten, 1.5, true);
    ledger.record('BTCUSD', ten + minute, 2, true);
    ledger.record('BTCUSD', ten + 5 * minute, 4, true);
    ledger.record('ETHUSD', ten, 100, true);

    expect(ledger.volume('BTCUSD', '1m', ten)).toBe(1.5);
    expect(ledger.volume('BTCUSD', '5m', ten)).toBe(3.5);
    expect(ledger.volume('BTCUSD', '15m', ten)).toBe(7.5);
    expect(ledger.volume('BTCUSD', '1d', Date.UTC(2026, 11, 5))).toBe(7.5);
    expect(ledger.volume('BTCUSD', '5m', ten + hour)).toBe(0);
    expect(ledger.volume('SOLUSD', '1m', ten)).toBe(0);
  });

  it('en curso el volumen solo crece; el del cierre manda y queda', () => {
    const ledger = new VolumeLedger();
    ledger.record('BTCUSD', ten, 5, false);
    ledger.record('BTCUSD', ten, 3, false);
    expect(ledger.volume('BTCUSD', '1m', ten)).toBe(5);

    ledger.record('BTCUSD', ten, 8, true);
    ledger.record('BTCUSD', ten, 9, false);
    expect(ledger.volume('BTCUSD', '1m', ten)).toBe(8);
    expect(ledger.volume('BTCUSD', '5m', ten)).toBe(8);
  });

  it('las sumas no arrastran errores de coma flotante', () => {
    const ledger = new VolumeLedger();
    ledger.record('BTCUSD', ten, 0.1, true);
    ledger.record('BTCUSD', ten + minute, 0.2, true);
    expect(ledger.volume('BTCUSD', '5m', ten)).toBe(0.3);
  });

  it('sabe si ya cerraron todos los minutos de un período', () => {
    const ledger = new VolumeLedger();
    for (let i = 0; i < 4; i++) ledger.record('BTCUSD', ten + i * minute, 1, true);
    ledger.record('BTCUSD', ten + 4 * minute, 1, false);
    expect(ledger.complete('BTCUSD', '5m', ten)).toBe(false);
    ledger.record('BTCUSD', ten + 4 * minute, 1, true);
    expect(ledger.complete('BTCUSD', '5m', ten)).toBe(true);
  });

  it('con minutos sin recibir, cuenta el volumen que da Binance más lo que sigue', () => {
    const ledger = new VolumeLedger();
    // A las 10:30 aquí solo está el minuto en curso; Binance dice que la hora lleva 900.
    ledger.record('BTCUSD', ten + 30 * minute, 10, false);
    ledger.seed('BTCUSD', '1h', ten, 900, ten + 30 * minute + 20_000);
    expect(ledger.volume('BTCUSD', '1h', ten)).toBe(900);

    ledger.record('BTCUSD', ten + 30 * minute, 25, true);
    ledger.record('BTCUSD', ten + 31 * minute, 5, true);
    expect(ledger.volume('BTCUSD', '1h', ten)).toBe(920);
    // Un minuto de antes que llegue después (historial) no se suma dos veces.
    ledger.record('BTCUSD', ten, 300, true);
    expect(ledger.volume('BTCUSD', '1h', ten)).toBe(920);
  });

  it('con todos los minutos de antes, la suma manda sobre la semilla', () => {
    const ledger = new VolumeLedger();
    for (let i = 0; i < 30; i++) ledger.record('BTCUSD', ten + i * minute, 2, true);
    ledger.seed('BTCUSD', '1h', ten, 61, ten + 30 * minute);
    expect(ledger.volume('BTCUSD', '1h', ten)).toBe(60);
  });

  it('cuando llegan todos los minutos, la suma reemplaza a la semilla', () => {
    const ledger = new VolumeLedger();
    ledger.seed('BTCUSD', '5m', ten, 500, ten + 3 * minute);
    for (let i = 0; i < 5; i++) ledger.record('BTCUSD', ten + i * minute, 2, true);
    expect(ledger.volume('BTCUSD', '5m', ten)).toBe(10);
  });

  it('el total confirmado de un período manda sobre la suma', () => {
    const ledger = new VolumeLedger();
    ledger.record('BTCUSD', ten + 4 * minute, 2, true);
    ledger.confirm('BTCUSD', '5m', ten, 50);
    ledger.record('BTCUSD', ten, 3, true);
    expect(ledger.volume('BTCUSD', '5m', ten)).toBe(50);
    expect(ledger.volume('BTCUSD', '15m', ten)).toBe(5);
  });

  it('al pasar de día suelta lo anterior a ayer', () => {
    const ledger = new VolumeLedger();
    const day = Date.UTC(2026, 11, 5);
    const dayMs = 24 * hour;
    ledger.record('BTCUSD', day, 1, true);
    ledger.record('BTCUSD', day + dayMs, 2, true);
    expect(ledger.volume('BTCUSD', '1d', day)).toBe(1);
    ledger.record('BTCUSD', day + 2 * dayMs, 3, true);
    expect(ledger.volume('BTCUSD', '1m', day)).toBe(0);
    expect(ledger.volume('BTCUSD', '1d', day)).toBe(0);
    expect(ledger.volume('BTCUSD', '1d', day + dayMs)).toBe(2);
  });
});
