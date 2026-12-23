import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Card, Input, Button, Typography, message, Spin, DatePicker,
  Space, Row, Col, Table, Empty,
} from 'antd';
import { SearchOutlined, TableOutlined, FileExcelOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import { balanzaComprobacionApi } from '../../api/balanzaComprobacionApi';
import type { BalanzaComprobacionItem } from '../../types/balanzaComprobacion';
import { formatDateParam, formatNumber } from '../../utils/formats';
import PermissionGate from '../../components/PermissionGate';
import { exportToExcel, getCompanyName } from '../../utils/exportToExcel';

const { Text } = Typography;
const { RangePicker } = DatePicker;

const toTitleCase = (str: string): string =>
  str.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());

const BalanzaComprobacion: React.FC = () => {
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const updateToolbar = useUIStore((s) => s.updateToolbar);
  const resetToolbar = useUIStore((s) => s.resetToolbar);

  /* ——— Estados ——— */

  // Filtros
  const [fechas, setFechas] = useState<[dayjs.Dayjs, dayjs.Dayjs]>([dayjs().startOf('month'), dayjs()]);

  // Datos de tabla
  const [datos, setDatos] = useState<BalanzaComprobacionItem[]>([]);
  const [consultando, setConsultando] = useState(false);
  const [busquedaTabla, setBusquedaTabla] = useState('');

  /* ——— UI setup ——— */

  useEffect(() => {
    setActiveModule('RBalanzaComp');
    setPageTitleOverride('Balanza de Comprobación');
    updateToolbar({});
    return () => {
      resetToolbar();
      setPageTitleOverride('');
    };
  }, [setActiveModule, setPageTitleOverride, updateToolbar, resetToolbar]);

  /* ——— Handlers ——— */

  const handleGenerar = useCallback(async () => {
    setConsultando(true);
    setDatos([]);
    try {
      const filtros = {
        desde: formatDateParam(fechas[0].toDate()),
        hasta: formatDateParam(fechas[1].toDate()),
      };

      const res = await balanzaComprobacionApi.obtenerDatos(sucursalActiva, filtros);
      setDatos(res.items ?? []);
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al consultar los datos');
    } finally {
      setConsultando(false);
    }
  }, [sucursalActiva, fechas]);

  /* ——— Totales y filtro de tabla ——— */

  const totales = useMemo(() => {
    return datos.reduce(
      (acc, r) => ({
        debAcum: acc.debAcum + (r.debAcum ?? 0),
        credAcum: acc.credAcum + (r.credAcum ?? 0),
        balance: acc.balance + (r.balance ?? 0),
        balanceMes: acc.balanceMes + (r.balanceMes ?? 0),
      }),
      { debAcum: 0, credAcum: 0, balance: 0, balanceMes: 0 },
    );
  }, [datos]);

  const datosFiltrados = useMemo(() => {
    if (!busquedaTabla) return datos;
    const term = busquedaTabla.toLowerCase();
    return datos.filter(
      (r) =>
        (r.numeroCta ?? '').toLowerCase().includes(term) ||
        (r.descripcion ?? '').toLowerCase().includes(term) ||
        (r.origen ?? '').toLowerCase().includes(term),
    );
  }, [datos, busquedaTabla]);

  /* ——— Exportar Excel ——— */

  const handleExportExcel = useCallback(async () => {
    const companyName = await getCompanyName(sucursalActiva);

    const desdeStr = dayjs(fechas[0]).format('DD/MM/YYYY');
    const hastaStr = dayjs(fechas[1]).format('DD/MM/YYYY');

    const columnHeaders = [
      'Cuenta', 'Descripción', 'Balance Anterior', 'Débitos', 'Créditos',
      'Balance', 'Origen', 'Balance por Origen', 'Balance del Mes',
    ];
    const dataRows = datosFiltrados.map((r) => [
      r.numeroCta,
      toTitleCase(r.descripcion),
      r.balAnterior ?? 0,
      r.debAcum ?? 0,
      r.credAcum ?? 0,
      r.balance ?? 0,
      r.origen,
      r.balanceOrigen ?? 0,
      r.balanceMes ?? 0,
    ]);

    exportToExcel({
      fileName: `BalanzaComprobacion_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      sheetName: 'BalanzaComprobacion',
      companyName,
      extraHeaderRows: [
        ['REPORTE BALANZA DE COMPROBACIÓN'],
        [`Período: ${desdeStr} - ${hastaStr}`],
        [],
      ],
      columnHeaders,
      dataRows,
      numericColumns: [2, 3, 4, 5, 7, 8],
      columnWidths: [
        { wch: 14 }, { wch: 34 }, { wch: 16 }, { wch: 14 }, { wch: 14 },
        { wch: 14 }, { wch: 10 }, { wch: 16 }, { wch: 16 },
      ],
    });
  }, [sucursalActiva, datosFiltrados, fechas]);

  /* ——— Columnas ——— */

  const columnas = [
    { title: 'Cuenta', dataIndex: 'numeroCta', key: 'numeroCta', width: 120 },
    { title: 'Descripción', dataIndex: 'descripcion', key: 'descripcion', ellipsis: true, render: (v: string) => toTitleCase(v ?? '') },
    { title: 'Balance Anterior', dataIndex: 'balAnterior', key: 'balAnterior', width: 140, align: 'right' as const, render: (v: number) => formatNumber(v ?? 0) },
    { title: 'Débitos', dataIndex: 'debAcum', key: 'debAcum', width: 130, align: 'right' as const, render: (v: number) => formatNumber(v ?? 0) },
    { title: 'Créditos', dataIndex: 'credAcum', key: 'credAcum', width: 130, align: 'right' as const, render: (v: number) => formatNumber(v ?? 0) },
    { title: 'Balance', dataIndex: 'balance', key: 'balance', width: 130, align: 'right' as const, render: (v: number) => formatNumber(v ?? 0) },
    { title: 'Origen', dataIndex: 'origen', key: 'origen', width: 90 },
    { title: 'Balance por Origen', dataIndex: 'balanceOrigen', key: 'balanceOrigen', width: 150, align: 'right' as const, render: (v: number) => formatNumber(v ?? 0) },
    { title: 'Balance del Mes', dataIndex: 'balanceMes', key: 'balanceMes', width: 140, align: 'right' as const, render: (v: number) => formatNumber(v ?? 0) },
  ];

  /* ——— Render ——— */

  return (
    <>
      {/* Print CSS */}
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
          .paces-card-erp { box-shadow: none !important; border: none !important; }
        }
      `}</style>

      {/* ——— Filtros ——— */}
      <Card className="paces-card no-print" style={{ marginBottom: 16 }}>
        <div style={{ padding: '16px 24px' }}>
          <Row gutter={[16, 12]}>
            <Col xs={24} sm={12} md={6}>
              <div style={{ marginBottom: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>Rango de Fechas</Text>
              </div>
              <RangePicker
                value={fechas}
                onChange={(dates) => {
                  if (dates && dates[0] && dates[1]) setFechas([dates[0], dates[1]]);
                }}
                allowClear={false}
                style={{ width: '100%' }}
              />
            </Col>
          </Row>

          <Row style={{ marginTop: 16 }}>
            <Col>
              <Space>
                <Button
                  type="primary"
                  icon={<TableOutlined />}
                  onClick={handleGenerar}
                  loading={consultando}
                >
                  Generar
                </Button>
              </Space>
            </Col>
          </Row>
        </div>
      </Card>

      {/* ——— Tabla de datos ——— */}
      {consultando && (
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin size="large" tip="Consultando datos..." />
        </div>
      )}

      {!consultando && datos.length > 0 && (
        <Card className="paces-card-erp" style={{ borderRadius: 8, overflow: 'hidden' }}
          styles={{ body: { padding: 0 } }}>
          <div style={{ padding: '16px 24px 0', display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Input.Search
              placeholder="Buscar por cuenta, descripción u origen..."
              allowClear
              onSearch={(v) => setBusquedaTabla(v)}
              onChange={(e) => !e.target.value && setBusquedaTabla('')}
              style={{ width: '100%', maxWidth: 400 }}
              prefix={<SearchOutlined className="paces-text-icon" />}
            />
            <div style={{ flex: 1 }} />
            <PermissionGate accion="EXPORTAR">
              <Button icon={<FileExcelOutlined />} onClick={handleExportExcel} />
            </PermissionGate>
          </div>

          <Table
            className="paces-border-top paces-list-table"
            dataSource={datosFiltrados}
            rowKey={(r) => `${r.numeroCta}-${r.origen}`}
            size="small"
            pagination={{ pageSize: 50, showTotal: (t) => `${t} registros` }}
            scroll={{ x: 1150 }}
            columns={columnas}
            locale={{ emptyText: <Empty description="Sin resultados" /> }}
            summary={() => (
              <Table.Summary fixed="bottom">
                <Table.Summary.Row style={{ fontWeight: 600, backgroundColor: '#fafafa' }}>
                  <Table.Summary.Cell index={0} colSpan={3}>
                    <Text strong style={{ fontSize: 13 }}>Totales</Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={3} align="right">
                    <Text strong>{formatNumber(totales.debAcum)}</Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={4} align="right">
                    <Text strong>{formatNumber(totales.credAcum)}</Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={5} align="right">
                    <Text strong>{formatNumber(totales.balance)}</Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={6} />
                  <Table.Summary.Cell index={7} />
                  <Table.Summary.Cell index={8} align="right">
                    <Text strong>{formatNumber(totales.balanceMes)}</Text>
                  </Table.Summary.Cell>
                </Table.Summary.Row>
              </Table.Summary>
            )}
          />
        </Card>
      )}

      {!consultando && datos.length === 0 && (
        <Card className="paces-card">
          <div style={{ textAlign: 'center', padding: 40 }}>
            <Empty description="Seleccione un rango de fechas y presione Generar para ver el reporte" />
          </div>
        </Card>
      )}
    </>
  );
};

export default BalanzaComprobacion;
