/** Dimensiones de agrupacion del reporte de ventas. Deben coincidir con el backend. */
export type AgrupacionVentas = 'DIA' | 'PRODUCTO' | 'PRODUCTOCONTROL' | 'CATEGORIA' | 'FAMILIA' | 'CLIENTE' | 'ALMACEN';

/**
 * Fila agrupada del reporte de ventas.
 * margen = ventaNeta - costo; margenPorcentaje = margen / ventaNeta * 100.
 * ventaSinCosto: venta de lineas de producto sin costo registrado (margen subestimado).
 */
export interface ReporteVentasItem {
  clave: string;
  descripcion: string;
  productoControl: string;
  productoControlNombre: string;
  cantidad: number;
  documentos: number;
  ventas: number;
  devoluciones: number;
  ventaNeta: number;
  costoVentas: number;
  costoDevoluciones: number;
  costo: number;
  costoEstimado: number;
  margen: number;
  margenPorcentaje: number;
  ventaSinCosto: number;
}

export interface ReporteVentasDatosResponse {
  items: ReporteVentasItem[];
}
