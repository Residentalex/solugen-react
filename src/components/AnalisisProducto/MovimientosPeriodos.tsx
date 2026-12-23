import React from 'react';
import { Tag, Typography } from 'antd';
import { formatNumber } from '../../utils/formats';
import type { ResumenMovimientosPosteriores } from '../../types/analisisProducto';

interface MovimientosPeriodosProps {
  entre?: ResumenMovimientosPosteriores | null;
  posteriores?: ResumenMovimientosPosteriores | null;
  total?: ResumenMovimientosPosteriores | null;
  color: string;
}

const FILAS: Array<{
  etiqueta: string;
  clave: 'ventasSinComponentes' | 'ventasConComponentes' | 'salidas' | 'devolucionesCompra' | 'devolucionesVenta';
}> = [
  { etiqueta: 'Ventas (sin comp.)', clave: 'ventasSinComponentes' },
  { etiqueta: 'Ventas (con comp.)', clave: 'ventasConComponentes' },
  { etiqueta: 'Salidas', clave: 'salidas' },
  { etiqueta: 'Dev. compra', clave: 'devolucionesCompra' },
  { etiqueta: 'Dev. venta', clave: 'devolucionesVenta' },
];

const valor = (r: ResumenMovimientosPosteriores | null | undefined, clave: typeof FILAS[number]['clave']) =>
  r ? (r[clave] || 0) : 0;

const suma = (r: ResumenMovimientosPosteriores | null | undefined) =>
  r
    ? (r.ventasSinComponentes || 0) + (r.ventasConComponentes || 0) + (r.salidas || 0)
      + (r.devolucionesCompra || 0) + (r.devolucionesVenta || 0)
    : 0;

/**
 * Tabla de movimientos del producto por periodo:
 *   Penultima -> Ultima | Ultima -> Ayer | Total (suma de ambos).
 */
const MovimientosPeriodos: React.FC<MovimientosPeriodosProps> = ({ entre, posteriores, total, color }) => {
  const borradores = (total?.documentosBorrador || 0)
    || (entre?.documentosBorrador || 0) + (posteriores?.documentosBorrador || 0);

  const celda = (v: number, esTotal: boolean) => (
    <td
      style={{
        padding: '4px 6px',
        textAlign: 'right',
        fontSize: esTotal ? 13 : 12,
        fontWeight: v ? 700 : 400,
        color: v ? (esTotal ? color : '#262626') : '#bfbfbf',
        fontVariantNumeric: 'tabular-nums',
        borderBottom: '1px solid #f5f5f5',
        whiteSpace: 'nowrap',
      }}
    >
      {formatNumber(v)}
    </td>
  );

  const hayDatos = suma(entre) > 0 || suma(posteriores) > 0;

  return (
    <div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ color: '#8c8c8c', fontSize: 10 }}>
              <th style={{ padding: '4px 6px', textAlign: 'left', fontWeight: 500 }}>Movimientos</th>
              <th style={{ padding: '4px 6px', textAlign: 'right', fontWeight: 500, whiteSpace: 'nowrap' }}>
                Penúlt. → Últ.
              </th>
              <th style={{ padding: '4px 6px', textAlign: 'right', fontWeight: 500, whiteSpace: 'nowrap' }}>
                Últ. → Ayer
              </th>
              <th style={{ padding: '4px 6px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {FILAS.map((fila) => {
              const a = valor(entre, fila.clave);
              const b = valor(posteriores, fila.clave);
              const t = total ? valor(total, fila.clave) : a + b;
              return (
                <tr key={fila.clave}>
                  <td style={{ padding: '4px 6px', color: '#595959', borderBottom: '1px solid #f5f5f5', whiteSpace: 'nowrap' }}>
                    {fila.etiqueta}
                  </td>
                  {celda(a, false)}
                  {celda(b, false)}
                  {celda(t, true)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
        <Typography.Text style={{ fontSize: 10, color: hayDatos ? '#8c8c8c' : '#bfbfbf' }}>
          {hayDatos ? 'Movimientos del producto por periodo' : 'Sin movimientos en los periodos'}
        </Typography.Text>
        {borradores > 0 && (
          <Tag
            color="orange"
            style={{ margin: 0, fontSize: 10, lineHeight: '16px', borderRadius: 8 }}
            title="La consulta incluye documentos en borrador (registrado = F)"
          >
            Incluye {borradores} en borrador
          </Tag>
        )}
      </div>
    </div>
  );
};

export default MovimientosPeriodos;
