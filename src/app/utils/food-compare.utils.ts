import { normalizarTextoBusqueda } from '../data/foods.data';
import {
  esNutrienteLimite,
  esNutrienteSodio,
  NUTRIENTES_PLANOS,
  resolverNombreNutriente,
} from '../data/nutrients.data';
import { Alimento, DesgloseEpaDha } from '../models/nutrition.model';
import { MAX_PESO_ALIMENTO_G } from './custom-meal.utils';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type FiltroComparacion = 'todos' | 'diferencias' | 'solo_a' | 'solo_b' | 'sin_datos';

export type EstadoFilaComparacion =
  | 'solo_a'
  | 'solo_b'
  | 'mayor_a'
  | 'mayor_b'
  | 'empate'
  | 'sin_datos';

export interface LadoComparacionInput {
  alimento: Alimento;
  peso: number;
}

export interface FilaComparacion {
  id: string;
  nombre: string;
  unidad: string;
  nivelPrincipal: string;
  subnivel: string;
  esLimite: boolean;
  esSodio: boolean;
  valorA: number | null;
  valorB: number | null;
  diferencia: number | null;
  pctVdrA: number | null;
  pctVdrB: number | null;
  estado: EstadoFilaComparacion;
  sinDatoA: boolean;
  sinDatoB: boolean;
  noPresenteEnB: boolean;
  noPresenteEnA: boolean;
}

export interface MacroBarComparacion {
  id: string;
  nombre: string;
  unidad: string;
  valorA: number | null;
  valorB: number | null;
  pctAnchoA: number;
  pctAnchoB: number;
  pctVdrA: number | null;
  pctVdrB: number | null;
}

export interface DestacadoComparacion {
  id: string;
  nombre: string;
  unidad: string;
  valorGanador: number;
  valorOtro: number | null;
  soloEnEste: boolean;
  deltaVdrPct: number | null;
}

export interface GrupoTablaComparacion {
  titulo: string;
  subgrupos: { titulo: string; filas: FilaComparacion[] }[];
}

export interface DesgloseEpaDhaEscalado {
  total: number;
  epa: number;
  dha: number;
}

export interface ConteosComparacion {
  todos: number;
  diferencias: number;
  soloA: number;
  soloB: number;
  sinDatos: number;
}

export interface ResultadoComparacion {
  nombreA: string;
  nombreB: string;
  pesoA: number;
  pesoB: number;
  coberturaA: number;
  coberturaB: number;
  totalEditableKeys: number;
  filas: FilaComparacion[];
  grupos: GrupoTablaComparacion[];
  macroBars: MacroBarComparacion[];
  destacadosA: DestacadoComparacion[];
  destacadosB: DestacadoComparacion[];
  epaDhaA: DesgloseEpaDhaEscalado | null;
  epaDhaB: DesgloseEpaDhaEscalado | null;
  conteos: ConteosComparacion;
}

const MACRO_BAR_IDS = ['energia', 'proteinas', 'carbohidratos', 'grasas_totales', 'fibra_total'];

function redondear(n: number, decimales = 6): number {
  const factor = 10 ** decimales;
  const r = Math.round(n * factor) / factor;
  return Object.is(r, -0) ? 0 : r;
}

export function normalizarPesoComparacion(
  raw: number | string | null | undefined,
  fallback = 100,
): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return fallback;
    return Math.min(MAX_PESO_ALIMENTO_G, redondear(raw, 4));
  }
  if (typeof raw === 'string') {
    const limpio = raw.trim().replace(',', '.');
    if (!limpio) return 0;
    const parsed = Number(limpio);
    if (!Number.isFinite(parsed) || parsed < 0) return fallback;
    return Math.min(MAX_PESO_ALIMENTO_G, redondear(parsed, 4));
  }
  return fallback;
}

export function formatearNumeroComparacion(valor: number | null): string {
  if (valor === null || !Number.isFinite(valor)) return 'Sin dato';
  if (valor === 0) return '0';
  const abs = Math.abs(valor);
  let text: string;
  if (abs >= 100) {
    text = Number.isInteger(redondear(valor, 1))
      ? redondear(valor, 0).toString()
      : redondear(valor, 1).toString();
  } else if (abs >= 1) {
    text = redondear(valor, 2).toString();
  } else if (abs >= 0.01) {
    text = redondear(valor, 3).toString();
  } else {
    text = redondear(valor, 4).toString();
  }
  return text === '-0' ? '0' : text;
}

export function formatearValorConUnidad(valor: number | null, unidad: string): string {
  if (valor === null || !Number.isFinite(valor)) return 'Sin dato';
  return `${formatearNumeroComparacion(valor)} ${unidad}`;
}

export function formatearDiferencia(diff: number | null, unidad: string): string {
  if (diff === null || !Number.isFinite(diff)) return '—';
  if (Math.abs(diff) < 1e-6) return '0';
  const signo = diff > 0 ? '+' : '';
  return `${signo}${formatearNumeroComparacion(diff)} ${unidad}`;
}

function leerComposicionEscalada(
  alimento: Alimento,
  peso: number,
): { valores: Map<string, number>; cobertura: number } {
  const valores = new Map<string, number>();
  const factor = peso / 100;
  const comp = alimento.composicion;

  if (comp && typeof comp === 'object') {
    for (const clave of Object.keys(comp)) {
      if (FORBIDDEN_KEYS.has(clave) || !Object.hasOwn(comp, clave)) continue;
      const raw = comp[clave];
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) continue;
      const nombre = resolverNombreNutriente(clave);
      if (FORBIDDEN_KEYS.has(nombre)) continue;
      valores.set(nombre, redondear(raw * factor, 6));
    }
  }

  let cobertura = 0;
  for (const info of NUTRIENTES_PLANOS) {
    if (info.id === 'solidos_totales') continue;
    if (valores.has(info.nombre)) {
      cobertura += 1;
    }
  }

  if (!valores.has('Sólidos totales') && valores.has('Agua')) {
    const aguaItem = valores.get('Agua') ?? 0;
    valores.set('Sólidos totales', redondear(Math.max(0, peso - aguaItem), 6));
  }

  return { valores, cobertura };
}

function escalarDesgloseEpaDha(
  alimento: Alimento,
  peso: number,
  epaDhaValor: number | null,
): DesgloseEpaDhaEscalado | null {
  const d: DesgloseEpaDha | undefined = alimento.desgloseEpaDha;
  if (!d || typeof d !== 'object') return null;
  if (
    typeof d.epa !== 'number' ||
    !Number.isFinite(d.epa) ||
    d.epa < 0 ||
    typeof d.dha !== 'number' ||
    !Number.isFinite(d.dha) ||
    d.dha < 0
  ) {
    return null;
  }
  const factor = peso / 100;
  const epa = redondear(d.epa * factor, 2);
  const dha = redondear(d.dha * factor, 2);
  const total = epaDhaValor !== null ? redondear(epaDhaValor, 2) : redondear(epa + dha, 2);
  return { total, epa, dha };
}

function leerVdr(vdrDiario: Record<string, number>, nombre: string, id: string): number {
  if (Object.hasOwn(vdrDiario, nombre) && Number.isFinite(vdrDiario[nombre]) && vdrDiario[nombre] > 0) {
    return vdrDiario[nombre];
  }
  if (Object.hasOwn(vdrDiario, id) && Number.isFinite(vdrDiario[id]) && vdrDiario[id] > 0) {
    return vdrDiario[id];
  }
  return 0;
}

export function calcularComparacionAlimentos(
  ladoA: LadoComparacionInput,
  ladoB: LadoComparacionInput,
  vdrDiario: Record<string, number> = {},
): ResultadoComparacion {
  const pesoA = normalizarPesoComparacion(ladoA.peso, 100);
  const pesoB = normalizarPesoComparacion(ladoB.peso, 100);

  const escA = leerComposicionEscalada(ladoA.alimento, pesoA);
  const escB = leerComposicionEscalada(ladoB.alimento, pesoB);

  const filas: FilaComparacion[] = [];
  const conteos: ConteosComparacion = {
    todos: 0,
    diferencias: 0,
    soloA: 0,
    soloB: 0,
    sinDatos: 0,
  };

  for (const info of NUTRIENTES_PLANOS) {
    const hasA = escA.valores.has(info.nombre);
    const hasB = escB.valores.has(info.nombre);
    const valorA = hasA ? (escA.valores.get(info.nombre) ?? null) : null;
    const valorB = hasB ? (escB.valores.get(info.nombre) ?? null) : null;

    const vdr = leerVdr(vdrDiario, info.nombre, info.id);
    const pctVdrA = valorA !== null && vdr > 0 ? redondear((valorA / vdr) * 100, 1) : null;
    const pctVdrB = valorB !== null && vdr > 0 ? redondear((valorB / vdr) * 100, 1) : null;
    const diferencia =
      valorA !== null && valorB !== null ? redondear(valorA - valorB, 6) : null;

    let estado: EstadoFilaComparacion;
    if (valorA === null && valorB === null) {
      estado = 'sin_datos';
    } else if ((valorA ?? 0) > 0 && (valorB === null || valorB === 0)) {
      estado = 'solo_a';
    } else if ((valorB ?? 0) > 0 && (valorA === null || valorA === 0)) {
      estado = 'solo_b';
    } else if (valorA !== null && valorB !== null) {
      if (Math.abs(valorA - valorB) < 1e-6) {
        estado = 'empate';
      } else {
        estado = valorA > valorB ? 'mayor_a' : 'mayor_b';
      }
    } else {
      // Un lado es 0 confirmado y el otro no tiene dato medido
      estado = 'sin_datos';
    }

    conteos.todos += 1;
    if (valorA === null || valorB === null) {
      conteos.sinDatos += 1;
    }
    if (estado === 'solo_a') {
      conteos.soloA += 1;
      conteos.diferencias += 1;
    } else if (estado === 'solo_b') {
      conteos.soloB += 1;
      conteos.diferencias += 1;
    } else if (estado === 'mayor_a' || estado === 'mayor_b') {
      conteos.diferencias += 1;
    }

    const nivelPrincipal = info.niveles[0] ?? 'Otros';
    const subnivel = info.niveles.length > 1 ? info.niveles.slice(1).join(' · ') : '';

    filas.push({
      id: info.id,
      nombre: info.nombre,
      unidad: info.unidad,
      nivelPrincipal,
      subnivel,
      esLimite: Boolean(info.esLimite) || esNutrienteLimite(info.id),
      esSodio: esNutrienteSodio(info.id),
      valorA,
      valorB,
      diferencia,
      pctVdrA,
      pctVdrB,
      estado,
      sinDatoA: valorA === null,
      sinDatoB: valorB === null,
      noPresenteEnB: estado === 'solo_a',
      noPresenteEnA: estado === 'solo_b',
    });
  }

  const grupos: GrupoTablaComparacion[] = [];
  const gruposMap = new Map<string, Map<string, FilaComparacion[]>>();

  for (const fila of filas) {
    let subMap = gruposMap.get(fila.nivelPrincipal);
    if (!subMap) {
      subMap = new Map<string, FilaComparacion[]>();
      gruposMap.set(fila.nivelPrincipal, subMap);
    }
    let arr = subMap.get(fila.subnivel);
    if (!arr) {
      arr = [];
      subMap.set(fila.subnivel, arr);
    }
    arr.push(fila);
  }

  for (const [titulo, subMap] of gruposMap.entries()) {
    const subgrupos: { titulo: string; filas: FilaComparacion[] }[] = [];
    for (const [subTitulo, subFilas] of subMap.entries()) {
      subgrupos.push({ titulo: subTitulo, filas: subFilas });
    }
    grupos.push({ titulo, subgrupos });
  }

  const filasPorId = new Map<string, FilaComparacion>(filas.map((f) => [f.id, f]));
  const macroBars: MacroBarComparacion[] = MACRO_BAR_IDS.map((id) => {
    const fila = filasPorId.get(id)!;
    const maxVal = Math.max(fila.valorA ?? 0, fila.valorB ?? 0, 0);
    return {
      id: fila.id,
      nombre: fila.nombre,
      unidad: fila.unidad,
      valorA: fila.valorA,
      valorB: fila.valorB,
      pctAnchoA: maxVal > 0 && fila.valorA !== null ? redondear((fila.valorA / maxVal) * 100, 1) : 0,
      pctAnchoB: maxVal > 0 && fila.valorB !== null ? redondear((fila.valorB / maxVal) * 100, 1) : 0,
      pctVdrA: fila.pctVdrA,
      pctVdrB: fila.pctVdrB,
    };
  });

  const candidatosA: { item: DestacadoComparacion; score: number }[] = [];
  const candidatosB: { item: DestacadoComparacion; score: number }[] = [];

  for (const f of filas) {
    if (f.esLimite || f.esSodio) continue;
    if (f.id === 'agua' || f.id === 'solidos_totales' || f.id === 'energia') continue;

    if (f.estado === 'solo_a' && f.valorA !== null) {
      const score = (f.pctVdrA ?? 0) + 1000;
      candidatosA.push({
        item: {
          id: f.id,
          nombre: f.nombre,
          unidad: f.unidad,
          valorGanador: f.valorA,
          valorOtro: f.valorB,
          soloEnEste: true,
          deltaVdrPct: f.pctVdrA,
        },
        score,
      });
    } else if (f.estado === 'solo_b' && f.valorB !== null) {
      const score = (f.pctVdrB ?? 0) + 1000;
      candidatosB.push({
        item: {
          id: f.id,
          nombre: f.nombre,
          unidad: f.unidad,
          valorGanador: f.valorB,
          valorOtro: f.valorA,
          soloEnEste: true,
          deltaVdrPct: f.pctVdrB,
        },
        score,
      });
    } else if (f.estado === 'mayor_a' && f.valorA !== null && f.valorB !== null) {
      const deltaPct =
        f.pctVdrA !== null && f.pctVdrB !== null ? redondear(f.pctVdrA - f.pctVdrB, 1) : null;
      const ratioScore = f.valorB > 0 ? Math.log10(f.valorA / f.valorB + 1) * 10 : f.valorA;
      if ((deltaPct ?? 0) >= 0.5 || (deltaPct === null && f.valorA > f.valorB * 1.05)) {
        candidatosA.push({
          item: {
            id: f.id,
            nombre: f.nombre,
            unidad: f.unidad,
            valorGanador: f.valorA,
            valorOtro: f.valorB,
            soloEnEste: false,
            deltaVdrPct: deltaPct,
          },
          score: deltaPct ?? ratioScore,
        });
      }
    } else if (f.estado === 'mayor_b' && f.valorA !== null && f.valorB !== null) {
      const deltaPct =
        f.pctVdrB !== null && f.pctVdrA !== null ? redondear(f.pctVdrB - f.pctVdrA, 1) : null;
      const ratioScore = f.valorA > 0 ? Math.log10(f.valorB / f.valorA + 1) * 10 : f.valorB;
      if ((deltaPct ?? 0) >= 0.5 || (deltaPct === null && f.valorB > f.valorA * 1.05)) {
        candidatosB.push({
          item: {
            id: f.id,
            nombre: f.nombre,
            unidad: f.unidad,
            valorGanador: f.valorB,
            valorOtro: f.valorA,
            soloEnEste: false,
            deltaVdrPct: deltaPct,
          },
          score: deltaPct ?? ratioScore,
        });
      }
    }
  }

  candidatosA.sort((x, y) => y.score - x.score);
  candidatosB.sort((x, y) => y.score - x.score);

  const epaFila = filasPorId.get('epa_dha');
  const totalEditableKeys = NUTRIENTES_PLANOS.filter((n) => n.id !== 'solidos_totales').length;

  return {
    nombreA: ladoA.alimento.nombre,
    nombreB: ladoB.alimento.nombre,
    pesoA,
    pesoB,
    coberturaA: escA.cobertura,
    coberturaB: escB.cobertura,
    totalEditableKeys,
    filas,
    grupos,
    macroBars,
    destacadosA: candidatosA.slice(0, 4).map((c) => c.item),
    destacadosB: candidatosB.slice(0, 4).map((c) => c.item),
    epaDhaA: escalarDesgloseEpaDha(ladoA.alimento, pesoA, epaFila?.valorA ?? null),
    epaDhaB: escalarDesgloseEpaDha(ladoB.alimento, pesoB, epaFila?.valorB ?? null),
    conteos,
  };
}

export function filtrarFilasComparacion(
  filas: FilaComparacion[],
  filtro: FiltroComparacion,
  busqueda: string,
): FilaComparacion[] {
  const norm = normalizarTextoBusqueda(busqueda);
  return filas.filter((f) => {
    if (norm && !normalizarTextoBusqueda(f.nombre).includes(norm)) {
      return false;
    }
    switch (filtro) {
      case 'diferencias':
        return f.estado !== 'empate' && f.estado !== 'sin_datos';
      case 'solo_a':
        return f.estado === 'solo_a';
      case 'solo_b':
        return f.estado === 'solo_b';
      case 'sin_datos':
        return f.valorA === null || f.valorB === null;
      case 'todos':
      default:
        return true;
    }
  });
}

export function formatearTextoComparacion(res: ResultadoComparacion): string {
  const lines: string[] = [];
  lines.push('⚖️ Comparativa Nutricional');
  lines.push(`A: ${res.nombreA} (${formatearNumeroComparacion(res.pesoA)} g) — ${res.coberturaA}/${res.totalEditableKeys} datos`);
  lines.push(`B: ${res.nombreB} (${formatearNumeroComparacion(res.pesoB)} g) — ${res.coberturaB}/${res.totalEditableKeys} datos`);
  lines.push('');

  for (const grupo of res.grupos) {
    lines.push(`[${grupo.titulo}]`);
    for (const sub of grupo.subgrupos) {
      for (const f of sub.filas) {
        const aTxt = formatearValorConUnidad(f.valorA, f.unidad);
        const bTxt = formatearValorConUnidad(f.valorB, f.unidad);
        const diffTxt = formatearDiferencia(f.diferencia, f.unidad);
        lines.push(`${f.nombre}: A ${aTxt} | B ${bTxt} | Dif: ${diffTxt}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}
