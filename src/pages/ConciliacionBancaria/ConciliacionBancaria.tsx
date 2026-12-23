import React from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { Typography, Tabs } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { conciliacionBancariaApi } from '../../api/conciliacionBancariaApi';
import DocumentListadoLayout from '../../layouts/DocumentListadoLayout';
import { useDocumentoListado } from '../../hooks/useDocumentoListado';
import { useScreenConfig } from '../../hooks/useScreenConfig';
import { formatMoneda, formatDateParam } from '../../utils/formats';
import FechaColumnCell from '../../components/FechaColumnCell';
import { useAuthStore } from '../../stores/authStore';

const { Text } = Typography;

interface ConciliacionRow {
  id: number;
  concilID: number;
  documento?: string;
  numeroCta: string;
  fecha: string;
  balBancos: number;
  balLibros: number;
  diferencia: number;
  aplicada: boolean;
  monedaCodigo?: string;
  monedaNombre?: string;
  monedaSimbolo?: string;
}

const ConciliacionBancaria: React.FC = () => {
  const navigate = useNavigate();
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);

  /* Pestaña activa: Autorizados (estado=1) por defecto.
     Se deriva de la URL antes del hook para que fetchVista, fetchFiltrar y el wrapper de
     filtros usen una variable ya declarada (sin referencia adelantada / riesgo de TDZ).
     Solo 'estado' 0 o 1 cuentan; cualquier otro valor (ausente, NaN, '', fuera de rango)
     se normaliza a 1 para que la primera petición ya nazca con aplicada='T'.
     Ojo: Number(null) da 0, por eso el guard con has('estado'). */
  const [searchParams] = useSearchParams();
  const estadoUrl = searchParams.has('estado') ? Number(searchParams.get('estado')) : NaN;
  const estadoEfectivo = estadoUrl === 0 || estadoUrl === 1 ? estadoUrl : 1;

  const { screenCode } = useScreenConfig('FConcil');
  const { state, rangoDefault, actions } = useDocumentoListado<ConciliacionRow>({
    modulo: screenCode,
    rangoDefaultOverride: {
      desde: formatDateParam(new Date(Date.now() - 90 * 86400000)),
      hasta: formatDateParam(new Date()),
    },
    fetchVista: async (sucursal, desde, hasta, filas, salto, estado) => {
      /* La primera peticion tambien debe nacer con 'aplicada': si la URL no trae un estado
         valido (undefined o NaN) se usa el estado efectivo de la pestana activa. */
      const estadoConsulta = estado === 0 || estado === 1 ? estado : estadoEfectivo;
      const res = await conciliacionBancariaApi.obtenerVistaDocumento(sucursal, desde, hasta, filas, salto, estadoConsulta);
      return {
        data: res.data.map((item) => ({ ...item, id: item.concilID })),
        total: res.total,
      };
    },
    fetchFiltrar: async (sucursal, params) => {
      const res = await conciliacionBancariaApi.filtrarDocumento(sucursal, { ...params, estado: estadoEfectivo });
      return {
        data: res.data.map((item) => ({ ...item, id: item.concilID })),
        total: res.total,
      };
    },
    reporteUrl: () => '',
    tituloReporte: 'ConciliacionBancaria',
    tituloError: 'Error al cargar conciliaciones bancarias',
  });

  const columns: ColumnsType<ConciliacionRow> = [
    {
      title: 'N° Conciliación',
      dataIndex: 'concilID',
      key: 'concilID',
      width: 140,
      fixed: 'left',
      render: (val: number, record: ConciliacionRow) => (
        <Link to={`/FConcil/${val}`} className="paces-doc-link">
          <Text strong>{val}</Text>
        </Link>
      ),
    },
    {
      title: 'Cuenta',
      dataIndex: 'numeroCta',
      key: 'numeroCta',
      width: 160,
      render: (val: string) => <Text>{val || '-'}</Text>,
    },

    {
      title: 'Fecha',
      dataIndex: 'fecha',
      key: 'fecha',
      width: 130,
      render: (val: string) => <FechaColumnCell fecha={val} />,
    },
    {
      title: 'Balance Bancos',
      dataIndex: 'balBancos',
      key: 'balBancos',
      width: 160,
      align: 'right',
      render: (val: number, record: ConciliacionRow) => (
        <Text>{formatMoneda(val, record.monedaSimbolo, record.monedaCodigo)}</Text>
      ),
    },
    {
      title: 'Balance Libros',
      dataIndex: 'balLibros',
      key: 'balLibros',
      width: 160,
      align: 'right',
      render: (val: number, record: ConciliacionRow) => (
        <Text>{formatMoneda(val, record.monedaSimbolo, record.monedaCodigo)}</Text>
      ),
    },
    {
      title: 'Diferencia',
      dataIndex: 'diferencia',
      key: 'diferencia',
      width: 160,
      align: 'right',
      render: (val: number, record: ConciliacionRow) => (
        <Text strong className={val !== 0 ? 'paces-text-error' : ''}>
          {formatMoneda(val, record.monedaSimbolo, record.monedaCodigo)}
        </Text>
      ),
    },
  ];

  return (
    <DocumentListadoLayout<ConciliacionRow>
      columns={columns}
      data={state.data}
      rowKey="concilID"
      loading={state.loading}
      total={state.total}
      page={state.page}
      pageSize={state.pageSize}
      scrollX={1300}
      selectedRowId={state.selectedRow?.concilID}
      loadingError={state.loadingError}
      errorMessage="Error al cargar conciliaciones bancarias"
      onRefresh={actions.handleRefresh}
      onRowClick={actions.handleRowClick}
      onPageChange={(p) => actions.setPage(p)}
      tabs={
        <Tabs
          activeKey={String(estadoEfectivo)}
          onChange={(key) =>
            actions.handleFiltrosAplicar({
              desde: state.filtros.desde,
              hasta: state.filtros.hasta,
              estado: Number(key),
            })
          }
          items={[
            { key: '1', label: 'Autorizados' },
            { key: '0', label: 'Borradores' },
          ]}
        />
      }
      toolbarProps={{
        showFiltros: true,
        filtros: state.filtros,
        rangoDefault,
        /* El popover de filtros no maneja 'estado' (lo gobiernan las pestanas):
           se reinyecta el estado efectivo para que "Limpiar -> Aplicar" no lo borre de la URL. */
        onFiltrosAplicar: (f) => actions.handleFiltrosAplicar({ ...f, estado: estadoEfectivo }),
        searchPlaceholder: 'Buscar por cuenta bancaria...',
        onSearch: actions.handleSearch,
        pageSize: state.pageSize,
        onPageSizeChange: actions.handlePageSizeChange,
        showCrear: true,
        onCrear: () => navigate('/FConcil/nuevo'),
        onRefresh: actions.handleRefresh,
      }}
    />
  );
};

export default ConciliacionBancaria;
