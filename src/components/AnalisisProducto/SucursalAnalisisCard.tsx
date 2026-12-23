import React from 'react';
import { Button, Card, Skeleton, Tag, Typography } from 'antd';
import { ClockCircleOutlined, EyeOutlined, InboxOutlined, ReloadOutlined, WarningOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { formatDate, formatNumber } from '../../utils/formats';
import type { AnalisisProductoItem } from '../../types/analisisProducto';
import ResumenEntradas, { TituloSeccion } from './ResumenEntradas';
import MovimientosPeriodos from './MovimientosPeriodos';

const SUCURSAL_THEME: Record<number, { color: string; suave: string }> = {
  0: { color: '#1677ff', suave: 'rgba(22,119,255,0.10)' },
  1: { color: '#389e0d', suave: 'rgba(82,196,26,0.12)' },
  2: { color: '#d46b08', suave: 'rgba(250,140,22,0.14)' },
};

const THEME_DEFAULT = { color: '#556ee6', suave: 'rgba(85,110,230,0.10)' };

const NOMBRE_SUCURSAL: Record<number, string> = {
  0: 'Orense Plaza',
  1: 'Hiper Romana',
  2: 'Villa Hermosa',
};

interface SucursalAnalisisCardProps {
  item: AnalisisProductoItem;
  onVerMovimientos: (item: AnalisisProductoItem) => void;
  verMovimientosDisabled?: boolean;
  onReintentar?: () => void;
}

const hace = (fecha: string, referencia: string | null): string => {
  const diffDias = dayjs(fecha).diff(dayjs(referencia), 'day');
  if (diffDias === 0) return 'hoy';
  if (diffDias === 1) return 'hace 1 día';
  if (diffDias < 30) return `hace ${diffDias} días`;
  const diffMeses = Math.floor(diffDias / 30);
  if (diffMeses === 1) return 'hace 1 mes';
  if (diffMeses < 12) return `hace ${diffMeses} meses`;
  const diffAnios = Math.floor(diffDias / 365);
  return diffAnios === 1 ? 'hace 1 año' : `hace ${diffAnios} años`;
};

/**
 * Tarjeta por sucursal del drawer "Analisis de Producto".
 * Unifica el diseno en las 5 pantallas que lo usan.
 */
const SucursalAnalisisCard: React.FC<SucursalAnalisisCardProps> = ({
  item,
  onVerMovimientos,
  verMovimientosDisabled = false,
  onReintentar,
}) => {
  const theme = SUCURSAL_THEME[item.sucursal] || THEME_DEFAULT;
  const cargando = item.cargando;
  const disponible = item.disponible !== false;
  const sinRegistro = !cargando && disponible && !item.fecha;
  const nombre = NOMBRE_SUCURSAL[item.sucursal] || item.sucursalNombre;

  return (
    <Card
      style={{
        borderRadius: 12,
        border: '1px solid #ececec',
        borderTop: `4px solid ${theme.color}`,
        boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
      }}
      styles={{ body: { padding: 14 } }}
    >
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span
            style={{
              width: 36, height: 36, borderRadius: 10, background: theme.color, color: '#fff',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              fontWeight: 700, fontSize: 13, flexShrink: 0,
            }}
          >
            {item.sucursalNombre}
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#1f1f1f', lineHeight: '20px' }}>{nombre}</div>
            <div style={{ fontSize: 11, color: '#8c8c8c', lineHeight: '16px' }}>
              {cargando ? 'Consultando…' : !disponible ? 'No disponible' : sinRegistro ? 'Sin compras' : 'Con movimientos'}
            </div>
          </div>
        </div>

        {!cargando && disponible && !sinRegistro && (
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            onClick={() => onVerMovimientos(item)}
            disabled={verMovimientosDisabled}
            style={{ fontSize: 12, padding: 0, flexShrink: 0 }}
          >
            Movimientos
          </Button>
        )}
      </div>

      {/* Body */}
      {cargando ? (
        <Skeleton active title={false} paragraph={{ rows: 4 }} />
      ) : !disponible ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, background: '#fff2f0', borderRadius: 8, padding: '8px 10px' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <WarningOutlined style={{ color: '#ff4d4f', marginTop: 2 }} />
            <Typography.Text style={{ fontSize: 12, color: '#a8071a' }}>
              No se pudo consultar esta sucursal{item.error ? `: ${item.error}` : ''}. Las demás siguen disponibles.
            </Typography.Text>
          </div>
          {onReintentar && (
            <Button
              type="link"
              size="small"
              icon={<ReloadOutlined />}
              onClick={onReintentar}
              style={{ fontSize: 11, padding: 0, alignSelf: 'flex-start' }}
            >
              Reintentar
            </Button>
          )}
        </div>
      ) : sinRegistro ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#8c8c8c', padding: '4px 0' }}>
          <InboxOutlined style={{ fontSize: 18 }} />
          <span style={{ fontSize: 12 }}>No hay registros de compra para esta sucursal.</span>
        </div>
      ) : (
        <>
          <ResumenEntradas item={item} color={theme.color} />

          <TituloSeccion>Última compra</TituloSeccion>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
              <Tag style={{ margin: 0, fontSize: 11, borderRadius: 6 }}>{item.documento}</Tag>
              <Tag color={theme.color} style={{ margin: 0, fontSize: 11, borderRadius: 6, fontWeight: 600 }}>
                {formatNumber(item.cantidad)}
              </Tag>
            </div>
            <Typography.Text style={{ fontSize: 14, fontWeight: 700, color: theme.color, whiteSpace: 'nowrap' }}>
              {item.fecha ? formatDate(item.fecha) : '-'}
            </Typography.Text>
          </div>

          <TituloSeccion>Movimientos por periodo</TituloSeccion>
          <MovimientosPeriodos
            entre={item.resumenEntreEntradas}
            posteriores={item.resumen}
            total={item.totalResumen}
            color={theme.color}
          />

          {(item.totalResumen?.ultimaVentaFecha || item.resumen?.ultimaVentaFecha) && (
            <div
              style={{
                marginTop: 12, padding: '7px 10px', borderRadius: 8, background: theme.suave,
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
              }}
            >
              <Typography.Text style={{ fontSize: 12, color: '#434343' }}>
                <ClockCircleOutlined style={{ marginRight: 5 }} />
                Última venta: {formatDate((item.totalResumen?.ultimaVentaFecha || item.resumen?.ultimaVentaFecha) as string)}
              </Typography.Text>
              <Typography.Text style={{ fontSize: 11, color: '#8c8c8c', fontStyle: 'italic' }}>
                {item.fecha ? hace((item.totalResumen?.ultimaVentaFecha || item.resumen?.ultimaVentaFecha) as string, item.fecha) : ''}
              </Typography.Text>
            </div>
          )}
        </>
      )}
    </Card>
  );
};

export default SucursalAnalisisCard;
