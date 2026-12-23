// --- Reporte Balanza de Comprobación ---

/** Fila del reporte de Balanza de Comprobación. */
export interface BalanzaComprobacionItem {
  numeroCta: string;
  descripcion: string;
  balAnterior: number;
  debAcum: number;
  credAcum: number;
  balance: number;
  origen: string;
  balanceOrigen: number;
  balanceMes: number;
}

/** Filtros del reporte. Las fechas viajan serializadas como `yyyyMMddHHmmss`. */
export interface BalanzaComprobacionFiltros {
  desde: string;
  hasta: string;
}

export interface BalanzaComprobacionDatosResponse {
  items: BalanzaComprobacionItem[];
}
