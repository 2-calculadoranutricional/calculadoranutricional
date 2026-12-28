import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { normalizarTextoBusqueda } from '../../data/foods.data';
import { NUTRIENTES_PLANOS, resolverNombreNutriente, VDR_BASE } from '../../data/nutrients.data';
import { Alimento } from '../../models/nutrition.model';
import { FoodsCatalog } from '../../services/foods-catalog';
import { NutritionStore } from '../../services/nutrition-store';
import { UiOverlay } from '../../services/ui-overlay';
import {
  esAlimentoCompatibleConDieta,
  filtrarAlimentosPorDieta,
} from '../../utils/dietary-preference.utils';
import {
  calcularComparacionAlimentos,
  FilaComparacion,
  FiltroComparacion,
  filtrarFilasComparacion,
  formatearDiferencia,
  formatearNumeroComparacion,
  formatearTextoComparacion,
  formatearValorConUnidad,
  GrupoTablaComparacion,
  normalizarPesoComparacion,
  ResultadoComparacion,
} from '../../utils/food-compare.utils';

const ES_COLLATOR = new Intl.Collator('es', { sensitivity: 'base' });
const MAX_SUGERENCIAS = 12;
const TOTAL_EDITABLE_KEYS = NUTRIENTES_PLANOS.filter((n) => n.id !== 'solidos_totales').length;

interface PresetComparacion {
  id: string;
  label: string;
  idA: string;
  idB: string;
  pesoA: number;
  pesoB: number;
}

const PRESETS_COMPARACION: PresetComparacion[] = [
  {
    id: 'nori_wakame_15',
    label: 'Nori vs Wakame (15 g)',
    idA: 'alga_nori_deshidratada',
    idB: 'alga_wakame_deshidratada',
    pesoA: 15,
    pesoB: 15,
  },
  {
    id: 'nori_kombu_5',
    label: 'Nori vs Kombu (5 g)',
    idA: 'alga_nori_deshidratada',
    idB: 'alga_kombu_deshidratada',
    pesoA: 5,
    pesoB: 5,
  },
  {
    id: 'huevo_crudo_cocido_100',
    label: 'Huevo crudo vs cocido (100 g)',
    idA: 'huevo_entero_crudo',
    idB: 'huevo_entero_cocido',
    pesoA: 100,
    pesoB: 100,
  },
];

interface ResumenLado {
  kcal: string;
  proteinas: string;
  carbohidratos: string;
  grasas: string;
  cobertura: number;
}

function sanitizarDecimalTexto(raw: string): string {
  let texto = raw.replace(/[^0-9.,]/g, '').replace(',', '.');
  const partes = texto.split('.');
  if (partes.length > 2) {
    texto = `${partes[0]}.${partes.slice(1).join('')}`;
  }
  const [enteros = '', decimales] = texto.split('.');
  const ent = enteros.slice(0, 7);
  if (decimales !== undefined) {
    return `${ent}.${decimales.slice(0, 4)}`;
  }
  return ent;
}

function resumirAlimentoEscalado(alimento: Alimento, peso: number): ResumenLado {
  const factor = peso / 100;
  const mapa = new Map<string, number>();
  const comp = alimento.composicion;
  if (comp && typeof comp === 'object') {
    for (const clave of Object.keys(comp)) {
      if (!Object.hasOwn(comp, clave)) continue;
      const val = comp[clave];
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) continue;
      mapa.set(resolverNombreNutriente(clave), val * factor);
    }
  }
  let cobertura = 0;
  for (const n of NUTRIENTES_PLANOS) {
    if (n.id === 'solidos_totales') continue;
    if (mapa.has(n.nombre)) cobertura += 1;
  }
  const fmt = (nombre: string, unidad: string): string => {
    const val = mapa.get(nombre);
    return val === undefined ? 'Sin dato' : `${formatearNumeroComparacion(val)} ${unidad}`;
  };
  return {
    kcal: fmt('Energía', 'kcal'),
    proteinas: fmt('Proteínas', 'g'),
    carbohidratos: fmt('Carbohidratos', 'g'),
    grasas: fmt('Grasas totales', 'g'),
    cobertura,
  };
}

function agruparFilas(filas: FilaComparacion[]): GrupoTablaComparacion[] {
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
  const grupos: GrupoTablaComparacion[] = [];
  for (const [titulo, subMap] of gruposMap.entries()) {
    const subgrupos: { titulo: string; filas: FilaComparacion[] }[] = [];
    for (const [subTitulo, subFilas] of subMap.entries()) {
      subgrupos.push({ titulo: subTitulo, filas: subFilas });
    }
    grupos.push({ titulo, subgrupos });
  }
  return grupos;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-food-compare-modal',
  host: {
    '(document:click)': 'onDocumentClick($event)',
  },
  template: `
    @if (ui.activePanel() === 'compare-foods') {
      <div
        id="compare-foods"
        class="full-page-overlay full-page-overlay-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-compare-foods"
        tabindex="-1"
      >
        <div class="barra">
          <button type="button" class="icon-button cerrar" aria-label="Cerrar" (click)="cerrar()">
            ×
          </button>
          <h2 id="titulo-compare-foods" class="barra-titulo">Comparar alimentos</h2>
          <button
            type="button"
            class="icon-button"
            id="cmp-copy-btn"
            [disabled]="!comparacion()"
            aria-label="Copiar comparativa"
            title="Copiar comparativa"
            (click)="copiarComparacion()"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">content_copy</span>
          </button>
        </div>

        <div #compareBody class="full-page-body cmp-body">
          <section class="cmp-selectors-grid" aria-label="Selección de alimentos">
            <article class="seccion-card cmp-side-card cmp-side-a">
              <div class="cmp-side-head">
                <span class="cmp-side-dot cmp-dot-a" aria-hidden="true"></span>
                <span class="cmp-side-label">Alimento A</span>
                @if (alimentoA()) {
                  <button
                    type="button"
                    id="cmp-clear-a"
                    class="cmp-clear-btn"
                    aria-label="Quitar alimento A"
                    (click)="limpiarLado('a')"
                  >
                    <span class="material-symbols-outlined" aria-hidden="true">close</span>
                  </button>
                }
              </div>

              <div class="cmp-search-wrap" #wrapA>
                <label class="sr-only" for="cmp-search-a">Buscar alimento A</label>
                <span class="material-symbols-outlined cmp-search-icon" aria-hidden="true">
                  search
                </span>
                <input
                  id="cmp-search-a"
                  type="search"
                  class="cmp-search-input"
                  placeholder="Buscar alimento A…"
                  autocomplete="off"
                  [value]="busquedaA()"
                  (focus)="abrirDropdown('a')"
                  (input)="onBusquedaInput('a', $event)"
                  (keydown.escape)="onEscapeDropdown($event, 'a')"
                />
                @if (dropdownAbiertoA()) {
                  <ul class="cmp-suggestions" role="listbox" aria-label="Sugerencias alimento A">
                    @for (item of sugerenciasA(); track item.id ?? item.nombre) {
                      <li>
                        <button
                          type="button"
                          class="cmp-suggestion-btn"
                          (click)="seleccionarAlimento('a', item)"
                        >
                          <span class="cmp-suggestion-name">{{ item.nombre }}</span>
                          @if (item.esPersonalizado) {
                            <span class="cmp-suggestion-tag">Propio</span>
                          }
                        </button>
                      </li>
                    } @empty {
                      <li class="cmp-suggestion-empty">Sin coincidencias</li>
                    }
                  </ul>
                }
              </div>

              <div class="cmp-weight-row">
                <label class="cmp-weight-label" for="cmp-weight-a">Cantidad (g)</label>
                <div class="cmp-weight-input-wrap">
                  <input
                    id="cmp-weight-a"
                    type="text"
                    inputmode="decimal"
                    class="cmp-weight-input"
                    [value]="pesoATexto()"
                    (input)="onPesoInput('a', $event)"
                    (blur)="onPesoBlur('a')"
                  />
                  <span class="cmp-weight-unit">g</span>
                </div>
              </div>

              @if (resumenA(); as rA) {
                <div class="cmp-mini-summary">
                  <span><strong>{{ rA.kcal }}</strong></span>
                  <span>P {{ rA.proteinas }} · C {{ rA.carbohidratos }} · G {{ rA.grasas }}</span>
                  <span class="cmp-coverage-note">{{ rA.cobertura }}/{{ totalEditableKeys }} datos medidos</span>
                </div>
              }
            </article>

            <article class="seccion-card cmp-side-card cmp-side-b">
              <div class="cmp-side-head">
                <span class="cmp-side-dot cmp-dot-b" aria-hidden="true"></span>
                <span class="cmp-side-label">Alimento B</span>
                @if (alimentoB()) {
                  <button
                    type="button"
                    id="cmp-clear-b"
                    class="cmp-clear-btn"
                    aria-label="Quitar alimento B"
                    (click)="limpiarLado('b')"
                  >
                    <span class="material-symbols-outlined" aria-hidden="true">close</span>
                  </button>
                }
              </div>

              <div class="cmp-search-wrap" #wrapB>
                <label class="sr-only" for="cmp-search-b">Buscar alimento B</label>
                <span class="material-symbols-outlined cmp-search-icon" aria-hidden="true">
                  search
                </span>
                <input
                  id="cmp-search-b"
                  type="search"
                  class="cmp-search-input"
                  placeholder="Buscar alimento B…"
                  autocomplete="off"
                  [value]="busquedaB()"
                  (focus)="abrirDropdown('b')"
                  (input)="onBusquedaInput('b', $event)"
                  (keydown.escape)="onEscapeDropdown($event, 'b')"
                />
                @if (dropdownAbiertoB()) {
                  <ul class="cmp-suggestions" role="listbox" aria-label="Sugerencias alimento B">
                    @for (item of sugerenciasB(); track item.id ?? item.nombre) {
                      <li>
                        <button
                          type="button"
                          class="cmp-suggestion-btn"
                          (click)="seleccionarAlimento('b', item)"
                        >
                          <span class="cmp-suggestion-name">{{ item.nombre }}</span>
                          @if (item.esPersonalizado) {
                            <span class="cmp-suggestion-tag">Propio</span>
                          }
                        </button>
                      </li>
                    } @empty {
                      <li class="cmp-suggestion-empty">Sin coincidencias</li>
                    }
                  </ul>
                }
              </div>

              <div class="cmp-weight-row">
                <label class="cmp-weight-label" for="cmp-weight-b">Cantidad (g)</label>
                <div class="cmp-weight-input-wrap">
                  <input
                    id="cmp-weight-b"
                    type="text"
                    inputmode="decimal"
                    class="cmp-weight-input"
                    [value]="pesoBTexto()"
                    (input)="onPesoInput('b', $event)"
                    (blur)="onPesoBlur('b')"
                  />
                  <span class="cmp-weight-unit">g</span>
                </div>
              </div>

              @if (resumenB(); as rB) {
                <div class="cmp-mini-summary">
                  <span><strong>{{ rB.kcal }}</strong></span>
                  <span>P {{ rB.proteinas }} · C {{ rB.carbohidratos }} · G {{ rB.grasas }}</span>
                  <span class="cmp-coverage-note">{{ rB.cobertura }}/{{ totalEditableKeys }} datos medidos</span>
                </div>
              }
            </article>
          </section>

          <div class="cmp-toolbar">
            <div class="cmp-toolbar-actions">
              <button
                type="button"
                id="cmp-swap-btn"
                class="cmp-action-btn"
                [disabled]="!alimentoA() && !alimentoB()"
                (click)="intercambiar()"
              >
                <span class="material-symbols-outlined" aria-hidden="true">swap_horiz</span>
                <span>Intercambiar</span>
              </button>
              <button
                type="button"
                id="cmp-equalize-btn"
                class="cmp-action-btn"
                (click)="igualarPeso()"
              >
                <span class="material-symbols-outlined" aria-hidden="true">balance</span>
                <span>Igualar peso</span>
              </button>
            </div>

            @if (comparacion() && presetsDisponibles().length > 0) {
              <div class="cmp-presets" aria-label="Comparativas rápidas">
                <span class="cmp-presets-label">Ejemplos:</span>
                @for (preset of presetsDisponibles(); track preset.id) {
                  <button
                    type="button"
                    class="cmp-preset-chip"
                    [attr.data-preset-id]="preset.id"
                    (click)="aplicarPreset(preset)"
                  >
                    {{ preset.label }}
                  </button>
                }
              </div>
            }
          </div>

          @if (comparacion(); as res) {
            <section class="seccion-card cmp-card" aria-labelledby="cmp-macros-title">
              <div class="cmp-card-header">
                <h3 id="cmp-macros-title" class="cmp-card-title">Resumen energético y macros</h3>
                <div class="cmp-legend">
                  <span class="cmp-legend-item">
                    <span class="cmp-side-dot cmp-dot-a" aria-hidden="true"></span>
                    {{ res.nombreA }} ({{ fmtNum(res.pesoA) }} g)
                  </span>
                  <span class="cmp-legend-item">
                    <span class="cmp-side-dot cmp-dot-b" aria-hidden="true"></span>
                    {{ res.nombreB }} ({{ fmtNum(res.pesoB) }} g)
                  </span>
                </div>
              </div>

              <div class="cmp-macro-list">
                @for (bar of res.macroBars; track bar.id) {
                  <div class="cmp-macro-item">
                    <div class="cmp-macro-name">{{ bar.nombre }}</div>
                    <div class="cmp-macro-tracks">
                      <div class="cmp-bar-row">
                        <div class="cmp-bar-track">
                          <div
                            class="cmp-bar-fill cmp-bar-a"
                            [style.width.%]="bar.pctAnchoA"
                          ></div>
                        </div>
                        <span class="cmp-bar-val">
                          {{ fmtVal(bar.valorA, bar.unidad) }}
                          @if (bar.pctVdrA !== null) {
                            <small>({{ fmtNum(bar.pctVdrA) }}%)</small>
                          }
                        </span>
                      </div>
                      <div class="cmp-bar-row">
                        <div class="cmp-bar-track">
                          <div
                            class="cmp-bar-fill cmp-bar-b"
                            [style.width.%]="bar.pctAnchoB"
                          ></div>
                        </div>
                        <span class="cmp-bar-val">
                          {{ fmtVal(bar.valorB, bar.unidad) }}
                          @if (bar.pctVdrB !== null) {
                            <small>({{ fmtNum(bar.pctVdrB) }}%)</small>
                          }
                        </span>
                      </div>
                    </div>
                  </div>
                }
              </div>

              @if (res.epaDhaA || res.epaDhaB) {
                <div class="cmp-epadha-note">
                  <span class="material-symbols-outlined" aria-hidden="true">water_drop</span>
                  <span>
                    <strong>EPA + DHA:</strong>
                    A:
                    @if (res.epaDhaA; as ea) {
                      {{ fmtNum(ea.total) }} mg (EPA {{ fmtNum(ea.epa) }} · DHA {{ fmtNum(ea.dha) }})
                    } @else {
                      Sin desglose
                    }
                    &nbsp;|&nbsp;
                    B:
                    @if (res.epaDhaB; as eb) {
                      {{ fmtNum(eb.total) }} mg (EPA {{ fmtNum(eb.epa) }} · DHA {{ fmtNum(eb.dha) }})
                    } @else {
                      Sin desglose
                    }
                  </span>
                </div>
              }
            </section>

            <section class="seccion-card cmp-card" aria-labelledby="cmp-highlights-title">
              <div class="cmp-card-header">
                <h3 id="cmp-highlights-title" class="cmp-card-title">
                  ¿Qué aporta uno y qué no el otro?
                </h3>
              </div>

              <div class="cmp-highlights-grid">
                <div class="cmp-highlight-col cmp-highlight-a">
                  <div class="cmp-highlight-head">
                    <span class="cmp-side-dot cmp-dot-a" aria-hidden="true"></span>
                    <span>Aporta más {{ res.nombreA }}</span>
                  </div>
                  @for (d of res.destacadosA; track d.id) {
                    <div class="cmp-highlight-row">
                      <div class="cmp-highlight-main">
                        <span class="cmp-highlight-name">{{ d.nombre }}</span>
                        @if (d.soloEnEste) {
                          <span class="cmp-only-badge cmp-only-a">Solo A</span>
                        }
                      </div>
                      <div class="cmp-highlight-val">
                        {{ fmtVal(d.valorGanador, d.unidad) }}
                        @if (d.deltaVdrPct !== null && d.deltaVdrPct > 0) {
                          <small>+{{ fmtNum(d.deltaVdrPct) }}% VDR</small>
                        }
                      </div>
                    </div>
                  } @empty {
                    <p class="cmp-highlight-empty">
                      Sin nutrientes claramente superiores en esta comparación.
                    </p>
                  }
                </div>

                <div class="cmp-highlight-col cmp-highlight-b">
                  <div class="cmp-highlight-head">
                    <span class="cmp-side-dot cmp-dot-b" aria-hidden="true"></span>
                    <span>Aporta más {{ res.nombreB }}</span>
                  </div>
                  @for (d of res.destacadosB; track d.id) {
                    <div class="cmp-highlight-row">
                      <div class="cmp-highlight-main">
                        <span class="cmp-highlight-name">{{ d.nombre }}</span>
                        @if (d.soloEnEste) {
                          <span class="cmp-only-badge cmp-only-b">Solo B</span>
                        }
                      </div>
                      <div class="cmp-highlight-val">
                        {{ fmtVal(d.valorGanador, d.unidad) }}
                        @if (d.deltaVdrPct !== null && d.deltaVdrPct > 0) {
                          <small>+{{ fmtNum(d.deltaVdrPct) }}% VDR</small>
                        }
                      </div>
                    </div>
                  } @empty {
                    <p class="cmp-highlight-empty">
                      Sin nutrientes claramente superiores en esta comparación.
                    </p>
                  }
                </div>
              </div>

              <p class="cmp-footnote">
                Los nutrientes marcados como <strong>0</strong> reflejan ausencia comprobada;
                <strong>Sin dato</strong> indica que la fuente original no reportó ese valor.
                No se destacan como ventajas los nutrientes límite ni el sodio.
              </p>
            </section>

            <section class="seccion-card cmp-card" aria-label="Tabla detallada de nutrientes">
              <div class="cmp-filter-bar">
                <div class="cmp-filter-chips" role="group" aria-label="Filtrar nutrientes">
                  <button
                    type="button"
                    class="cmp-filter-chip"
                    [class.is-active]="filtro() === 'todos'"
                    [attr.aria-pressed]="filtro() === 'todos'"
                    data-filter="todos"
                    (click)="setFiltro('todos')"
                  >
                    Todos ({{ res.conteos.todos }})
                  </button>
                  <button
                    type="button"
                    class="cmp-filter-chip"
                    [class.is-active]="filtro() === 'diferencias'"
                    [attr.aria-pressed]="filtro() === 'diferencias'"
                    data-filter="diferencias"
                    (click)="setFiltro('diferencias')"
                  >
                    Diferencias ({{ res.conteos.diferencias }})
                  </button>
                  <button
                    type="button"
                    class="cmp-filter-chip"
                    [class.is-active]="filtro() === 'solo_a'"
                    [attr.aria-pressed]="filtro() === 'solo_a'"
                    data-filter="solo_a"
                    (click)="setFiltro('solo_a')"
                  >
                    Solo A ({{ res.conteos.soloA }})
                  </button>
                  <button
                    type="button"
                    class="cmp-filter-chip"
                    [class.is-active]="filtro() === 'solo_b'"
                    [attr.aria-pressed]="filtro() === 'solo_b'"
                    data-filter="solo_b"
                    (click)="setFiltro('solo_b')"
                  >
                    Solo B ({{ res.conteos.soloB }})
                  </button>
                  <button
                    type="button"
                    class="cmp-filter-chip"
                    [class.is-active]="filtro() === 'sin_datos'"
                    [attr.aria-pressed]="filtro() === 'sin_datos'"
                    data-filter="sin_datos"
                    (click)="setFiltro('sin_datos')"
                  >
                    Sin dato ({{ res.conteos.sinDatos }})
                  </button>
                </div>

                <div class="cmp-nutrient-search-wrap">
                  <label class="sr-only" for="cmp-nutrient-search">Filtrar por nutriente</label>
                  <span class="material-symbols-outlined cmp-search-icon" aria-hidden="true">
                    filter_list
                  </span>
                  <input
                    id="cmp-nutrient-search"
                    type="search"
                    class="cmp-search-input cmp-nutrient-search"
                    placeholder="Buscar nutriente…"
                    [value]="busquedaNutriente()"
                    (input)="onBusquedaNutrienteInput($event)"
                  />
                </div>
              </div>

              @if (gruposFiltrados().length > 0) {
                <div class="cmp-table-region">
                  <div class="cmp-mobile-legend" aria-hidden="true">
                    <div class="cmp-mobile-legend-item cmp-mobile-legend-a">
                      <span class="cmp-side-dot cmp-dot-a"></span>
                      <span class="cmp-mobile-legend-name">{{ res.nombreA }}</span>
                      <span class="cmp-mobile-legend-weight">{{ fmtNum(res.pesoA) }} g</span>
                    </div>
                    <div class="cmp-mobile-legend-item cmp-mobile-legend-b">
                      <span class="cmp-side-dot cmp-dot-b"></span>
                      <span class="cmp-mobile-legend-name">{{ res.nombreB }}</span>
                      <span class="cmp-mobile-legend-weight">{{ fmtNum(res.pesoB) }} g</span>
                    </div>
                  </div>
                  <div
                    class="cmp-table-wrap"
                    tabindex="0"
                    role="region"
                    aria-labelledby="cmp-table-caption"
                  >
                    <table class="cmp-table">
                      <caption id="cmp-table-caption" class="sr-only">
                        Comparativa nutricional entre {{ res.nombreA }} ({{ fmtNum(res.pesoA) }} g) y
                        {{ res.nombreB }} ({{ fmtNum(res.pesoB) }} g)
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col" class="cmp-col-name">Nutriente</th>
                          <th scope="col" class="cmp-col-a">
                            <span class="cmp-th-name">{{ res.nombreA }}</span>
                            <span class="cmp-th-sub">{{ fmtNum(res.pesoA) }} g</span>
                          </th>
                          <th scope="col" class="cmp-col-b">
                            <span class="cmp-th-name">{{ res.nombreB }}</span>
                            <span class="cmp-th-sub">{{ fmtNum(res.pesoB) }} g</span>
                          </th>
                          <th scope="col" class="cmp-col-diff">
                            <span class="cmp-th-name">Dif.</span>
                            <span class="cmp-th-sub">A − B</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (grupo of gruposFiltrados(); track grupo.titulo) {
                          <tr class="cmp-group-row">
                            <th colspan="4" scope="colgroup">{{ grupo.titulo }}</th>
                          </tr>
                          @for (sub of grupo.subgrupos; track sub.titulo) {
                            @if (sub.titulo) {
                              <tr class="cmp-subgroup-row">
                                <th colspan="4" scope="colgroup">{{ sub.titulo }}</th>
                              </tr>
                            }
                            @for (fila of sub.filas; track fila.id) {
                              <tr class="cmp-data-row" [attr.data-nutrient-id]="fila.id">
                                <th scope="row" class="cmp-cell-name">
                                  <span class="cmp-nutrient-label">{{ fila.nombre }}</span>
                                  @if (fila.estado === 'solo_a') {
                                    <span class="cmp-only-badge cmp-only-a">Solo A</span>
                                  } @else if (fila.estado === 'solo_b') {
                                    <span class="cmp-only-badge cmp-only-b">Solo B</span>
                                  }
                                </th>
                                <td
                                  class="cmp-cell-val cmp-cell-a"
                                  [class.is-missing]="fila.sinDatoA"
                                  [class.is-win-a]="
                                    !fila.esLimite &&
                                    !fila.esSodio &&
                                    (fila.estado === 'mayor_a' || fila.estado === 'solo_a')
                                  "
                                >
                                  <span class="cmp-val-main">{{ fmtVal(fila.valorA, fila.unidad) }}</span>
                                  @if (fila.pctVdrA !== null) {
                                    <span class="cmp-val-sub">{{ fmtNum(fila.pctVdrA) }}% VDR</span>
                                  }
                                </td>
                                <td
                                  class="cmp-cell-val cmp-cell-b"
                                  [class.is-missing]="fila.sinDatoB"
                                  [class.is-win-b]="
                                    !fila.esLimite &&
                                    !fila.esSodio &&
                                    (fila.estado === 'mayor_b' || fila.estado === 'solo_b')
                                  "
                                >
                                  <span class="cmp-val-main">{{ fmtVal(fila.valorB, fila.unidad) }}</span>
                                  @if (fila.pctVdrB !== null) {
                                    <span class="cmp-val-sub">{{ fmtNum(fila.pctVdrB) }}% VDR</span>
                                  }
                                </td>
                                <td
                                  class="cmp-cell-diff"
                                  [class.is-diff-a]="
                                    fila.diferencia !== null && fila.diferencia > 0 && !fila.esLimite
                                  "
                                  [class.is-diff-b]="
                                    fila.diferencia !== null && fila.diferencia < 0 && !fila.esLimite
                                  "
                                >
                                  {{ fmtDiff(fila.diferencia, fila.unidad) }}
                                </td>
                              </tr>
                            }
                          }
                        }
                      </tbody>
                    </table>
                  </div>
                </div>
              } @else {
                <div class="cmp-empty-filter">
                  No hay nutrientes que coincidan con el filtro seleccionado.
                </div>
              }
            </section>
          } @else {
            <section class="seccion-card cmp-empty-state">
              <span class="material-symbols-outlined cmp-empty-icon" aria-hidden="true">
                compare_arrows
              </span>
              <h3>Elegí dos alimentos para comparar</h3>
              <p>
                Buscá un alimento en <strong>Alimento A</strong> y otro en
                <strong>Alimento B</strong>, ajustá los gramos exactos y revisá qué aporta cada
                uno, qué le falta al otro y cuánto representa de tu VDR diario.
              </p>
              @if (presetsDisponibles().length > 0) {
                <div class="cmp-empty-presets">
                  @for (preset of presetsDisponibles(); track preset.id) {
                    <button
                      type="button"
                      class="cmp-preset-chip cmp-preset-chip-lg"
                      [attr.data-preset-id]="preset.id"
                      (click)="aplicarPreset(preset)"
                    >
                      {{ preset.label }}
                    </button>
                  }
                </div>
              }
            </section>
          }
        </div>
      </div>
    }
  `,
})
export class FoodCompareModal {
  private readonly platformId = inject(PLATFORM_ID);
  readonly ui = inject(UiOverlay);
  readonly foodsCatalog = inject(FoodsCatalog);
  private readonly store = inject(NutritionStore);

  private readonly wrapA = viewChild<ElementRef<HTMLElement>>('wrapA');
  private readonly wrapB = viewChild<ElementRef<HTMLElement>>('wrapB');

  readonly totalEditableKeys = TOTAL_EDITABLE_KEYS;

  readonly alimentoA = signal<Alimento | null>(null);
  readonly alimentoB = signal<Alimento | null>(null);
  readonly busquedaA = signal<string>('');
  readonly busquedaB = signal<string>('');
  readonly pesoATexto = signal<string>('100');
  readonly pesoBTexto = signal<string>('100');
  readonly dropdownAbiertoA = signal<boolean>(false);
  readonly dropdownAbiertoB = signal<boolean>(false);

  readonly filtro = signal<FiltroComparacion>('todos');
  readonly busquedaNutriente = signal<string>('');

  readonly pesoA = computed<number>(() => normalizarPesoComparacion(this.pesoATexto(), 100));
  readonly pesoB = computed<number>(() => normalizarPesoComparacion(this.pesoBTexto(), 100));

  readonly sugerenciasA = computed<Alimento[]>(() => this.filtrarSugerencias(this.busquedaA()));
  readonly sugerenciasB = computed<Alimento[]>(() => this.filtrarSugerencias(this.busquedaB()));

  readonly alimentosCompatibles = computed<Alimento[]>(() =>
    filtrarAlimentosPorDieta(
      this.foodsCatalog.alimentos(),
      this.store.preferenciaDieteticaActiva(),
    ),
  );

  readonly presetsDisponibles = computed<PresetComparacion[]>(() => {
    const lista = this.alimentosCompatibles();
    if (lista.length === 0) return [];
    const ids = new Set(lista.map((a) => a.id).filter((id): id is string => Boolean(id)));
    return PRESETS_COMPARACION.filter((p) => ids.has(p.idA) && ids.has(p.idB));
  });

  readonly resumenA = computed<ResumenLado | null>(() => {
    const item = this.alimentoA();
    return item ? resumirAlimentoEscalado(item, this.pesoA()) : null;
  });

  readonly resumenB = computed<ResumenLado | null>(() => {
    const item = this.alimentoB();
    return item ? resumirAlimentoEscalado(item, this.pesoB()) : null;
  });

  readonly comparacion = computed<ResultadoComparacion | null>(() => {
    const a = this.alimentoA();
    const b = this.alimentoB();
    if (!a || !b) return null;
    const vdr = this.store.vdr() || VDR_BASE;
    return calcularComparacionAlimentos(
      { alimento: a, peso: this.pesoA() },
      { alimento: b, peso: this.pesoB() },
      vdr,
    );
  });

  readonly gruposFiltrados = computed<GrupoTablaComparacion[]>(() => {
    const res = this.comparacion();
    if (!res) return [];
    const filas = filtrarFilasComparacion(res.filas, this.filtro(), this.busquedaNutriente());
    return agruparFilas(filas);
  });

  constructor() {
    effect(() => {
      if (this.ui.activePanel() === 'compare-foods') {
        untracked(() => {
          void this.foodsCatalog.cargarAlimentos();
        });
      } else {
        untracked(() => {
          this.dropdownAbiertoA.set(false);
          this.dropdownAbiertoB.set(false);
        });
      }
    });

    effect(() => {
      const pref = this.store.preferenciaDieteticaActiva();
      untracked(() => {
        const a = this.alimentoA();
        if (a && !esAlimentoCompatibleConDieta(a, pref)) {
          this.alimentoA.set(null);
          this.busquedaA.set('');
        }
        const b = this.alimentoB();
        if (b && !esAlimentoCompatibleConDieta(b, pref)) {
          this.alimentoB.set(null);
          this.busquedaB.set('');
        }
      });
    });
  }

  fmtNum(valor: number | null): string {
    return formatearNumeroComparacion(valor);
  }

  fmtVal(valor: number | null, unidad: string): string {
    return formatearValorConUnidad(valor, unidad);
  }

  fmtDiff(diff: number | null, unidad: string): string {
    return formatearDiferencia(diff, unidad);
  }

  cerrar(): void {
    this.dropdownAbiertoA.set(false);
    this.dropdownAbiertoB.set(false);
    this.ui.closePanel('compare-foods');
  }

  abrirDropdown(lado: 'a' | 'b'): void {
    if (lado === 'a') {
      this.dropdownAbiertoA.set(true);
      this.dropdownAbiertoB.set(false);
    } else {
      this.dropdownAbiertoB.set(true);
      this.dropdownAbiertoA.set(false);
    }
  }

  onEscapeDropdown(event: Event, lado: 'a' | 'b'): void {
    const abierto = lado === 'a' ? this.dropdownAbiertoA() : this.dropdownAbiertoB();
    if (!abierto) return;
    event.stopPropagation();
    event.preventDefault();
    if (lado === 'a') {
      this.dropdownAbiertoA.set(false);
    } else {
      this.dropdownAbiertoB.set(false);
    }
  }

  onDocumentClick(event: Event): void {
    if (this.ui.activePanel() !== 'compare-foods') return;
    const target = event.target as Node | null;
    if (!target) return;
    const elA = this.wrapA()?.nativeElement;
    const elB = this.wrapB()?.nativeElement;
    if (this.dropdownAbiertoA() && elA && !elA.contains(target)) {
      this.dropdownAbiertoA.set(false);
    }
    if (this.dropdownAbiertoB() && elB && !elB.contains(target)) {
      this.dropdownAbiertoB.set(false);
    }
  }

  onBusquedaInput(lado: 'a' | 'b', event: Event): void {
    const input = event.target as HTMLInputElement;
    if (lado === 'a') {
      this.busquedaA.set(input.value);
      this.dropdownAbiertoA.set(true);
      if (!input.value.trim()) {
        this.alimentoA.set(null);
      }
    } else {
      this.busquedaB.set(input.value);
      this.dropdownAbiertoB.set(true);
      if (!input.value.trim()) {
        this.alimentoB.set(null);
      }
    }
  }

  seleccionarAlimento(lado: 'a' | 'b', item: Alimento): void {
    if (lado === 'a') {
      this.alimentoA.set(item);
      this.busquedaA.set(item.nombre);
      this.dropdownAbiertoA.set(false);
    } else {
      this.alimentoB.set(item);
      this.busquedaB.set(item.nombre);
      this.dropdownAbiertoB.set(false);
    }
  }

  limpiarLado(lado: 'a' | 'b'): void {
    if (lado === 'a') {
      this.alimentoA.set(null);
      this.busquedaA.set('');
      this.dropdownAbiertoA.set(false);
    } else {
      this.alimentoB.set(null);
      this.busquedaB.set('');
      this.dropdownAbiertoB.set(false);
    }
  }

  onPesoInput(lado: 'a' | 'b', event: Event): void {
    const input = event.target as HTMLInputElement;
    const limpio = sanitizarDecimalTexto(input.value);
    if (input.value !== limpio) {
      input.value = limpio;
    }
    if (lado === 'a') {
      this.pesoATexto.set(limpio);
    } else {
      this.pesoBTexto.set(limpio);
    }
  }

  onPesoBlur(lado: 'a' | 'b'): void {
    if (lado === 'a') {
      const val = normalizarPesoComparacion(this.pesoATexto(), 100);
      this.pesoATexto.set(String(val));
    } else {
      const val = normalizarPesoComparacion(this.pesoBTexto(), 100);
      this.pesoBTexto.set(String(val));
    }
  }

  intercambiar(): void {
    const prevA = this.alimentoA();
    const prevB = this.alimentoB();
    const prevBusqA = this.busquedaA();
    const prevBusqB = this.busquedaB();
    const prevPesoA = this.pesoATexto();
    const prevPesoB = this.pesoBTexto();

    this.alimentoA.set(prevB);
    this.alimentoB.set(prevA);
    this.busquedaA.set(prevBusqB);
    this.busquedaB.set(prevBusqA);
    this.pesoATexto.set(prevPesoB);
    this.pesoBTexto.set(prevPesoA);
    this.dropdownAbiertoA.set(false);
    this.dropdownAbiertoB.set(false);
  }

  igualarPeso(): void {
    const peso = normalizarPesoComparacion(this.pesoATexto(), 100);
    this.pesoATexto.set(String(peso));
    this.pesoBTexto.set(String(peso));
  }

  aplicarPreset(preset: PresetComparacion): void {
    const lista = this.alimentosCompatibles();
    const a = lista.find((item) => item.id === preset.idA);
    const b = lista.find((item) => item.id === preset.idB);
    if (!a || !b) return;
    this.alimentoA.set(a);
    this.alimentoB.set(b);
    this.busquedaA.set(a.nombre);
    this.busquedaB.set(b.nombre);
    this.pesoATexto.set(String(preset.pesoA));
    this.pesoBTexto.set(String(preset.pesoB));
    this.dropdownAbiertoA.set(false);
    this.dropdownAbiertoB.set(false);
    this.filtro.set('todos');
    this.busquedaNutriente.set('');
  }

  setFiltro(filtro: FiltroComparacion): void {
    this.filtro.set(filtro);
  }

  onBusquedaNutrienteInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.busquedaNutriente.set(input.value);
  }

  async copiarComparacion(): Promise<void> {
    const res = this.comparacion();
    if (!res) return;
    const texto = formatearTextoComparacion(res);
    if (!isPlatformBrowser(this.platformId)) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(texto);
        this.ui.mostrarToast('Comparativa copiada al portapapeles.', 2600, 'copiado');
        return;
      }
      const textarea = document.createElement('textarea');
      textarea.value = texto;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (ok) {
        this.ui.mostrarToast('Comparativa copiada al portapapeles.', 2600, 'copiado');
      } else {
        this.ui.mostrarToast('No se pudo copiar la comparativa.', 2800, 'error');
      }
    } catch {
      this.ui.mostrarToast('No se pudo copiar la comparativa.', 2800, 'error');
    }
  }

  private filtrarSugerencias(query: string): Alimento[] {
    const lista = this.alimentosCompatibles();
    const idx = this.foodsCatalog.searchIndex();
    const norm = normalizarTextoBusqueda(query);

    if (!norm) {
      return [...lista]
        .sort((a, b) => ES_COLLATOR.compare(a.nombre, b.nombre))
        .slice(0, MAX_SUGERENCIAS);
    }

    const qWords = norm.split(/\s+/);
    const ranked: { item: Alimento; rank: number }[] = [];

    for (const item of lista) {
      const meta = idx.get(item);
      const nameNorm = meta?.norm ?? normalizarTextoBusqueda(item.nombre);
      if (!qWords.every((w) => nameNorm.includes(w))) continue;
      let rank = 2;
      if (nameNorm === norm) {
        rank = 0;
      } else if (nameNorm.startsWith(norm)) {
        rank = 1;
      } else if (meta?.words.some((w) => w.startsWith(norm))) {
        rank = 1.5;
      }
      ranked.push({ item, rank });
    }

    ranked.sort(
      (a, b) => a.rank - b.rank || ES_COLLATOR.compare(a.item.nombre, b.item.nombre),
    );
    return ranked.slice(0, MAX_SUGERENCIAS).map((r) => r.item);
  }
}
