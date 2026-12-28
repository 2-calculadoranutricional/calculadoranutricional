import { isPlatformBrowser } from '@angular/common';
import { inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import {
  FoodWikiSummary,
  resolverResumenAlimento,
  sanitizarMapaResumenesFoodWiki,
} from '../utils/foodwiki.utils';

@Injectable({
  providedIn: 'root',
})
export class FoodWikiCatalog {
  private readonly platformId = inject(PLATFORM_ID);

  readonly resumenes = signal<Record<string, FoodWikiSummary>>({});
  readonly cargando = signal(false);
  readonly cargado = signal(false);
  readonly error = signal<string | null>(null);

  private cargaPromesa: Promise<void> | null = null;

  async cargarResumenes(): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) return;
    if (this.cargado()) return;
    if (this.cargaPromesa) return this.cargaPromesa;

    this.cargando.set(true);
    this.error.set(null);

    this.cargaPromesa = (async () => {
      try {
        const resp = await fetch('/assets/data/foodwiki-summaries.json');
        if (!resp.ok) {
          throw new Error(`No se pudo cargar el índice de Wiki de Alimentos (HTTP ${resp.status}).`);
        }
        const raw: unknown = await resp.json();
        this.resumenes.set(sanitizarMapaResumenesFoodWiki(raw));
        this.cargado.set(true);
      } catch (err) {
        this.error.set(
          err instanceof Error ? err.message : 'Error al cargar resúmenes de alimentos.',
        );
      } finally {
        this.cargando.set(false);
        this.cargaPromesa = null;
      }
    })();

    return this.cargaPromesa;
  }

  obtenerResumen(foodId: string | undefined | null): FoodWikiSummary | null {
    return resolverResumenAlimento(this.resumenes(), foodId);
  }
}
