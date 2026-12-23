export interface MovimientoDTO {
  id?: number;
  fecha: string;
  documento: string;
  codigo: string;
  articulo: string;
  familia?: string;
  noCuenta?: string;
  cantidad: number;
  costo: number;
  almacen: string;
  tipoDocumento: string;
  concepto?: string;
  entidad?: string;
  usuario?: string;
}
