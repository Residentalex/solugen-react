import React from 'react';
import SucursalAnalisisCard from './SucursalAnalisisCard';
import ResumenTotalAnalisis from './ResumenTotalAnalisis';
import { SUCURSALES_ANALISIS } from '../../hooks/useAnalisisProducto';
import type { AnalisisProductoItem } from '../../types/analisisProducto';

interface AnalisisSucursalesGridProps {
  items: AnalisisProductoItem[];
  codigoProducto?: string;
  onReintentar?: () => void;
  onVerMovimientos: (item: AnalisisProductoItem) => void;
  verMovimientosDisabled?: boolean;
}

const placeholder = (sucursal: { id: number; nombre: string }, codigo: string): AnalisisProductoItem => ({
  sucursal: sucursal.id,
  sucursalNombre: sucursal.nombre,
  codigo,
  nombre: '',
  fecha: null,
  documento: '',
  cantidad: 0,
  disponible: true,
  cargando: true,
});

/**
 * Contenido por sucursal del drawer "Analisis de Producto".
 * Cada sucursal es independiente: las 3 tarjetas existen desde el primer render
 * (cada una con su propio estado de carga) y se pintan en cuanto llega su
 * respuesta, sin skeleton global ni esperar a las demas.
 */
const AnalisisSucursalesGrid: React.FC<AnalisisSucursalesGridProps> = ({
  items,
  codigoProducto = '',
  onReintentar,
  onVerMovimientos,
  verMovimientosDisabled = false,
}) => {
  const visibles = items.length > 0
    ? items
    : SUCURSALES_ANALISIS.map((s) => placeholder(s, codigoProducto));

  return (
    <>
      <ResumenTotalAnalisis items={visibles} />
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))',
          gap: 14,
          alignItems: 'start',
          marginBottom: 16,
        }}
      >
        {visibles.map((item) => (
          <SucursalAnalisisCard
            key={item.sucursal}
            item={item}
            onVerMovimientos={onVerMovimientos}
            verMovimientosDisabled={verMovimientosDisabled}
            onReintentar={onReintentar}
          />
        ))}
      </div>
    </>
  );
};

export default AnalisisSucursalesGrid;
