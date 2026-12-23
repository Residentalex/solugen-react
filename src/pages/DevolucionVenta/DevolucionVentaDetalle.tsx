import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Card, Descriptions, Table, Tabs, Tag, Spin, Button, Space, Row, Col, Divider, Grid, Input, Modal, Typography, Tooltip, Alert, App, DatePicker
} from 'antd';
import type { MenuProps } from 'antd';
import dayjs from 'dayjs';
import ColumnVisibilityToggle from '../../components/ColumnVisibilityToggle';
import type { ColumnConfig } from '../../components/ColumnVisibilityToggle';
import {
  InboxOutlined,
  LockFilled,
  IdcardOutlined,
  PhoneOutlined,
  EnvironmentOutlined,
  FileTextOutlined,
  FileSearchOutlined,
  RollbackOutlined,
  ArrowRightOutlined,
  CalendarOutlined,
  TagOutlined,
  UserOutlined,
  DollarOutlined,
  TeamOutlined,
  PrinterOutlined,
  HistoryOutlined,
} from '@ant-design/icons';
import DetalleToolbar from '../../components/DetalleToolbar';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import { useCompanyStore } from '../../stores/companyStore';
import { useScreenConfig } from '../../hooks/useScreenConfig';
import { apiClient } from '../../api/client';
import { documentoImpresionApi } from '../../api/documentoImpresionApi';
import { devolucionVentaApi } from '../../api/devolucionVentaApi';
import { reportesConfigApi } from '../../api/reportesConfigApi';
import { companiaApi } from '../../api/companiaApi';
import { obtenerLogoEscPosBase64 } from '../../utils/logoEscPos';
import type { DevolucionVentaDTO, AsientoContableDTO } from '../../types/devolucionVenta';
import LogTable from '../../components/LogTable';
import AsientosContableTable from '../../components/AsientosContableTable';
import { useAplicar } from '../../hooks/useAplicar';
import { ModalProgreso } from '../../components/ModalProgreso/ModalProgreso';
import { documentoRelacionApi, type DocumentoRelacionDTO } from '../../api/documentoRelacionApi';
import { obtenerNombreEnumSucursal } from '../../utils/sucursalEnumMapper';

import EntidadCard from '../../components/EntidadCard';
import TotalesCard from '../../components/TotalesCard';
import DocumentosRelacionadosCard from '../../components/DocumentosRelacionadosCard';
import TransaccionesAsociadasCard from '../../components/TransaccionesAsociadasCard';
import ConceptoInfoLabel from '../../components/ConceptoInfoLabel/ConceptoInfoLabel';
import { formatCurrency, formatNumber, toTitleCase, formatDate, extraerMensajeError } from '../../utils/formats';
import { getMonedaSucursalActiva } from '../../utils/moneda';
import { resolveEstado, toEstadoNum, toPeriodoNum } from '../../utils/estadoDocumento';
import ErrorDetalle from '../../components/ErrorDetalle';
import ModalVisorScanner from '../../components/ModalVisorScanner/ModalVisorScanner';
import SucursalField from '../../components/SucursalField';

const { Text } = Typography;

const DETALLE_COLUMNS_CONFIG: ColumnConfig[] = [
  { key: 'codigo', label: 'Código', defaultVisible: true },
  { key: 'articulo', label: 'Artículo', defaultVisible: true },
  { key: 'cantidad', label: 'Cantidad', defaultVisible: true },
  { key: 'devuelto', label: 'Devuelto', defaultVisible: true },
  { key: 'precio', label: 'Precio', defaultVisible: true },
  { key: 'costo', label: 'Costo', defaultVisible: false },
  { key: 'descuento', label: 'Descuento', defaultVisible: true },
  { key: 'subTotal', label: 'SubTotal', defaultVisible: false },
  { key: 'impuestos', label: 'Impuestos', defaultVisible: true },
  { key: 'total', label: 'Total', defaultVisible: true },
  { key: 'factor', label: 'Factor', defaultVisible: false },
];

const DETALLE_DEFAULT_VISIBLE_KEYS = DETALLE_COLUMNS_CONFIG
  .filter((c) => c.defaultVisible !== false)
  .map((c) => c.key);

const LS_DETALLE_VISIBLE_COLUMNS_KEY = 'dev_detalle_visibleColumns';

const DevolucionVentaDetalle: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);

  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const { screenCode, documentCode } = useScreenConfig();

  const [data, setData] = useState<DevolucionVentaDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingError, setLoadingError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [detalleSearch, setDetalleSearch] = useState('');
  const [tieneScan, setTieneScan] = useState<boolean | null>(null);
  const [scannerModalOpen, setScannerModalOpen] = useState(false);
  const [scannerUrl, setScannerUrl] = useState<string | null>(null);
  const [scannerLoading, setScannerLoading] = useState(false);
  const [documentosRelacionados, setDocumentosRelacionados] = useState<DocumentoRelacionDTO[]>([]);
  const [facturaData, setFacturaData] = useState<any>(null);
  // ═══ Carga progresiva: banderas anti doble fetch por sección ═══
  const [detallesCargados, setDetallesCargados] = useState(false);
  const [asientosCargados, setAsientosCargados] = useState(false);
  const [seccionesCargando, setSeccionesCargando] = useState<Set<string>>(new Set());
  const detallesCargadosRef = useRef(false);
  const asientosCargadosRef = useRef(false);
  const monedaDefault = getMonedaSucursalActiva();
  const [modalNDOpen, setModalNDOpen] = useState(false);
  const [generandoND, setGenerandoND] = useState(false);
  const [fechaND, setFechaND] = useState<string>(dayjs().format('YYYY-MM-DDTHH:mm:ss'));
  const [visibleDetalleKeys, setVisibleDetalleKeys] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(LS_DETALLE_VISIBLE_COLUMNS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { /* ignorar */ }
    return DETALLE_DEFAULT_VISIBLE_KEYS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(LS_DETALLE_VISIBLE_COLUMNS_KEY, JSON.stringify(visibleDetalleKeys));
    } catch { /* ignorar */ }
  }, [visibleDetalleKeys]);

  const { message: messageApi } = App.useApp();
  const fechasCierre = useCompanyStore((s) => s.data.fechasCierre);
  const fechasCierreInv = useCompanyStore((s) => s.data.fechasCierreInv);
  const operacion = useAplicar();
  const [operacionTitulo, setOperacionTitulo] = useState('');
  const [sucursalDestino, setSucursalDestino] = useState<number | undefined>(undefined);

  const screens = Grid.useBreakpoint();

  useEffect(() => {
    setActiveModule(screenCode);
    return () => setPageTitleOverride('');
  }, [setActiveModule, setPageTitleOverride]);

  // ===== Cargar documentos relacionados desde DOCUMENTOS_RELACION =====
  useEffect(() => {
    if (!data?.id) return;
    documentoRelacionApi.obtenerPorTransaccion(data.id)
      .then(rel => setDocumentosRelacionados(rel || []))
      .catch(() => {
        setDocumentosRelacionados([]);
      });
  }, [data?.id]);

  const marcarSeccionesCompletas = React.useCallback(() => {
    setDetallesCargados(true);
    setAsientosCargados(true);
  }, []);

  // ═══════════════════════════════════════════════════════════════
  // Carga progresiva: encabezado primero + secciones críticas
  // ═══════════════════════════════════════════════════════════════
  const cargarEncabezado = React.useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadingError(false);
    setFacturaData(null);
    try {
      const res = await devolucionVentaApi.obtenerEncabezado(sucursalActiva, parseInt(id));
      if (!res) {
        messageApi.error('Documento no encontrado en la sucursal seleccionada.');
        setLoadingError(true);
        return;
      }
      setData(prev => ({
        ...(prev ?? {} as DevolucionVentaDTO),
        ...res,
        detalles: prev?.detalles?.length ? prev.detalles : res.detalles,
        asientos: prev?.asientos?.length ? prev.asientos : res.asientos,
      }));
      setPageTitleOverride(`${res.documento.codigo}-${res.noDocumento}`);
      // Verificar factura escaneada
      devolucionVentaApi.verificarScan(sucursalActiva, parseInt(id))
        .then((scanRes) => setTieneScan(scanRes.existe))
        .catch(() => setTieneScan(false));
      // Cargar factura POS asociada
      if (res.factura?.id) {
        setFacturaData(res.factura);
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al cargar el documento');
      messageApi.error(msg);
      setLoadingError(true);
    } finally {
      setLoading(false);
    }
  }, [id, sucursalActiva, setPageTitleOverride]);

  const cargarSeccion = React.useCallback(async (seccion: 'detalles' | 'asientos') => {
    if (!id) return;
    // Guard anti doble fetch ANTES de cualquier setState
    if (
      (seccion === 'detalles' && detallesCargadosRef.current) ||
      (seccion === 'asientos' && asientosCargadosRef.current)
    ) {
      return;
    }
    setSeccionesCargando(prev => new Set(prev).add(seccion));
    try {
      const suc = sucursalActiva;
      const numId = parseInt(id);
      switch (seccion) {
        case 'detalles': {
          const detalles = await devolucionVentaApi.obtenerDetalles(suc, numId);
          setData(prev => (prev ? { ...prev, detalles } : prev));
          setDetallesCargados(true);
          break;
        }
        case 'asientos': {
          const asientos = await devolucionVentaApi.obtenerAsientos(suc, numId);
          setData(prev => (prev ? { ...prev, asientos } : prev));
          setAsientosCargados(true);
          break;
        }
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, `Error al cargar ${seccion}`);
      messageApi.error(msg);
    } finally {
      setSeccionesCargando(prev => {
        const next = new Set(prev);
        next.delete(seccion);
        return next;
      });
    }
  }, [id, sucursalActiva]);

  // Montaje: encabezado primero, luego secciones críticas. Ant Design no dispara
  // onChange con defaultActiveKey, por eso la pestaña por defecto se carga aquí.
  useEffect(() => {
    detallesCargadosRef.current = false;
    asientosCargadosRef.current = false;
    const init = async () => {
      await cargarEncabezado();
      await Promise.all([
        cargarSeccion('detalles'),
        cargarSeccion('asientos'),
      ]);
    };
    init();
    return () => {
      detallesCargadosRef.current = false;
      asientosCargadosRef.current = false;
    };
  }, [cargarEncabezado, cargarSeccion]);

  // Sincronizar refs de banderas para evitar stale closures en cargarSeccion
  useEffect(() => { detallesCargadosRef.current = detallesCargados; }, [detallesCargados]);
  useEffect(() => { asientosCargadosRef.current = asientosCargados; }, [asientosCargados]);

  const handleRefresh = useCallback(() => {
    if (!id) return;
    setFacturaData(null);
    setLoadingError(false);
    devolucionVentaApi.obtenerPorId(sucursalActiva, parseInt(id))
      .then((res) => {
        if (!res) {
          messageApi.error('Documento no encontrado en la sucursal seleccionada.');
          setLoadingError(true);
          return;
        }
        setData(res);
        // Recarga completa: todas las secciones quedan cargadas
        marcarSeccionesCompletas();
        // Calcular balance de asientos contables
        const totalDeb = (res?.asientos || []).reduce((s: number, r: any) =>
          s + ((r.tipoAsiento === 0 || r.tipoAsiento === 'D') ? (r.monto || 0) : 0), 0);
        const totalCred = (res?.asientos || []).reduce((s: number, r: any) =>
          s + ((r.tipoAsiento === 1 || r.tipoAsiento === 'C') ? (r.monto || 0) : 0), 0);
        operacion.setBalanceInfo({ debitos: totalDeb, creditos: totalCred });
        setPageTitleOverride(`${res.documento.codigo}-${res.noDocumento}`);
        // Verificar factura escaneada
        devolucionVentaApi.verificarScan(sucursalActiva, parseInt(id))
          .then((scanRes) => setTieneScan(scanRes.existe))
          .catch(() => setTieneScan(false));
        // Cargar factura POS asociada
        if (res.factura?.id) {
          setFacturaData(res.factura);
        } else {
          setFacturaData(null);
        }
        // Cargar documentos relacionados desde DOCUMENTOS_RELACION
        documentoRelacionApi.obtenerPorTransaccion(parseInt(id))
          .then(rel => setDocumentosRelacionados(rel || []))
          .catch(() => setDocumentosRelacionados([]));
      })
      .catch((err: any) => {
        const msg = extraerMensajeError(err, 'Error al recargar');
        messageApi.error(msg);
        setLoadingError(true);
      })
  }, [id, sucursalActiva, setPageTitleOverride, marcarSeccionesCompletas]);

  const handleGenerarND = useCallback(() => {
    if (!data?.id) return;
    setFechaND(dayjs().format('YYYY-MM-DDTHH:mm:ss'));
    setModalNDOpen(true);
  }, [data]);

  const handleConfirmarGenerarND = useCallback(async () => {
    if (!data?.id) return;
    setGenerandoND(true);
    try {
      const nd = await devolucionVentaApi.generarND(sucursalActiva, [data.id], fechaND);
      messageApi.success(`Nota de Débito ${nd.noDocumento} generada exitosamente`);
      setModalNDOpen(false);
      navigate(`/FNDCLI/${nd.id}`);
    } catch (err: any) {
      const msg = err?.response?.data?.errorMessage || 'Error al generar la Nota de Débito';
      messageApi.error(msg);
    } finally {
      setGenerandoND(false);
    }
  }, [data, sucursalActiva, navigate, fechaND]);

  const handleVerScanner = async () => {
    if (!id) return;
    setScannerLoading(true);
    try {
      const blob = await devolucionVentaApi.descargarScan(sucursalActiva, parseInt(id));
      const url = URL.createObjectURL(blob);
      setScannerUrl(url);
      setScannerModalOpen(true);
    } catch (err: any) {
      messageApi.error('Error al cargar el archivo escaneado');
    } finally {
      setScannerLoading(false);
    }
  };

  // ===== Permisos para pantallas relacionadas =====
  const tienePermisoFPV = React.useMemo(() => {
    const usuario = useAuthStore.getState().usuario;
    if (!usuario) return false;
    const pantalla = usuario.pantallas.find(
      (p) => p.codigo?.toUpperCase() === 'FPV'
    );
    return pantalla?.acciones.includes('VISUALIZAR') ?? false;
  }, []);

  if (loading || (!data && !loadingError)) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" />
        <div style={{ marginTop: 16 }} className="paces-text-secondary">Cargando documento...</div>
      </div>
    );
  }

  if (loadingError && !data) { return <ErrorDetalle rutaVolver="/FDEV" onRecargar={handleRefresh} />; }
  if (!data) return null;

  const isLarge = screens.xxl === true;

  const estadoInfo = resolveEstado(data.estado);
  const esCerrado = toPeriodoNum(data.periodo) === 6;

  // ===== Detalles filtrados por búsqueda =====
  const detallesFiltrados = detalleSearch
    ? (data?.detalles || []).filter((d: any) => {
        const q = detalleSearch.toLowerCase();
        return (
          (d.codigo || '').toLowerCase().includes(q) ||
          (d.articulo || '').toLowerCase().includes(q) ||
          (d.referencia || '').toLowerCase().includes(q)
        );
      })
    : (data?.detalles || []);

  // ===== Totales de detalles filtrados =====
  const totalesDetalles = detallesFiltrados.reduce(
    (acc, item: any) => ({
      cantidad: acc.cantidad + (item.cantidad || 0),
      devuelto: acc.devuelto + (item.devuelto || 0),
      subTotal: acc.subTotal + (item.subTotal || 0),
      descuento: acc.descuento + (item.descuento || 0),
      impuestos: acc.impuestos + (item.impuestos || 0),
      total: acc.total + (item.total || 0),
    }),
    { cantidad: 0, devuelto: 0, subTotal: 0, descuento: 0, impuestos: 0, total: 0 }
  );

  const detalleColumns = [
    {
      title: 'Código',
      key: 'codigo',
      width: 100,
      fixed: 'left' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: any) => (
        <div style={{ fontSize: 13 }}>
          <div>{record.codigo || '-'}</div>
          {record.referencia && (
            <Tooltip title={record.referencia}>
              <div className="paces-text-secondary" style={{ fontSize: 11, lineHeight: 1.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>
                {record.referencia}
              </div>
            </Tooltip>
          )}
        </div>
      ),
    },
    {
      title: 'Artículo',
      key: 'articulo',
      ellipsis: true,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: any) => (
        <div style={{ fontSize: 13 }}>
          <div>{toTitleCase(record.articulo || '')}</div>
          <div className="paces-text-secondary" style={{ fontSize: 11, lineHeight: 1.5, display: 'flex', justifyContent: 'space-between' }}>
            {record.familia?.nombre ? <Tag style={{ fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>{toTitleCase(record.familia.nombre)}</Tag> : null}
            {record.fechaVencimiento && <span>V: {formatDate(record.fechaVencimiento)}</span>}
          </div>
        </div>
      ),
    },
    {
      title: 'Cantidad',
      key: 'cantidad',
      width: 110,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: any) => (
        <div>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{formatNumber(record.cantidad || 0)}</div>
          {record.medida?.nombre && (
            <Tooltip title={record.medida.nombre}>
              <div className="paces-text-secondary" style={{ fontSize: 11, lineHeight: 1.5, textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {record.medida.nombre}
              </div>
            </Tooltip>
          )}
        </div>
      ),
    },
    {
      title: 'Devuelto',
      key: 'devuelto',
      width: 110,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: any) => (
        <div>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{formatNumber(record.devuelto ?? 0)}</div>
          {record.medida?.nombre && (
            <Tooltip title={record.medida.nombre}>
              <div className="paces-text-secondary" style={{ fontSize: 11, lineHeight: 1.5, textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {record.medida.nombre}
              </div>
            </Tooltip>
          )}
        </div>
      ),
    },
    {
      title: 'Precio',
      dataIndex: 'precio',
      key: 'precio',
      width: 110,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['md' as const, 'lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: any) => {
        const pctDesc = Number(record.porcentajeDescuento) || 0;
        const factor = Number(record.medida?.factor) || 1;
        const precioBase = Number(record.precio) || 0;
        const precioConDescuento = precioBase - ((precioBase * pctDesc) / 100);
        const precioUnitario = precioConDescuento / factor;
        return (
          <div>
            <div>{formatNumber(precioBase)}</div>
            <div style={{ fontSize: 11, lineHeight: 1.5, color: '#999' }}>
              {formatNumber(precioUnitario)} × {factor}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Costo',
      dataIndex: 'costo',
      key: 'costo',
      width: 110,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['md' as const, 'lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: any) => {
        const costoBase = Number(record.costo) || 0;
        const pctDesc = Number(record.porcentajeDescuento) || 0;
        const factor = Number(record.medida?.factor) || 1;
        const costoConDescuento = costoBase - ((costoBase * pctDesc) / 100);
        const costoUnitario = costoConDescuento / factor;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div>{formatNumber(costoBase)}</div>
            <div style={{ fontSize: 11, lineHeight: 1.5, color: '#999', marginTop: 'auto' }}>
              {formatNumber(costoUnitario)} × {factor}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Descuento',
      key: 'descuento',
      width: 100,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: any) => (
        <div>
          <div>{formatNumber(record.porcentajeDescuento || 0)}%</div>
          <div className="paces-text-secondary" style={{ fontSize: 12, lineHeight: 1.5, marginTop: 2 }}>
            {formatNumber(record.descuento || 0)}
          </div>
        </div>
      ),
    },
    {
      title: 'SubTotal',
      dataIndex: 'subTotal',
      key: 'subTotal',
      width: 110,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: any) => (
        <div>
          <div>{formatNumber(record.subTotal || 0)}</div>
          <div style={{ fontSize: 11, lineHeight: 1.5 }}>&nbsp;</div>
        </div>
      ),
    },
    {
      title: 'Impuestos',
      key: 'impuestos',
      width: 140,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: any) => (
        <div>
          <div>{formatNumber(record.impuestos || 0)}</div>
          {record.impuesto?.nombre && (
            <Tooltip title={record.impuesto.nombre}>
              <div className="paces-text-secondary" style={{ fontSize: 12, lineHeight: 1.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {toTitleCase(record.impuesto.nombre)}
              </div>
            </Tooltip>
          )}
        </div>
      ),
    },
    {
      title: 'Total',
      dataIndex: 'total',
      key: 'total',
      width: 100,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top', paddingRight: 16 } }),
      onHeaderCell: () => ({ style: { paddingRight: 16 } }),
      render: (_: any, record: any) => (
        <div>
          <Text strong>{formatNumber(record.total || 0)}</Text>
          <div style={{ fontSize: 11, lineHeight: 1.5 }}>&nbsp;</div>
        </div>
      ),
    },
    {
      title: 'Factor',
      dataIndex: 'medida.factor',
      key: 'factor',
      width: 80,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: any) => (
        <div>{formatNumber(record.medida?.factor || 1)}</div>
      ),
    },
  ];

  const detalleColumnsFiltered = detalleColumns.filter(
    (col) => col.key === 'codigo' || visibleDetalleKeys.includes(col.key as string)
  );

  // Columnas realmente renderizadas por la tabla: ademas del filtro por
  // `visibleDetalleKeys` (detalleColumnsFiltered), antd oculta columnas con
  // `responsive` segun el breakpoint activo. Replicamos esa regla para que el
  // <tfoot> del summary cubra EXACTAMENTE las mismas columnas que thead/tbody
  // y no introduzca columnas extra (causa raiz del ancho cortado).
  const columnasVisiblesTabla = detalleColumnsFiltered.filter((col: any) => {
    if (!col.responsive) return true;
    return col.responsive.some((bp: string) => screens[bp as keyof typeof screens]);
  });

  // Genera la fila "Totales" del summary alineada 1:1 con columnasVisiblesTabla.
  // Usa un contador incremental en lugar de indices hardcodeados para que el
  // numero de columnas cubiertas por el tfoot sea SIEMPRE igual al de la tabla.
  const renderSummaryTotales = () => {
    const articuloVisible = columnasVisiblesTabla.some((c: any) => c.key === 'articulo');
    const celdas: React.ReactNode[] = [];
    let indice = 0;
    columnasVisiblesTabla.forEach((col: any) => {
      const key = col.key as string;
      switch (key) {
        case 'codigo': {
          celdas.push(
            <Table.Summary.Cell key={key} index={indice} colSpan={articuloVisible ? 2 : 1}>
              <Text strong style={{ paddingLeft: 8 }}>Totales</Text>
            </Table.Summary.Cell>
          );
          indice += articuloVisible ? 2 : 1;
          break;
        }
        case 'articulo':
          // Cubierta por el colSpan de `codigo`.
          break;
        case 'cantidad':
          celdas.push(
            <Table.Summary.Cell key={key} index={indice} align="right">
              {formatNumber(totalesDetalles.cantidad)}
            </Table.Summary.Cell>
          );
          indice += 1;
          break;
        case 'devuelto':
          celdas.push(
            <Table.Summary.Cell key={key} index={indice} align="right">
              {formatNumber(totalesDetalles.devuelto)}
            </Table.Summary.Cell>
          );
          indice += 1;
          break;
        case 'descuento':
          celdas.push(
            <Table.Summary.Cell key={key} index={indice} align="right">
              {formatNumber(totalesDetalles.descuento)}
            </Table.Summary.Cell>
          );
          indice += 1;
          break;
        case 'subTotal':
          celdas.push(
            <Table.Summary.Cell key={key} index={indice} align="right">
              {formatNumber(totalesDetalles.subTotal)}
            </Table.Summary.Cell>
          );
          indice += 1;
          break;
        case 'impuestos':
          celdas.push(
            <Table.Summary.Cell key={key} index={indice} align="right">
              {formatNumber(totalesDetalles.impuestos)}
            </Table.Summary.Cell>
          );
          indice += 1;
          break;
        case 'total':
          celdas.push(
            <Table.Summary.Cell key={key} index={indice} align="right">
              <Text strong style={{ color: 'var(--paces-primary)' }}>{formatNumber(totalesDetalles.total)}</Text>
            </Table.Summary.Cell>
          );
          indice += 1;
          break;
        default:
          // precio, costo, factor, etc.: celda vacia para mantener la alineacion.
          celdas.push(
            <Table.Summary.Cell key={key} index={indice} />
          );
          indice += 1;
          break;
      }
    });
    return (
      <Table.Summary fixed="bottom">
        <Table.Summary.Row style={{ fontWeight: 600, backgroundColor: '#fafafa' }}>
          {celdas}
        </Table.Summary.Row>
      </Table.Summary>
    );
  };

  // asientoColumns reemplazado por AsientosContableTable compartido

  // ===== Handlers de acciones de estado =====
  const handleDesaplicar = async () => {
    if (!id || !data) return;
    setSaving(true);
    try {
      const origen = obtenerNombreEnumSucursal(data.codigoSucursal || String(sucursalActiva));
      const documento = `${data.documento.codigo}-${data.noDocumento}`;
      await devolucionVentaApi.desaplicar(sucursalActiva, documento);
      messageApi.success('Documento desaplicado exitosamente');
      handleRefresh();
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al desaplicar');
      messageApi.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleAplicar = () => {
    if (!id) return;

    setOperacionTitulo(`Aplicando DEV-${data?.noDocumento || id}`);
    operacion.ejecutar(
      `/DEV/${sucursalActiva}/aplicar/${id}`,
      handleRefresh
    );
  };

  const handleAnular = async () => {
    if (!data) return;
    setSaving(true);
    try {
      await devolucionVentaApi.anular(sucursalActiva, data as any);
      messageApi.success('Documento anulado exitosamente');
      const res = await devolucionVentaApi.obtenerPorId(sucursalActiva, parseInt(id!));
      setData(res);
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al anular');
      messageApi.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handlePostear = () => {
    if (!data) return;
    setOperacionTitulo(`Posteando DEV-${data?.noDocumento || id}`);
    operacion.ejecutar(
      `/DEV/${sucursalActiva}/postear`,
      handleRefresh,
      data
    );
  };

  const handleRevisado = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await devolucionVentaApi.revisado(sucursalActiva, parseInt(id));
      messageApi.success('Documento marcado como revisado');
      const res = await devolucionVentaApi.obtenerPorId(sucursalActiva, parseInt(id!));
      setData(res);
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al marcar revisado');
      messageApi.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleReversar = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await devolucionVentaApi.reversar(sucursalActiva, parseInt(id));
      messageApi.success('Documento reversado exitosamente');
      const res = await devolucionVentaApi.obtenerPorId(sucursalActiva, parseInt(id!));
      setData(res);
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al reversar');
      messageApi.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handlePrintTicket = async () => {
    if (!id || !data) return;
    setImprimiendo(true);
    try {
      // Marcar como impreso es best-effort: no bloquea la impresion fisica.
      await documentoImpresionApi.marcarImpreso('DEV', sucursalActiva, parseInt(id)).catch(
        (errImprimir: any) => {
          console.warn('No se pudo marcar como impreso:', errImprimir?.response?.data?.errorMessage || errImprimir?.message);
        }
      );

      // Plantilla ESC/POS asignada al documento DEV via /reportes/config.
      const plantilla = await reportesConfigApi.obtenerPorEntdoc('DEV');
      if (!plantilla) {
        messageApi.error('No hay plantilla ESC/POS asignada al documento DEV.');
        return;
      }

      // El logo se rasteriza en el navegador (canvas) y viaja como comando ESC/POS en base64;
      // el servicio lo antepone a los bytes generados por el formateador.
      const logoEscPosBase64 = await obtenerLogoEscPosBase64(plantilla.config?.logo);

      // Datos de la compañía para el encabezado de la plantilla. La sucursal del
      // documento (EntidadDTO) no trae rnc/fax/slogan, por lo que la fuente
      // principal es companiaApi (mismo enfoque que NotaCreditoDetalle).
      let companyInfo = { nombre: '', direccion: '', telefono: '', rnc: '', fax: '', slogan: '' };
      try {
        const lista = await companiaApi.obtenerTodas(sucursalActiva);
        if (lista.length > 0) {
          companyInfo = {
            nombre: lista[0].nombre ?? '',
            direccion: lista[0].direccion ?? '',
            telefono: lista[0].telefono ?? '',
            rnc: lista[0].rnc ?? '',
            fax: lista[0].fax ?? '',
            slogan: lista[0].slogan ?? '',
          };
        }
      } catch {
        const sucursales = useAuthStore.getState().sucursalesPermitidas;
        companyInfo.nombre = sucursales.find((sp) => sp.sucursal === sucursalActiva)?.nombre || '';
      }

      // Obtener el payload serializado que el frontend enviara directamente
      // al servicio local Solugen.Impresion.Service de la maquina cliente.
      // Ya no pasa por localhost:5010 en el backend.
      const payload = await reportesConfigApi.obtenerPayloadImpresion(plantilla.plantillaId, {
        tipoDoc: 'TICKET_NC',
        data,
        company: companyInfo,
        logoEscPosBase64: logoEscPosBase64 || undefined,
        feedLines: 3,
        cut: true,
        copias: 1,
      });

      // URL del servicio local de impresion.
      // Se lee de VITE_IMPRESSION_SERVICE_URL o usa el default http://localhost:5010/imprimir
      // En produccion debe configurarse el dominio del servicio (ej: https://genesis.ade.com/imprimir)
      const servicioLocalUrl = import.meta.env.VITE_IMPRESSION_SERVICE_URL || 'http://localhost:5010/imprimir';
      const resultado = await reportesConfigApi.imprimirLocal(payload, servicioLocalUrl);
      if (resultado.ok) {
        messageApi.success(`Ticket enviado a la impresora`);
      } else {
        messageApi.error(resultado.error ?? 'Error al imprimir: el servicio local no respondio');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.errorMessage || err?.response?.data?.ErrorMessage || 'Error al imprimir el ticket';
      messageApi.error(msg);
    } finally {
      setImprimiendo(false);
    }
  };

  const imprimirPDF = async () => {
    if (!id) return;
    setImprimiendo(true);
    try {
      try {
        await documentoImpresionApi.marcarImpreso('DEV', sucursalActiva, parseInt(id));
      } catch (errImprimir: any) {
        messageApi.error(errImprimir?.response?.data?.errorMessage || errImprimir?.response?.data?.ErrorMessage || 'Error al marcar el documento como impreso');
        return;
      }
      const res = await apiClient.get('/reportes/facturacion/devolucion', {
        responseType: 'blob',
      });

      const blobUrl = URL.createObjectURL(res.data);
      window.open(blobUrl, '_blank');
    } catch {
      messageApi.error('Error al generar el PDF');
    } finally {
      setImprimiendo(false);
    }
  };

  const printMenuItems: MenuProps['items'] = [
    { key: 'ticket', label: 'Ticket' },
    { key: 'devolucion', label: 'Devolución' },
  ];

  const handlePrintMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'ticket') {
      handlePrintTicket();
    } else if (key === 'devolucion') {
      imprimirPDF();
    }
  };

  return (
    <div>
      {loadingError && (
        <Alert
          message="Error al cargar detalle de devolución de venta"
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          action={
            <Button size="small" onClick={handleRefresh}>
              Reintentar
            </Button>
          }
        />
      )}
      <DetalleToolbar
        modulo="FDEV"
        estado={data.estado}
        periodo={data.periodo}
        revisado={data.revisado}
        saving={saving}
        imprimiendo={imprimiendo}
        operacionLoading={operacion?.loading}
        onVolver={() => navigate(-1)}
        showImprimir={false}
        onEditar={() => navigate(`/FDEV/${id}/editar`)}
        onAplicar={handleAplicar}
        onAnular={handleAnular}
        onPostear={handlePostear}
        onRevisado={handleRevisado}
        onDesaplicar={handleDesaplicar}
        onReversar={handleReversar}
        extraAcciones={[
          {
            key: 'imprimir',
            label: 'Imprimir',
            icon: <PrinterOutlined />,
            soloIcono: true,
            tooltip: 'Imprimir',
            loading: imprimiendo,
            permiso: { codigoPantalla: 'FDEV', accion: 'IMPRIMIR' },
            menu: { items: printMenuItems, onClick: handlePrintMenuClick },
          },
          ...((data?.transaccionesAsociadas?.length ?? 0) === 0 &&
            (toEstadoNum(data.estado) === 1 || toEstadoNum(data.estado) === 2) ? [{
            key: 'generar-nd',
            label: 'Generar ND',
            icon: <FileTextOutlined />,
            tipo: 'primary' as const,
            onClick: handleGenerarND,
            permiso: { permisoEspecial: 'pe_generar_ndcli' },
          }] : []),
        ]}
      />

      {isLarge ? (
        /* === DESKTOP LAYOUT (≥ lg) === */
        <Row gutter={16}>
          <Col xxl={18}>
            <Card className="paces-card" size="small" title={
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 16, fontWeight: 600 }}>
                    Datos Generales
                  </span>
                  <Space>
                    {esCerrado && (
  <Tooltip title="Período contable cerrado">
    <LockFilled style={{ marginLeft: 4, fontSize: 14, color: '#595959' }} />
  </Tooltip>
)}
                    <Tag color={estadoInfo.color}>{estadoInfo.label}</Tag>
                    {tieneScan === true && (
                      <Tooltip title="Ver documento escaneado">
                        <Tag
                          icon={<FileTextOutlined />}
                          color="success"
                          style={{ cursor: 'pointer' }}
                          onClick={handleVerScanner}
                        />
                      </Tooltip>
                    )}
                    {tieneScan === false && <Tag icon={<FileSearchOutlined />} color="warning" />}
                  </Space>
                </div>
              }
              style={{ marginBottom: 16 }}
            >
              <Descriptions bordered size="small" column={3} styles={{ content: { background: 'transparent' } }}>
                <Descriptions.Item label="Factura Ref.:">
                  {data.factura?.documento?.codigo ? `${data.factura.documento.codigo}-${data.factura.noDocumento}` : '-'}
                </Descriptions.Item>
                <Descriptions.Item label="Concepto:">
                  {data.concepto?.codigo ? `${data.concepto.codigo} - ${toTitleCase(data.concepto.nombre || '')}` : toTitleCase(data.concepto?.nombre || '-')}
                  <ConceptoInfoLabel concepto={data.concepto} />
                </Descriptions.Item>
                <Descriptions.Item label="Tipo:">{(data as any).tipo?.codigo ? `${(data as any).tipo.codigo} - ${toTitleCase((data as any).tipo.nombre || '')}` : '-'}</Descriptions.Item>
                <Descriptions.Item label="Fecha Doc.:">
                  {formatDate(data.fechaDocumento)}
                </Descriptions.Item>
                <Descriptions.Item label="Cliente:">
                  {toTitleCase(data.cliente?.nombre || data.entidad?.nombre || '-')}
                </Descriptions.Item>
                <Descriptions.Item label="NCF:">
                  {data.ncf || '-'}
                </Descriptions.Item>
                <Descriptions.Item label="Fecha Factura:">
                  {data.factura?.fechaDocumento ? formatDate(data.factura.fechaDocumento) : '-'}
                </Descriptions.Item>
                <Descriptions.Item label="Almacén:">
                  {toTitleCase(data.almacen?.nombre || '-')}
                </Descriptions.Item>
                <Descriptions.Item label="Sucursal:">
                  <SucursalField codigoSucursal={data.codigoSucursal} sucursal={data.sucursal} />
                </Descriptions.Item>
                <Descriptions.Item label="Nota:" span={3}>
                  <span className="paces-nota-memo">{data.nota || '-'}</span>
                </Descriptions.Item>
              </Descriptions>
            </Card>

            <Tabs
              defaultActiveKey="detalles"
              type="card"
              onChange={(key) => {
                // Secciones perezosas bajo demanda con guards anti doble fetch
                if (key === 'detalles') cargarSeccion('detalles');
                if (key === 'asientos') cargarSeccion('asientos');
              }}
              tabBarExtraContent={
                <Space>
                  <Input.Search
                    placeholder="Buscar detalle..."
                    allowClear
                    style={{ width: 320 }}
                    onSearch={(value) => setDetalleSearch(value)}
                    onChange={(e) => { if (!e.target.value) setDetalleSearch(''); }}
                  />
                  <ColumnVisibilityToggle
                    columns={DETALLE_COLUMNS_CONFIG}
                    visibleKeys={visibleDetalleKeys}
                    onChange={setVisibleDetalleKeys}
                    iconOnly
                  />
                </Space>
              }
              items={[
                {
                  key: 'detalles',
                  icon: <InboxOutlined />, label: `Productos/Servicios (${detallesFiltrados.length}${detalleSearch ? `/${data.detalles?.length || 0}` : ''})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('detalles')} tip="Cargando detalles...">
                      <div style={{ minHeight: 220 }}>
                        <Table
                          dataSource={detallesFiltrados}
                          columns={detalleColumnsFiltered}
                          rowKey={(r: any, i?: number) => r.id || i}
                          size="small"
                          pagination={false}
                          scroll={{ x: 1100 }}
                          summary={renderSummaryTotales}
                        />
                      </div>
                    </Spin>
                  ),
                },
                {
                  key: 'asientos',
                  label: `Asientos (${data.asientos?.length || 0})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('asientos')} tip="Cargando asientos...">
                      <div style={{ minHeight: 220 }}>
                        <AsientosContableTable asientos={data.asientos || []} scroll={{ x: 900 }} />
                      </div>
                    </Spin>
                  ),
                },
                {
                  key: 'historial',
                  icon: <HistoryOutlined />, label: `Historial (${data.logs?.length || 0})`,
                  children: (
                    <LogTable dataSource={data.logs || []} scroll={{ x: 900 }} />
                  ),
                },
                {
                  key: 'consumo',
                  label: `Consumido en (${data.transaccionesAsociadas?.length || 0})`,
                  children: (
                    <TransaccionesAsociadasCard documentos={data.transaccionesAsociadas || []}
                      onDocumentoClick={(doc) => {
                        const docStr = doc.documento || '';
                        const tipo = (docStr.split('-')[0] || '').toUpperCase();
                        const rutas: Record<string, string> = { PV: '/FPV', DEV: '/FDEV', NC: '/FNC', ND: '/FND' };
                        const ruta = rutas[tipo];
                        if (ruta && doc.id) navigate(`${ruta}/${doc.id}`);
                      }}
                    />
                  ),
                },
              ]}
            />
          </Col>

          <Col xxl={6}>
            <EntidadCard entidad={data.cliente} entidadSecundaria={data.entidad} fallbackTitulo="Cliente" />
            <TotalesCard subTotal={data.subTotal} descuento={data.descuento} impuestos={data.impuestos} total={data.total} alignRight={false}
              monedaSimbolo={data.moneda?.simbolo || monedaDefault.simbolo}
              monedaNombre={data.moneda?.nombre || monedaDefault.nombre}
              tasa={data.tasa ?? 1}
            />
            {facturaData && (
              <Card
                title={
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 16, fontWeight: 600 }}>Factura Asociada</span>
                    {facturaData.documento?.codigo && (
                      <Tag color="blue" style={{ marginLeft: 8, fontWeight: 400 }}>
                        {facturaData.documento.codigo === 'PV' ? 'Punto de Venta' : facturaData.documento.codigo}
                      </Tag>
                    )}
                  </div>
                }
                className="paces-card"
                style={{ marginBottom: 16 }}
              >
                <div
                  onClick={tienePermisoFPV ? () => navigate(`/FPV/${facturaData.id}`) : undefined}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    background: 'rgba(85, 110, 230, 0.06)', borderRadius: 6,
                    padding: '10px 12px', marginBottom: 12,
                    cursor: tienePermisoFPV ? 'pointer' : 'default',
                    transition: 'background 0.15s ease',
                  }}
                  onMouseEnter={tienePermisoFPV ? (e) => { (e.currentTarget as HTMLDivElement).style.background = 'rgba(85, 110, 230, 0.12)'; } : undefined}
                  onMouseLeave={tienePermisoFPV ? (e) => { (e.currentTarget as HTMLDivElement).style.background = 'rgba(85, 110, 230, 0.06)'; } : undefined}
                >
                  <FileTextOutlined style={{ color: '#556ee6', fontSize: 16, flexShrink: 0 }} />
                  <span style={{ fontSize: 14, fontWeight: 600, color: tienePermisoFPV ? '#556ee6' : '#262626', flex: 1 }}>
                    {facturaData.documento?.codigo}-{facturaData.noDocumento}
                  </span>
                  {facturaData.turno && <Tag style={{ background: '#d9d9d9', borderColor: '#d9d9d9', color: '#595959', marginRight: 4, flexShrink: 0 }}>Turno {facturaData.turno}</Tag>}
                  {tienePermisoFPV && <ArrowRightOutlined style={{ color: '#556ee6', fontSize: 12 }} />}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 13 }}>
                    <CalendarOutlined style={{ color: '#556ee6', marginRight: 8 }} />
                    {formatDate(facturaData.fechaDocumento)}
                  </div>
                  {facturaData.ncf && (
                    <div style={{ fontSize: 13 }}>
                      <TagOutlined style={{ color: '#556ee6', marginRight: 8 }} />
                      {facturaData.ncf}
                    </div>
                  )}
                  {facturaData.cliente?.nombre && (
                    <div style={{ fontSize: 13 }}>
                      <UserOutlined style={{ color: '#556ee6', marginRight: 8 }} />
                      {toTitleCase(facturaData.cliente.nombre)}
                    </div>
                  )}
                  <div style={{ fontSize: 13 }}>
                    <DollarOutlined style={{ color: '#556ee6', marginRight: 8 }} />
                    <span style={{ fontWeight: 600, color: '#262626' }}>{formatCurrency(facturaData.total)}</span>
                  </div>
                  {facturaData.cajero && (
                    <div style={{ fontSize: 13, color: '#595959' }}>
                      <TeamOutlined style={{ color: '#8c8c8c', marginRight: 8 }} />
                      {facturaData.cajero}
                    </div>
                  )}
                </div>
              </Card>
            )}

          </Col>
        </Row>
      ) : (
        /* === MOBILE LAYOUT (< lg) === */
        <div>
          <Card className="paces-card" size="small" title={
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 16, fontWeight: 600 }}>
                    Datos Generales
                  </span>
                  <Space>
                    {esCerrado && (
  <Tooltip title="Período contable cerrado">
    <LockFilled style={{ marginLeft: 4, fontSize: 14, color: '#595959' }} />
  </Tooltip>
)}
                    <Tag color={estadoInfo.color}>{estadoInfo.label}</Tag>
                    {tieneScan === true && (
                      <Tooltip title="Ver documento escaneado">
                        <Tag
                          icon={<FileTextOutlined />}
                          color="success"
                          style={{ cursor: 'pointer' }}
                          onClick={handleVerScanner}
                        />
                      </Tooltip>
                    )}
                    {tieneScan === false && <Tag icon={<FileSearchOutlined />} color="warning" />}
                  </Space>
                </div>
              }
              style={{ marginBottom: 16 }}
            >
              <Descriptions bordered size="small" column={1} styles={{ content: { background: 'transparent' } }}>
                <Descriptions.Item label="Factura Ref.:">
                  {data.factura?.documento?.codigo ? `${data.factura.documento.codigo}-${data.factura.noDocumento}` : '-'}
                </Descriptions.Item>
                <Descriptions.Item label="Concepto:">
                  {data.concepto?.codigo ? `${data.concepto.codigo} - ${toTitleCase(data.concepto.nombre || '')}` : toTitleCase(data.concepto?.nombre || '-')}
                  <ConceptoInfoLabel concepto={data.concepto} />
                </Descriptions.Item>
                <Descriptions.Item label="Tipo:">{(data as any).tipo?.codigo ? `${(data as any).tipo.codigo} - ${toTitleCase((data as any).tipo.nombre || '')}` : '-'}</Descriptions.Item>
                <Descriptions.Item label="Fecha Doc.:">
                  {formatDate(data.fechaDocumento)}
                </Descriptions.Item>
                <Descriptions.Item label="Cliente:">
                  {toTitleCase(data.cliente?.nombre || data.entidad?.nombre || '-')}
                </Descriptions.Item>
                <Descriptions.Item label="NCF:">
                  {data.ncf || '-'}
                </Descriptions.Item>
                <Descriptions.Item label="Fecha Factura:">
                  {data.factura?.fechaDocumento ? formatDate(data.factura.fechaDocumento) : '-'}
                </Descriptions.Item>
                <Descriptions.Item label="Almacén:">
                  {toTitleCase(data.almacen?.nombre || '-')}
                </Descriptions.Item>
                <Descriptions.Item label="Sucursal:">
                  <SucursalField codigoSucursal={data.codigoSucursal} sucursal={data.sucursal} />
                </Descriptions.Item>
                <Descriptions.Item label="Nota:">
                  <span className="paces-nota-memo">{data.nota || '-'}</span>
                </Descriptions.Item>
              </Descriptions>
            </Card>

            <Tabs
              defaultActiveKey="detalles"
            type="card"
            onChange={(key) => {
              // Secciones perezosas bajo demanda con guards anti doble fetch
              if (key === 'detalles') cargarSeccion('detalles');
              if (key === 'asientos') cargarSeccion('asientos');
            }}
            tabBarExtraContent={
              <Space>
                <Input.Search
                  placeholder="Buscar detalle..."
                  allowClear
                  style={{ width: 320 }}
                  onSearch={(value) => setDetalleSearch(value)}
                  onChange={(e) => { if (!e.target.value) setDetalleSearch(''); }}
                />
                <ColumnVisibilityToggle
                  columns={DETALLE_COLUMNS_CONFIG}
                  visibleKeys={visibleDetalleKeys}
                  onChange={setVisibleDetalleKeys}
                  iconOnly
                />
              </Space>
            }
            items={[
              {
                key: 'detalles',
                icon: <InboxOutlined />, label: `Productos/Servicios (${detallesFiltrados.length}${detalleSearch ? `/${data.detalles?.length || 0}` : ''})`,
                children: (
                  <Spin spinning={seccionesCargando.has('detalles')} tip="Cargando detalles...">
                    <div style={{ minHeight: 220 }}>
                      <Table
                        dataSource={detallesFiltrados}
                        columns={detalleColumnsFiltered}
                        rowKey={(r: any, i?: number) => r.id || i}
                        size="small"
                        pagination={false}
                        scroll={{ x: 1100 }}
                        summary={renderSummaryTotales}
                      />
                    </div>
                  </Spin>
                ),
              },
              {
                key: 'asientos',
                label: `Asientos (${data.asientos?.length || 0})`,
                children: (
                  <Spin spinning={seccionesCargando.has('asientos')} tip="Cargando asientos...">
                    <div style={{ minHeight: 220 }}>
                      <AsientosContableTable asientos={data.asientos || []} scroll={{ x: 900 }} />
                    </div>
                  </Spin>
                ),
              },
              {
                key: 'historial',
                icon: <HistoryOutlined />, label: `Historial (${data.logs?.length || 0})`,
                children: (
                  <LogTable dataSource={data.logs || []} scroll={{ x: 900 }} />
                ),
              },
              {
                key: 'consumo',
                label: `Consumido en (${data.transaccionesAsociadas?.length || 0})`,
                children: (
                  <TransaccionesAsociadasCard documentos={data.transaccionesAsociadas || []}
                    onDocumentoClick={(doc) => {
                      const docStr = doc.documento || '';
                      const tipo = (docStr.split('-')[0] || '').toUpperCase();
                      const rutas: Record<string, string> = { PV: '/FPV', DEV: '/FDEV', NC: '/FNC', ND: '/FND' };
                      const ruta = rutas[tipo];
                      if (ruta && doc.id) navigate(`${ruta}/${doc.id}`);
                    }}
                  />
                ),
              },
            ]}
          />

          <div style={{ marginTop: 24 }}>
            <TotalesCard subTotal={data.subTotal} descuento={data.descuento} impuestos={data.impuestos} total={data.total} alignRight={true}
              monedaSimbolo={data.moneda?.simbolo || monedaDefault.simbolo}
              monedaNombre={data.moneda?.nombre || monedaDefault.nombre}
              tasa={data.tasa ?? 1}
            />

          {facturaData && (
            <Card
              title={
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 16, fontWeight: 600 }}>Factura Asociada</span>
                  {facturaData.documento?.codigo && (
                    <Tag color="blue" style={{ marginLeft: 8, fontWeight: 400 }}>
                      {facturaData.documento.codigo === 'PV' ? 'Punto de Venta' : facturaData.documento.codigo}
                    </Tag>
                  )}
                </div>
              }
              className="paces-card"
              style={{ marginBottom: 16 }}
            >
              <div
                onClick={tienePermisoFPV ? () => navigate(`/FPV/${facturaData.id}`) : undefined}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  background: 'rgba(85, 110, 230, 0.06)', borderRadius: 6,
                  padding: '10px 12px', marginBottom: 12,
                  cursor: tienePermisoFPV ? 'pointer' : 'default',
                  transition: 'background 0.15s ease',
                }}
                onMouseEnter={tienePermisoFPV ? (e) => { (e.currentTarget as HTMLDivElement).style.background = 'rgba(85, 110, 230, 0.12)'; } : undefined}
                onMouseLeave={tienePermisoFPV ? (e) => { (e.currentTarget as HTMLDivElement).style.background = 'rgba(85, 110, 230, 0.06)'; } : undefined}
              >
                <FileTextOutlined style={{ color: '#556ee6', fontSize: 16, flexShrink: 0 }} />
                <span style={{ fontSize: 14, fontWeight: 600, color: tienePermisoFPV ? '#556ee6' : '#262626', flex: 1 }}>
                  {facturaData.documento?.codigo}-{facturaData.noDocumento}
                </span>
                {facturaData.turno && <Tag style={{ background: '#d9d9d9', borderColor: '#d9d9d9', color: '#595959', marginRight: 4, flexShrink: 0 }}>Turno {facturaData.turno}</Tag>}
                {tienePermisoFPV && <ArrowRightOutlined style={{ color: '#556ee6', fontSize: 12 }} />}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 13 }}>
                  <CalendarOutlined style={{ color: '#556ee6', marginRight: 8 }} />
                  {formatDate(facturaData.fechaDocumento)}
                </div>
                {facturaData.ncf && (
                  <div style={{ fontSize: 13 }}>
                    <TagOutlined style={{ color: '#556ee6', marginRight: 8 }} />
                    {facturaData.ncf}
                  </div>
                )}
                {facturaData.cliente?.nombre && (
                  <div style={{ fontSize: 13 }}>
                    <UserOutlined style={{ color: '#556ee6', marginRight: 8 }} />
                    {toTitleCase(facturaData.cliente.nombre)}
                  </div>
                )}
                <div style={{ fontSize: 13 }}>
                  <DollarOutlined style={{ color: '#556ee6', marginRight: 8 }} />
                  <span style={{ fontWeight: 600, color: '#262626' }}>{formatCurrency(facturaData.total)}</span>
                </div>
                {facturaData.cajero && (
                  <div style={{ fontSize: 13, color: '#595959' }}>
                    <TeamOutlined style={{ color: '#8c8c8c', marginRight: 8 }} />
                    {facturaData.cajero}
                  </div>
                )}
              </div>
            </Card>
          )}
          <DocumentosRelacionadosCard
            documentos={documentosRelacionados}
            currentId={data?.id}
          />
          </div>
        </div>
      )}

      <ModalVisorScanner
        open={scannerModalOpen}
        titulo="Documento Escaneado"
        url={scannerUrl}
        loading={scannerLoading}
        onClose={() => { setScannerModalOpen(false); setScannerUrl(null); }}
      />

      {/* Modal de Progreso para Aplicar/Postear */}
      <ModalProgreso
        open={operacion.loading || !!operacion.completado}
        titulo={operacionTitulo}
        eventos={operacion.eventos}
        completado={operacion.completado}
        balanceInfo={operacion.balanceInfo}
        onClose={() => operacion.reset()}
      />

      {/* Modal Generar Nota de Débito */}
      <Modal
        title="Generar Nota de Débito"
        open={modalNDOpen}
        onOk={handleConfirmarGenerarND}
        onCancel={() => setModalNDOpen(false)}
        okText="Confirmar"
        cancelText="Cancelar"
        confirmLoading={generandoND}
        destroyOnHidden
      >
        <div style={{ marginBottom: 16 }}>
          <Descriptions bordered size="small" column={1}>
            <Descriptions.Item label="Documento">
              {data?.documento?.codigo}-{data?.noDocumento}
            </Descriptions.Item>
            <Descriptions.Item label="Cliente">
              {toTitleCase(data?.cliente?.nombre || data?.entidad?.nombre || '-')}
            </Descriptions.Item>
            <Descriptions.Item label="Monto Total">
              {formatCurrency(data?.total ?? 0)}
            </Descriptions.Item>
          </Descriptions>
        </div>
        <div>
          <div style={{ marginBottom: 8, fontWeight: 500 }}>Fecha del Documento</div>
          <DatePicker
            style={{ width: '100%' }}
            value={dayjs(fechaND)}
            onChange={(val) => {
              if (val) setFechaND(val.format('YYYY-MM-DDTHH:mm:ss'));
            }}
            format="DD/MM/YYYY"
            disabledDate={(current) => {
              if (!current) return false;
              if (current.isAfter(dayjs(), 'day')) return true;
              const cierre = fechasCierre?.[sucursalActiva];
              if (cierre && !current.isAfter(dayjs(cierre).startOf('day'), 'day')) return true;
              const cierreInv = fechasCierreInv?.[sucursalActiva];
              if (cierreInv && !current.isAfter(dayjs(cierreInv).startOf('day'), 'day')) return true;
              return false;
            }}
          />
        </div>
      </Modal>
    </div>
  );
};

export default DevolucionVentaDetalle;
