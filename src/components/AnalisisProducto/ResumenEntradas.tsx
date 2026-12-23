import React from 'react';
import { Typography } from 'antd';
import { formatDate, formatNumber } from '../../utils/formats';
import type { AnalisisProductoItem, UltimaEntradaSucursal } from '../../types/analisisProducto';

interface ResumenEntradasProps {
  item: AnalisisProductoItem;
  color?: string;
}

export const TituloSeccion: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ fontSize: 12, fontWeight: 600, color: '#595959', marginBottom: 8 }}>
    {children}
  </div>
);

const EntradaFila: React.FC<{
  etiqueta: string;
  entrada?: UltimaEntradaSucursal | null;
  color: string;
}> = ({ etiqueta, entrada, color }) => {
  const tieneDatos = !!entrada?.fecha;
  return (
    <div style={{ padding: '5px 0', borderBottom: '1px solid #f5f5f5' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <Typography.Text style={{ fontSize: 11, color: '#8c8c8c' }}>{etiqueta}</Typography.Text>
        <Typography.Text
          style={{ fontSize: 13, fontWeight: 600, color: '#262626', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}
        >
          {tieneDatos ? formatDate(entrada!.fecha!) : 'Sin registro'}
        </Typography.Text>
      </div>
      {tieneDatos && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <Typography.Text ellipsis style={{ fontSize: 11, color: '#8c8c8c', minWidth: 0 }}>
            {entrada?.documento}
          </Typography.Text>
          <Typography.Text
            style={{ fontSize: 13, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
          >
            {formatNumber(entrada?.cantidad || 0)}
          </Typography.Text>
        </div>
      )}
    </div>
  );
};

/**
 * Bloque de entradas: penultima, ultima y el total de las dos.
 * Los movimientos por periodo se muestran aparte en MovimientosPeriodos.
 */
const ResumenEntradas: React.FC<ResumenEntradasProps> = ({ item, color = '#556ee6' }) => {
  if (item.cargando || !item.disponible) return null;
  if (!item.fecha && !item.penultimaEntrada?.fecha) return null;

  return (
    <div style={{ marginBottom: 14 }}>
      <TituloSeccion>Entradas recientes</TituloSeccion>

      <EntradaFila etiqueta="Penúltima" entrada={item.penultimaEntrada} color={color} />
      <EntradaFila etiqueta="Última" entrada={item} color={color} />

      <div
        style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
          marginTop: 8, padding: '6px 10px', borderRadius: 8, background: `${color}14`,
        }}
      >
        <Typography.Text style={{ fontSize: 12, fontWeight: 600, color: '#595959' }}>
          Total 2 entradas
        </Typography.Text>
        <Typography.Text
          style={{ fontSize: 16, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums' }}
        >
          {formatNumber(item.totalEntradas ?? item.cantidad ?? 0)}
        </Typography.Text>
      </div>
    </div>
  );
};

export default ResumenEntradas;
