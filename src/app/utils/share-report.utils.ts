import { COMIDAS, esNutrienteSodio, NUTRIENTES_PLANOS } from '../data/nutrients.data';
import { ComidaItem, UsuarioPerfil } from '../models/nutrition.model';
import { formatDateReadable } from './date-history.utils';
import {
  calcularCoberturaNutrientes,
  calcularDesgloseEpaDha,
  calcularTotalesComida,
  evaluarMetaOLimite,
  formatearDesgloseEpaDhaReporte,
  soloLetras,
} from './nutrition.utils';
import {
  GRUPOS_ETARIOS_OFICIALES,
  mapearEdadAGrupoEtario,
  obtenerCdrrSodioPorGrupo,
} from './vdr-referencias.utils';

export interface ShareReportInput {
  comida: string;
  usuarioKey: string;
  ghostUserKey: string;
  perfil?: UsuarioPerfil;
  fecha: string;
  fechaHoy: string;
  itemsPorComida: Record<string, ComidaItem[]>;
  vdr: Record<string, number>;
  distribucionVDR: Record<string, number>;
}

interface ResumenPesoComida {
  pesoAlimentosG: number;
  cantidadAlimentos: number;
  cantidadManuales: number;
}

function redondear(valor: unknown, decimales = 2): number {
  const num = Number(valor);
  if (!Number.isFinite(num)) return 0;
  return +num.toFixed(decimales);
}

function resumirPesoItems(items: ComidaItem[]): ResumenPesoComida {
  let pesoAlimentosG = 0;
  let cantidadAlimentos = 0;
  let cantidadManuales = 0;

  for (const item of items) {
    if (!item || !item.alimento) continue;
    if (item.alimento.esManual) {
      cantidadManuales += 1;
      continue;
    }
    const peso = Number(item.peso);
    if (Number.isFinite(peso) && peso > 0) {
      pesoAlimentosG += peso;
    }
    cantidadAlimentos += 1;
  }

  return {
    pesoAlimentosG: redondear(pesoAlimentosG, 2),
    cantidadAlimentos,
    cantidadManuales,
  };
}

function formatearResumenItem(item: ComidaItem): string {
  const alimento = item.alimento;
  if (alimento.esManual) {
    const detalle = (alimento.displayManual || alimento.nombre || 'Registro manual').trim();
    const t = calcularTotalesComida([item]);
    const kcal = redondear(t['Energía'], 1);
    return kcal > 0 ? `- [Manual] ${detalle} (${kcal} kcal)` : `- [Manual] ${detalle}`;
  }

  const peso = redondear(item.peso, 2);
  const unidad = alimento.unidad || 'g';
  const t = calcularTotalesComida([item]);
  const kcal = redondear(t['Energía'], 1);
  const prot = redondear(t['Proteínas'], 1);
  const carb = redondear(t['Carbohidratos'], 1);
  const gras = redondear(t['Grasas totales'], 1);

  if (kcal > 0 || prot > 0 || carb > 0 || gras > 0) {
    return `- ${alimento.nombre}: ${peso} ${unidad} (${kcal} kcal | P: ${prot} g | C: ${carb} g | G: ${gras} g)`;
  }

  const agua = redondear(t['Agua'], 1);
  const sodio = redondear(t['Sodio (Na)'], 1);
  if (sodio > 0) {
    return `- ${alimento.nombre}: ${peso} ${unidad} (Na: ${sodio} mg)`;
  }
  if (agua > 0) {
    return `- ${alimento.nombre}: ${peso} ${unidad} (Agua: ${agua} g)`;
  }
  return `- ${alimento.nombre}: ${peso} ${unidad}`;
}

function obtenerEtiquetaGrupoEtario(edad: number | null | undefined): string {
  const grupoId = mapearEdadAGrupoEtario(edad);
  return GRUPOS_ETARIOS_OFICIALES.find((g) => g.id === grupoId)?.etiqueta ?? grupoId;
}

export function formatearReporteNutricional(input: ShareReportInput): string {
  const {
    comida,
    usuarioKey,
    ghostUserKey,
    perfil,
    fecha,
    fechaHoy,
    itemsPorComida,
    vdr,
    distribucionVDR,
  } = input;

  const esTotal = comida === 'total';
  const comidasIncluidas = esTotal
    ? COMIDAS
    : Object.hasOwn(itemsPorComida, comida)
      ? [comida]
      : [];

  const todosItems: ComidaItem[] = [];
  for (const c of comidasIncluidas) {
    const lista = itemsPorComida[c];
    if (Array.isArray(lista) && lista.length > 0) {
      todosItems.push(...lista);
    }
  }

  const totales = calcularTotalesComida(todosItems);
  const nombreUsuario =
    usuarioKey !== ghostUserKey ? soloLetras(perfil?.nombreVisual || usuarioKey).trim() : '';
  const fechaTexto = formatDateReadable(fecha, fechaHoy);
  const fechaEtiqueta = fechaTexto === fecha ? fecha : `${fechaTexto} · ${fecha}`;

  const titulo = esTotal
    ? nombreUsuario
      ? `📊 Resultados Totales de ${nombreUsuario} (${fechaEtiqueta})`
      : `📊 Resultados Totales (${fechaEtiqueta})`
    : nombreUsuario
      ? `🍽️ ${comida} de ${nombreUsuario} (${fechaEtiqueta})`
      : `🍽️ ${comida} (${fechaEtiqueta})`;

  const lineas: string[] = [titulo, ''];

  // 1. Perfil y contexto relevante (cuando haya datos cargados)
  const lineasPerfil: string[] = [];
  if (nombreUsuario) {
    lineasPerfil.push(`- Nombre: ${nombreUsuario}`);
  }
  if (typeof perfil?.edad === 'number' && Number.isFinite(perfil.edad) && perfil.edad >= 0) {
    const grupoEtiqueta = obtenerEtiquetaGrupoEtario(perfil.edad);
    lineasPerfil.push(`- Edad: ${perfil.edad} años (referencia ${grupoEtiqueta})`);
  }
  const pesoKg = typeof perfil?.peso === 'number' && Number.isFinite(perfil.peso) && perfil.peso > 0 ? perfil.peso : null;
  const alturaCm =
    typeof perfil?.altura === 'number' && Number.isFinite(perfil.altura) && perfil.altura > 0
      ? perfil.altura
      : null;
  if (pesoKg !== null || alturaCm !== null) {
    const partesAntropo: string[] = [];
    if (pesoKg !== null) partesAntropo.push(`Peso corporal: ${redondear(pesoKg, 1)} kg`);
    if (alturaCm !== null) partesAntropo.push(`Altura: ${redondear(alturaCm, 1)} cm`);
    if (pesoKg !== null && alturaCm !== null) {
      const imc = redondear(pesoKg / (alturaCm / 100) ** 2, 1);
      partesAntropo.push(`IMC: ${imc} kg/m²`);
    }
    lineasPerfil.push(`- Antropometría: ${partesAntropo.join(' | ')}`);
  }

  if (lineasPerfil.length > 0) {
    lineas.push('👤 Perfil y contexto:', ...lineasPerfil, '');
  }

  // 2. Resumen de ingesta, peso total y relaciones clave
  const resumenPesoGlobal = resumirPesoItems(todosItems);
  const comidasConItems = comidasIncluidas.filter((c) => (itemsPorComida[c]?.length ?? 0) > 0);
  const aguaTotal = redondear(totales['Agua'], 2);
  const solidosTotal = redondear(totales['Sólidos totales'], 2);
  const masaNutricional = redondear(aguaTotal + solidosTotal, 2);
  const energia = redondear(totales['Energía'], 2);
  const proteinas = redondear(totales['Proteínas'], 2);
  const carbos = redondear(totales['Carbohidratos'], 2);
  const grasas = redondear(totales['Grasas totales'], 2);
  const alcohol = redondear(totales['Alcohol (etanol)'], 2);
  const fibra = redondear(totales['Fibra total'], 2);
  const grasasSat = redondear(totales['Grasas saturadas'], 2);
  const azucaresAnadidos = redondear(totales['Azúcares añadidos'], 2);
  const omega3Ala = redondear(totales['Omega 3 (ácido alfa-linolénico)'], 3);
  const omega6La = redondear(totales['Omega 6 (ácido linoleico)'], 3);
  const epaDha = redondear(totales['EPA + DHA'], 2);
  const desgloseEpaDhaTxt = formatearDesgloseEpaDhaReporte(calcularDesgloseEpaDha(todosItems));
  const sodio = redondear(totales['Sodio (Na)'], 2);
  const potasio = redondear(totales['Potasio (K)'], 2);

  const objPct = esTotal ? 100 : (distribucionVDR[comida] ?? 25);
  const vdrEnergiaBase = Number(vdr['Energía']) || 0;
  const metaEnergia = esTotal ? vdrEnergiaBase : redondear((vdrEnergiaBase * objPct) / 100, 1);

  lineas.push(esTotal ? '⚖️ Resumen de ingesta diaria:' : `⚖️ Resumen de ${comida}:`);

  if (resumenPesoGlobal.cantidadAlimentos > 0) {
    const textoAlimentos =
      resumenPesoGlobal.cantidadAlimentos === 1
        ? '1 alimento'
        : `${resumenPesoGlobal.cantidadAlimentos} alimentos`;
    const sufijoComidas = esTotal
      ? ` en ${comidasConItems.length} ${comidasConItems.length === 1 ? 'comida' : 'comidas'}`
      : '';
    const sufijoManuales =
      resumenPesoGlobal.cantidadManuales > 0
        ? ` + ${resumenPesoGlobal.cantidadManuales} ${resumenPesoGlobal.cantidadManuales === 1 ? 'registro manual' : 'registros manuales'}`
        : '';
    lineas.push(
      `- Peso total de alimentos: ${resumenPesoGlobal.pesoAlimentosG} g (${textoAlimentos}${sufijoComidas}${sufijoManuales})`,
    );
  } else if (resumenPesoGlobal.cantidadManuales > 0) {
    lineas.push(
      `- Peso total (registros manuales): ${masaNutricional} g (${resumenPesoGlobal.cantidadManuales} ${resumenPesoGlobal.cantidadManuales === 1 ? 'registro manual' : 'registros manuales'})`,
    );
  } else {
    lineas.push('- Peso total de alimentos: 0 g (sin alimentos registrados)');
  }

  if (masaNutricional > 0) {
    lineas.push(
      `- Peso físico (Agua + Sólidos totales): ${masaNutricional} g (Agua: ${aguaTotal} g | Sólidos totales: ${solidosTotal} g)`,
    );
  }

  if (energia > 0 || metaEnergia > 0) {
    if (metaEnergia > 0) {
      const pctE = ((energia / metaEnergia) * 100).toFixed(1);
      lineas.push(`- Energía: ${energia} kcal (${pctE}% de meta ${metaEnergia} kcal)`);
    } else {
      lineas.push(`- Energía: ${energia} kcal`);
    }
  }

  const kcalProt = proteinas * 4;
  const kcalCarb = carbos * 4;
  const kcalGras = grasas * 9;
  const kcalAlc = alcohol * 7;
  const macroKcalSum = kcalProt + kcalCarb + kcalGras + kcalAlc;

  if (macroKcalSum > 0) {
    const partesMacro = [
      `Proteínas ${((kcalProt / macroKcalSum) * 100).toFixed(1)}% (${proteinas} g)`,
      `Carbohidratos ${((kcalCarb / macroKcalSum) * 100).toFixed(1)}% (${carbos} g)`,
      `Grasas ${((kcalGras / macroKcalSum) * 100).toFixed(1)}% (${grasas} g)`,
    ];
    if (alcohol > 0) {
      partesMacro.push(`Alcohol ${((kcalAlc / macroKcalSum) * 100).toFixed(1)}% (${alcohol} g)`);
    }
    lineas.push(`- Distribución calórica (macros): ${partesMacro.join(' | ')}`);
  }

  if (pesoKg !== null && proteinas > 0 && esTotal) {
    lineas.push(`- Proteína relativa: ${(proteinas / pesoKg).toFixed(2)} g/kg/día`);
  }
  if (fibra > 0) {
    lineas.push(`- Fibra total: ${fibra} g`);
  }
  if (energia > 0 && grasasSat > 0) {
    lineas.push(
      `- Grasas saturadas: ${((grasasSat * 9 * 100) / energia).toFixed(1)}% de kcal (${grasasSat} g; ref. OMS <10%)`,
    );
  }
  if (energia > 0 && azucaresAnadidos > 0) {
    lineas.push(
      `- Azúcares añadidos: ${((azucaresAnadidos * 4 * 100) / energia).toFixed(1)}% de kcal (${azucaresAnadidos} g; ref. OMS <10%)`,
    );
  }
  if ((omega3Ala > 0 && omega6La > 0) || epaDha > 0) {
    const partesOmega: string[] = [];
    if (omega3Ala > 0 && omega6La > 0) {
      partesOmega.push(`Omega 6 : Omega 3 = ${(omega6La / omega3Ala).toFixed(1)} : 1`);
    }
    if (epaDha > 0) {
      const sufijoDesglose = desgloseEpaDhaTxt ? ` (${desgloseEpaDhaTxt})` : '';
      partesOmega.push(`EPA + DHA: ${epaDha} mg${sufijoDesglose}`);
    }
    if (partesOmega.length > 0) {
      lineas.push(`- Ácidos grasos esenciales: ${partesOmega.join(' | ')}`);
    }
  }
  if (sodio > 0 && potasio > 0) {
    lineas.push(`- Relación Sodio : Potasio (Na:K): ${(sodio / potasio).toFixed(2)} : 1 (${sodio} mg / ${potasio} mg)`);
  }

  lineas.push('');

  // 3. Alimentos consumidos por comida
  lineas.push(esTotal ? '🍽️ Alimentos consumidos por comida:' : `🍽️ Alimentos en ${comida}:`);
  if (comidasConItems.length === 0) {
    lineas.push('- Sin alimentos registrados.');
  } else {
    for (const c of comidasConItems) {
      const itemsComida = itemsPorComida[c] || [];
      const resComida = resumirPesoItems(itemsComida);
      const totComida = calcularTotalesComida(itemsComida);
      const kcalComida = redondear(totComida['Energía'], 1);
      const pesoComidaTxt =
        resComida.cantidadAlimentos > 0
          ? `${resComida.pesoAlimentosG} g${resComida.cantidadManuales > 0 ? ` + ${resComida.cantidadManuales} manual` : ''}`
          : `${resComida.cantidadManuales} ${resComida.cantidadManuales === 1 ? 'registro manual' : 'registros manuales'}`;

      const pctMetaComida = distribucionVDR[c] ?? 25;
      const metaComidaKcal = redondear((vdrEnergiaBase * pctMetaComida) / 100, 1);
      const kcalParte =
        metaComidaKcal > 0
          ? `${kcalComida} kcal (${((kcalComida / metaComidaKcal) * 100).toFixed(1)}% de meta ${pctMetaComida}%)`
          : `${kcalComida} kcal`;

      lineas.push(`• ${c} — Peso: ${pesoComidaTxt} | ${kcalParte}`);
      for (const item of itemsComida) {
        lineas.push(`  ${formatearResumenItem(item)}`);
      }
    }
  }

  lineas.push('');

  // 4. Totales nutricionales detallados (preserva formato exacto de líneas para compatibilidad)
  lineas.push(esTotal ? '📋 Totales nutricionales (vs. VDR diario):' : `📋 Nutrientes de ${comida} (vs. meta):`);

  const cobertura = calcularCoberturaNutrientes(todosItems);
  const cdrrSodio = obtenerCdrrSodioPorGrupo(mapearEdadAGrupoEtario(perfil?.edad));
  let categoriaActual = '';
  const esencialesEnCero: string[] = [];
  const esencialesSinDatos: string[] = [];

  for (const n of NUTRIENTES_PLANOS) {
    const val = +(Number(totales[n.nombre]) || 0).toFixed(2);
    const base = Object.hasOwn(vdr, n.nombre) ? vdr[n.nombre] : undefined;
    const esLimiteCeroConfigurado = Boolean(n.esLimite) && base === 0;
    const cob = cobertura[n.nombre];
    const sinDatosMedidos = todosItems.length > 0 && cob?.estado === 'sin_datos';

    if (val === 0 && !n.esLimite) {
      if (sinDatosMedidos) {
        esencialesSinDatos.push(n.nombre);
      } else {
        esencialesEnCero.push(n.nombre);
      }
    }

    if (val === 0 && !esLimiteCeroConfigurado) continue;

    const categoria = n.niveles[0] || '';
    if (categoria && categoria !== categoriaActual) {
      categoriaActual = categoria;
      lineas.push('', `[${categoria}]`);
    }

    let porcTxt = '-';
    let icono = '';
    let metaSufijo = '';

    const evalRes = evaluarMetaOLimite(
      val,
      base,
      objPct,
      esTotal,
      Boolean(n.esLimite),
      n.nombre,
      cdrrSodio,
    );

    if (evalRes.tieneMeta && typeof base === 'number') {
      porcTxt = evalRes.porcTxt;
      icono = evalRes.icono;

      const factorMeta = esTotal ? 1 : Math.max(0, objPct) / 100;
      const metaEscalada = redondear(base * factorMeta, 2);

      if (esNutrienteSodio(n.nombre)) {
        const aiTxt = esTotal ? `AI: ${metaEscalada} ${n.unidad}` : `AI comida: ${metaEscalada} ${n.unidad}`;
        if (typeof cdrrSodio === 'number' && Number.isFinite(cdrrSodio) && cdrrSodio > 0) {
          const cdrrEscalado = redondear(cdrrSodio * factorMeta, 2);
          metaSufijo = ` [${aiTxt} | Límite CDRR: ${cdrrEscalado} ${n.unidad}]`;
        } else {
          metaSufijo = ` [${aiTxt}]`;
        }
      } else if (n.esLimite) {
        metaSufijo = esTotal
          ? ` [Límite: ${metaEscalada} ${n.unidad}]`
          : ` [Límite comida: ${metaEscalada} ${n.unidad}]`;
      } else {
        metaSufijo = esTotal
          ? ` [Meta: ${metaEscalada} ${n.unidad}]`
          : ` [Meta comida: ${metaEscalada} ${n.unidad}]`;
      }
    }

    let coberturaSufijo = '';
    if (!n.esLimite && cob && cob.estado === 'parcial' && cob.total > 0) {
      if (cob.medidos === 0 && cob.tieneManual) {
        const labelAlim = cob.total === 1 ? 'alimento' : 'alimentos';
        coberturaSufijo = ` [solo manual; ${cob.total} ${labelAlim} sin dato]`;
      } else {
        const sufijoManual = cob.tieneManual ? ' + manual' : '';
        coberturaSufijo = ` [cobertura: ${cob.medidos}/${cob.total} alimentos${sufijoManual}]`;
      }
    }

    const desgloseSufijo =
      n.nombre === 'EPA + DHA' && val > 0 && desgloseEpaDhaTxt ? ` (${desgloseEpaDhaTxt})` : '';
    const prefijo = icono ? `${icono} ` : '';
    lineas.push(`${prefijo}${n.nombre}: ${val} ${n.unidad} (${porcTxt})${metaSufijo}${desgloseSufijo}${coberturaSufijo}`);
  }

  if (todosItems.length > 0 && (esencialesEnCero.length > 0 || esencialesSinDatos.length > 0)) {
    lineas.push('');
    if (esencialesEnCero.length > 0) {
      lineas.push(`ℹ️ Nutrientes esenciales con ingesta 0 (comprobada): ${esencialesEnCero.join(', ')}.`);
    }
    if (esencialesSinDatos.length > 0) {
      lineas.push(
        `ℹ️ Nutrientes esenciales sin datos medidos en los alimentos cargados (no implica ingesta 0): ${esencialesSinDatos.join(', ')}.`,
      );
    }
  }

  return `${lineas.join('\n')}\n`;
}
