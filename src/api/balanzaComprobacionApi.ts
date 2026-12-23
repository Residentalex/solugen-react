import { apiClient } from './client';
import type { ApiResponse } from '../types/auth';
import type {
  BalanzaComprobacionFiltros,
  BalanzaComprobacionDatosResponse,
} from '../types/balanzaComprobacion';

const buildParams = (filtros: BalanzaComprobacionFiltros): URLSearchParams => {
  const params = new URLSearchParams();
  params.set('desde', filtros.desde);
  params.set('hasta', filtros.hasta);
  return params;
};

export const balanzaComprobacionApi = {
  obtenerDatos: async (
    sucursal: number,
    filtros: BalanzaComprobacionFiltros
  ): Promise<BalanzaComprobacionDatosResponse> => {
    const params = buildParams(filtros);
    const { data } = await apiClient.get<ApiResponse<BalanzaComprobacionDatosResponse>>(
      `/reportes/balanza-comprobacion/${sucursal}/datos?${params.toString()}`
    );
    return data.data ?? { items: [] };
  },
};
