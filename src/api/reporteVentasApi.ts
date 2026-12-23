import { apiClient } from './client';
import type { ApiResponse } from '../types/auth';
import type {
  AgrupacionVentas,
  ReporteVentasDatosResponse,
  ReporteVentasItem,
} from '../types/reporteVentas';

/**
 * Filtros del reporte de ventas.
 * Mapeo de `ReporteVentasDTO` (backend) hacia query params/body.
 */
export interface ReporteVentasFiltros {
  /** Fecha inicial en formato yyyyMMddHHmmss (query `desde`). */
  fechaInicial: string;
  /** Fecha final en formato yyyyMMddHHmmss (query `hasta`). */
  fechaFinal: string;
  /** Dimension de agrupacion (query `agrupacion`). */
  agrupacion: AgrupacionVentas;
  /** Texto libre para filtrar por producto: código, nombre o descripción (query `producto`). */
  producto?: string;
}

const buildParams = (filtros: ReporteVentasFiltros): URLSearchParams => {
  const params = new URLSearchParams();
  params.set('desde', filtros.fechaInicial);
  params.set('hasta', filtros.fechaFinal);
  params.set('agrupacion', filtros.agrupacion);
  if (filtros.producto) params.set('producto', filtros.producto);
  return params;
};

export const reporteVentasApi = {
  /**
   * Resumen de ventas (PV + FAC - DEV, solo aplicadas) en el rango, agrupado
   * por la dimension indicada y con margen calculado en el backend.
   */
  obtenerDatos: async (
    sucursal: number,
    filtros: ReporteVentasFiltros,
  ): Promise<ReporteVentasDatosResponse> => {
    const params = buildParams(filtros);
    const { data } = await apiClient.get<ApiResponse<ReporteVentasDatosResponse>>(
      `/ReporteVentas/${sucursal}/datos?${params.toString()}`,
    );
    return data.data ?? { items: [] };
  },

  /**
   * Genera el PDF del reporte a partir de los items ya cargados en pantalla.
   * Devuelve un Blob `application/pdf` para abrir en pestaña nueva.
   */
  imprimir: async (
    sucursal: number,
    filtros: ReporteVentasFiltros,
    items: ReporteVentasItem[],
  ): Promise<Blob> => {
    const { data } = await apiClient.post<Blob>(
      `/ReporteVentas/${sucursal}/imprimir`,
      {
        items,
        fechaInicial: filtros.fechaInicial,
        fechaFinal: filtros.fechaFinal,
        agrupacion: filtros.agrupacion,
        producto: filtros.producto ?? '',
      },
      { responseType: 'blob' },
    );
    return data;
  },
};
