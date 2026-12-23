import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Card, Descriptions, Table, Tabs, Tag, Spin, Button, Space, Row, Col, Divider, Grid, Tooltip, Modal, Alert, App, QRCode, Input, Typography, Switch
} from 'antd';
import type { MenuProps } from 'antd';
import {
  InboxOutlined,
  ExclamationCircleOutlined,
  LockFilled,
  IdcardOutlined, PhoneOutlined, EnvironmentOutlined,
  FileTextOutlined, FileSearchOutlined, ReloadOutlined,
  SendOutlined, CheckCircleOutlined, PrinterOutlined,
  HistoryOutlined,
} from '@ant-design/icons';
import DetalleToolbar from '../../components/DetalleToolbar';
import PermissionGate from '../../components/PermissionGate';
import dayjs from 'dayjs';
import { useAuthStore } from '../../stores/authStore';
import { useCompanyStore } from '../../stores/companyStore';
import { useUIStore } from '../../stores/uiStore';
import { apiClient } from '../../api/client';
import { dgiiApi } from '../../api/dgiiApi';
import { notaCreditoApi } from '../../api/notaCreditoApi';
import SucursalField from '../../components/SucursalField';
import LogTable from '../../components/LogTable';
import AsientosContableTable from '../../components/AsientosContableTable';
import { useAplicar } from '../../hooks/useAplicar';
import { ModalProgreso } from '../../components/ModalProgreso/ModalProgreso';
import { documentoRelacionApi, type DocumentoRelacionDTO } from '../../api/documentoRelacionApi';
import EntidadCard from '../../components/EntidadCard';
import TotalesCard from '../../components/TotalesCard';
import DocumentosRelacionadosCard from '../../components/DocumentosRelacionadosCard';
import ConceptoInfoLabel from '../../components/ConceptoInfoLabel/ConceptoInfoLabel';
import { formatNumber, toTitleCase, formatDate } from '../../utils/formats';
import { getMonedaSucursalActiva } from '../../utils/moneda';
import { ESTADO_DOCUMENTO_MAP, toEstadoNum, toPeriodoNum } from '../../utils/estadoDocumento';
import type { NotaCreditoFullDTO, DetalleMovimientoDTO } from '../../types/notaCredito';
import { useQZTray } from '../../hooks/useQZTray';
import { useCargaDocumento } from '../../hooks/useCargaDocumento';
import { formatTicket, feed, CMD_CUT } from '../../utils/escpos-formatter';
import { obtenerConfigPlantilla, obtenerConfigPorId, CODIGO_PLANTILLA_NC_TICKET } from '../../utils/ticketPlantilla';
import { obtenerLogoEscPosBase64 } from '../../utils/logoEscPos';
import { reportesConfigApi } from '../../api/reportesConfigApi';
import { companiaApi } from '../../api/companiaApi';
import ModalSeleccionarImpresoraPOS from '../../components/ModalSeleccionarImpresoraPOS/ModalSeleccionarImpresoraPOS';
import ErrorDetalle from '../../components/ErrorDetalle';
import ModalDesaplicar from '../../components/ModalDesaplicar/ModalDesaplicar';
import ModalAnular from '../../components/ModalAnular/ModalAnular';
import ModalVisorScanner from '../../components/ModalVisorScanner/ModalVisorScanner';
import TransaccionesAsociadasCard from '../../components/TransaccionesAsociadasCard';
import TablaImpuestosDetalle from '../../components/TablaImpuestosDetalle';
import { useScreenConfig } from '../../hooks/useScreenConfig';

interface NotaCreditoDetalleProps {
  tipoEntidad: 'SUP' | 'CLI';
}

const NotaCreditoDetalle: React.FC<NotaCreditoDetalleProps> = ({ tipoEntidad }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const { data: { fechasCierre } } = useCompanyStore();
  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const { message } = App.useApp();

  const [saving, setSaving] = useState(false);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [recalculando, setRecalculando] = useState(false);
  const [tieneScan, setTieneScan] = useState<boolean | null>(null);
  const [scannerModalOpen, setScannerModalOpen] = useState(false);
  const [scannerUrl, setScannerUrl] = useState<string | null>(null);
  const [scannerLoading, setScannerLoading] = useState(false);
  const [documentosRelacionados, setDocumentosRelacionados] = useState<DocumentoRelacionDTO[]>([]);
  const [modalDesaplicarOpen, setModalDesaplicarOpen] = useState(false);
  const [modalAnularOpen, setModalAnularOpen] = useState(false);
  const [sucursalDestino, setSucursalDestino] = useState<number | undefined>(undefined);
  const [estadoDGII, setEstadoDGII] = useState<any>(null);
  const [enviandoDGII, setEnviandoDGII] = useState(false);
  const [mostrandoReverso, setMostrandoReverso] = useState(false);
  const [reversoData, setReversoData] = useState<any>(null);
  const screens = Grid.useBreakpoint();
  const qz = useQZTray();

  const [detalleSearch, setDetalleSearch] = useState('');
  const [printerModalOpen, setPrinterModalOpen] = useState(false);
  const [printerList, setPrinterList] = useState<string[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>('');
  const [plantillaEntdoc, setPlantillaEntdoc] = useState<{ plantillaId: number; tipo: string } | null>(null);
  const monedaDefault = getMonedaSucursalActiva();

  const codigoPantalla = tipoEntidad === 'SUP' ? 'FNCSUP' : 'FNCCLI';
  const { screenCode, documentCode } = useScreenConfig(codigoPantalla);
  const rutaBase = tipoEntidad === 'SUP' ? 'NCSUP' : 'NCCLI';

  const rutasDocumentos: Record<string, string> = {
    NC: tipoEntidad === 'CLI' ? '/FNCCLI' : '/FNCSUP',
    ND: tipoEntidad === 'CLI' ? '/FNDCLI' : '/FNDSUP',
    FAC: '/FFAC',
    TRN: '/FTRN',
    RDE: '/FRDE',
    ENP: '/FENP',
    DVC: '/FDVC',
    SAP: '/FSAP',
    DEV: '/FDEV',
    PV: '/FPV',
  };

  const operacion = useAplicar();
  const [operacionTitulo, setOperacionTitulo] = useState('');

  useEffect(() => {
    setActiveModule(codigoPantalla);
    return () => setPageTitleOverride('');
  }, [setActiveModule, setPageTitleOverride, codigoPantalla]);

  // Plantilla de ticket asignada via ENTDOC 'NC' (fallback al codigo fijo NC_TICKET)
  useEffect(() => {
    let activo = true;
    reportesConfigApi.obtenerPorEntdoc('NC')
      .then((p) => { if (activo && p?.plantillaId) setPlantillaEntdoc({ plantillaId: p.plantillaId, tipo: p.tipo }); })
      .catch(() => {});
    return () => { activo = false; };
  }, []);

  // ═══════════════════════════════════════════════════════════════
  // Carga estandar: encabezado primero + todas las secciones en paralelo
  // ═══════════════════════════════════════════════════════════════
  const { data, setData, loading, loadingError, seccionesCargando, recargar: recargarDocumento } = useCargaDocumento<NotaCreditoFullDTO>({
    id,
    sucursal: sucursalActiva,
    obtenerEncabezado: notaCreditoApi.obtenerEncabezado,
    secciones: {
      relacionados: { cargar: notaCreditoApi.obtenerRelacionados, prop: 'transaccionesAsociadas' },
      detalles: { cargar: notaCreditoApi.obtenerDetalles, prop: 'detalles' },
      impuestos: { cargar: notaCreditoApi.obtenerImpuestos, prop: 'impuestosFactura' },
      asientos: { cargar: notaCreditoApi.obtenerAsientos, prop: 'asientos' },
    },
    onEncabezadoCargado: (res) => {
      setPageTitleOverride(`${res.documento.codigo}-${res.noDocumento}`);
      // Si el documento está anulado y tiene reversoId, cargar el reverso
      if (toEstadoNum(res.estado) === 3 && (res as any).reversoID) {
        notaCreditoApi.obtenerPorId(sucursalActiva, (res as any).reversoID)
          .then((revRes) => setReversoData(revRes))
          .catch(() => setReversoData(null));
      } else {
        setReversoData(null);
        setMostrandoReverso(false);
      }
      notaCreditoApi.verificarScan(sucursalActiva, parseInt(id!))
        .then((scanRes) => setTieneScan(scanRes.existe))
        .catch(() => setTieneScan(false));
      if (res.ncf) {
        apiClient.get(`/DGII/${sucursalActiva}/${res.id}`)
          .then(({ data: resp }: any) => { setEstadoDGII(resp?.data || null); })
          .catch(() => { setEstadoDGII(null); });
      }
    },
  });

  // Calcular balance de asientos contables cuando lleguen o cambien
  useEffect(() => {
    const asientos = (data as any)?.asientos || [];
    if (!asientos.length) return;
    const totalDeb = asientos.reduce((s: number, r: any) =>
      s + ((r.tipoAsiento === 0 || r.tipoAsiento === 'D') ? (r.monto || 0) : 0), 0);
    const totalCred = asientos.reduce((s: number, r: any) =>
      s + ((r.tipoAsiento === 1 || r.tipoAsiento === 'C') ? (r.monto || 0) : 0), 0);
    operacion.setBalanceInfo({ debitos: totalDeb, creditos: totalCred });
  }, [data?.asientos]);

  useEffect(() => {
    if (!data?.id) return;
    documentoRelacionApi.obtenerPorTransaccion(data.id)
      .then(rel => setDocumentosRelacionados(rel || []))
      .catch(() => {
        setDocumentosRelacionados([]);
        message.warning('No se pudieron cargar los documentos relacionados');
      });
  }, [data?.id]);

  const handleRefresh = useCallback(() => {
    recargarDocumento();
  }, [recargarDocumento]);

  // Actualizar el título del header al alternar entre Original/Reverso
  useEffect(() => {
    if (mostrandoReverso && reversoData) {
      const doc = reversoData as any;
      setPageTitleOverride(`${doc.documento?.codigo || 'NC'}-${doc.noDocumento || ''}`);
    } else if (data) {
      const doc = data as any;
      setPageTitleOverride(`${doc.documento?.codigo || 'NC'}-${doc.noDocumento || ''}`);
    }
  }, [mostrandoReverso, reversoData, data, setPageTitleOverride]);

  const handleVerScanner = async () => {
    if (!id) return;
    setScannerLoading(true);
    try {
      const blob = await notaCreditoApi.descargarScan(sucursalActiva, parseInt(id));
      const url = URL.createObjectURL(blob);
      setScannerUrl(url);
      setScannerModalOpen(true);
    } catch {
      message.error('Error al cargar el archivo escaneado');
    } finally {
      setScannerLoading(false);
    }
  };

  const handleAplicar = () => {
    if (!id) return;
    // Validar DGII si el tipo lo requiere
    if (data?.tipo?.envioDGII && !estadoDGII?.codigoQR) {
      message.error('Debe enviar el documento a la DGII antes de aplicar.');
      return;
    }
    // Validar FechaPermitida (si aplica)
    if (data?.documento?.fechaPermitida === 'MenorIgualFechaDia') {
      const hoy = new Date();
      const fechaDoc = new Date(data.fechaDocumento);
      if (fechaDoc > hoy) {
        message.error('La fecha del documento no puede ser mayor a la fecha del día.');
        return;
      }
    }
    setOperacionTitulo(`Aplicando ${rutaBase}-${data?.noDocumento || id}`);
    operacion.ejecutar(
      `/Transaccion/${sucursalActiva}/aplicar/${id}`,
      handleRefresh
    );
  };

  const handleAnularConfirm = async (dataAnular: { fecha: string; motivo: string; recrearAsientos?: boolean }) => {
    if (!data || !id) return;
    try {
      const payload = { ...data, motivo: dataAnular.motivo, fechaDocumento: dataAnular.fecha, recrearAsientos: dataAnular.recrearAsientos ?? false };
      await notaCreditoApi.anular(sucursalActiva, payload);
      message.success('Documento anulado exitosamente');
      setModalAnularOpen(false);
      // Recarga completa via hook: encabezado + secciones + reverso
      recargarDocumento();
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al anular');
      message.error(msg);
      throw err;
    }
  };

  const handleDesaplicarConfirm = async (motivo: string) => {
    if (!id || !data) return;
    try {
      const documento = `${data.documento.codigo}-${data.noDocumento}`;
      await notaCreditoApi.desaplicar(sucursalActiva, documento);
      message.success('Documento desaplicado exitosamente');
      setModalDesaplicarOpen(false);
      handleRefresh();
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al desaplicar');
      message.error(msg);
      throw err;
    }
  };

  const handlePostear = () => {
    if (!data) return;
    setOperacionTitulo(`Posteando ${rutaBase}-${data?.noDocumento || id}`);
    operacion.ejecutar(
      `/Transaccion/${sucursalActiva}/postear`,
      handleRefresh,
      data
    );
  };

  const handleRevisado = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await notaCreditoApi.revisado(sucursalActiva, parseInt(id));
      message.success('Documento marcado como revisado');
      // Recarga completa via hook: encabezado + secciones
      recargarDocumento();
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
      await notaCreditoApi.reversar(sucursalActiva, parseInt(id));
      message.success('Documento reversado exitosamente');
      // Recarga completa via hook: encabezado + secciones + reverso
      recargarDocumento();
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al reversar');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleRecalcular = async () => {
    if (!id) return;
    setRecalculando(true);
    try {
      await notaCreditoApi.recalcular(sucursalActiva, parseInt(id));
      // Recarga completa via hook: encabezado + secciones
      recargarDocumento();
      message.success('Documento recalculado correctamente');
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al recalcular');
      message.error(msg);
    } finally {
      setRecalculando(false);
    }
  };

  const handleEnviarDGII = async () => {
    if (!id || !data) return;
    setEnviandoDGII(true);
    try {
      const respuesta = await dgiiApi.cargarYEnviarFactura(sucursalActiva, parseInt(id), 'NC');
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
      content: '¿Desea reasignar un nuevo NCF a esta nota de crédito?',
      okText: 'Sí',
      cancelText: 'No',
      onOk: async () => {
        setSaving(true);
        try {
          const ncfActual = (((documentoActivo as any)?.ncf as string) ?? '').trim();
          const tipoNCF =
            (documentoActivo as any)?.transaccionNCF?.tipoComprobante ||
            (ncfActual.length >= 3 ? ncfActual.slice(0, 3) : undefined) ||
            'E34';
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

  const printMenuItems: MenuProps['items'] = [
    { key: 'ticket', label: 'Ticket' },
    { key: 'nota-credito', label: 'Nota Crédito' },
  ];

  const handlePrintMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'ticket') {
      handleImprimirTicket();
    } else if (key === 'nota-credito') {
      imprimirPDF();
    }
  };

  const imprimirPDF = async () => {
    setImprimiendo(true);
    try {
      const res = await apiClient.post('/reportes/contabilidad/nota-credito', data, {
        responseType: 'blob',
      });
      const blobUrl = URL.createObjectURL(res.data);
      window.open(blobUrl, '_blank');
    } catch {
      message.error('Error al generar el PDF');
    } finally {
      setImprimiendo(false);
    }
  };

  const handleImprimirTicket = async () => {
    if (!id || !data) return;
    setImprimiendo(true);
    try {
      // Asegurar detalles (carga perezosa por pestañas)
      let datosTicket: NotaCreditoFullDTO = data;
      if (!(data.detalles || data.detallesMovimiento)?.length) {
        const detalles = await notaCreditoApi.obtenerDetalles(sucursalActiva, parseInt(id));
        datosTicket = { ...data, detalles };
      }

      // Datos de la compañía desde la sucursal activa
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

      // Config de plantilla: por ENTDOC 'NC', fallback al codigo fijo NC_TICKET
      let config = null;
      let tipoDoc: string = 'TICKET_NC';
      if (plantillaEntdoc) {
        try {
          config = await obtenerConfigPorId(plantillaEntdoc.plantillaId);
          tipoDoc = plantillaEntdoc.tipo;
        } catch {
          config = null;
        }
      } else {
        try {
          config = await obtenerConfigPlantilla(CODIGO_PLANTILLA_NC_TICKET);
        } catch {
          config = null;
        }
      }

      // Generar ticket ESC/POS (texto con formato)
      let ticketText = formatTicket(datosTicket, companyInfo, config || undefined, tipoDoc);

      // Avance y corte DESPUÉS del QR
      ticketText += feed(config?.opciones?.feedCorte ?? 4);
      ticketText += CMD_CUT;

      // Logo configurable: generar comando GS v 0 (base64) si la plantilla lo activa.
      let logoBase64 = '';
      if (config?.logo?.mostrar) {
        logoBase64 = await obtenerLogoEscPosBase64(config.logo);
      }

      // Enviar a QZ Tray como texto raw ESC/POS
      await qz.print(ticketText, logoBase64 || undefined);
      message.success(`Imprimiendo en: ${qz.printerName || 'Impresora POS'}`);
    } catch (err: any) {
      if (err.code === 'NO_PRINTER_SELECTED') {
        try {
          const list = await qz.fetchPrinters();
          if (list.length === 0) {
            await imprimirPDF();
          } else {
            setPrinterList(list);
            setSelectedPrinter(list[0] || '');
            setPrinterModalOpen(true);
          }
        } catch {
          await imprimirPDF();
        }
      } else {
        message.error('QZ Tray: ' + (err.message || 'Error'));
        await imprimirPDF();
      }
    } finally {
      setImprimiendo(false);
    }
  };

  function extraerMensajeError(err: any, fallback: string): string {
    const data = err?.response?.data;
    if (!data) return fallback;
    if (data.errorMessage) return data.errorMessage;
    if (data.errors && typeof data.errors === 'object') {
      const mensajes: string[] = [];
      for (const key of Object.keys(data.errors)) {
        const val = data.errors[key];
        if (Array.isArray(val)) mensajes.push(...val);
        else if (typeof val === 'string') mensajes.push(val);
      }
      if (mensajes.length > 0) return mensajes.join('; ');
    }
    return fallback;
  }

  const documentoActivo = mostrandoReverso && reversoData ? reversoData : data;

  const detallesFiltrados = detalleSearch
    ? (documentoActivo?.detalles || []).filter((d: DetalleMovimientoDTO) => {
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
      render: (_: any, record: DetalleMovimientoDTO) => (
        <div style={{ fontSize: 13 }}>
          <div>{record.codigo || '-'}</div>
          {record.referencia && (
            <div className="paces-text-secondary" style={{ fontSize: 11, lineHeight: 1.5 }}>
              {record.referencia}
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Artículo',
      key: 'articulo',
      ellipsis: true,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: DetalleMovimientoDTO) => (
        <div style={{ fontSize: 13 }}>
          <div>{toTitleCase(record.articulo || '')}</div>
          <div className="paces-text-secondary" style={{ fontSize: 11, lineHeight: 1.5, display: 'flex', justifyContent: 'space-between' }}>
            {record.familia?.nombre ? <Tag style={{ fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>{toTitleCase(record.familia.nombre)}</Tag> : null}
          </div>
        </div>
      ),
    },
    {
      title: 'Cantidad',
      dataIndex: 'cantidad',
      key: 'cantidad',
      width: 110,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: DetalleMovimientoDTO) => (
        <div>
          <div>{formatNumber(record.cantidad || 0)}</div>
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
      render: (_: any, record: DetalleMovimientoDTO) => <div>{formatNumber(record.precio || 0)}</div>,
    },
    {
      title: 'SubTotal',
      dataIndex: 'subTotal',
      key: 'subTotal',
      width: 120,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: DetalleMovimientoDTO) => <div>{formatNumber(record.subTotal || 0)}</div>,
    },
    {
      title: 'Impuestos',
      dataIndex: 'impuestos',
      key: 'impuestos',
      width: 140,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: DetalleMovimientoDTO) => <div>{formatNumber(record.impuestos || 0)}</div>,
    },
    {
      title: 'Descuento',
      dataIndex: 'descuento',
      key: 'descuento',
      width: 120,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: DetalleMovimientoDTO) => <div>{formatNumber(record.descuento || 0)}</div>,
    },
    {
      title: 'Total',
      dataIndex: 'total',
      key: 'total',
      width: 120,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: DetalleMovimientoDTO) => <Typography.Text strong>{formatNumber(record.total || 0)}</Typography.Text>,
    },
  ];

  if (loading || (!data && !loadingError)) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" />
        <div style={{ marginTop: 16 }} className="paces-text-secondary">Cargando documento...</div>
      </div>
    );
  }

  if (loadingError && !data) { return <ErrorDetalle rutaVolver="/FNDC" onRecargar={handleRefresh} />; }

  if (!data) {
    return null;
  }

  const isLarge = screens.xxl === true;
  const estadoInfo = ESTADO_DOCUMENTO_MAP[toEstadoNum(documentoActivo.estado)] || { label: 'Desconocido', color: 'default' };
  const esCerrado = toPeriodoNum(documentoActivo.periodo) === 6;

  // asientoColumns reemplazado por AsientosContableTable compartido

  return (
    <div>
      {loadingError && (
        <Alert
          message="Error al cargar detalle de nota de crédito"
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
        modulo={codigoPantalla}
        estado={documentoActivo.estado}
        periodo={documentoActivo.periodo}
        revisado={documentoActivo.revisado}
        saving={saving}
        imprimiendo={imprimiendo}
        operacionLoading={operacion?.loading}
        onVolver={() => navigate(`/${codigoPantalla}`)}
        showImprimir={false}
        onEditar={() => navigate(`/${codigoPantalla}/${id}/editar`)}
        confirmActions={true}
        onAplicar={handleAplicar}
        onAnular={async () => setModalAnularOpen(true)}
        onPostear={handlePostear}
        onRevisado={handleRevisado}
        onDesaplicar={async () => setModalDesaplicarOpen(true)}
        onReversar={handleReversar}
        extraAcciones={id ? [
          {
            key: 'imprimir',
            label: 'Imprimir',
            icon: <PrinterOutlined />,
            soloIcono: true,
            tooltip: 'Imprimir',
            loading: imprimiendo,
            permiso: { codigoPantalla: codigoPantalla, accion: 'IMPRIMIR' },
            menu: { items: printMenuItems, onClick: handlePrintMenuClick },
          },
          ...(data?.ncf && !estadoDGII?.codigoQR ? [{
            key: 'enviar-dgii',
            label: 'Enviar DGII',
            icon: <SendOutlined />,
            loading: enviandoDGII,
            disabled: toEstadoNum(data?.estado) !== 1,
            onClick: handleEnviarDGII,
            permiso: { codigoPantalla: codigoPantalla, permisoEspecial: 'pe_marcar_enviado' },
          }] : []),
          ...(!data?.ncf || !estadoDGII?.codigoQR ? [{
            key: 'reasignar-ncf',
            label: 'Reasignar NCF',
            icon: <FileTextOutlined />,
            disabled: toEstadoNum(data?.estado) !== 1,
            onClick: handleReasignarNCF,
            permiso: { codigoPantalla: codigoPantalla, permisoEspecial: 'pe_preasignar_ncf' },
          }] : []),
          {
            key: 'recalcular',
            label: 'Recalcular',
            icon: <ReloadOutlined />,
            loading: recalculando,
            onClick: handleRecalcular,
            permiso: { permisoEspecial: 'pe_recalcular' },
          },
        ] : undefined}
        extraButtons={id ? (
          <>
            <PermissionGate codigoPantalla={codigoPantalla} accion="IMPRIMIR">
              {qz.printerName && (
                <Tag color="success" style={{ marginLeft: 2, fontSize: 11, lineHeight: '18px' }}>
                  QZ: {qz.printerName}
                </Tag>
              )}
            </PermissionGate>
            {toEstadoNum(data?.estado) === 3 && reversoData && (
              <Switch
                checked={mostrandoReverso}
                checkedChildren="Reverso"
                unCheckedChildren="Original"
                onChange={(checked) => setMostrandoReverso(checked)}
                style={{ marginLeft: 8 }}
              />
            )}
            {data?.ncf && estadoDGII?.codigoQR && (
              <Tag color="success" icon={<CheckCircleOutlined />}>DGII OK</Tag>
            )}
            <Divider type="vertical" />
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
                        <LockFilled style={{ fontSize: 14, color: '#595959' }} />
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
                <Descriptions.Item label="Fecha:">{formatDate(documentoActivo.fechaDocumento)}</Descriptions.Item>
                <Descriptions.Item label="Concepto:">{documentoActivo.concepto?.codigo ? `${documentoActivo.concepto.codigo} - ${toTitleCase(documentoActivo.concepto.nombre || '')}` : (documentoActivo.concepto?.nombre ? toTitleCase(documentoActivo.concepto.nombre) : '-')}<ConceptoInfoLabel concepto={documentoActivo.concepto} /></Descriptions.Item>
                <Descriptions.Item label="NCF:">{documentoActivo.ncf || '-'}</Descriptions.Item>

                <Descriptions.Item label="Tipo:">{documentoActivo.tipo ? `${documentoActivo.tipo.codigo} - ${toTitleCase(documentoActivo.tipo.nombre)}` : '—'}</Descriptions.Item>
                <Descriptions.Item label="Sucursal:">
                  <SucursalField codigoSucursal={documentoActivo.codigoSucursal} sucursal={documentoActivo.sucursal} />
                </Descriptions.Item>
                <Descriptions.Item label="NCF Modificado:">{(documentoActivo as any).ncfModificado || '-'}</Descriptions.Item>

                <Descriptions.Item label="Nota:" span={3}>
                  <span className="paces-nota-memo">{toTitleCase(documentoActivo.nota || '') || '-'}</span>
                </Descriptions.Item>
              </Descriptions>
            </Card>

            <Tabs
              defaultActiveKey="documentos"
              type="card"
              onChange={(key) => {
                // Secciones perezosas bajo demanda con guards anti doble fetch
                // Las secciones se cargan automaticamente junto al encabezado
                // (useCargaDocumento); aqui solo reintentos defensivos si faltaran.
              }}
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
                  key: 'documentos',
                  icon: <FileTextOutlined />,
                  label: `Documentos (${documentoActivo?.transaccionesAsociadas?.length || 0})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('relacionados')} tip="Cargando documentos...">
                      <div style={{ minHeight: 220 }}>
                        <TransaccionesAsociadasCard
                          documentos={documentoActivo?.transaccionesAsociadas || []}
                          readOnly={true}
                          rutas={rutasDocumentos}
                        />
                      </div>
                    </Spin>
                  ),
                },
                {
                  key: 'impuestos',
                  icon: <FileTextOutlined />,
                  label: `Impuestos (${documentoActivo.impuestosFactura?.length || 0})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('impuestos')} tip="Cargando impuestos...">
                      <div style={{ minHeight: 120 }}>
                        <TablaImpuestosDetalle dataSource={documentoActivo.impuestosFactura || []} />
                      </div>
                    </Spin>
                  ),
                },
                {
                  key: 'detalles',
                  icon: <InboxOutlined />, label: `Productos/Servicios (${detallesFiltrados.length}${detalleSearch ? `/${documentoActivo?.detalles?.length || 0}` : ''})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('detalles')} tip="Cargando detalles...">
                      <div style={{ minHeight: 220 }}>
                        <Table dataSource={detallesFiltrados} columns={detalleColumns} rowKey={(r: any, i?: number) => r.id || i} size="small" pagination={false} scroll={{ x: 1100 }} />
                      </div>
                    </Spin>
                  ),
                },
                {
                  key: 'asientos',
                  label: `Asientos (${documentoActivo.asientos?.length || 0})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('asientos')} tip="Cargando asientos...">
                      <div style={{ minHeight: 220 }}>
                        <AsientosContableTable asientos={documentoActivo.asientos || []} scroll={{ x: 600 }} rowKey={(r: any) => r.id || r.asientoID} />
                      </div>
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
            <EntidadCard entidad={documentoActivo.entidad} fallbackTitulo={tipoEntidad === 'SUP' ? 'Suplidor' : 'Cliente'} />
            <TotalesCard subTotal={documentoActivo.subTotal} descuento={documentoActivo.descuento} impuestos={documentoActivo.impuestos} total={documentoActivo.total} alignRight={false}
              monedaSimbolo={documentoActivo.moneda?.simbolo || monedaDefault.simbolo}
              monedaNombre={documentoActivo.moneda?.nombre || monedaDefault.nombre}
              tasa={documentoActivo.tasa ?? 1}
            />
            {estadoDGII?.codigoQR && (
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <QRCode value={estadoDGII.codigoQR} size={140} />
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
                        <LockFilled style={{ fontSize: 14, color: '#595959' }} />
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
                <Descriptions.Item label="Fecha:">{formatDate(documentoActivo.fechaDocumento)}</Descriptions.Item>
                <Descriptions.Item label="Concepto:">{documentoActivo.concepto?.codigo ? `${documentoActivo.concepto.codigo} - ${toTitleCase(documentoActivo.concepto.nombre || '')}` : (documentoActivo.concepto?.nombre ? toTitleCase(documentoActivo.concepto.nombre) : '-')}<ConceptoInfoLabel concepto={documentoActivo.concepto} /></Descriptions.Item>
                <Descriptions.Item label="NCF:">{documentoActivo.ncf || '-'}</Descriptions.Item>

                <Descriptions.Item label="Tipo:">{documentoActivo.tipo ? `${documentoActivo.tipo.codigo} - ${toTitleCase(documentoActivo.tipo.nombre)}` : '—'}</Descriptions.Item>
                <Descriptions.Item label="Sucursal:">
                  <SucursalField codigoSucursal={documentoActivo.codigoSucursal} sucursal={documentoActivo.sucursal} />
                </Descriptions.Item>
                <Descriptions.Item label="NCF Modificado:">{(documentoActivo as any).ncfModificado || '-'}</Descriptions.Item>

                <Descriptions.Item label="Nota:" span={3}>
                  <span className="paces-nota-memo">{toTitleCase(documentoActivo.nota || '') || '-'}</span>
                </Descriptions.Item>
              </Descriptions>
          </Card>

          <Tabs
            defaultActiveKey="documentos"
            type="card"
            onChange={(key) => {
              // Secciones perezosas bajo demanda con guards anti doble fetch
              // Las secciones se cargan automaticamente junto al encabezado
              // (useCargaDocumento); aqui solo reintentos defensivos si faltaran.
            }}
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
                  key: 'documentos',
                  icon: <FileTextOutlined />,
                  label: `Documentos (${documentoActivo?.transaccionesAsociadas?.length || 0})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('relacionados')} tip="Cargando documentos...">
                      <div style={{ minHeight: 220 }}>
                        <TransaccionesAsociadasCard
                          documentos={documentoActivo?.transaccionesAsociadas || []}
                          readOnly={true}
                          rutas={rutasDocumentos}
                        />
                      </div>
                    </Spin>
                  ),
                },
                {
                  key: 'impuestos',
                  icon: <FileTextOutlined />,
                  label: `Impuestos (${documentoActivo.impuestosFactura?.length || 0})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('impuestos')} tip="Cargando impuestos...">
                      <div style={{ minHeight: 120 }}>
                        <TablaImpuestosDetalle dataSource={documentoActivo.impuestosFactura || []} />
                      </div>
                    </Spin>
                  ),
                },
                {
                  key: 'detalles',
                  icon: <InboxOutlined />, label: `Productos/Servicios (${detallesFiltrados.length}${detalleSearch ? `/${documentoActivo?.detalles?.length || 0}` : ''})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('detalles')} tip="Cargando detalles...">
                      <div style={{ minHeight: 220 }}>
                        <Table dataSource={detallesFiltrados} columns={detalleColumns} rowKey={(r: any, i?: number) => r.id || i} size="small" pagination={false} scroll={{ x: 1100 }} />
                      </div>
                    </Spin>
                  ),
                },
                {
                  key: 'asientos',
                  label: `Asientos (${documentoActivo.asientos?.length || 0})`,
                  children: (
                    <Spin spinning={seccionesCargando.has('asientos')} tip="Cargando asientos...">
                      <div style={{ minHeight: 220 }}>
                        <AsientosContableTable asientos={documentoActivo.asientos || []} scroll={{ x: 600 }} rowKey={(r: any) => r.id || r.asientoID} />
                      </div>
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
              monedaSimbolo={documentoActivo.moneda?.simbolo || monedaDefault.simbolo}
              monedaNombre={documentoActivo.moneda?.nombre || monedaDefault.nombre}
              tasa={documentoActivo.tasa ?? 1}
            />
            {estadoDGII?.codigoQR && (
              <div style={{ textAlign: 'center' }}>
                <QRCode value={estadoDGII.codigoQR} size={140} />
              </div>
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
        titulo="Factura Escaneada"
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

      <ModalDesaplicar
        open={modalDesaplicarOpen}
        onClose={() => setModalDesaplicarOpen(false)}
        onConfirm={handleDesaplicarConfirm}
        tituloDocumento={`${data?.documento?.codigo || rutaBase}-${data?.noDocumento || id}`}
      />

      <ModalAnular
        open={modalAnularOpen}
        onClose={() => setModalAnularOpen(false)}
        onConfirm={handleAnularConfirm}
        documento={`${data?.documento?.codigo || rutaBase}-${data?.noDocumento || ''}`}
        fechaDocumento={data?.fechaDocumento || ''}
        periodoCerrado={toPeriodoNum(data?.periodo) === 6}
        periodoCerradoSinCierre={toPeriodoNum(data?.periodo) === 6 && !fechasCierre?.[sucursalActiva]}
        fechaMinima={
          toPeriodoNum(data?.periodo) === 6 && fechasCierre?.[sucursalActiva]
            ? dayjs(fechasCierre[sucursalActiva]).add(1, 'day').format('YYYY-MM-DD')
            : undefined
        }
      />

      {/* Modal selector de impresora POS */}
      <ModalSeleccionarImpresoraPOS
        open={printerModalOpen}
        impresoras={printerList}
        seleccionada={selectedPrinter}
        onSelect={setSelectedPrinter}
        onConfirm={async () => {
          if (!selectedPrinter) return;
          qz.selectPrinter(selectedPrinter);
          setPrinterModalOpen(false);
          handleImprimirTicket();
        }}
        onClose={() => { setPrinterModalOpen(false); }}
      />
    </div>
  );
};

export default NotaCreditoDetalle;
