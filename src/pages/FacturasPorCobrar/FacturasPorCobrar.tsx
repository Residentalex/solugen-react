import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Card, Table, Button, DatePicker, Typography, Empty, Input } from 'antd';
import { SearchOutlined, ReloadOutlined, FileExcelOutlined, FilterFilled, FilterOutlined } from '@ant-design/icons';
import type { ColumnsType, FilterDropdownProps } from 'antd/es/table';
import dayjs from 'dayjs';
import { useUIStore } from '../../stores/uiStore';
import { useAuthStore } from '../../stores/authStore';
import { transaccionApi } from '../../api/transaccionApi';
import type { TransaccionDTO } from '../../types/transaccion';
import { formatCurrency, formatDateRaw, toTitleCase } from '../../utils/formats';
import { exportToExcel, getCompanyName } from '../../utils/exportToExcel';
import FiltroSeleccionDropdown from '../../components/FiltroSeleccionDropdown';
import ListadoErrorAlert from '../../components/ListadoErrorAlert';

const { RangePicker } = DatePicker;
const { Text } = Typography;

const FacturasPorCobrar: React.FC = () => {
  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const resetToolbar = useUIStore((s) => s.resetToolbar);
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);

  const [data, setData] = useState<TransaccionDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingError, setLoadingError] = useState(false);
  const [fechas, setFechas] = useState<[dayjs.Dayjs, dayjs.Dayjs]>([dayjs().startOf('month'), dayjs()]);
  const [hasQueried, setHasQueried] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [filtrosActivos, setFiltrosActivos] = useState<Record<string, any>>({});

  useEffect(() => {
    setActiveModule('RPVCXC');
    return () => {
      resetToolbar();
    };
  }, [setActiveModule, resetToolbar]);

  const cargarDatos = useCallback(async () => {
    setLoading(true);
    setLoadingError(false);
    try {
      const desde = fechas[0].startOf('day').format('YYYYMMDDHHmmss');
      const hasta = fechas[1].endOf('day').format('YYYYMMDDHHmmss');
      const res = await transaccionApi.obtenerFacturasPendientesPago(
        sucursalActiva,
        hasta,
        ''
      );
      const filtrados = (res || []).filter((r) => {
        if ((r.tipoDocumento || r.codigoTipo || '').toUpperCase() !== 'PVC') return false;
        const fechaDoc = (r.fechaDocumento || '').replace(/[^0-9]/g, '').slice(0, 8);
        if (fechaDoc && fechaDoc < desde.slice(0, 8)) return false;
        if (fechaDoc && fechaDoc > hasta.slice(0, 8)) return false;
        return true;
      });
      setData(filtrados);
      setFiltrosActivos({});
      setHasQueried(true);
    } catch (err: any) {
      const msg = err?.response?.data?.errorMessage || 'Error al cargar facturas por cobrar';
      console.error(msg);
      setLoadingError(true);
    } finally {
      setLoading(false);
    }
  }, [sucursalActiva, fechas]);

  const filteredData = useMemo(() => {
    let result = data;
    if (searchText) {
      const t = searchText.toLowerCase();
      result = result.filter((r) =>
        (r.noDocumento || '').toLowerCase().includes(t) ||
        (r.nombreEntidad || '').toLowerCase().includes(t) ||
        (r.codigoEntidad || '').toLowerCase().includes(t) ||
        (r.numeroCuenta || '').toLowerCase().includes(t)
      );
    }
    Object.entries(filtrosActivos).forEach(([key, filtro]) => {
      if (filtro?.valor?.length > 0) {
        result = result.filter((item: any) => {
          let val = '';
          if (key === 'documento') val = item.noDocumento ? `PVC-${item.noDocumento}` : '';
          else if (key === 'cliente') val = item.nombreEntidad ?? item.entidad?.nombre ?? '';
          else if (key === 'cuenta') val = item.numeroCuenta ?? '';
          else if (key === 'vencimiento') val = item.fechaVencimiento ? formatDateRaw(item.fechaVencimiento) : '';
          else val = item[key]?.toString() || '';
          return filtro.valor.includes(String(val));
        });
      }
    });
    return result;
  }, [data, searchText, filtrosActivos]);

  const columnas: ColumnsType<TransaccionDTO> = useMemo(() => [
    {
      title: 'Fecha Doc.',
      width: 120,
      dataIndex: 'fechaDocumento',
      render: (_, record) => <Text>{formatDateRaw(record.fechaDocumento)}</Text>,
    },
    {
      title: 'Documento',
      width: 160,
      fixed: 'left',
      dataIndex: 'noDocumento',
      filterDropdown: (props: FilterDropdownProps) => (
        <FiltroSeleccionDropdown
          dataSource={data}
          dataIndex="noDocumento"
          render={(r: any) => (r.noDocumento ? `PVC-${r.noDocumento}` : '')}
          filtroKey="documento"
          filtrosActivos={filtrosActivos}
          setFiltrosActivos={setFiltrosActivos}
          confirm={props.confirm}
          clearFilters={props.clearFilters}
        />
      ),
      filterIcon: () => filtrosActivos.documento
        ? <FilterFilled style={{ color: '#556ee6', fontSize: 12 }} />
        : <FilterOutlined style={{ color: '#8c8c8c', fontSize: 12 }} />,
      render: (_, record) => (
        <Link to={`/FPV/${record.id}`} className="paces-doc-link">
          <Text strong>{record.noDocumento ? `PVC-${record.noDocumento}` : ''}</Text>
        </Link>
      ),
    },
    {
      title: 'Cliente',
      dataIndex: 'nombreEntidad',
      filterDropdown: (props: FilterDropdownProps) => (
        <FiltroSeleccionDropdown
          dataSource={data}
          dataIndex="nombreEntidad"
          render={(r: any) => r.nombreEntidad ?? r.entidad?.nombre ?? ''}
          filtroKey="cliente"
          filtrosActivos={filtrosActivos}
          setFiltrosActivos={setFiltrosActivos}
          confirm={props.confirm}
          clearFilters={props.clearFilters}
        />
      ),
      filterIcon: () => filtrosActivos.cliente
        ? <FilterFilled style={{ color: '#556ee6', fontSize: 12 }} />
        : <FilterOutlined style={{ color: '#8c8c8c', fontSize: 12 }} />,
      render: (_, record) => toTitleCase(record.nombreEntidad ?? record.entidad?.nombre ?? ''),
    },
    {
      title: 'Cuenta Contable',
      width: 140,
      dataIndex: 'numeroCuenta',
      filterDropdown: (props: FilterDropdownProps) => (
        <FiltroSeleccionDropdown
          dataSource={data}
          dataIndex="numeroCuenta"
          filtroKey="cuenta"
          filtrosActivos={filtrosActivos}
          setFiltrosActivos={setFiltrosActivos}
          confirm={props.confirm}
          clearFilters={props.clearFilters}
        />
      ),
      filterIcon: () => filtrosActivos.cuenta
        ? <FilterFilled style={{ color: '#556ee6', fontSize: 12 }} />
        : <FilterOutlined style={{ color: '#8c8c8c', fontSize: 12 }} />,
      render: (_, record) => record.numeroCuenta || '-',
    },
    {
      title: 'Turno',
      width: 100,
      dataIndex: 'turno',
      render: (_, record) => (record.turno != null ? String(record.turno) : '-'),
    },
    {
      title: 'Total',
      width: 140,
      align: 'right',
      dataIndex: 'total',
      render: (_, record) => (
        <Text strong className="paces-text-total">
          {formatCurrency(record.total ?? 0)}
        </Text>
      ),
    },
    {
      title: 'Pagado',
      width: 140,
      align: 'right',
      dataIndex: 'acreditado',
      render: (_, record) => formatCurrency(record.acreditado ?? 0),
    },
    {
      title: 'Saldo',
      width: 140,
      align: 'right',
      render: (_, record) => (
        <Text strong>{formatCurrency((record.total ?? 0) - (record.acreditado ?? 0))}</Text>
      ),
    },
  ], [data, filtrosActivos]);

  const handleExportarExcel = async () => {
    if (filteredData.length === 0) return;
    const companyName = await getCompanyName(sucursalActiva);
    const exportCols = columnas.filter((col: any) => col.title);
    const columnHeaders = exportCols.map((col: any) => col.title);
    const dataRows = filteredData.map((item: any) =>
      exportCols.map((col: any) => {
        const val = item[col.dataIndex];
        return val != null ? String(val) : '';
      })
    );
    exportToExcel({
      fileName: `FacturasPorCobrar_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      sheetName: 'FacturasPorCobrar',
      companyName,
      columnHeaders,
      dataRows,
    });
  };

  const handleSearch = (value: string) => {
    setSearchText(value);
  };

  return (
    <>
      {loadingError && (
        <ListadoErrorAlert message="Error al cargar facturas por cobrar" onRetry={cargarDatos} />
      )}
      <Card
        className="paces-card-erp"
        style={{ borderRadius: 8, overflow: 'hidden' }}
        styles={{ body: { padding: 0 } }}
      >
        <div style={{ padding: '16px 24px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            <RangePicker
              value={fechas}
              onChange={(dates) => dates && setFechas(dates as [dayjs.Dayjs, dayjs.Dayjs])}
              format="DD/MM/YYYY"
              allowClear={false}
            />
            <Button type="primary" icon={<SearchOutlined />} loading={loading} onClick={cargarDatos}>
              Consultar
            </Button>
            <Input.Search
              placeholder="Buscar..."
              allowClear
              onSearch={handleSearch}
              style={{ width: '100%', maxWidth: 400 }}
            />
            <div style={{ flex: 1 }} />
            <Button icon={<FileExcelOutlined />} onClick={handleExportarExcel} />
            <Button icon={<ReloadOutlined />} disabled={!hasQueried} onClick={cargarDatos} />
          </div>
        </div>
        <Table
          className="paces-border-top paces-list-table"
          rowKey="id"
          size="middle"
          columns={columnas}
          dataSource={filteredData}
          loading={loading}
          scroll={{ x: 1100 }}
          locale={{
            emptyText: hasQueried ? (
              <Empty description="No hay facturas por cobrar en el período" />
            ) : (
              <Empty description="Seleccione un rango de fechas y presione Consultar" />
            ),
          }}
          pagination={{
            pageSize: 25,
            showSizeChanger: false,
            showTotal: (total, range) => {
              const totalGlobal = filteredData.reduce((s, r) => s + ((r.total ?? 0) - (r.acreditado ?? 0)), 0);
              return `${range[0]}-${range[1]} de ${total} registros · Saldo: ${formatCurrency(totalGlobal)}`;
            },
          }}
        />
      </Card>
    </>
  );
};

export default FacturasPorCobrar;