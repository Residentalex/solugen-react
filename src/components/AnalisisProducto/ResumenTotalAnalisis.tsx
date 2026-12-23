import React from 'react';
import { Card, Typography } from 'antd';
import { BarChartOutlined } from '@ant-design/icons';
import { formatNumber } from '../../utils/formats';
import type { AnalisisProductoItem } from '../../types/analisisProducto';

interface ResumenTotalAnalisisProps {
  items: AnalisisProductoItem[];
}

/**
 * Tira de KPIs con los totales de movimientos posteriores sumados
 * de todas las sucursales consultadas.
 */
const ResumenTotalAnalisis: React.FC<ResumenTotalAnalisisProps> = ({ items }) => {
  if (!items.some((d) => d.resumen || d.resumenEntreEntradas)) return null;

  const totales = items.reduce(
    (acc, item) => {
      const r = item.totalResumen || item.resumen;
      const entre = item.resumenEntreEntradas;
      const ventasSin = (r?.ventasSinComponentes || 0) + (item.totalResumen ? 0 : (entre?.ventasSinComponentes || 0));
      const ventasCon = (r?.ventasConComponentes || 0) + (item.totalResumen ? 0 : (entre?.ventasConComponentes || 0));
      const salidas = (r?.salidas || 0) + (item.totalResumen ? 0 : (entre?.salidas || 0));
      const devCompra = (r?.devolucionesCompra || 0) + (item.totalResumen ? 0 : (entre?.devolucionesCompra || 0));
      const devVenta = (r?.devolucionesVenta || 0) + (item.totalResumen ? 0 : (entre?.devolucionesVenta || 0));
      return {
        ventasSinComponentes: acc.ventasSinComponentes + ventasSin,
        ventasConComponentes: acc.ventasConComponentes + ventasCon,
        salidas: acc.salidas + salidas,
        devCompra: acc.devCompra + devCompra,
        devVenta: acc.devVenta + devVenta,
      };
    },
    { ventasSinComponentes: 0, ventasConComponentes: 0, salidas: 0, devCompra: 0, devVenta: 0 }
  );

  const borradores = items.reduce(
    (acc, item) => acc + (item.totalResumen?.documentosBorrador
      || (item.resumen?.documentosBorrador || 0) + (item.resumenEntreEntradas?.documentosBorrador || 0)),
    0
  );

  const stats = [
    { label: 'Ventas (sin comp.)', value: totales.ventasSinComponentes },
    { label: 'Ventas (con comp.)', value: totales.ventasConComponentes },
    { label: 'Salidas', value: totales.salidas },
    { label: 'Dev. Compra', value: totales.devCompra },
    { label: 'Dev. Venta', value: totales.devVenta },
  ];

  return (
    <Card
      style={{
        borderRadius: 12,
        border: '1px solid rgba(85,110,230,0.20)',
        background: 'linear-gradient(135deg, rgba(85,110,230,0.08), rgba(85,110,230,0.02))',
        marginBottom: 14,
        boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
      }}
      styles={{ body: { padding: 14 } }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <BarChartOutlined style={{ color: '#556ee6', fontSize: 16 }} />
        <span style={{ fontSize: 15, fontWeight: 700, color: '#1f1f1f' }}>Resumen total</span>
        <Typography.Text style={{ fontSize: 11, color: '#8c8c8c' }}>
          penúltima → última + última → ayer
        </Typography.Text>
        {borradores > 0 && (
          <Typography.Text style={{ fontSize: 10, color: '#d46b08', marginLeft: 'auto' }}>
            incluye {borradores} doc. en borrador
          </Typography.Text>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
        {stats.map((s) => (
          <div key={s.label} style={{ background: '#fff', borderRadius: 10, padding: '8px 12px', border: '1px solid #f0f0f0' }}>
            <div style={{ fontSize: 11, color: '#8c8c8c', lineHeight: '14px' }}>{s.label}</div>
            <div
              style={{
                fontSize: 20, fontWeight: 800, lineHeight: '26px', fontVariantNumeric: 'tabular-nums',
                color: s.value ? '#556ee6' : '#bfbfbf',
              }}
            >
              {formatNumber(s.value)}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
};

export default ResumenTotalAnalisis;
