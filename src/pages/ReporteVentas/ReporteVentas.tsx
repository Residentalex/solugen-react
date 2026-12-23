import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Card, Col, DatePicker, Empty, Input, Row, Space, Spin, Statistic, Table,
  Typography, message,
} from 'antd';
import { Select } from '../../components/Select';
import { FileExcelOutlined, PrinterOutlined, SearchOutlined, TableOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import { reporteVentasApi } from '../../api/reporteVentasApi';
import { extraerMensajeError, formatDateParam } from '../../utils/formats';
import { exportToExcel, getCompanyName } from '../../utils/exportToExcel';
import type { AgrupacionVentas, ReporteVentasItem } from '../../types/reporteVentas';

const { Text } = Typography;
const { RangePicker } = DatePicker;

const OPCIONES_AGRUPACION: { value: AgrupacionVentas; label: string }[] = [
  { value: 'DIA', label: 'Por día' },
  { value: 'PRODUCTO', label: 'Por producto' },
  { value: 'PRODUCTOCONTROL', label: 'Por producto control' },
  { value: 'CATEGORIA', label: 'Por categoría' },
  { value: 'FAMILIA', label: 'Por familia' },
  { value: 'CLIENTE', label: 'Por cliente' },
  { value: 'ALMACEN', label: 'Por almacén' },
];

const ETIQUETA_CLAVE: Record<AgrupacionVentas, string> = {
  DIA: 'Fecha',
  PRODUCTO: 'Código',
  PRODUCTOCONTROL: 'Código',
  CATEGORIA: 'Categoría',
  FAMILIA: 'Familia',
  CLIENTE: 'Cliente',
  ALMACEN: 'Almacén',
};

const ETIQUETA_DESCRIPCION: Record<AgrupacionVentas, string> = {
  DIA: 'Fecha',
  PRODUCTO: 'Producto',
  PRODUCTOCONTROL: 'Producto Control',
  CATEGORIA: 'Descripción',
  FAMILIA: 'Descripción',
  CLIENTE: 'Cliente',
  ALMACEN: 'Almacén',
};

const FORMATO_MONEDA = new Intl.NumberFormat('es-DO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const formatoMonto = (monto: number): string => FORMATO_MONEDA.format(monto ?? 0);

interface Totales {
  cantidad: number;
  documentos: number;
  ventas: number;
  devoluciones: number;
  ventaNeta: number;
  costoVentas: number;
  costoDevoluciones: number;
  costo: number;
  costoEstimado: number;
  margen: number;
  margenPorcentaje: number;
  ventaSinCosto: number;
}

const calcularTotales = (items: ReporteVentasItem[]): Totales => {
  const acc = items.reduce<Totales>(
    (a, x) => ({
      cantidad: a.cantidad + (x.cantidad ?? 0),
      documentos: a.documentos + (x.documentos ?? 0),
      ventas: a.ventas + (x.ventas ?? 0),
      devoluciones: a.devoluciones + (x.devoluciones ?? 0),
      ventaNeta: a.ventaNeta + (x.ventaNeta ?? 0),
      costoVentas: a.costoVentas + (x.costoVentas ?? 0),
      costoDevoluciones: a.costoDevoluciones + (x.costoDevoluciones ?? 0),
      costo: 0,
      costoEstimado: a.costoEstimado + (x.costoEstimado ?? 0),
      margen: 0,
      margenPorcentaje: 0,
      ventaSinCosto: a.ventaSinCosto + (x.ventaSinCosto ?? 0),
    }),
    {
      cantidad: 0, documentos: 0, ventas: 0, devoluciones: 0, ventaNeta: 0,
      costoVentas: 0, costoDevoluciones: 0, costo: 0, costoEstimado: 0, margen: 0,
      margenPorcentaje: 0, ventaSinCosto: 0,
    },
  );
  acc.costo = acc.costoVentas - acc.costoDevoluciones;
  acc.margen = acc.ventaNeta - acc.costo;
  acc.margenPorcentaje = acc.ventaNeta !== 0 ? (acc.margen / acc.ventaNeta) * 100 : 0;
  return acc;
};

const ReporteVentas: React.FC = () => {
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const updateToolbar = useUIStore((s) => s.updateToolbar);
  const resetToolbar = useUIStore((s) => s.resetToolbar);

  /* ──── Filtros ──── */

  const [fechas, setFechas] = useState<[dayjs.Dayjs, dayjs.Dayjs]>([
    dayjs().subtract(30, 'day'),
    dayjs(),
  ]);
  const [agrupacion, setAgrupacion] = useState<AgrupacionVentas>('DIA');
  const [producto, setProducto] = useState('');

  /* ──── Datos ──── */

  const [items, setItems] = useState<ReporteVentasItem[]>([]);
  const [consultando, setConsultando] = useState(false);
  const [consultado, setConsultado] = useState(false);
  const [imprimiendo, setImprimiendo] = useState(false);

  /* ──── UI setup ──── */

  useEffect(() => {
    setActiveModule('RVentas');
    setPageTitleOverride('Reporte de Ventas');
    updateToolbar({});
    return () => {
      resetToolbar();
      setPageTitleOverride('');
    };
  }, [setActiveModule, setPageTitleOverride, updateToolbar, resetToolbar]);

  /* ──── Derivados ──── */

  const totales = useMemo(() => calcularTotales(items), [items]);

  /* ──── Handlers ──── */

  const filtrosActuales = useCallback(() => ({
    fechaInicial: formatDateParam(fechas[0].startOf('day').toDate()),
    fechaFinal: formatDateParam(fechas[1].endOf('day').toDate()),
    agrupacion,
    producto: producto || undefined,
  }), [fechas, agrupacion, producto]);

  const consultar = useCallback(async (textoProducto: string) => {
    setConsultando(true);
    setItems([]);
    try {
      const res = await reporteVentasApi.obtenerDatos(sucursalActiva, {
        fechaInicial: formatDateParam(fechas[0].startOf('day').toDate()),
        fechaFinal: formatDateParam(fechas[1].endOf('day').toDate()),
        agrupacion,
        producto: textoProducto || undefined,
      });
      setItems(res.items ?? []);
    } catch (err) {
      message.error(extraerMensajeError(err, 'Error al consultar el reporte de ventas'));
    } finally {
      setConsultando(false);
      setConsultado(true);
    }
  }, [sucursalActiva, fechas, agrupacion]);

  const handleConsultar = useCallback(() => {
    void consultar(producto);
  }, [consultar, producto]);

  /** Enter o lupa en el buscador: filtra y consulta de inmediato; limpiar restaura todo. */
  const handleSearchProducto = (valor: string) => {
    setProducto(valor);
    void consultar(valor);
  };

  const handleImprimir = async () => {
    if (items.length === 0) {
      message.warning('No hay datos para imprimir');
      return;
    }
    setImprimiendo(true);
    try {
      const blob = await reporteVentasApi.imprimir(sucursalActiva, filtrosActuales(), items);
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank');
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch (err) {
      message.error(extraerMensajeError(err, 'Error al generar el PDF'));
    } finally {
      setImprimiendo(false);
    }
  };

  const handleExportarExcel = async () => {
    if (items.length === 0) {
      message.warning('No hay datos para exportar');
      return;
    }
    const companyName = await getCompanyName(sucursalActiva);
    const esProducto = agrupacion === 'PRODUCTO';
    const columnHeaders = [
      ETIQUETA_CLAVE[agrupacion],
      ETIQUETA_DESCRIPCION[agrupacion],
      ...(esProducto ? ['Producto Control'] : []),
      'Cantidad',
      'Documentos',
      'Precio Promedio',
      'Costo Promedio',
      'Ticket Promedio',
      'Costo Ticket Promedio',
      'Devolución Promedio',
      'Costo Devolución Promedio',
      'Ventas',
      'Devoluciones',
      'Venta Neta',
      'Costo Ventas',
      'Costo Devoluciones',
      'Costo Neto',
      'Costo Estimado',
      'Margen $',
      'Margen %',
      'Venta sin Costo',
    ];
    const dataRows = items.map((x) => [
      x.clave,
      x.descripcion,
      ...(esProducto ? [`${x.productoControl}${x.productoControlNombre ? ` - ${x.productoControlNombre}` : ''}`] : []),
      x.cantidad,
      x.documentos,
      x.cantidad > 0 ? x.ventaNeta / x.cantidad : 0,
      x.cantidad > 0 ? x.costo / x.cantidad : 0,
      x.documentos ? x.ventaNeta / x.documentos : 0,
      x.documentos ? x.costo / x.documentos : 0,
      x.cantidad > 0 ? x.devoluciones / x.cantidad : 0,
      x.cantidad > 0 ? x.costoDevoluciones / x.cantidad : 0,
      x.ventas,
      x.devoluciones,
      x.ventaNeta,
      x.costoVentas,
      x.costoDevoluciones,
      x.costo,
      x.costoEstimado,
      x.margen,
      x.margenPorcentaje,
      x.ventaSinCosto,
    ]);
    const inicioNumericos = columnHeaders.indexOf('Cantidad');

    exportToExcel({
      fileName: `ReporteVentas_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      sheetName: 'ReporteVentas',
      companyName,
      extraHeaderRows: [
        [`Del ${fechas[0].format('DD/MM/YYYY')} al ${fechas[1].format('DD/MM/YYYY')}`],
        [`Agrupado por: ${OPCIONES_AGRUPACION.find((o) => o.value === agrupacion)?.label ?? agrupacion}`],
        ...(producto ? [[`Producto: ${producto}`]] : []),
      ],
      columnHeaders,
      dataRows,
      numericColumns: columnHeaders.map((_, i) => i).filter((i) => i >= inicioNumericos),
    });
  };

  /* ──── Columnas ──── */

  const columnas: ColumnsType<ReporteVentasItem> = [
    {
      title: ETIQUETA_CLAVE[agrupacion],
      dataIndex: 'clave',
      key: 'clave',
      width: 140,
      render: (valor: string) => <Text strong style={{ color: '#556ee6' }}>{valor}</Text>,
    },
    {
      title: ETIQUETA_DESCRIPCION[agrupacion],
      dataIndex: 'descripcion',
      key: 'descripcion',
      ellipsis: true,
    },
    ...(agrupacion === 'PRODUCTO'
      ? [{
          title: 'Producto Control',
          key: 'productoControl',
          width: 200,
          ellipsis: true,
          render: (_: unknown, r: ReporteVentasItem) =>
            r.productoControl ? `${r.productoControl} - ${r.productoControlNombre}` : '—',
        } as ColumnsType<ReporteVentasItem>[number]]
      : []),
    {
      title: 'Cantidad',
      dataIndex: 'cantidad',
      key: 'cantidad',
      width: 110,
      align: 'right',
      render: (valor: number) => formatoMonto(valor),
    },
    {
      title: 'Docs',
      dataIndex: 'documentos',
      key: 'documentos',
      width: 80,
      align: 'right',
    },
    {
      title: 'Ventas',
      dataIndex: 'ventas',
      key: 'ventas',
      width: 130,
      align: 'right',
      render: (valor: number) => formatoMonto(valor),
    },
    {
      title: 'Devoluciones',
      dataIndex: 'devoluciones',
      key: 'devoluciones',
      width: 130,
      align: 'right',
      render: (valor: number) => (
        <Text type={valor > 0 ? 'danger' : undefined}>{valor > 0 ? `(${formatoMonto(valor)})` : formatoMonto(valor)}</Text>
      ),
    },
    {
      title: 'Venta Neta',
      dataIndex: 'ventaNeta',
      key: 'ventaNeta',
      width: 140,
      align: 'right',
      render: (valor: number) => formatoMonto(valor),
    },
    {
      title: 'Costo Ventas',
      dataIndex: 'costoVentas',
      key: 'costoVentas',
      width: 130,
      align: 'right',
      render: (valor: number) => formatoMonto(valor),
    },
    {
      title: 'Costo Devol.',
      dataIndex: 'costoDevoluciones',
      key: 'costoDevoluciones',
      width: 130,
      align: 'right',
      render: (valor: number) => (
        <Text type={valor > 0 ? 'danger' : undefined}>{valor > 0 ? `(${formatoMonto(valor)})` : formatoMonto(valor)}</Text>
      ),
    },
    {
      title: 'Costo Neto',
      dataIndex: 'costo',
      key: 'costo',
      width: 130,
      align: 'right',
      render: (valor: number) => formatoMonto(valor),
    },
    {
      title: 'Margen $',
      dataIndex: 'margen',
      key: 'margen',
      width: 140,
      align: 'right',
      render: (valor: number) => (
        <Text strong type={valor >= 0 ? 'success' : 'danger'}>{formatoMonto(valor)}</Text>
      ),
    },
    {
      title: 'Margen %',
      dataIndex: 'margenPorcentaje',
      key: 'margenPorcentaje',
      width: 110,
      align: 'right',
      render: (valor: number) => (
        <Text strong type={valor >= 0 ? 'success' : 'danger'}>{`${formatoMonto(valor)} %`}</Text>
      ),
    },
    {
      title: 'Costo Est.',
      dataIndex: 'costoEstimado',
      key: 'costoEstimado',
      width: 120,
      align: 'right',
      render: (valor: number) => (valor !== 0 ? <Text type="warning">{formatoMonto(valor)}</Text> : '—'),
    },
    {
      title: 'Venta s/Costo',
      dataIndex: 'ventaSinCosto',
      key: 'ventaSinCosto',
      width: 130,
      align: 'right',
      render: (valor: number) => (valor > 0 ? <Text type="warning">{formatoMonto(valor)}</Text> : formatoMonto(valor)),
    },
  ];

  /* ──── Render ──── */

  const emptyText = (
    <Empty
      description={
        !consultado
          ? 'Seleccione el rango y la agrupación, y presione Consultar'
          : 'No se encontraron ventas para el filtro seleccionado'
      }
    />
  );

  return (
    <>
      {/* ──── Filtros ──── */}
      <Card className="paces-card" style={{ marginBottom: 16 }}>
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
                disabledDate={(current) => current && current.isAfter(dayjs(), 'day')}
                style={{ width: '100%' }}
              />
            </Col>

            <Col xs={24} sm={12} md={6}>
              <div style={{ marginBottom: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>Agrupar Por</Text>
              </div>
              <Select
                value={agrupacion}
                onChange={(valor: AgrupacionVentas) => setAgrupacion(valor)}
                options={OPCIONES_AGRUPACION}
                style={{ width: '100%' }}
              />
            </Col>

            <Col xs={24} sm={12} md={6}>
              <div style={{ marginBottom: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>Producto</Text>
              </div>
              <Input.Search
                placeholder="Código o nombre del producto..."
                allowClear
                onSearch={handleSearchProducto}
                prefix={<SearchOutlined className="paces-text-icon" />}
                style={{ width: '100%' }}
              />
            </Col>
          </Row>

          <Row style={{ marginTop: 16 }}>
            <Col>
              <Space wrap>
                <Button
                  type="primary"
                  icon={<TableOutlined />}
                  onClick={handleConsultar}
                  loading={consultando}
                >
                  Consultar
                </Button>
                <Button
                  icon={<PrinterOutlined />}
                  onClick={handleImprimir}
                  loading={imprimiendo}
                  disabled={consultando || items.length === 0}
                >
                  Imprimir PDF
                </Button>
                <Button
                  icon={<FileExcelOutlined />}
                  onClick={handleExportarExcel}
                  disabled={consultando || items.length === 0}
                />
              </Space>
            </Col>
          </Row>
        </div>
      </Card>

      {/* ──── Resultados ──── */}
      <Spin spinning={consultando}>
        <Card
          className="paces-card-erp"
          style={{ borderRadius: 8, overflow: 'hidden' }}
          styles={{ body: { padding: 0 } }}
        >
          {consultado && items.length > 0 && (
            <>
              <div style={{ padding: '16px 24px 0' }}>
                <Row gutter={[16, 16]}>
                  <Col xs={12} md={4}>
                    <Statistic title="Ventas" value={totales.ventas} precision={2} prefix="RD$" />
                  </Col>
                  <Col xs={12} md={4}>
                    <Statistic
                      title="Devoluciones"
                      value={totales.devoluciones}
                      precision={2}
                      prefix="RD$"
                      valueStyle={{ color: totales.devoluciones > 0 ? '#E05252' : undefined }}
                    />
                  </Col>
                  <Col xs={12} md={4}>
                    <Statistic title="Venta Neta" value={totales.ventaNeta} precision={2} prefix="RD$" />
                  </Col>
                  <Col xs={12} md={4}>
                    <Statistic title="Costo Neto" value={totales.costo} precision={2} prefix="RD$" />
                  </Col>
                  <Col xs={12} md={4}>
                    <Statistic
                      title="Margen $"
                      value={totales.margen}
                      precision={2}
                      prefix="RD$"
                      valueStyle={{ color: totales.margen >= 0 ? '#2BA88C' : '#E05252' }}
                    />
                  </Col>
                  <Col xs={12} md={4}>
                    <Statistic
                      title="Margen %"
                      value={totales.margenPorcentaje}
                      precision={2}
                      suffix="%"
                      valueStyle={{ color: totales.margenPorcentaje >= 0 ? '#2BA88C' : '#E05252' }}
                    />
                  </Col>
                </Row>
                {Math.abs(totales.costoEstimado) > 0.005 && (
                  <Alert
                    style={{ marginTop: 12 }}
                    type="info"
                    showIcon
                    message={`Incluye RD$ ${formatoMonto(totales.costoEstimado)} de costo estimado: líneas sin costo registrado valuadas con el costo actual del producto (PRODSERV.ULT_COSTO).`}
                  />
                )}
                {totales.ventaSinCosto > 0 && (
                  <Alert
                    style={{ marginTop: 12 }}
                    type="warning"
                    showIcon
                    message={`Incluye RD$ ${formatoMonto(totales.ventaSinCosto)} de venta en líneas de producto sin costo registrado: el margen de esas líneas puede estar subestimado.`}
                  />
                )}
              </div>
            </>
          )}
          <Table<ReporteVentasItem>
            className="paces-border-top paces-list-table"
            style={{ marginTop: consultado && items.length > 0 ? 16 : 0 }}
            dataSource={items}
            columns={columnas}
            rowKey={(r) => `${r.clave}-${r.descripcion}`}
            size="small"
            pagination={{ showTotal: (t) => `${t} registros` }}
            scroll={{ x: 1650 }}
            locale={{ emptyText }}
          />
        </Card>
      </Spin>
    </>
  );
};

export default ReporteVentas;
