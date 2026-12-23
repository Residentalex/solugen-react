// Tipos del drawer "Análisis de Producto" (compartido por FGORC, RMOVDOC, etc.)

export interface UltimaEntradaSucursal {
  sucursal: number;
  sucursalNombre: string;
  codigo: string;
  nombre: string;
  fecha: string | null;
  documento: string;
  cantidad: number;
  transacid?: number;
}

export interface ResumenMovimientosPosteriores {
  ventasSinComponentes: number;
  ventasConComponentes: number;
  salidas: number;
  devolucionesCompra: number;
  devolucionesVenta: number;
  ultimaVentaFecha?: string | null;
  /** Documentos en borrador (registrado = 'F') incluidos en el resumen. */
  documentosBorrador?: number;
}

export interface AnalisisProductoResponse {
  ultimaEntrada: UltimaEntradaSucursal | null;
  penultimaEntrada: UltimaEntradaSucursal | null;
  totalEntradas: number;
  resumen: ResumenMovimientosPosteriores | null;
  tieneResumen: boolean;
  resumenEntreEntradas: ResumenMovimientosPosteriores | null;
  tieneResumenEntre: boolean;
  /** Suma de resumenEntreEntradas (penultima -> ultima) y resumen (ultima -> ayer). */
  totalResumen: ResumenMovimientosPosteriores | null;
  /** La consulta incluye documentos en borrador. */
  incluyeBorradores?: boolean;
}

export interface DetalleMovimientoPosterior {
  transacid: number;
  tipoDocumento: string;
  fecha: string;
  documento: string;
  cantidad: number;
  descripcion: string;
}

/**
 * Fila unica del drawer: datos planos de la ultima entrada + resumen.
 * `disponible === false` indica que esa sucursal no respondio (timeout o error)
 * y el resto de sucursales debe seguir mostrandose.
 */
export interface AnalisisProductoItem extends UltimaEntradaSucursal {
  penultimaEntrada?: UltimaEntradaSucursal | null;
  totalEntradas?: number;
  resumen?: ResumenMovimientosPosteriores | null;
  resumenEntreEntradas?: ResumenMovimientosPosteriores | null;
  totalResumen?: ResumenMovimientosPosteriores | null;
  incluyeBorradores?: boolean;
  disponible: boolean;
  cargando?: boolean;
  error?: string;
}

// ===== Precios de la competencia (PreciosRD, proxied por el backend) =====

export interface PrecioCadena {
  cadena: string;
  cadenaNombre: string;
  precio: number;
  precioRegular?: number | null;
  enOferta: boolean;
  enStock: boolean;
  visto?: string | null;
  url?: string;
}

export interface ProductoCompetencia {
  nombre: string;
  marca?: string;
  tamano?: string;
  imagenUrl?: string;
  minimo: number;
  maximo: number;
  tipico: number;
  cantidadPrecios: number;
  cantidadOfertas: number;
  visto?: string | null;
  precios: PrecioCadena[];
}

export interface PreciosCompetencia {
  disponible: boolean;
  consultadoPor: string;
  valorConsultado: string;
  mensaje: string;
  resultados: ProductoCompetencia[];
}

/** Resultado del envio del catalogo de productos a PreciosRD. */
export interface CatalogoPreciosRDResultado {
  enviado: boolean;
  status: number;
  id?: string | null;
  filas: number;
  mensaje: string;
}
