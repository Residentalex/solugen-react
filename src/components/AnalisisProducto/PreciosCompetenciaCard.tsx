import React from 'react';
import { Spin, Tag, Typography } from 'antd';
import { ShoppingOutlined } from '@ant-design/icons';
import { formatCurrency, formatDate } from '../../utils/formats';
import type { PreciosCompetencia } from '../../types/analisisProducto';

interface PreciosCompetenciaCardProps {
  data: PreciosCompetencia | null;
  loading: boolean;
  /** true/string cuando fallo la consulta; el string trae el motivo real. */
  error?: boolean | string | null;
  /** Costo unitario del producto para estimar el margen de cada cadena. */
  costo?: number;
}

interface CadenaPrecio {
  cadena: string;
  nombre: string;
  precio: number;
  enOferta: boolean;
  enStock: boolean;
  visto?: string | null;
}

const ACENTO = '#d46b08';
const MAX_CADENAS = 9;

const PALETA_CADENA = ['#c53030', '#2b6cb0', '#2f855a', '#b7791f', '#6b46c1', '#0f766e', '#4a5568', '#e4572e'];

const colorCadena = (nombre: string): string => {
  const texto = nombre || '?';
  let hash = 0;
  for (let i = 0; i < texto.length; i++) hash = (hash * 31 + texto.charCodeAt(i)) >>> 0;
  return PALETA_CADENA[hash % PALETA_CADENA.length];
};

const inicialesCadena = (nombre: string): string => {
  const partes = (nombre || '').trim().split(/\s+/).filter(Boolean);
  const significativas = partes.filter((p) => !/^(de|del|la|los|las|el|y|hipermercados?)$/i.test(p));
  const base = significativas.length ? significativas : partes;
  if (base.length === 0) return '?';
  if (base.length === 1) return base[0].slice(0, 2).toUpperCase();
  return (base[0][0] + base[1][0]).toUpperCase();
};

/** Badge de cadena con iniciales y color estable por nombre (sustituto del logo). */
const BadgeCadena: React.FC<{ nombre: string; size?: number }> = ({ nombre, size = 34 }) => (
  <span
    title={nombre}
    style={{
      width: size, height: size, borderRadius: 10, background: colorCadena(nombre), color: '#fff',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      fontSize: Math.round(size / 2.8), fontWeight: 800, letterSpacing: 0.2, flexShrink: 0,
    }}
  >
    {inicialesCadena(nombre)}
  </span>
);

const EstadoVacio: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = '#8c8c8c' }) => (
  <Typography.Text style={{ fontSize: 13, color }}>{children}</Typography.Text>
);

/** Agrupa los precios de todos los resultados: una fila por cadena con el menor precio. */
const agruparCadenas = (data: PreciosCompetencia | null): CadenaPrecio[] => {
  const mapa = new Map<string, CadenaPrecio>();
  for (const producto of data?.resultados || []) {
    for (const precio of producto.precios || []) {
      const clave = precio.cadena || precio.cadenaNombre;
      const existente = mapa.get(clave);
      if (!existente || precio.precio < existente.precio) {
        mapa.set(clave, {
          cadena: clave,
          nombre: precio.cadenaNombre || precio.cadena,
          precio: precio.precio,
          enOferta: precio.enOferta,
          enStock: precio.enStock,
          visto: precio.visto,
        });
      }
    }
  }
  return [...mapa.values()].sort((a, b) => a.precio - b.precio);
};

/**
 * Precios de la competencia obtenidos de PreciosRD (proxy del backend).
 * Mosaico por cadena con precio, margen estimado y fecha de actualizacion.
 */
const PreciosCompetenciaCard: React.FC<PreciosCompetenciaCardProps> = ({ data, loading, error, costo }) => {
  const cadenas = agruparCadenas(data).slice(0, MAX_CADENAS);
  const tieneCosto = typeof costo === 'number' && costo > 0;

  const margen = (precio: number): number | null => {
    if (!tieneCosto || precio <= 0) return null;
    return ((precio - (costo as number)) / precio) * 100;
  };

  return (
    <div
      style={{
        background: '#fff', border: '1px solid #ececec', borderTop: `4px solid ${ACENTO}`,
        borderRadius: 12, padding: '14px 16px', marginBottom: 14, boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <ShoppingOutlined style={{ color: ACENTO, fontSize: 16 }} />
          <span style={{ fontSize: 15, fontWeight: 700, color: '#1f1f1f' }}>Precios de la competencia</span>
        </div>
        <Tag color="blue" style={{ margin: 0, fontSize: 10, borderRadius: 8, fontWeight: 600 }}>PreciosRD</Tag>
      </div>

      {!loading && !error && cadenas.length > 0 && (
        <div style={{ fontSize: 12, color: '#8c8c8c', marginBottom: 12 }}>
          {tieneCosto
            ? 'Margen bruto estimado al igualar cada precio, sin gastos adicionales.'
            : 'Precios por cadena obtenidos de PreciosRD.'}
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0' }}>
          <Spin size="small" />
          <EstadoVacio>Consultando precios de la competencia…</EstadoVacio>
        </div>
      ) : error ? (
        <EstadoVacio color="#cf1322">
          {typeof error === 'string' ? error : 'No se pudieron obtener los precios de la competencia.'}
        </EstadoVacio>
      ) : !data ? null : !data.disponible ? (
        <EstadoVacio>{data.mensaje || 'PreciosRD no disponible.'}</EstadoVacio>
      ) : cadenas.length === 0 ? (
        <EstadoVacio>Sin resultados para «{data.valorConsultado}» en PreciosRD.</EstadoVacio>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 10 }}>
          {cadenas.map((cadena) => {
            const m = margen(cadena.precio);
            return (
              <div
                key={cadena.cadena}
                style={{
                  border: '1px solid #f0f0f0', borderRadius: 10, padding: '10px 12px',
                  background: '#fcfcfc', opacity: cadena.enStock ? 1 : 0.6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, minWidth: 0 }}>
                  <BadgeCadena nombre={cadena.nombre} />
                  <Typography.Text strong ellipsis style={{ fontSize: 13, color: '#262626', flex: 1, minWidth: 0 }}>
                    {cadena.nombre}
                  </Typography.Text>
                  {cadena.enOferta && (
                    <Tag color="green" style={{ margin: 0, fontSize: 10, borderRadius: 8 }}>Oferta</Tag>
                  )}
                  {!cadena.enStock && (
                    <Tag style={{ margin: 0, fontSize: 10, borderRadius: 8 }}>Agotado</Tag>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                  <span style={{ fontSize: 20, fontWeight: 800, color: '#1f1f1f', fontVariantNumeric: 'tabular-nums' }}>
                    {formatCurrency(cadena.precio, 'DOP')}
                  </span>
                  {m !== null && (
                    <span
                      style={{
                        fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                        color: m >= 0 ? '#389e0d' : '#cf1322',
                      }}
                    >
                      Margen {m.toFixed(2)}%
                    </span>
                  )}
                </div>

                <div style={{ fontSize: 11, color: '#bfbfbf', marginTop: 2 }}>
                  {cadena.visto ? formatDate(cadena.visto) : 'Sin fecha'}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default PreciosCompetenciaCard;
