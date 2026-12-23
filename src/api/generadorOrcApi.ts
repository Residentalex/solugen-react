import { apiClient } from './client';
import type { GeneradorOrdenCompraDTO, DatosAnterioresORCDTO } from '../types/generadorOrc';
import type { OrdenCompraDTO, OrdenCompraVistaDTO } from '../types/entradaAlmacen';
import type { ApiResponse } from '../types/auth';

const BASE = '/GORC';

export const generadorOrcApi = {
  obtenerVista: async (
    sucursal: number,
    desde?: string,
    hasta?: string,
    cantidad?: number,
    salto?: number,
    search?: string,
    estado?: number
  ): Promise<GeneradorOrdenCompraDTO[]> => {
    const params: Record<string, string | number> = {};
    if (desde) params.desde = desde;
    if (hasta) params.hasta = hasta;
    if (cantidad) params.cantidad = cantidad;
    if (salto) params.salto = salto;
    if (search) params.search = search;
    if (estado !== undefined) params.estado = estado;

    const { data } = await apiClient.get<ApiResponse<GeneradorOrdenCompraDTO[]>>(`${BASE}/${sucursal}`, { params });
    return data.data;
  },

  obtenerPorId: async (sucursal: number, id: string): Promise<GeneradorOrdenCompraDTO> => {
    const { data } = await apiClient.get<ApiResponse<GeneradorOrdenCompraDTO>>(`${BASE}/${sucursal}/${id}`);
    return data.data;
  },

  crear: async (sucursal: number, generador: GeneradorOrdenCompraDTO): Promise<GeneradorOrdenCompraDTO> => {
    const { data } = await apiClient.post<ApiResponse<GeneradorOrdenCompraDTO>>(`${BASE}/${sucursal}`, generador);
    return data.data;
  },

  actualizar: async (sucursal: number, generador: GeneradorOrdenCompraDTO): Promise<GeneradorOrdenCompraDTO> => {
    const { data } = await apiClient.put<ApiResponse<GeneradorOrdenCompraDTO>>(`${BASE}/${sucursal}`, generador);
    return data.data;
  },

  filtrar: async (sucursal: number, params: Record<string, string | number>): Promise<GeneradorOrdenCompraDTO[]> => {
    const { data } = await apiClient.get<ApiResponse<GeneradorOrdenCompraDTO[]>>(`${BASE}/${sucursal}/filtrar`, { params });
    return data.data;
  },

  obtenerDatosAnteriores: async (sucursal: number, codigos: string[]): Promise<DatosAnterioresORCDTO[]> => {
    const { data } = await apiClient.post<ApiResponse<DatosAnterioresORCDTO[]>>(
      `${BASE}/${sucursal}/datosAnterioresORC`,
      codigos,
      { timeout: 60000 }
    );
    return data.data;
  },

  generarOC: async (sucursal: number, id: string): Promise<OrdenCompraDTO[]> => {
    const { data } = await apiClient.post<ApiResponse<OrdenCompraDTO[]>>(
      `${BASE}/${sucursal}/generar/${id}`
    );
    return data.data;
  },

  obtenerOrdenes: async (sucursal: number, id: string): Promise<OrdenCompraVistaDTO[]> => {
    const { data } = await apiClient.get<ApiResponse<OrdenCompraVistaDTO[]>>(`${BASE}/${sucursal}/${id}/ordenes`);
    return data.data;
  },

  obtenerExistencias: async (sucursal: number, codigos: string[], fecha: string): Promise<{ codigo: string; cantidad: number; almacen: string }[]> => {
    const { data } = await apiClient.post<ApiResponse<{ codigo: string; cantidad: number; almacen: string }[]>>(`/Existencia/${sucursal}/obtenerDatos`, codigos, { params: { fecha } });
    return data.data ?? [];
  },
};
