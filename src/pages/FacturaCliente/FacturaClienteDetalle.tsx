import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Card, Descriptions, Table, Tabs, Tag, Spin, Button, Space, Row, Col, Divider, Grid, message, Input, Tooltip, Typography, Modal, Alert, App, QRCode, Switch, DatePicker
} from 'antd';
import dayjs from 'dayjs';
import {
  InboxOutlined,
  ArrowLeftOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  EditOutlined,
  EnvironmentOutlined,
  ExclamationCircleOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  IdcardOutlined,
  LockFilled,
  PhoneOutlined,
  PrinterOutlined,
  RedoOutlined,
  SendOutlined,
  HistoryOutlined,
} from '@ant-design/icons';

import { useAuthStore } from '../../stores/authStore';
import { useCompanyStore } from '../../stores/companyStore';
import { useUIStore } from '../../stores/uiStore';
import { useScreenConfig } from '../../hooks/useScreenConfig';
import { apiClient } from '../../api/client';
import { documentoImpresionApi } from '../../api/documentoImpresionApi';
import { dgiiApi } from '../../api/dgiiApi';
import { facturaClienteApi } from '../../api/facturaClienteApi';
import SucursalField from '../../components/SucursalField';
import LogTable from '../../components/LogTable';
import AsientosContableTable from '../../components/AsientosContableTable';
import { useAplicar } from '../../hooks/useAplicar';
import { ModalProgreso } from '../../components/ModalProgreso/ModalProgreso';
import type { FacturaClienteDTO, AsientoContableDTO } from '../../types/facturaCliente';
import { documentoRelacionApi, type DocumentoRelacionDTO } from '../../api/documentoRelacionApi';

import ModalAnular from '../../components/ModalAnular/ModalAnular';
import ModalDesaplicar from '../../components/ModalDesaplicar/ModalDesaplicar';
import EntidadCard from '../../components/EntidadCard';
import TotalesCard from '../../components/TotalesCard';
import DocumentosRelacionadosCard from '../../components/DocumentosRelacionadosCard';
import TransaccionesAsociadasCard from '../../components/TransaccionesAsociadasCard';
import ConceptoInfoLabel from '../../components/ConceptoInfoLabel/ConceptoInfoLabel';
import { formatNumber, toTitleCase, formatDate, extraerMensajeError } from '../../utils/formats';
import { getMonedaSucursalActiva } from '../../utils/moneda';
import { ESTADO_DOCUMENTO_MAP, toEstadoNum, toPeriodoNum } from '../../utils/estadoDocumento';
import AdornoDocumentoPagado from '../../components/AdornoDocumentoPagado/AdornoDocumentoPagado';
import DetalleToolbar from '../../components/DetalleToolbar';
import ErrorDetalle from '../../components/ErrorDetalle';
import CobrosMinimal from '../../components/CobrosCard/CobrosMinimal';
import NotasSeguimientoCard from '../../components/NotasSeguimientoCard';
import ModalVisorScanner from '../../components/ModalVisorScanner/ModalVisorScanner';
const { Text } = Typography;

const FacturaClienteDetalle: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const { data: { fechasCierre } } = useCompanyStore();

  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const { screenCode, documentCode } = useScreenConfig('FFAC');

  const [data, setData] = useState<FacturaClienteDTO | null>(null);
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
  const [modalAnularOpen, setModalAnularOpen] = useState(false);
  const [modalDesaplicarOpen, setModalDesaplicarOpen] = useState(false);
  const [pagosAsociados, setPagosAsociados] = useState<any[]>([]);
  // ═══ Carga progresiva (piloto): banderas anti doble fetch por sección ═══
  const [detallesCargados, setDetallesCargados] = useState(false);
  const [asientosCargados, setAsientosCargados] = useState(false);
  const [pagosCargados, setPagosCargados] = useState(false);
  const [cobrosCargados, setCobrosCargados] = useState(false);
  const [seccionesCargando, setSeccionesCargando] = useState<Set<string>>(new Set());
  const detallesCargadosRef = useRef(false);
  const asientosCargadosRef = useRef(false);
  const pagosCargadosRef = useRef(false);
  const cobrosCargadosRef = useRef(false);
  const monedaDefault = getMonedaSucursalActiva();
  const screens = Grid.useBreakpoint();
  const { message } = App.useApp();
  const operacion = useAplicar();
  // setBalanceInfo es un useCallback estable (deps []); desestructurarlo evita
  // que cargarSeccion dependa del objeto `operacion` (nuevo en cada render).
  const { setBalanceInfo: setBalanceInfoAplicar } = operacion;
  const [operacionTitulo, setOperacionTitulo] = useState('');
  const [estadoDGII, setEstadoDGII] = useState<any>(null);
  const [enviandoDGII, setEnviandoDGII] = useState(false);
  const [sucursalDestino, setSucursalDestino] = useState<number | undefined>(undefined);
  const [mostrandoReverso, setMostrandoReverso] = useState(false);
  const [reversoData, setReversoData] = useState<any>(null);
  const [modalNCCLIAbierto, setModalNCCLIAbierto] = useState(false);
  const [generandoNCCLI, setGenerandoNCCLI] = useState(false);
  const [fechaNC, setFechaNC] = useState<dayjs.Dayjs | null>(dayjs());
  const [ncfNC, setNcfNC] = useState('');

  const handleRefresh = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setLoadingError(false);
    facturaClienteApi.obtenerPorId(sucursalActiva, parseInt(id))
      .then((res) => {
        if (!res) {
          message.error('Documento no encontrado en la sucursal seleccionada.');
          setLoadingError(true);
          return;
        }
        setData(res);
        // Calcular balance de asientos contables
        const totalDeb = (res?.asientos || []).reduce((s: number, r: any) =>
          s + ((r.tipoAsiento === 0 || r.tipoAsiento === 'D') ? (r.monto || 0) : 0), 0);
        const totalCred = (res?.asientos || []).reduce((s: number, r: any) =>
          s + ((r.tipoAsiento === 1 || r.tipoAsiento === 'C') ? (r.monto || 0) : 0), 0);
        operacion.setBalanceInfo({ debitos: totalDeb, creditos: totalCred });
        setPageTitleOverride(`${res.documento.codigo}-${res.noDocumento}`);
        // Si el documento está anulado y tiene reversoId, cargar el reverso
        if (res.estado === 3 && (res as any).reversoID) {
          facturaClienteApi.obtenerReverso(sucursalActiva, (res as any).reversoID)
            .then((revRes) => setReversoData(revRes))
            .catch(() => setReversoData(null));
        } else {
          setReversoData(null);
          setMostrandoReverso(false);
        }

        // Datos ya disponibles desde el DTO principal
        setPagosAsociados(res.transaccionesAsociadas || []);

        setEstadoDGII(res.envioDGII || null);

        // Cargar documentos relacionados (única llamada extra necesaria)
        documentoRelacionApi.obtenerPorTransaccion(parseInt(id), sucursalActiva)
          .then(rel => { setDocumentosRelacionados(rel || []); })
          .catch((err) => console.warn('Error al cargar documentos relacionados', err));

        // Recarga completa: todas las secciones quedan cargadas
        setDetallesCargados(true);
        setAsientosCargados(true);
        setPagosCargados(true);
        setCobrosCargados(true);

        // Verificar scanner (ruta real: /Transaccion/...)
        facturaClienteApi.verificarScan(sucursalActiva, parseInt(id))
          .then((r) => setTieneScan(r?.existe ?? false))
          .catch(() => setTieneScan(false));
      })
      .catch((err: any) => {
        const msg = extraerMensajeError(err, 'Error al recargar');
        message.error(msg);
        setLoadingError(true);
      })
      .finally(() => setLoading(false));
  }, [id, sucursalActiva, setPageTitleOverride]);

  // ═══════════════════════════════════════════════════════════════
  // Carga progresiva (piloto): encabezado primero + secciones críticas
  // ═══════════════════════════════════════════════════════════════
  const cargarEncabezado = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadingError(false);
    try {
      const res = await facturaClienteApi.obtenerEncabezado(sucursalActiva, parseInt(id));
      if (!res) {
        message.error('Documento no encontrado en la sucursal seleccionada.');
        setLoadingError(true);
        return;
      }
      setData(res);
      setPageTitleOverride(`${res.documento.codigo}-${res.noDocumento}`);
      // Si el documento está anulado y tiene reversoId, cargar el reverso
      if (res.estado === 3 && (res as any).reversoID) {
        facturaClienteApi.obtenerReverso(sucursalActiva, (res as any).reversoID)
          .then((revRes) => setReversoData(revRes))
          .catch(() => setReversoData(null));
      } else {
        setReversoData(null);
        setMostrandoReverso(false);
      }
      setEstadoDGII(res.envioDGII || null);
      // Verificar scanner (ruta real: /Transaccion/...)
      facturaClienteApi.verificarScan(sucursalActiva, parseInt(id))
        .then((r) => setTieneScan(r?.existe ?? false))
        .catch(() => setTieneScan(false));
      // Cargar documentos relacionados (única llamada extra necesaria)
      documentoRelacionApi.obtenerPorTransaccion(parseInt(id), sucursalActiva)
        .then(rel => { setDocumentosRelacionados(rel || []); })
        .catch((err) => console.warn('Error al cargar documentos relacionados', err));
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al cargar el documento');
      message.error(msg);
      setLoadingError(true);
    } finally {
      setLoading(false);
    }
  }, [id, sucursalActiva, setPageTitleOverride, message]);

  const cargarSeccion = useCallback(async (seccion: 'detalles' | 'asientos' | 'pagos' | 'cobros') => {
    if (!id) return;
    // Guard anti doble fetch ANTES de cualquier setState: si la sección ya está
    // cargada, salir sin re-render. Esto corta los loops de "Maximum update depth"
    // cuando el efecto de montaje se re-ejecuta (StrictMode o deps que cambian).
    if (
      (seccion === 'detalles' && detallesCargadosRef.current) ||
      (seccion === 'asientos' && asientosCargadosRef.current) ||
      (seccion === 'pagos' && pagosCargadosRef.current) ||
      (seccion === 'cobros' && cobrosCargadosRef.current)
    ) {
      return;
    }
    setSeccionesCargando(prev => new Set(prev).add(seccion));
    try {
      const suc = sucursalActiva;
      const numId = parseInt(id);
      switch (seccion) {
        case 'detalles': {
          const detalles = await facturaClienteApi.obtenerDetalles(suc, numId);
          setData(prev => (prev ? { ...prev, detalles } : prev));
          setDetallesCargados(true);
          break;
        }
        case 'asientos': {
          const asientos = await facturaClienteApi.obtenerAsientos(suc, numId);
          setData(prev => (prev ? { ...prev, asientos } : prev));
          const totalDeb = (asientos || []).reduce((s: number, r: any) =>
            s + ((r.tipoAsiento === 0 || r.tipoAsiento === 'D') ? (r.monto || 0) : 0), 0);
          const totalCred = (asientos || []).reduce((s: number, r: any) =>
            s + ((r.tipoAsiento === 1 || r.tipoAsiento === 'C') ? (r.monto || 0) : 0), 0);
          setBalanceInfoAplicar({ debitos: totalDeb, creditos: totalCred });
          setAsientosCargados(true);
          break;
        }
        case 'pagos': {
          const pagos = await facturaClienteApi.obtenerPagos(suc, numId);
          setPagosAsociados(pagos || []);
          setData(prev => (prev ? { ...prev, transaccionesAsociadas: pagos || [] } : prev));
          setPagosCargados(true);
          break;
        }
        case 'cobros': {
          const cobros = await facturaClienteApi.obtenerCobros(suc, numId);
          setData(prev => (prev ? { ...prev, cobros } : prev));
          setCobrosCargados(true);
          break;
        }
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, `Error al cargar ${seccion}`);
      message.error(msg);
    } finally {
      setSeccionesCargando(prev => {
        const next = new Set(prev);
        next.delete(seccion);
        return next;
      });
    }
  }, [id, sucursalActiva, setBalanceInfoAplicar, message]);

  // Montaje: encabezado primero, luego secciones críticas. Ant Design no dispara
  // onChange con defaultActiveKey, por eso la pestaña por defecto se carga aquí.
  useEffect(() => {
    const init = async () => {
      await cargarEncabezado();
      await Promise.all([
        cargarSeccion('detalles'),
        cargarSeccion('pagos'),
        cargarSeccion('cobros'),
        cargarSeccion('asientos'),
      ]);
    };
    init();
  }, [cargarEncabezado, cargarSeccion]);

  // Sincronizar refs de banderas para evitar stale closures en cargarSeccion
  useEffect(() => { detallesCargadosRef.current = detallesCargados; }, [detallesCargados]);
  useEffect(() => { asientosCargadosRef.current = asientosCargados; }, [asientosCargados]);
  useEffect(() => { pagosCargadosRef.current = pagosCargados; }, [pagosCargados]);
  useEffect(() => { cobrosCargadosRef.current = cobrosCargados; }, [cobrosCargados]);

  useEffect(() => {
    setActiveModule(screenCode);
    return () => setPageTitleOverride('');
  }, [setActiveModule, setPageTitleOverride]);

  // Actualizar el título del header al alternar entre Original/Reverso
  useEffect(() => {
    if (mostrandoReverso && reversoData) {
      const doc = reversoData as any;
      setPageTitleOverride(`${doc.documento?.codigo || 'FAC'}-${doc.noDocumento || ''}`);
    } else if (data) {
      const doc = data as any;
      setPageTitleOverride(`${doc.documento?.codigo || 'FAC'}-${doc.noDocumento || ''}`);
    }
  }, [mostrandoReverso, reversoData, data, setPageTitleOverride]);

  if (loading || (!data && !loadingError)) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" />
        <div style={{ marginTop: 16 }} className="paces-text-secondary">Cargando documento...</div>
      </div>
    );
  }

  if (loadingError && !data) { return <ErrorDetalle rutaVolver="/FFAC" onRecargar={handleRefresh} />; }

  if (!data) {
    return null;
  }

  const documentoActivo = mostrandoReverso && reversoData ? reversoData : data;
  const isLarge = screens.xxl === true;

  const estadoInfo = ESTADO_DOCUMENTO_MAP[toEstadoNum(documentoActivo.estado)] || { label: 'Desconocido', color: 'default' };
  const esCerrado = toPeriodoNum(documentoActivo.periodo) === 6;
  const totalPagado = pagosAsociados.reduce(
    (suma: number, transaccion: any) => suma + (Number(transaccion.monto) || 0),
    0,
  );
  const saldoPendiente = Math.max(
    0,
    (Number(documentoActivo.total) || 0)
      - totalPagado
      - (Number(documentoActivo.retenciones) || 0),
  );
  const codigoQR = data?.envioDGII?.codigoQR || estadoDGII?.codigoQR;

  // ===== Detalles filtrados por búsqueda =====
  const detallesFiltrados = detalleSearch
    ? (documentoActivo?.detalles || []).filter((d: any) => {
        const q = detalleSearch.toLowerCase();
        return (
          (d.codigo || '').toLowerCase().includes(q) ||
          (d.articulo || '').toLowerCase().includes(q) ||
          (d.referencia || '').toLowerCase().includes(q)
        );
      })
    : (documentoActivo?.detalles || []);

  const detalleColumns = [
    {
      title: 'Código',
      key: 'codigo',
      width: 120,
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
      dataIndex: 'cantidad',
      key: 'cantidad',
      width: 120,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: any) => (
        <div>
          <div>{formatNumber(record.cantidad || 0)}</div>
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
      width: 130,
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
      title: 'Descuento',
      key: 'descuento',
      width: 120,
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
      width: 120,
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
      width: 120,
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
  ];

  // asientoColumns reemplazado por AsientosContableTable compartido

  // ===== Handlers de acciones de estado =====
  const handleVerScanner = async () => {
    if (!id) return;
    setScannerLoading(true);
    try {
      const blob = await facturaClienteApi.descargarScan(sucursalActiva, parseInt(id));
      const url = URL.createObjectURL(blob);
      setScannerUrl(url);
      setScannerModalOpen(true);
    } catch (err: any) {
      message.error('Error al cargar el archivo escaneado');
    } finally {
      setScannerLoading(false);
    }
  };

  const handleDesaplicarConfirm = async (_motivo: string) => {
    if (!id || !data) return;
    setSaving(true);
    try {
      const documento = `${data.documento.codigo}-${data.noDocumento}`;
      await facturaClienteApi.desaplicar(sucursalActiva, documento);
      message.success('Documento desaplicado exitosamente');
      setModalDesaplicarOpen(false);
      handleRefresh();
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al desaplicar');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleAplicar = () => {
    if (!id) return;

    // FC15 - Validar FechaPermitida
    if (data?.documento?.fechaPermitida === 'MenorIgualFechaDia') {
      const hoy = new Date();
      const fechaDoc = new Date(data.fechaDocumento);
      if (fechaDoc > hoy) {
        message.error('La fecha del documento no puede ser mayor a la fecha del día.');
        return;
      }
    }

    setOperacionTitulo(`Aplicando FAC-${data?.noDocumento || id}`);
    operacion.ejecutar(`/FAC/${sucursalActiva}/aplicar/${id}`, handleRefresh);
  };

  const handleAnularConfirm = async (dataAnular: { fecha: string; motivo: string; recrearAsientos?: boolean }) => {
    if (!data) return;
    setSaving(true);
    try {
      const dto = {
        ...data,
        fechaDocumento: dataAnular.fecha,
        nota: `${data.nota || ''} Documento anulado por: ${dataAnular.motivo}.`,
        recrearAsientos: dataAnular.recrearAsientos ?? false,
      };
      await facturaClienteApi.anular(sucursalActiva, dto);
      message.success('Documento anulado exitosamente');
      setModalAnularOpen(false);
      const res = await facturaClienteApi.obtenerPorId(sucursalActiva, parseInt(id!));
      setData(res);
      if (res.estado === 3 && (res as any).reversoID) {
        const revRes = await facturaClienteApi.obtenerReverso(sucursalActiva, (res as any).reversoID);
        setReversoData(revRes);
      } else {
        setReversoData(null);
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al anular');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handlePostear = async () => {
    if (!data) return;
    if (data.concepto?.noAsientos) {
      message.info('El concepto no genera asientos contables.');
      return;
    }
    if (toEstadoNum(data.estado) !== 1 && toEstadoNum(data.estado) !== 3) {
      message.info('Debe aplicar el documento antes de postear.');
      return;
    }
    // El detalle se carga por secciones: postear sin el detalle haria que el backend
    // reescriba el documento sin lineas. Completarlo antes de enviar.
    let factura = data;
    if (!data.detalles?.length && id) {
      try {
        const detalles = await facturaClienteApi.obtenerDetalles(sucursalActiva, parseInt(id));
        factura = { ...data, detalles };
        setData(factura);
      } catch (err: any) {
        message.error(extraerMensajeError(err, 'No se pudo cargar el detalle del documento'));
        return;
      }
    }
    setOperacionTitulo(`Posteando FAC-${data?.noDocumento || id}`);
    operacion.ejecutar(
      `/FAC/${sucursalActiva}/postear`,
      handleRefresh,
      factura
    );
  };

  const handleRevisado = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await facturaClienteApi.revisado(sucursalActiva, parseInt(id));
      message.success('Documento marcado como revisado');
      const res = await facturaClienteApi.obtenerPorId(sucursalActiva, parseInt(id!));
      setData(res);
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al marcar revisado');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleReversar = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await facturaClienteApi.reversar(sucursalActiva, parseInt(id));
      message.success('Documento reversado exitosamente');
      const res = await facturaClienteApi.obtenerPorId(sucursalActiva, parseInt(id!));
      setData(res);
      if (res.estado === 3 && (res as any).reversoID) {
        const revRes = await facturaClienteApi.obtenerReverso(sucursalActiva, (res as any).reversoID);
        setReversoData(revRes);
      } else {
        setReversoData(null);
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al reversar');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleMarcarEnviado = async () => {
    if (!id || !data) return;
    setEnviandoDGII(true);
    try {
      await dgiiApi.marcarEnviado(sucursalActiva, parseInt(id));
      message.success('Documento marcado como enviado exitosamente');
      const { data: resp } = await apiClient.get(`/DGII/${sucursalActiva}/${id}`);
      setEstadoDGII(resp?.data || null);
      handleRefresh();
    } catch (err: any) {
      const msg = err?.response?.data?.errorMessage || 'Error al marcar como enviado';
      message.error(msg);
    } finally {
      setEnviandoDGII(false);
    }
  };

  const handleEnviarDGII = async () => {
    if (!id || !data) return;
    setEnviandoDGII(true);
    try {
      const respuesta = await dgiiApi.cargarYEnviarFactura(sucursalActiva, parseInt(id), 'FAC');
      message.success('Documento enviado a la DGII exitosamente');
      setEstadoDGII({
        ...respuesta,
        codigoQR: respuesta?.urlCodigoQr,
      });
      handleRefresh();
    } catch (err: any) {
      const msg = err?.response?.data?.errorMessage || 'Error al enviar a la DGII';
      message.error(msg);
    } finally {
      setEnviandoDGII(false);
    }
  };

  const handleReasignarNCF = async () => {
    if (!id || !data) return;
    Modal.confirm({
      title: 'Reasignar NCF',
      icon: <ExclamationCircleOutlined />,
      content: '¿Desea reasignar un nuevo NCF a esta factura?',
      okText: 'Sí',
      cancelText: 'No',
      onOk: async () => {
        setSaving(true);
        try {
          const tipoNCF = documentoActivo?.transaccionNCF?.tipoComprobante;
          if (!tipoNCF) {
            message.error('No se pudo determinar el tipo de NCF');
            setSaving(false);
            return;
          }
          await apiClient.put(`/Transaccion/${sucursalActiva}/ncf?tipoNCF=${tipoNCF}&idTransaccion=${id}`);
          message.success('NCF reasignado correctamente');
          handleRefresh();
        } catch (err: any) {
          const msg = err?.response?.data?.errorMessage || 'Error al reasignar NCF';
          message.error(msg);
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const handleGenerarNotaCredito = async (enviarDGII: boolean) => {
    if (!id || !data) return;
    if (!fechaNC) { message.warning('Debe seleccionar una fecha.'); return; }
    setGenerandoNCCLI(true);
    try {
      const { data: resp } = await apiClient.post(`/FAC/${sucursalActiva}/${id}/generar-nota-credito`, {
        esCompleta: true,
        fecha: fechaNC.format('YYYY-MM-DD'),
        ncf: ncfNC || null,
        enviarDGII
      });
      const ncId = resp?.data;
      if (ncId) {
        message.success(enviarDGII ? 'Nota de Crédito generada y enviada a DGII exitosamente' : 'Nota de Crédito generada exitosamente');
        setModalNCCLIAbierto(false);
        setFechaNC(dayjs());
        setNcfNC('');
        navigate(`/FNCCLI/${ncId}`);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.errorMessage || 'Error al generar Nota de Crédito';
      message.error(msg);
    } finally {
      setGenerandoNCCLI(false);
    }
  };

  return (
    <div>
      {loadingError && (
        <Alert
          message="Error al cargar detalle de factura de cliente"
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
        modulo={screenCode}
        estado={documentoActivo.estado}
        periodo={documentoActivo.periodo}
        revisado={documentoActivo.revisado}
        saving={saving}
        imprimiendo={imprimiendo}
        operacionLoading={operacion.loading}
        onVolver={() => navigate(-1)}
        onImprimir={async () => {
          setImprimiendo(true);
          try {
            try {
              await documentoImpresionApi.marcarImpreso('FAC', sucursalActiva, parseInt(id));
            } catch (errImprimir: any) {
              message.error(errImprimir?.response?.data?.errorMessage || errImprimir?.response?.data?.ErrorMessage || 'Error al marcar el documento como impreso');
              return;
            }
            const dataToPrint = estadoDGII ? { ...data, envioDGII: estadoDGII } : data;
            const res = await apiClient.post('/reportes/contabilidad/factura-cliente', dataToPrint, {
              responseType: 'blob',
            });
            const blobUrl = URL.createObjectURL(res.data);
            window.open(blobUrl, '_blank');
          } catch (err: any) {
            const msg = err?.response?.data?.ErrorMessage || 'Error al generar el PDF';
            message.error(msg);
          } finally {
            setImprimiendo(false);
          }
        }}
        onEditar={() => navigate(`/FFAC/${id}/editar`)}
        onAplicar={handleAplicar}
        onAnular={async () => setModalAnularOpen(true)}
        onPostear={documentoActivo.concepto?.noAsientos ? undefined : handlePostear}
        onRevisado={handleRevisado}
        onDesaplicar={async () => setModalDesaplicarOpen(true)}
        onReversar={handleReversar}
        extraAcciones={id ? [
          ...(!codigoQR && !!documentoActivo?.ncf ? [{
            key: 'enviar-dgii',
            label: 'Enviar DGII',
            icon: <SendOutlined />,
            loading: enviandoDGII,
            disabled: toEstadoNum(documentoActivo.estado) !== 1,
            onClick: handleEnviarDGII,
            permiso: { codigoPantalla: 'FFAC', permisoEspecial: 'pe_marcar_enviado' },
          }] : []),
          {
            key: 'reasignar-ncf',
            label: 'Reasignar NCF',
            icon: <FileTextOutlined />,
            disabled: toEstadoNum(documentoActivo.estado) !== 1,
            onClick: handleReasignarNCF,
            permiso: { codigoPantalla: 'FFAC', permisoEspecial: 'pe_preasignar_ncf' },
          },
          ...(!data?.transaccionesAsociadas?.some(t => t.tipoDocumento === 'NC' || (t.documento && t.documento.startsWith('NC-'))) ? [{
            key: 'nota-credito',
            label: 'Nota Crédito',
            icon: <FileTextOutlined />,
            disabled: toEstadoNum(documentoActivo.estado) !== 1,
            onClick: () => setModalNCCLIAbierto(true),
            permiso: { codigoPantalla: 'FFAC', permisoEspecial: 'pe_generar_nccli' },
          }] : []),
        ] : undefined}
        extraButtons={id ? (
          <>
            {toEstadoNum(data?.estado) === 3 && reversoData && (
              <Switch
                checked={mostrandoReverso}
                checkedChildren="Reverso"
                unCheckedChildren="Original"
                onChange={(checked) => setMostrandoReverso(checked)}
                style={{ marginLeft: 8 }}
              />
            )}
            <Space>
              {codigoQR && (
                <Tag color="success" icon={<CheckCircleOutlined />}>DGII OK</Tag>
              )}
              <Divider type="vertical" />
            </Space>
          </>
        ) : undefined}
      />

      {mostrandoReverso && (
        <Alert
          message="Viendo documento de Reverso"
          description="Este documento es el reverso generado al anular el documento original."
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
        />
      )}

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
                      <Tooltip title="Ver factura escaneada">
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
                <Descriptions.Item label="Fecha">{formatDate(documentoActivo.fechaDocumento)}</Descriptions.Item>
                <Descriptions.Item label="Concepto">{documentoActivo.concepto?.codigo ? `${documentoActivo.concepto.codigo} - ${toTitleCase(documentoActivo.concepto.nombre || '')}` : (documentoActivo.concepto?.nombre ? toTitleCase(documentoActivo.concepto.nombre) : '-')}<ConceptoInfoLabel concepto={documentoActivo.concepto} /></Descriptions.Item>
                <Descriptions.Item label="NCF">{documentoActivo.ncf || '-'}</Descriptions.Item>
                <Descriptions.Item label="Tipo">
                  {documentoActivo.tipo ? `${documentoActivo.tipo.codigo} - ${toTitleCase(documentoActivo.tipo.nombre)}` : '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Almacen">{documentoActivo.almacen?.nombre ? toTitleCase(documentoActivo.almacen.nombre) : '-'}</Descriptions.Item>
                <Descriptions.Item label="Sucursal" span={3}><SucursalField codigoSucursal={documentoActivo.codigoSucursal} sucursal={documentoActivo.sucursal} /></Descriptions.Item>
                <Descriptions.Item label="Nota" span={3}><span className="paces-nota-memo">{documentoActivo.nota || '-'}</span></Descriptions.Item>
              </Descriptions>
            </Card>

            <Tabs
              defaultActiveKey="detalles"
              type="card"
              tabBarExtraContent={
                <Input.Search
                  placeholder="Buscar detalle..."
                  allowClear
                  style={{ width: 320 }}
                  onSearch={(value) => setDetalleSearch(value)}
                  onChange={(e) => { if (!e.target.value) setDetalleSearch(''); }}
                />
              }
              items={[
                {
                  key: 'detalles',
                  icon: <InboxOutlined />, label: `Productos/Servicios (${detallesFiltrados.length}${detalleSearch ? `/${documentoActivo.detalles?.length || 0}` : ''})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('detalles')} tip="Cargando detalles...">
                      <div style={{ minHeight: 220 }}>
                        <Table dataSource={detallesFiltrados} columns={detalleColumns} rowKey={(r: any, i?: number) => r.id || i} size="small" pagination={false} scroll={{ x: 1100 }} />
                      </div>
                    </Spin>
                  ),
                },
                {
                  key: 'transacciones',
                  icon: <FileTextOutlined />,
                  label: `Documentos (${data?.transaccionesAsociadas?.length || 0})`,
                  children: (
                    <TransaccionesAsociadasCard
                      documentos={data?.transaccionesAsociadas || []}
                      readOnly={true}
                      loading={seccionesCargando.has('pagos')}
                    />
                  ),
                },
                {
                  key: 'notas',
                  label: `Notas (${data?.notasSeguimiento?.length || 0})`,
                  children: (
                    <NotasSeguimientoCard
                      notas={data?.notasSeguimiento || []}
                      readOnly={true}
                    />
                  ),
                },
                {
                  key: 'asientos',
                  label: `Asientos (${documentoActivo.asientos?.length || 0})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('asientos')}>
                      <AsientosContableTable asientos={documentoActivo.asientos || []} scroll={{ x: 900 }} />
                    </Spin>
                  ),
                },
                {
                  key: 'historial',
                  icon: <HistoryOutlined />, label: `Historial (${documentoActivo.logs?.length || 0})`,
                  children: (
                    <LogTable dataSource={documentoActivo.logs || []} scroll={{ x: 900 }} />
                  ),
                },
              ]}
            />
          </Col>

          <Col xxl={6}>
            <EntidadCard entidad={documentoActivo.cliente} fallbackTitulo="Cliente" />
            <TotalesCard subTotal={documentoActivo.subTotal} descuento={documentoActivo.descuento} impuestos={documentoActivo.impuestos} total={documentoActivo.total} alignRight={false}
                adorno={
                  <AdornoDocumentoPagado
                    total={documentoActivo.total}
                    saldoPendiente={saldoPendiente}
                    documentosRelacionados={documentosRelacionados}
                    idDocumento={documentoActivo.id}
                  />
                }
              monedaSimbolo={documentoActivo.moneda?.simbolo || monedaDefault.simbolo}
              monedaNombre={documentoActivo.moneda?.nombre || monedaDefault.nombre}
              tasa={documentoActivo.tasa ?? 1}
            />
            <CobrosMinimal cobrosArray={data?.cobros} loading={loading || seccionesCargando.has('cobros')} />
            {codigoQR && (
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <QRCode value={codigoQR} size={140} />
              </div>
            )}
            <DocumentosRelacionadosCard
              documentos={documentosRelacionados}
              currentId={data?.id}
            />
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
                      <Tooltip title="Ver factura escaneada">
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
              <Descriptions.Item label="Fecha">{formatDate(documentoActivo.fechaDocumento)}</Descriptions.Item>
              <Descriptions.Item label="Concepto">{documentoActivo.concepto?.codigo ? `${documentoActivo.concepto.codigo} - ${toTitleCase(documentoActivo.concepto.nombre || '')}` : (documentoActivo.concepto?.nombre ? toTitleCase(documentoActivo.concepto.nombre) : '-')}<ConceptoInfoLabel concepto={documentoActivo.concepto} /></Descriptions.Item>
              <Descriptions.Item label="NCF">{documentoActivo.ncf || '-'}</Descriptions.Item>
              <Descriptions.Item label="Tipo">
                {documentoActivo.tipo ? `${documentoActivo.tipo.codigo} - ${toTitleCase(documentoActivo.tipo.nombre)}` : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Almacen">{documentoActivo.almacen?.nombre ? toTitleCase(documentoActivo.almacen.nombre) : '-'}</Descriptions.Item>
              <Descriptions.Item label="Sucursal"><SucursalField codigoSucursal={documentoActivo.codigoSucursal} sucursal={documentoActivo.sucursal} /></Descriptions.Item>
              <Descriptions.Item label="Nota"><span className="paces-nota-memo">{documentoActivo.nota || '-'}</span></Descriptions.Item>
              </Descriptions>
            </Card>

            <EntidadCard entidad={documentoActivo.cliente} fallbackTitulo="Cliente" />

          <Tabs
            defaultActiveKey="detalles"
            type="card"
            tabBarExtraContent={
              <Input.Search
                placeholder="Buscar detalle..."
                allowClear
                style={{ width: 320 }}
                onSearch={(value) => setDetalleSearch(value)}
                onChange={(e) => { if (!e.target.value) setDetalleSearch(''); }}
              />
            }
            items={[
              {
                key: 'detalles',
                icon: <InboxOutlined />, label: `Productos/Servicios (${detallesFiltrados.length}${detalleSearch ? `/${documentoActivo.detalles?.length || 0}` : ''})`,
                children: (
                  <Spin spinning={seccionesCargando.has('detalles')} tip="Cargando detalles...">
                    <div style={{ minHeight: 220 }}>
                      <Table dataSource={detallesFiltrados} columns={detalleColumns} rowKey={(r: any, i?: number) => r.id || i} size="small" pagination={false} scroll={{ x: 1100 }} />
                    </div>
                  </Spin>
                ),
              },
              {
                key: 'transacciones',
                icon: <FileTextOutlined />,
                label: `Documentos (${data?.transaccionesAsociadas?.length || 0})`,
                children: (
                  <TransaccionesAsociadasCard
                    documentos={data?.transaccionesAsociadas || []}
                    readOnly={true}
                    loading={seccionesCargando.has('pagos')}
                  />
                ),
              },
              {
                key: 'notas',
                label: `Notas (${data?.notasSeguimiento?.length || 0})`,
                children: (
                  <NotasSeguimientoCard
                    notas={data?.notasSeguimiento || []}
                    readOnly={true}
                  />
                ),
              },
              {
                key: 'asientos',
                label: `Asientos (${documentoActivo.asientos?.length || 0})`,
                children: (
                  <Spin spinning={seccionesCargando.has('asientos')}>
                    <AsientosContableTable asientos={documentoActivo.asientos || []} scroll={{ x: 900 }} />
                  </Spin>
                ),
              },
              {
                key: 'historial',
                icon: <HistoryOutlined />, label: `Historial (${documentoActivo.logs?.length || 0})`,
                children: (
                  <LogTable dataSource={documentoActivo.logs || []} scroll={{ x: 900 }} />
                ),
              },
            ]}
          />

          <div style={{ marginTop: 24 }}>
            <TotalesCard subTotal={documentoActivo.subTotal} descuento={documentoActivo.descuento} impuestos={documentoActivo.impuestos} total={documentoActivo.total} alignRight={true}
                adorno={
                  <AdornoDocumentoPagado
                    total={documentoActivo.total}
                    saldoPendiente={saldoPendiente}
                    documentosRelacionados={documentosRelacionados}
                    idDocumento={documentoActivo.id}
                  />
                }
              monedaSimbolo={documentoActivo.moneda?.simbolo || monedaDefault.simbolo}
              monedaNombre={documentoActivo.moneda?.nombre || monedaDefault.nombre}
              tasa={documentoActivo.tasa ?? 1}
            />
            <CobrosMinimal cobrosArray={data?.cobros} loading={loading || seccionesCargando.has('cobros')} />
            {codigoQR && (
              <div style={{ textAlign: 'center' }}>
                <QRCode value={codigoQR} size={140} />
              </div>
            )}
          </div>

        </div>
      )}

      <ModalVisorScanner
        open={scannerModalOpen}
        titulo="Factura Escaneada"
        url={scannerUrl}
        loading={scannerLoading}
        onClose={() => { setScannerModalOpen(false); setScannerUrl(null); }}
      />

      {/* Modal de Anulación */}
      <ModalAnular
        open={modalAnularOpen}
        onClose={() => setModalAnularOpen(false)}
        onConfirm={handleAnularConfirm}
        documento={`${data.documento.codigo}-${data.noDocumento}`}
        fechaDocumento={data.fechaDocumento}
        periodoCerrado={toPeriodoNum(data.periodo) === 6}
        periodoCerradoSinCierre={toPeriodoNum(data.periodo) === 6 && !fechasCierre?.[sucursalActiva]}
        fechaMinima={
          toPeriodoNum(data.periodo) === 6 && fechasCierre?.[sucursalActiva]
            ? dayjs(fechasCierre[sucursalActiva]).add(1, 'day').format('YYYY-MM-DD')
            : undefined
        }
      />

      {/* Modal de Desaplicar */}
      <ModalDesaplicar
        open={modalDesaplicarOpen}
        onClose={() => setModalDesaplicarOpen(false)}
        onConfirm={handleDesaplicarConfirm}
        tituloDocumento={`${data.documento.codigo}-${data.noDocumento}`}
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

      {/* Modal para generar Nota de Crédito */}
      <Modal
        title="Generar Nota de Crédito"
        open={modalNCCLIAbierto}
        onCancel={() => {
          if (!generandoNCCLI) {
            setModalNCCLIAbierto(false);
            setFechaNC(dayjs());
            setNcfNC('');
          }
        }}
        footer={[
          <Button key="cancel" onClick={() => {
            if (!generandoNCCLI) {
              setModalNCCLIAbierto(false);
              setFechaNC(dayjs());
              setNcfNC('');
            }
          }} disabled={generandoNCCLI}>
            Cancelar
          </Button>,
          <Button key="enviar" type="primary" loading={generandoNCCLI} onClick={() => handleGenerarNotaCredito(true)}>
            Generar y Enviar a la DGII
          </Button>,
          <Button key="generar" loading={generandoNCCLI} onClick={() => handleGenerarNotaCredito(false)}>
            Generar
          </Button>,
        ]}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <div style={{ marginBottom: 4 }}><Text strong>Fecha de la Nota de Crédito</Text></div>
            <DatePicker
              value={fechaNC}
              onChange={(date) => setFechaNC(date)}
              disabledDate={(current) => {
                if (!data?.fechaDocumento) return false;
                const facDate = dayjs(data.fechaDocumento);
                const today = dayjs();
                return current && (current.isBefore(facDate, 'day') || current.isAfter(today, 'day'));
              }}
              style={{ width: '100%' }}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4 }}>
              <Text strong>NCF</Text>
              <Text style={{ fontSize: 12, color: '#999', marginLeft: 8 }}>(Opcional. Si se deja vacío, se genera automáticamente)</Text>
            </div>
            <Input
              value={ncfNC}
              onChange={(e) => setNcfNC(e.target.value)}
              placeholder="E020000000001"
              style={{ width: '100%' }}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default FacturaClienteDetalle;

