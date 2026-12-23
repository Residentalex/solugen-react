import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Button, Input, InputNumber,  Modal, Tag, Typography, Space, Row, Col, Alert, Table, Drawer, Tabs, message, DatePicker, theme, Tooltip } from 'antd';
import { Select } from '../../components/Select';
import { ArrowLeftOutlined, CopyOutlined, PrinterOutlined, CreditCardOutlined, StopOutlined, FolderOpenOutlined, FileExcelOutlined, ReloadOutlined, CodeOutlined, HeartOutlined, IdcardOutlined, ReadOutlined, EyeOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useAuthStore } from '../../stores/authStore';
import { getCompanyName, exportToExcel } from '../../utils/exportToExcel';
import { getMonedaSucursalActiva } from '../../utils/moneda';
import { useCompanyStore } from '../../stores/companyStore';
import { visanetApi } from '../../api/visanetApi';
import type {
  VisanetCierreDTO,
  VisanetCierreDetalleDTO,
  VisanetCierreGuardadoDTO,
  VisanetCierreImpresionDTO,
  VisanetCierrePruebaRespuestaDTO,
  VisanetResponseDTO,
  VisanetVoucherDTO,
  VisanetVoucherInputDTO,
} from '../../types/visanet';
import VisanetVoucher from '../../components/VisanetVoucher';
import { reportesConfigApi } from '../../api/reportesConfigApi';
import { companiaApi } from '../../api/companiaApi';
import { CODIGO_PLANTILLA_VSNT_VOUCHER, CODIGO_PLANTILLA_VSNT_ANULACION, CODIGO_PLANTILLA_VSNT_CIERRE } from '../../utils/ticketPlantilla';
import { formatTicketVoucherVisanet } from '../../utils/escpos-formatter';
import { escposToHtml } from '../../utils/escposToHtml';
import dayjs from 'dayjs';

const caracteresHtml: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#039;',
};

const escaparHtml = (valor: unknown): string =>
  String(valor ?? '').replace(/[&<>"']/g, (caracter) => caracteresHtml[caracter] ?? caracter);

const ESTILOS_COMPROBANTE_CIERRE_VISANET = `
  .comprobante-cierre-visanet {
    width: 80mm;
    min-height: 1px;
    padding: 4mm 4mm 6mm;
    box-sizing: border-box;
    background: #fff;
    color: #1f1f1f;
    font-family: "Courier New", monospace;
    font-size: 11px;
    line-height: 1.4;
  }
  .comprobante-cierre-visanet * { box-sizing: border-box; }
  .comprobante-cierre-visanet .encabezado { text-align: center; margin-bottom: 12px; }
  .comprobante-cierre-visanet h1 { margin: 0 0 3px; font-size: 15px; }
  .comprobante-cierre-visanet .empresa { font-weight: 700; }
  .comprobante-cierre-visanet .grupo { margin-top: 13px; break-inside: avoid; }
  .comprobante-cierre-visanet .fila-meta,
  .comprobante-cierre-visanet .movimiento-cabecera,
  .comprobante-cierre-visanet .movimiento-pie,
  .comprobante-cierre-visanet .fila-total { display: flex; justify-content: space-between; gap: 8px; }
  .comprobante-cierre-visanet .separador { border-top: 1px dashed #444; margin: 7px 0; }
  .comprobante-cierre-visanet .movimiento { margin: 6px 0; }
  .comprobante-cierre-visanet .movimiento-detalle { color: #444; overflow-wrap: anywhere; }
  .comprobante-cierre-visanet .anulacion { font-weight: 700; }
  .comprobante-cierre-visanet .resumen { margin-top: 16px; }
  .comprobante-cierre-visanet .fila-total { padding: 2px 0; }
  .comprobante-cierre-visanet .neto { font-size: 13px; font-weight: 700; border-top: 1px dashed #444; margin-top: 5px; padding-top: 5px; }
  .comprobante-cierre-visanet .pie { margin-top: 18px; text-align: center; font-weight: 700; }
`;

const { Title, Text } = Typography;

const SUBSIDIO_OPCIONES = [
  { label: 'COMER ES PRIMERO', value: ' ' },
  { label: 'ENVEJECIENTES', value: 'E' },
  { label: 'BONO ESCOLAR', value: 'F' },
  { label: 'ILAE', value: 'G' },
  { label: 'ESTUDIANTES', value: 'B' },
  { label: 'PIPP', value: 'D' },
  { label: 'BONOGAS HOGAR', value: 'C' },
  { label: 'BONOGAS CHOFER', value: 'H' },
  { label: 'MEDICINA', value: 'A' },
  { label: 'BONO LUZ', value: 'I' },
  { label: 'OPORTUNIDAD 14/24', value: 'O' },
  { label: 'TRANSFORMANDO MI PAIS', value: 'T' },
  { label: 'MOTOBEN', value: 'M' },
];

const SUBSIDIO_MONTOS: Record<string, number> = {
  ' ': 1650,   // COMER ES PRIMERO
  'E': 400,    // ENVEJECIENTES
  'F': 300,    // BONO ESCOLAR
};

const SUBSIDIO_NOMBRES: Record<string, string> = {
  ' ': 'COMER ES PRIMERO',
  'G': 'ILAE',
  'B': 'ESTUDIANTES',
  'E': 'ENVEJECIENTES',
  'D': 'PIPP',
  'C': 'BONOGAS HOGAR',
  'H': 'BONOGAS CHOFER',
  'A': 'MEDICINA',
  'I': 'BONO LUZ',
  'F': 'BONO ESCOLAR',
  'O': 'OPORTUNIDAD 14/24',
  'T': 'TRANSFORMANDO MI PAIS',
  'M': 'MOTOBEN',
};

/**
 * Asegura que la respuesta traiga fecha de transacción para imprimir el voucher:
 * si el POS no la devolvió, una venta fresca es de hoy. Se usa mediodía local
 * (T12:00:00) para que formatFechaCorta no corra el día por zona horaria (UTC-4).
 */
const conFechaTransaccion = (res: VisanetResponseDTO): VisanetResponseDTO => {
  if (res.transactionDate && res.transactionTime) return res;
  const ahora = new Date();
  const fecha = res.transactionDate
    || `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}T12:00:00`;
  const hora = res.transactionTime
    || `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}:${String(ahora.getSeconds()).padStart(2, '0')}`;
  return { ...res, transactionDate: fecha, transactionTime: hora };
};

/**
 * Un voucher está anulado si ANULADO es 'T' (backend actual) o 'S' (legacy).
 */
const esAnulado = (valor?: string): boolean => valor === 'T' || valor === 'S';

/**
 * Extrae la fecha (yyyy-MM-dd) del prefijo del NOSEC (VN{yyMMdd}-...).
 * La tabla VOUCHERS no tiene una columna de fecha utilizable: TRANSACTION_DATE
 * llega vacia desde el ECR, y la hora solo existe en CTRANSAC (endpoint vouchers-cierre).
 * Para los vouchers del dia la unica fuente es el prefijo del NOSEC.
 */
const FECHA_EN_NOSEC = /^VN(\d{2})(\d{2})(\d{2})-/;

const fechaIsoDeNoSec = (noSec?: string): string | undefined => {
  const match = FECHA_EN_NOSEC.exec(noSec || '');
  return match ? `20${match[1]}-${match[2]}-${match[3]}` : undefined;
};

/** Tipo de operación que determina la plantilla y el label del voucher. */
type TipoOpVoucher = 'venta' | 'subsidio' | 'anulacion' | 'cierre';

const CODIGO_PLANTILLA_POR_OP: Record<TipoOpVoucher, string> = {
  venta: CODIGO_PLANTILLA_VSNT_VOUCHER,
  subsidio: CODIGO_PLANTILLA_VSNT_VOUCHER,
  anulacion: CODIGO_PLANTILLA_VSNT_ANULACION,
  cierre: CODIGO_PLANTILLA_VSNT_CIERRE,
};

const labelOperacionVoucher = (tipoOp: TipoOpVoucher, subsidyIdParam?: string): string => {
  if (tipoOp === 'anulacion') return 'ANULACION';
  if (tipoOp === 'cierre') return 'CIERRE DE LOTE';
  if (tipoOp === 'venta') return 'VENTA';
  return SUBSIDIO_NOMBRES[subsidyIdParam ?? ''] || 'SUBSIDIO';
};

/** El host del cierre es el issuerName tal como lo devuelve el terminal. */
const marcaCierre = (valor?: string): string =>
  String(valor ?? '').trim().toUpperCase() || 'SIN MARCA';

const loteCierre = (valor?: string | number): string => {
  const texto = String(valor ?? '').trim();
  return /^\d+$/.test(texto) ? texto.padStart(3, '0') : texto;
};

const fechaCierreCorta = (valor?: string): string => {
  const texto = String(valor ?? '').trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1].slice(2)}`;
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(texto);
  if (dmy) return `${dmy[1]}/${dmy[2]}/${dmy[3].slice(2)}`;
  return texto;
};

const panCierre = (valor?: string): string => {
  const limpio = String(valor ?? '').replace(/[^0-9Xx]/g, '');
  const digitos = limpio.replace(/\D/g, '');
  const primero = limpio[0] || digitos[0] || 'X';
  const ultimos = (digitos.slice(-4) || limpio.slice(-4) || '****').padStart(4, '*');
  return `${primero}XXX XXXX XXXX ${ultimos}`;
};

const montoCierre = (valor: number): string => valor.toFixed(2);

const montoCierreTotal = (valor: number): string =>
  valor.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Aplana la respuesta CLOSE (o el shape que arma vouchers-cierre) a una lista
 * de filas que imprime la plantilla VSNT_CIERRE, con cabecera por host/lote.
 */
const construirCierreImpresion = (
  acquirers: Array<{ acquirerName?: string; batchNumber?: string | number; data?: any[] }> | undefined,
  base: Record<string, any> = {},
): VisanetCierreImpresionDTO => {
  const detalle: VisanetCierreDetalleDTO[] = [];
  let merchantId = String(base.merchantId ?? '');
  let terminalId = String(base.terminalId ?? '');
  let primeraFecha = '';

  (acquirers ?? []).forEach((acquirer) => {
    const items = Array.isArray(acquirer?.data) ? acquirer.data : [];
    if (items.length === 0) return;

    const inicioGrupo = detalle.length;
    const lote = loteCierre(acquirer.batchNumber ?? items[0]?.batchNumber);
    const host = marcaCierre(items[0]?.issuerName || items[0]?.acquirerName || acquirer.acquirerName);

    items.forEach((item, indice) => {
      // El PAX envia los montos en centavos (1500 = 15.00).
      const monto = (Number(item.totalAmount) || 0) / 100;
      const anulada = String(item.transactionName ?? '').toUpperCase().includes('VOID') || monto < 0;
      const fechaTexto = String(item.transactionDate ?? item.datetime ?? '');
      const horaTexto = String(item.transactionTime ?? String(item.datetime ?? '').split(' ')[1] ?? '');
      const marca = marcaCierre(item.issuerName || item.acquirerName || host);

      detalle.push({
        host,
        lote,
        ref: String(indice + 1).padStart(6, '0'),
        pan: panCierre(item.panMasked || item.pan),
        marca,
        approval: String(item.approval || item.authorization || ''),
        fecha: fechaCierreCorta(fechaTexto),
        hora: horaTexto,
        tipo: anulada ? 'VENTA ANULADA' : 'VENTA NORMAL',
        monto,
        montoTexto: montoCierre(monto),
        primerodelGrupo: indice === 0 ? 1 : 0,
        ultimodelGrupo: indice === items.length - 1 ? 1 : 0,
      });

      if (!merchantId && item.merchantId) merchantId = String(item.merchantId);
      if (!terminalId && item.terminalId) terminalId = String(item.terminalId);
      if (!primeraFecha && fechaTexto) primeraFecha = fechaTexto;
    });

    // Total del lote en el ultimo item del grupo (lo imprime la plantilla).
    const totalLote = detalle.slice(inicioGrupo).reduce((suma, d) => suma + d.monto, 0);
    const ultimo = detalle[detalle.length - 1];
    if (ultimo) {
      ultimo.totalLote = totalLote;
      ultimo.totalLoteTexto = montoCierre(totalLote);
    }
  });

  const anulaciones = detalle.filter((d) => d.tipo === 'VENTA ANULADA');
  // Ventas suma todas las transacciones (incluidas las anuladas) en valor absoluto.
  const ventasMonto = detalle.reduce((total, d) => total + Math.abs(d.monto), 0);
  const anulacionesMonto = anulaciones.reduce((total, d) => total + d.monto, 0);
  const totalMonto = ventasMonto + anulacionesMonto;
  // Ventas cuenta todas las transacciones, incluidas las que luego se anularon.
  const ventasCantidad = detalle.length;

  return {
    exitoso: true,
    detalle,
    ventasCantidad,
    ventasMonto,
    ventasMontoTexto: montoCierreTotal(ventasMonto),
    anulacionesCantidad: anulaciones.length,
    anulacionesMonto,
    anulacionesMontoTexto: montoCierreTotal(anulacionesMonto),
    totalCantidad: ventasCantidad - anulaciones.length,
    totalMonto,
    totalMontoTexto: montoCierreTotal(totalMonto),
    fechaCierre: fechaCierreCorta(primeraFecha) || fechaCierreCorta(new Date().toISOString()),
    merchantId,
    terminalId,
  };
};

/**
 * Convierte la respuesta cruda del cierre de lote al shape que espera la
 * plantilla VSNT_CIERRE. Si el terminal no devolvió JSON válido, conserva el
 * texto como mensaje.
 */
const parseCierre = (raw: unknown): VisanetCierreImpresionDTO => {
  try {
    const datos = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const base = datos && typeof datos === 'object' ? (datos as Record<string, any>) : {};
    return { ...base, ...construirCierreImpresion(base.acquirers, base) };
  } catch {
    return {
      exitoso: true,
      mensajeRespuesta: typeof raw === 'string' ? raw : '',
      ...construirCierreImpresion([], {}),
    };
  }
};

/** Representa los bytes de control del ESC/POS de forma legible (visor crudo). */
const escposCrudoVisible = (raw: string): string => raw
  .replace(/\x1B/g, '<ESC>')
  .replace(/\x1D/g, '<GS>')
  .replace(/\x0C/g, '<FF>')
  .replace(/[\x00-\x08\x0B\x0E-\x1F\x7F]/g, (c) => `<#${c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()}>`);

const VisanetTest: React.FC = () => {
  const navigate = useNavigate();
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);

  // Estado de carga y resultado
  const [loading, setLoading] = useState<string | null>(null);
  const [resultado, setResultado] = useState<VisanetResponseDTO | string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Bloqueo global de operacion: solo una accion incompatible puede ejecutarse a
  // la vez. El ref evita que un doble clic dispare dos veces la misma peticion en
  // el mismo tick; el estado bloquea la UI mientras dura la operacion.
  const operacionRef = useRef<string | null>(null);
  const [operacionEnProceso, setOperacionEnProceso] = useState(false);
  const [operacionActual, setOperacionActual] = useState<string | null>(null);

  // Última venta ejecutada (se conserva para imprimir el voucher)
  const [montoPesos, setMontoPesos] = useState<number | null>(null);
  const [tokenECR, setTokenECR] = useState<string>('');

  // Campos Subsidio
  const [subsidioMontoPesos, setSubsidioMontoPesos] = useState<number | null>(null);
  const [subsidyId, setSubsidyId] = useState<string>('');
  // Subsidio seleccionado en el listado (pendiente de confirmación)
  const [subsidioConfirmacion, setSubsidioConfirmacion] = useState<{ subsidyId: string; montoPesos: number } | null>(null);

  // Modales de operación
  const [venderModalOpen, setVenderModalOpen] = useState(false);
  const [venderMonto, setVenderMonto] = useState<number | null>(null);
  const [venderTokenECR, setVenderTokenECR] = useState<string>('');

  const [anularModalOpen, setAnularModalOpen] = useState(false);
  const [anularTokenId, setAnularTokenId] = useState<string>('');

  const [cerrarLoteModalOpen, setCerrarLoteModalOpen] = useState(false);
  const [cierrePruebaModalOpen, setCierrePruebaModalOpen] = useState(false);
  const [jsonCierrePrueba, setJsonCierrePrueba] = useState('');
  const [vistaCierrePruebaOpen, setVistaCierrePruebaOpen] = useState(false);
  const [contenidoCierrePrueba, setContenidoCierrePrueba] = useState('');
  const [exportandoCierrePrueba, setExportandoCierrePrueba] = useState(false);
  const comprobanteCierrePruebaRef = useRef<HTMLDivElement>(null);

  // Tipo de la última operación ejecutada (define plantilla y label del voucher)
  const [tipoResultado, setTipoResultado] = useState<TipoOpVoucher>('venta');

  // Modal Visualizar ESC/POS
  const [escposModalOpen, setEscposModalOpen] = useState(false);
  const [escposContenido, setEscposContenido] = useState<{
    titulo: string; raw: string; html: string; anchoLinea: number; fontFamily?: string;
  } | null>(null);

  // Drawer de JSON de respuesta (soporte)
  const [jsonDrawerOpen, setJsonDrawerOpen] = useState(false);

  // Registros del día (vouchers)
  const [vouchers, setVouchers] = useState<VisanetVoucherDTO[]>([]);
  const [vouchersLoading, setVouchersLoading] = useState(false);
  const [generandoCierre, setGenerandoCierre] = useState(false);
  const [fechaFiltro, setFechaFiltro] = useState<dayjs.Dayjs | null>(dayjs());
  const cargarVouchersRef = useRef<string | null>(null);

  // Cierre con rango (GET /visanet/{sucursal}/vouchers-cierre): JSON + impresión térmica
  const [cierreVouchers, setCierreVouchers] = useState<VisanetCierreDTO[] | null>(null);
  const [cierreDrawerOpen, setCierreDrawerOpen] = useState(false);
  const [obteniendoCierre, setObteniendoCierre] = useState(false);
  const [imprimiendoCierre, setImprimiendoCierre] = useState(false);

  // Cierres guardados (CIERRES_VISANET) para reimprimir sin recalcular
  const [cierresGuardados, setCierresGuardados] = useState<VisanetCierreGuardadoDTO[]>([]);
  const [cierresLoading, setCierresLoading] = useState(false);
  const [reimprimiendoCierreId, setReimprimiendoCierreId] = useState<number | null>(null);
  const [cierreGuardadoJsonOpen, setCierreGuardadoJsonOpen] = useState(false);
  const [cierreGuardadoJson, setCierreGuardadoJson] = useState('');

  // Estado del modal voucher
  const [voucherVisible, setVoucherVisible] = useState(false);

  // Datos de empresa
  const companyStore = useCompanyStore();
  const [companyName, setCompanyName] = useState('');
  const [sucursalName, setSucursalName] = useState('');
  const [simMoneda, setSimMoneda] = useState('RD$');
  const [tipoOperacion, setTipoOperacion] = useState<'venta' | 'subsidio'>('venta');

  // Tokens del tema: sustituyen fondosclaros hardcodeados para no romper el modo oscuro.
  const { token } = theme.useToken();

  /** Devuelve true si ya hay una operacion en proceso y avisa al usuario. */
  const bloquearSiOcupado = (): boolean => {
    if (!operacionRef.current) return false;
    message.warning(`Espera a que termine la operacion en proceso: ${operacionRef.current}.`);
    return true;
  };

  /** Toma el candado global e inicializa el estado de carga de la accion. */
  const iniciarOperacion = (clave: string, etiqueta: string): boolean => {
    if (bloquearSiOcupado()) return false;
    operacionRef.current = etiqueta;
    setOperacionEnProceso(true);
    setOperacionActual(etiqueta);
    setLoading(clave);
    return true;
  };

  /** Libera el candado global y limpia el estado de carga. */
  const finalizarOperacion = () => {
    operacionRef.current = null;
    setOperacionEnProceso(false);
    setOperacionActual(null);
    setLoading(null);
  };

  // Obtener datos de empresa al iniciar
  useEffect(() => {
    getCompanyName(sucursalActiva).then(setCompanyName);
    setSimMoneda(getMonedaSucursalActiva().simbolo);
    const suc = companyStore.data.sucursales.find((s: any) => s.sucursal === sucursalActiva);
    setSucursalName(suc?.nombre || '');
  }, [sucursalActiva]);

  // Carga los vouchers del día (GET /visanet/{sucursal}/vouchers-dia?fecha=yyyy-MM-dd)
  const cargarVouchersDelDia = useCallback(async (fecha?: dayjs.Dayjs) => {
    const clave = fecha?.format('YYYY-MM-DD') || 'hoy';
    // Evita solicitudes superpuestas para la misma fecha
    if (cargarVouchersRef.current === clave) return;
    cargarVouchersRef.current = clave;
    setVouchersLoading(true);
    try {
      const fechaParam = fecha ? fecha.format('YYYY-MM-DD') : undefined;
      const data = await visanetApi.obtenerVouchersDelDia(sucursalActiva, fechaParam);
      // Solo actualizar si esta sigue siendo la última solicitud
      if (cargarVouchersRef.current === clave) {
        setVouchers(data || []);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al cargar los vouchers');
    } finally {
      if (cargarVouchersRef.current === clave) {
        setVouchersLoading(false);
      }
      cargarVouchersRef.current = null;
    }
  }, [sucursalActiva]);

  // Carga los cierres guardados del día (GET /visanet/{sucursal}/cierres?fecha=yyyy-MM-dd)
  const cargarCierresGuardados = useCallback(async (fecha?: dayjs.Dayjs) => {
    setCierresLoading(true);
    try {
      const fechaParam = (fecha ?? dayjs()).format('YYYY-MM-DD');
      const data = await visanetApi.obtenerCierres(sucursalActiva, fechaParam);
      setCierresGuardados(data || []);
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al cargar los cierres guardados');
    } finally {
      setCierresLoading(false);
    }
  }, [sucursalActiva]);

  // Cargar registros del día al montar
  useEffect(() => {
    cargarVouchersDelDia(dayjs());
    void cargarCierresGuardados(dayjs());
  }, [cargarVouchersDelDia, cargarCierresGuardados]);

  // Handlers
  const ejecutarVenta = async (montoPesosParam: number, tokenECRParam?: string): Promise<boolean> => {
    if (!montoPesosParam || montoPesosParam <= 0) {
      setError('Ingresa un monto válido mayor a 0');
      return false;
    }
    if (!iniciarOperacion('vender', 'la venta')) return false;
    setError(null);
    setResultado(null);
    try {
      const res = conFechaTransaccion(await visanetApi.vender(sucursalActiva, 0, montoPesosParam, tokenECRParam || undefined));
      setResultado(res);
      setTipoOperacion('venta');
      setTipoResultado('venta');
      setMontoPesos(montoPesosParam);
      setTokenECR(tokenECRParam || '');
      await cargarVouchersDelDia(dayjs());
      if (res?.exitoso) {
        imprimirVoucherConDatos('venta', res, montoPesosParam);
      }
      return !!res?.exitoso;
    } catch (err: any) {
      setError(err?.response?.data?.errorMessage || err.message || 'Error al vender');
      return false;
    } finally {
      finalizarOperacion();
    }
  };

  // Genera un comprobante desde la respuesta CLOSE ya recibida de Visanet.
  const handleVisualizarCierrePrueba = async () => {
    let cierre: VisanetCierrePruebaRespuestaDTO;
    try {
      cierre = JSON.parse(jsonCierrePrueba) as VisanetCierrePruebaRespuestaDTO;
    } catch {
      message.error('El contenido no es un JSON valido.');
      return;
    }

    const adquirentes = (cierre.acquirers ?? []).filter(
      (adquirente) => Array.isArray(adquirente.data) && adquirente.data.length > 0,
    );
    if (!adquirentes.length) {
      message.warning('El JSON no contiene transacciones de cierre para visualizar.');
      return;
    }

    if (!iniciarOperacion('cierrePrueba', 'el comprobante de cierre')) return;
    setGenerandoCierre(true);

    try {
      const sucursal = companyStore.data.sucursales.find((item: any) => item.sucursal === sucursalActiva);
      let companiaInfo = {
        nombre: sucursal?.nombre || sucursalName || '',
        direccion: sucursal?.direccion || '',
        telefono: sucursal?.telefono || '',
        fax: sucursal?.fax || '',
        rnc: sucursal?.rnc || '',
      };

      try {
        const compania = await companiaApi.obtenerActiva(sucursalActiva);
        if (compania?.nombre) {
          companiaInfo = {
            nombre: compania.nombre || companiaInfo.nombre,
            direccion: compania.direccion || companiaInfo.direccion,
            telefono: compania.telefono || companiaInfo.telefono,
            fax: compania.fax || companiaInfo.fax,
            rnc: compania.rnc || companiaInfo.rnc,
          };
        }
      } catch {
        // Se usan los datos de la sucursal si no se puede consultar la compania.
      }

      let totalVentas = 0;
      let totalAnulaciones = 0;
      let cantidadVentas = 0;
      let cantidadAnulaciones = 0;

      const detalleAdquirentes = adquirentes.map((adquirente) => {
        const transacciones = adquirente.data ?? [];
        const primera = transacciones[0];
        const host = primera?.acquirerName || 'SIN HOST';
        const lote = String(primera?.batchNumber || adquirente.batchNumber || '').padStart(3, '0');
        const movimientos = transacciones.map((transaccion) => {
          const monto = Math.abs(Number(transaccion.totalAmount) || 0);
          const esAnulacion =
            transaccion.transactionName?.toUpperCase().includes('VOID') ||
            Number(transaccion.totalAmount) < 0;

          if (esAnulacion) {
            totalAnulaciones += monto;
            cantidadAnulaciones += 1;
          } else {
            totalVentas += monto;
            cantidadVentas += 1;
          }

          const fecha = transaccion.transactionDate || transaccion.datetime?.split(' ')[0] || '';
          const hora = transaccion.transactionTime || transaccion.datetime?.split(' ').slice(1).join(' ') || '';
          const referencia = transaccion.approval || transaccion.authorization || transaccion.rrn || 'SIN REF.';

          return `
            <div class="movimiento ${esAnulacion ? 'anulacion' : ''}">
              <div class="movimiento-cabecera"><span>REF.: ${escaparHtml(referencia)}</span><span>${escaparHtml(host)}</span></div>
              <div class="movimiento-detalle">TARJETA: ${escaparHtml(transaccion.pan || '')}</div>
              <div class="movimiento-pie"><span>FECHA: ${escaparHtml(fecha)}${hora ? ' ' + escaparHtml(hora) : ''}</span><span>${escaparHtml(simMoneda)} ${(esAnulacion ? -monto : monto).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
              <div>${esAnulacion ? 'VENTA ANULADA' : 'VENTA NORMAL'}</div>
            </div>`;
        }).join('<div class="separador"></div>');

        return `<section class="grupo">
          <div class="fila-meta"><strong>HOST: ${escaparHtml(host)}</strong><strong>LOTE: ${escaparHtml(lote)}</strong></div>
          <div class="separador"></div>${movimientos}
        </section>`;
      }).join('');

      const totalNeto = totalVentas - totalAnulaciones;
      const cantidadTotal = cantidadVentas - cantidadAnulaciones;
      const formatoMonto = (monto: number) =>
        `${escaparHtml(simMoneda)} ${monto.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

      setContenidoCierrePrueba(`
        <header class="encabezado">
          ${companiaInfo.nombre ? `<div class="empresa">${escaparHtml(companiaInfo.nombre)}</div>` : ''}
          ${companiaInfo.direccion ? `<div>${escaparHtml(companiaInfo.direccion)}</div>` : ''}
          ${companiaInfo.telefono || companiaInfo.fax ? `<div>Tel.: ${escaparHtml(companiaInfo.telefono)}${companiaInfo.telefono && companiaInfo.fax ? ' &nbsp; ' : ''}${companiaInfo.fax ? `Fax: ${escaparHtml(companiaInfo.fax)}` : ''}</div>` : ''}
          ${companiaInfo.rnc ? `<div>RNC: ${escaparHtml(companiaInfo.rnc)}</div>` : ''}
          <h1>CIERRE PORTAL</h1>
          <div>${escaparHtml(cierre.responseMessage || '')}</div>
        </header>
        ${detalleAdquirentes}
        <section class="resumen">
          <div class="separador"></div>
          <div class="fila-total"><span>Ventas: ${cantidadVentas}</span><strong>${formatoMonto(totalVentas)}</strong></div>
          <div class="fila-total"><span>Anulaciones: ${cantidadAnulaciones}</span><strong>${formatoMonto(-totalAnulaciones)}</strong></div>
          <div class="fila-total neto"><span>Total: ${cantidadTotal}</span><strong>${formatoMonto(totalNeto)}</strong></div>
        </section>
        <footer class="pie">** CIERRE COMPLETO **</footer>
      `);
      setCierrePruebaModalOpen(false);
      setVistaCierrePruebaOpen(true);
    } catch {
      message.error('No fue posible generar el comprobante.');
    } finally {
      setGenerandoCierre(false);
      finalizarOperacion();
    }
  };

  const capturarCierrePrueba = async () => {
    const comprobante = comprobanteCierrePruebaRef.current;
    if (!comprobante) {
      message.error('No se encontro el comprobante para exportar.');
      return null;
    }

    const { default: html2canvas } = await import('html2canvas');
    return html2canvas(comprobante, {
      backgroundColor: '#ffffff',
      scale: 2,
      useCORS: true,
      logging: false,
      width: comprobante.scrollWidth,
      height: comprobante.scrollHeight,
      windowWidth: comprobante.scrollWidth,
      windowHeight: comprobante.scrollHeight,
    });
  };

  const handleGuardarCierrePruebaPdf = async () => {
    if (!iniciarOperacion('exportar', 'la exportacion del cierre')) return;
    setExportandoCierrePrueba(true);
    try {
      const lienzo = await capturarCierrePrueba();
      if (!lienzo) return;

      const { jsPDF } = await import('jspdf');
      const anchoMm = 80;
      const altoMm = (lienzo.height / lienzo.width) * anchoMm;
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [anchoMm, altoMm] as [number, number],
        compress: true,
      });
      pdf.addImage(lienzo.toDataURL('image/png'), 'PNG', 0, 0, anchoMm, altoMm, undefined, 'FAST');

      const url = URL.createObjectURL(pdf.output('blob'));
      const ventanaPdf = window.open(url, '_blank');
      if (!ventanaPdf) {
        const enlace = document.createElement('a');
        enlace.href = url;
        enlace.download = 'cierre-visanet.pdf';
        enlace.click();
        message.warning('El navegador bloqueo la nueva pestana; se descargo el PDF.');
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      console.error('No fue posible generar el PDF de cierre Visanet.', error);
      message.error('No fue posible generar el PDF del cierre.');
    } finally {
      setExportandoCierrePrueba(false);
      finalizarOperacion();
    }
  };

  const handleDescargarCierrePruebaPng = async () => {
    if (!iniciarOperacion('exportar', 'la exportacion del cierre')) return;
    setExportandoCierrePrueba(true);
    try {
      const lienzo = await capturarCierrePrueba();
      if (!lienzo) return;

      const blob = await new Promise<Blob | null>((resolver) => lienzo.toBlob(resolver, 'image/png'));
      if (!blob) throw new Error('No se pudo crear la imagen del comprobante.');

      const url = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = 'cierre-visanet.png';
      enlace.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch (error) {
      console.error('No fue posible generar la imagen de cierre Visanet.', error);
      message.error('No fue posible descargar la imagen del cierre.');
    } finally {
      setExportandoCierrePrueba(false);
      finalizarOperacion();
    }
  };

  const confirmarVentaModal = async () => {
    if (!venderMonto || venderMonto <= 0) {
      message.warning('Ingresa un monto válido mayor a 0');
      return;
    }
    // El modal permanece abierto durante el procesamiento: se cierra solo si la venta fue exitosa.
    const exitoso = await ejecutarVenta(venderMonto, venderTokenECR || undefined);
    if (exitoso) {
      setVenderModalOpen(false);
    }
  };

  const ejecutarVentaSubsidio = async (subsidyIdParam: string, montoPesosParam: number): Promise<boolean> => {
    if (!montoPesosParam || montoPesosParam <= 0) {
      setError('Ingresa un monto válido mayor a 0');
      return false;
    }
    if (!iniciarOperacion('subsidio', 'la venta de subsidio')) return false;
    setError(null);
    setResultado(null);
    try {
      const res = conFechaTransaccion(await visanetApi.venderSubsidio(sucursalActiva, 0, montoPesosParam, subsidyIdParam));
      setResultado(res);
      setTipoOperacion('subsidio');
      setTipoResultado('subsidio');
      await cargarVouchersDelDia(dayjs());
      if (res?.exitoso) {
        imprimirVoucherConDatos('subsidio', res, montoPesosParam, subsidyIdParam);
      }
      return !!res?.exitoso;
    } catch (err: any) {
      setError(err?.response?.data?.errorMessage || err.message || 'Error al vender con subsidio');
      return false;
    } finally {
      finalizarOperacion();
    }
  };

  const handleVenderSubsidio = async () => {
    await ejecutarVentaSubsidio(subsidyId, subsidioMontoPesos ?? 0);
  };

  const ejecutarAnulacion = async (tokenIdParam: string): Promise<boolean> => {
    if (!iniciarOperacion('anular', 'la anulacion')) return false;
    setError(null);
    setResultado(null);
    try {
      const res = await visanetApi.anular(sucursalActiva, tokenIdParam);
      setResultado(res);
      setTipoResultado('anulacion');
      await cargarVouchersDelDia(dayjs());
      if (res?.exitoso) {
        // Imprime el voucher de anulación con su plantilla (VSNT_ANULACION)
        await imprimirVoucherConDatos('anulacion', conFechaTransaccion(res), Number(res.totalAmount) || 0);
      }
      return !!res?.exitoso;
    } catch (err: any) {
      setError(err?.response?.data?.errorMessage || err.message || 'Error al anular');
      return false;
    } finally {
      finalizarOperacion();
    }
  };

  const confirmarAnularModal = async () => {
    const token = anularTokenId.trim();
    if (!token) {
      message.warning('Ingresa el TokenId a anular');
      return;
    }
    // El modal permanece abierto durante el procesamiento: se cierra solo si la anulacion fue exitosa.
    const exitoso = await ejecutarAnulacion(token);
    if (exitoso) {
      setAnularModalOpen(false);
      setAnularTokenId('');
    }
  };

  const confirmarCerrarLoteModal = async () => {
    // El modal permanece abierto durante el procesamiento: se cierra solo si el cierre fue exitoso.
    if (!iniciarOperacion('cerrar', 'el cierre de lote')) return;
    setError(null);
    setResultado(null);
    try {
      const res = await visanetApi.cerrarLote(sucursalActiva);
      const cierre = parseCierre(res.respuestaECRT);
      setResultado(cierre);
      setTipoResultado('cierre');
      await Promise.all([
        cargarVouchersDelDia(dayjs()),
        cargarCierresGuardados(dayjs()),
      ]);

      if (res.vouchersMarcados > 0) {
        message.success(`${res.vouchersMarcados} voucher(s) marcados como cerrados`);
      } else if (res.errorMarcado) {
        message.warning(`Cierre realizado, pero no se pudieron marcar los vouchers: ${res.errorMarcado}`);
      }
      if (res.errorGuardado) {
        message.warning(`Cierre realizado, pero no se pudo guardar: ${res.errorGuardado}`);
      }

      // Imprime el comprobante de cierre de lote con su plantilla (VSNT_CIERRE)
      await imprimirVoucherConDatos('cierre', cierre, 0);
      setCerrarLoteModalOpen(false);
    } catch (err: any) {
      setError(err?.response?.data?.errorMessage || err.message || 'Error al cerrar lote');
    } finally {
      finalizarOperacion();
    }
  };

  // Prepara plantilla, compañía y datos del voucher según el tipo de operación.
  const prepararDatosVoucher = async (
    tipoOp: TipoOpVoucher,
    resultadoVenta: VisanetResponseDTO,
    monto: number,
    subsidyIdParam?: string
  ) => {
    // 1. Obtener plantilla según la operación (venta/subsidio → VOUCHER,
    //    anulación → ANULACION, cierre de lote → CIERRE)
    const codigoPlantilla = CODIGO_PLANTILLA_POR_OP[tipoOp];
    const plantilla = await reportesConfigApi.obtenerPorCodigo(codigoPlantilla);
    if (!plantilla) {
      message.error(`No hay plantilla ESC/POS asignada para ${codigoPlantilla}.`);
      return null;
    }

    // 2. Info de la compañía. El nombre comercial vive en parametros.descripcion
    //    (ej: 'Almacenes del Este, S. A. [Orense Plaza]') y lo expone
    //    /Compania/activa; si falla, se usan los datos de la sucursal.
    const suc = companyStore.data.sucursales.find((s: any) => s.sucursal === sucursalActiva);
    let companyInfo = {
      nombre: suc?.nombre || '',
      direccion: suc?.direccion || '',
      telefono: suc?.telefono || '',
      rnc: suc?.rnc || '',
      fax: suc?.fax || '',
      slogan: suc?.slogan || '',
    };
    try {
      const compania = await companiaApi.obtenerActiva(sucursalActiva);
      if (compania?.nombre) {
        companyInfo = {
          nombre: compania.nombre,
          direccion: compania.direccion || companyInfo.direccion,
          telefono: compania.telefono || companyInfo.telefono,
          rnc: compania.rnc || companyInfo.rnc,
          fax: compania.fax || companyInfo.fax,
          slogan: compania.slogan || companyInfo.slogan,
        };
      }
    } catch {
      // Sin respuesta del servicio de compañía: se conservan los datos de la sucursal.
    }

    // 3. Data del voucher para el template
    //    La empresa se inyecta como `sucursal` porque el backend descarta el
    //    objeto `company` del payload y el agente resuelve `sucursal.nombre`,
    //    `sucursal.rnc`, etc. al imprimir (mismo contrato que FPV).
    const dataVoucher: VisanetVoucherInputDTO = {
      ...resultadoVenta,
      montoPesos: monto,
      simMoneda,
      sucursalName,
      subsidioLabel: labelOperacionVoucher(tipoOp, subsidyIdParam),
      compania: companyInfo.nombre,
      direccion: companyInfo.direccion,
      telefono: companyInfo.telefono,
      rnc: companyInfo.rnc,
      fax: companyInfo.fax,
      slogan: companyInfo.slogan,
      sucursal: {
        nombre: companyInfo.nombre,
        direccion: companyInfo.direccion,
        telefono: companyInfo.telefono,
        rnc: companyInfo.rnc,
        fax: companyInfo.fax,
        slogan: companyInfo.slogan,
      },
    };

    return { plantilla, companyInfo, dataVoucher };
  };

  // Imprime el voucher usando el servicio standalone Solugen.Impresion.Service (igual que /FPV).
  // La plantilla depende del tipo de operación (venta/subsidio/anulación/cierre).
  const imprimirVoucherConDatos = async (
    tipoOp: TipoOpVoucher,
    resultadoVenta: VisanetResponseDTO,
    monto: number,
    subsidyIdParam?: string
  ) => {
    try {
      const prep = await prepararDatosVoucher(tipoOp, resultadoVenta, monto, subsidyIdParam);
      if (!prep) return;

      // 4. Payload para el servicio de impresion
      const payload = await reportesConfigApi.obtenerPayloadImpresion(prep.plantilla.plantillaId, {
        tipoDoc: 'TICKET_VSNT',
        data: prep.dataVoucher,
        company: prep.companyInfo,
        feedLines: 3,
        cut: true,
        copias: 1,
      });

      // 5. Enviar al servicio standalone (mismo flujo que /FPV)
      const servicioLocalUrl = import.meta.env.VITE_IMPRESSION_SERVICE_URL || 'http://localhost:5010/imprimir';
      const resultado = await reportesConfigApi.imprimirLocal(payload, servicioLocalUrl);
      if (resultado.ok) {
        message.success('Voucher enviado a la impresora');
      } else {
        message.error(resultado.error ?? 'Error al imprimir: el servicio local no respondió');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.errorMessage || err?.response?.data?.ErrorMessage || 'Error al imprimir el voucher';
      message.error(msg);
    } finally {
      finalizarOperacion();
    }
  };

  // Visualiza EXACTAMENTE el ESC/POS que se enviaría a la impresora: se renderiza
  // con el mismo formateador TypeScript que ejecuta el servicio local, usando la
  // config guardada de la plantilla.
  const visualizarVoucher = async (
    tipoOp: TipoOpVoucher,
    resultadoVenta: VisanetResponseDTO,
    monto: number,
    subsidyIdParam?: string
  ) => {
    try {
      const prep = await prepararDatosVoucher(tipoOp, resultadoVenta, monto, subsidyIdParam);
      if (!prep) return;
      const raw = formatTicketVoucherVisanet(prep.dataVoucher, prep.companyInfo, prep.plantilla.config ?? undefined);
      setEscposContenido({
        titulo: `ESC/POS — ${labelOperacionVoucher(tipoOp, subsidyIdParam)}`,
        raw,
        html: escposToHtml(raw),
        anchoLinea: prep.plantilla.config?.opciones?.anchoLinea ?? 42,
        fontFamily: prep.plantilla.config?.opciones?.fontFamily,
      });
      setEscposModalOpen(true);
    } catch (err: any) {
      message.error(err?.message || 'Error al generar la vista ESC/POS');
    } finally {
      finalizarOperacion();
    }
  };

  // Resuelve el tipo de operación, la respuesta y el monto del resultado actual
  // (venta/subsidio/anulación → objeto; cierre de lote → string crudo del terminal).
  const resolverContextoResultado = (): { tipoOp: TipoOpVoucher; res: VisanetResponseDTO; monto: number } | null => {
    if (!resultado) return null;
    if (typeof resultado === 'string') {
      return { tipoOp: 'cierre', res: parseCierre(resultado), monto: 0 };
    }
    const monto = tipoResultado === 'venta'
      ? (montoPesos || 0)
      : tipoResultado === 'subsidio'
        ? (subsidioMontoPesos || 0)
        : Number(resultado.totalAmount) || 0;
    return { tipoOp: tipoResultado, res: resultado, monto };
  };

  // Botón manual "Imprimir": wrapper que usa el estado actual.
  const handlePrint = async () => {
    const ctx = resolverContextoResultado();
    if (!ctx) return;
    if (!iniciarOperacion('imprimir', 'la impresion')) return;
    await imprimirVoucherConDatos(ctx.tipoOp, ctx.res, ctx.monto, subsidyId);
  };

  // Botón "Visualizar ESC/POS": muestra el ESC/POS exacto del resultado actual.
  const handleVisualizar = async () => {
    const ctx = resolverContextoResultado();
    if (!ctx) return;
    if (!iniciarOperacion('visualizar', 'la visualizacion del voucher')) return;
    await visualizarVoucher(ctx.tipoOp, ctx.res, ctx.monto, subsidyId);
  };

  const handleCopiarEscPos = () => {
    if (!escposContenido) return;
    navigator.clipboard.writeText(escposCrudoVisible(escposContenido.raw));
    message.success('ESC/POS copiado al portapapeles');
  };

  // Texto JSON para soporte. Para el cierre de lote el resultado es la respuesta
  // cruda del terminal (string): si es JSON válido se muestra formateado.
  const jsonSoporteTexto = (): string => {
    if (typeof resultado === 'string') {
      try {
        return JSON.stringify(JSON.parse(resultado), null, 2);
      } catch {
        return resultado;
      }
    }
    return JSON.stringify(resultado, null, 2);
  };

  const handleCopiarJson = () => {
    navigator.clipboard.writeText(jsonSoporteTexto());
    message.success('JSON copiado al portapapeles');
  };

  const subsidioLabel = tipoOperacion === 'venta' ? 'VENTA' : (SUBSIDIO_NOMBRES[subsidyId] || 'SUBSIDIO');

  // Reconstruye la respuesta del terminal a partir del registro del día
  // (la tabla VOUCHERS no guarda el JSON original).
  const reconstruirRespuestaDeRecord = (record: VisanetVoucherDTO): { res: VisanetResponseDTO; monto: number } => {
    // La fecha de la transacción viene codificada en el prefijo del NOSEC
    // (VN{yyMMdd}-...) porque la tabla VOUCHERS no tiene columna de fecha.
    // Se envía con T12:00:00 (mediodía local) para que new Date() no la
    // interprete como medianoche UTC y muestre el día anterior en UTC-4.
    const fechaIso = fechaIsoDeNoSec(record.noSec);
    const transactionDate = fechaIso ? `${fechaIso}T12:00:00` : undefined;
    const res: VisanetResponseDTO = {
      // La operación fue aprobada (el voucher está en el listado; si está
      // anulado es porque la anulación también lo fue).
      exitoso: true,
      autorizacion: record.noAprob,
      tokenId: record.tokenId,
      totalAmount: record.monto?.toFixed(2),
      panMasked: record.notarjeta,
      stan: String(record.noSec),
      rrn: record.rrn,
      batchNumber: record.noLote,
      issuerName: record.nTipoTC || record.tipoTC,
      merchantId: record.merchantId,
      terminalId: record.terminalId,
      entryMode: record.entryMode,
      cardHolderName: record.nombtar,
      transactionDate,
      transactionTime: record.transactionTime || undefined,
    };
    return { res, monto: record.monto ?? 0 };
  };

  // Tipo de operación para reimprimir/visualizar un registro del día:
  // un voucher anulado se reimprime como comprobante de ANULACIÓN (VSNT_ANULACION).
  const tipoOpDeRecord = (record: VisanetVoucherDTO): TipoOpVoucher =>
    esAnulado(record.anulado) ? 'anulacion' : 'venta';

  // Reimprimir voucher desde la tabla de registros del día
  const handleReimprimir = async (record: VisanetVoucherDTO) => {
    const { res, monto } = reconstruirRespuestaDeRecord(record);
    if (!iniciarOperacion('reimprimir', 'la reimpresion')) return;
    await imprimirVoucherConDatos(tipoOpDeRecord(record), res, monto);
  };

  // Visualizar el voucher de un registro del día sin imprimirlo
  const handleVisualizarReimpresion = async (record: VisanetVoucherDTO) => {
    const { res, monto } = reconstruirRespuestaDeRecord(record);
    if (!iniciarOperacion('visualizarReimpresion', 'la visualizacion')) return;
    await visualizarVoucher(tipoOpDeRecord(record), res, monto);
  };

  // Columnas de la tabla de registros del día
  const columnasVouchers: ColumnsType<VisanetVoucherDTO> = [
    {
      title: 'NOSEC',
      dataIndex: 'noSec',
      key: 'noSec',
      width: 80,
      render: (noSec: number, record: VisanetVoucherDTO) => (
        <span style={esAnulado(record.anulado) ? { textDecoration: 'line-through' } : undefined}>{noSec}</span>
      ),
    },
    { title: 'Token ID', dataIndex: 'tokenId', key: 'tokenId', width: 150 },
    {
      title: 'Monto',
      dataIndex: 'monto',
      key: 'monto',
      width: 130,
      align: 'right',
      render: (monto: number) => (monto != null ? `${simMoneda} ${monto.toFixed(2)}` : '-'),
    },
    { title: 'Tarjeta', dataIndex: 'notarjeta', key: 'notarjeta', width: 140 },
    { title: 'Autorización', dataIndex: 'noAprob', key: 'noAprob', width: 120 },
    { title: 'RRN', dataIndex: 'rrn', key: 'rrn', width: 130 },
    { title: 'Lote', dataIndex: 'noLote', key: 'noLote', width: 90 },
    {
      title: 'Estado',
      key: 'estado',
      width: 120,
      render: (_, record) => (
        esAnulado(record.anulado) ? <Tag color="red">ANULADO</Tag> : <Tag color="green">APROBADO</Tag>
      ),
    },
    { title: 'Origen', dataIndex: 'origen', key: 'origen', width: 110 },
    { title: 'Respuesta', dataIndex: 'respuestaMsg', key: 'respuestaMsg', width: 220, ellipsis: true },
    {
      title: '',
      key: 'acciones',
      width: 80,
      render: (_, record) => (
        <Space size={0}>
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            title={esAnulado(record.anulado) ? 'Visualizar anulación (ESC/POS)' : 'Visualizar ESC/POS'}
            disabled={operacionEnProceso}
            onClick={() => handleVisualizarReimpresion(record)}
          />
          <Button
            type="link"
            size="small"
            icon={<PrinterOutlined />}
            title={esAnulado(record.anulado) ? 'Reimprimir comprobante de anulación' : 'Reimprimir voucher'}
            disabled={operacionEnProceso}
            onClick={() => handleReimprimir(record)}
          />
        </Space>
      ),
    },
  ];

  const columnasCierresGuardados: ColumnsType<VisanetCierreGuardadoDTO> = [
    { title: 'NOSEC', dataIndex: 'noSec', key: 'noSec', width: 130 },
    {
      title: 'Fecha',
      dataIndex: 'fecha',
      key: 'fecha',
      width: 150,
      render: (fecha: string) => (fecha ? dayjs(fecha).format('DD/MM/YYYY HH:mm') : '-'),
    },
    { title: 'Host', dataIndex: 'host', key: 'host', width: 120, render: (host: string) => host || '-' },
    { title: 'Lote', dataIndex: 'batchNumber', key: 'batchNumber', width: 80 },
    {
      title: 'Ventas',
      key: 'ventas',
      width: 160,
      align: 'right',
      render: (_, record) => `${record.cantVentas} / ${simMoneda} ${Number(record.montoVentas || 0).toFixed(2)}`,
    },
    {
      title: 'Anulaciones',
      key: 'anulaciones',
      width: 170,
      align: 'right',
      render: (_, record) => `${record.cantAnulaciones} / ${simMoneda} ${Number(record.montoAnulaciones || 0).toFixed(2)}`,
    },
    {
      title: 'Total',
      key: 'total',
      width: 160,
      align: 'right',
      render: (_, record) => `${record.cantTotal} / ${simMoneda} ${Number(record.montoTotal || 0).toFixed(2)}`,
    },
    { title: 'Usuario', dataIndex: 'usuario', key: 'usuario', width: 120, ellipsis: true },
    {
      title: '',
      key: 'acciones',
      width: 90,
      render: (_, record) => (
        <Space size={0}>
          <Button
            type="link"
            size="small"
            icon={<PrinterOutlined />}
            title="Reimprimir cierre guardado"
            loading={reimprimiendoCierreId === record.id}
            disabled={operacionEnProceso && reimprimiendoCierreId !== record.id}
            onClick={() => handleReimprimirCierreGuardado(record)}
          />
          <Button
            type="link"
            size="small"
            icon={<CodeOutlined />}
            title="Ver JSON guardado"
            disabled={operacionEnProceso}
            onClick={() => handleVerJsonCierreGuardado(record)}
          />
        </Space>
      ),
    },
  ];

  const handleVisualizarCierre = async () => {
    if (!vouchers.length) {
      message.info('No hay vouchers para la fecha seleccionada.');
      return;
    }
    if (bloquearSiOcupado()) return;

    const ventana = window.open('', '_blank');
    if (!ventana) {
      message.error('El navegador bloqueó la vista del cierre. Permite las ventanas emergentes e inténtalo de nuevo.');
      return;
    }

    if (!iniciarOperacion('verCierre', 'el cierre del dia')) {
      ventana.close();
      return;
    }
    setGenerandoCierre(true);
    try {
      const suc = companyStore.data.sucursales.find((s: any) => s.sucursal === sucursalActiva);
      let companiaInfo = {
        nombre: suc?.nombre || sucursalName || '',
        direccion: suc?.direccion || '',
        telefono: suc?.telefono || '',
        fax: suc?.fax || '',
        rnc: suc?.rnc || '',
      };

      try {
        const compania = await companiaApi.obtenerActiva(sucursalActiva);
        if (compania?.nombre) {
          companiaInfo = {
            nombre: compania.nombre,
            direccion: compania.direccion || companiaInfo.direccion,
            telefono: compania.telefono || companiaInfo.telefono,
            fax: compania.fax || companiaInfo.fax,
            rnc: compania.rnc || companiaInfo.rnc,
          };
        }
      } catch {
        // Conserva los datos disponibles de la sucursal.
      }

      const formatoMonto = (monto: number) =>
        `${simMoneda} ${monto.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

      const grupos = new Map<string, { host: string; lote: string; vouchers: VisanetVoucherDTO[] }>();
      vouchers.forEach((voucher) => {
        const host = voucher.host?.trim() || 'SIN HOST';
        const lote = String(voucher.noLote || '').trim().padStart(3, '0');
        const clave = `${host}::${lote}`;
        const grupo = grupos.get(clave);
        if (grupo) {
          grupo.vouchers.push(voucher);
        } else {
          grupos.set(clave, { host, lote, vouchers: [voucher] });
        }
      });

      const ventas = vouchers.filter((voucher) => !esAnulado(voucher.anulado));
      const anulaciones = vouchers.filter((voucher) => esAnulado(voucher.anulado));
      const montoVentas = ventas.reduce((total, voucher) => total + Number(voucher.monto || 0), 0);
      const montoAnulaciones = anulaciones.reduce((total, voucher) => total + Number(voucher.monto || 0), 0);

      const gruposHtml = Array.from(grupos.values()).map(({ host, lote, vouchers: vouchersGrupo }) => {
        const hostMostrado = host;
        const movimientos = vouchersGrupo.map((voucher) => {
          const esAnulacion = esAnulado(voucher.anulado);
          const monto = Number(voucher.monto || 0);
          const tarjeta = voucher.notarjeta?.trim() || 'SIN TARJETA';
          const marca = voucher.nombtar?.trim() || voucher.tipoTC?.trim() || '';
          const aprobacion = voucher.noAprob?.trim();
          // La fecha se deriva del prefijo del NOSEC; la hora no existe para los
          // vouchers del dia (solo existe en CTRANSAC, endpoint vouchers-cierre).
          const fechaMovimiento = fechaIsoDeNoSec(voucher.noSec);
          const detalles = [
            aprobacion ? escaparHtml(aprobacion) : '',
            fechaMovimiento ? `FECHA: ${escaparHtml(dayjs(fechaMovimiento).format('DD/MM/YYYY'))}` : '',
          ].filter(Boolean).join('   ');

          return `<div class="movimiento ${esAnulacion ? 'anulacion' : ''}">
            <div class="movimiento-cabecera">
              <span>REF.: ${escaparHtml(voucher.rrn?.trim() || 'SIN REF.')}</span>
              <span>${escaparHtml(tarjeta)}</span>
              <span>${escaparHtml(marca)}</span>
            </div>
            ${detalles ? `<div class="movimiento-detalle">${detalles}</div>` : ''}
            <div class="movimiento-estado">
              <strong>${esAnulacion ? 'VENTA ANULADA' : 'VENTA NORMAL'}</strong>
              <strong>${escaparHtml(formatoMonto(esAnulacion ? -monto : monto))}</strong>
            </div>
          </div>`;
        }).join('');

        return `<section class="grupo">
          <div class="fila-meta grupo-meta"><strong>HOST: ${escaparHtml(hostMostrado)}</strong><strong>LOTE: ${escaparHtml(lote)}</strong></div>
          <div class="separador"></div>
          ${movimientos}
          <div class="separador"></div>
        </section>`;
      }).join('');

      const fecha = (fechaFiltro ?? dayjs()).format('DD/MM/YYYY');
      const encabezadoEmpresa = [
        '<div>000000093559001MC000001</div>',
        companiaInfo.nombre && `<div class="nombre-comercio">${escaparHtml(companiaInfo.nombre)}</div>`,
        companiaInfo.rnc && `<div>${escaparHtml(companiaInfo.rnc)}</div>`,
        companiaInfo.direccion && `<div class="etiqueta">DIRECCION DEL COMERCIO</div><div>${escaparHtml(companiaInfo.direccion)}</div>`,
      ].filter(Boolean).join('');

      ventana.document.write(`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>Cierre Visanet ${escaparHtml(fecha)}</title>
<style>
  @page { size: 80mm auto; margin: 3mm; }
  * { box-sizing: border-box; }
  body { width: 74mm; margin: 0 auto; padding: 2mm 0; color: #171717; font-family: Arial, sans-serif; font-size: 9px; line-height: 1.25; }
  .recibo { min-height: 120mm; border: 1px solid #62738d; padding: 7mm 3.5mm 5mm; }
  .encabezado { text-align: center; margin-bottom: 9px; text-transform: uppercase; }
  .nombre-comercio { margin-bottom: 8px; font-size: 16px; font-weight: 700; }
  .etiqueta { margin-top: 1px; }
  h1 { margin: 2px 0 0; font-size: 10px; }
  .fecha { font-weight: 700; }
  .grupo { margin-top: 10px; break-inside: avoid; }
            .fila-meta, .movimiento-pie { display: flex; justify-content: space-between; gap: 7px; }
            .grupo-meta { justify-content: flex-start; gap: 14px; }
  .movimiento-cabecera { display: grid; grid-template-columns: auto 1fr auto; gap: 5px; }
  .movimiento-cabecera span:nth-child(2) { text-align: center; }
  .movimiento-cabecera span:last-child { text-align: right; }
  .separador { border-top: 1px solid #565656; margin: 4px 0; }
  .movimiento { margin: 4px 0; }
  .movimiento-detalle { color: #333; overflow-wrap: anywhere; }
  .anulacion { font-weight: 700; }
  .resumen { margin-top: 13px; }
  .fila-total { display: grid; grid-template-columns: 1fr 20px auto; gap: 5px; padding: 2px 0; }
  .fila-total strong:last-child { text-align: right; }
  .neto { font-weight: 700; }
  .pie { margin-top: 17px; text-align: center; font-weight: 700; }
  @media print { body { width: auto; padding: 0; } .recibo { min-height: 0; } }
</style>
</head>
<body>
<main class="recibo">
  <header class="encabezado">
    ${encabezadoEmpresa}
    <h1>DETALLES DEL CIERRE</h1>
    <div class="fecha">FECHA: ${escaparHtml(fecha)}</div>
  </header>
  ${gruposHtml}
  <section class="resumen">
    <div class="separador"></div>
    <div class="fila-total"><span>Ventas:</span><strong>${ventas.length}</strong><strong>${escaparHtml(formatoMonto(montoVentas))}</strong></div>
    <div class="fila-total anulacion"><span>Anulaciones:</span><strong>${anulaciones.length}</strong><strong>${escaparHtml(formatoMonto(-montoAnulaciones))}</strong></div>
    <div class="fila-total neto"><span>Total:</span><strong>${ventas.length - anulaciones.length}</strong><strong>${escaparHtml(formatoMonto(montoVentas - montoAnulaciones))}</strong></div>
  </section>
  <footer class="pie">** CIERRE COMPLETO **</footer>
</main>
</body>
</html>`);
      ventana.document.close();
      ventana.focus();
    } catch {
      ventana.close();
      message.error('No se pudo generar la vista del cierre.');
    } finally {
      setGenerandoCierre(false);
      finalizarOperacion();
    }
  };

  const handleExportarExcelVouchers = async () => {
    if (!iniciarOperacion('exportar', 'la exportacion')) return;
    try {
      const companyName = await getCompanyName(sucursalActiva);
      const cols = columnasVouchers.filter((c) => c.key !== 'acciones');
      exportToExcel({
        fileName: `VisanetVouchers_${fechaFiltro?.format('YYYYMMDD') || dayjs().format('YYYYMMDD')}`,
        sheetName: 'VisanetVouchers',
        companyName,
        columnHeaders: cols.map((c) => c.title as string),
        dataRows: vouchers.map((item) =>
          cols.map((col) => {
            if (col.key === 'estado') {
              return esAnulado(item.anulado) ? 'ANULADO' : 'APROBADO';
            }
            if (col.key === 'monto') {
              return item.monto != null ? item.monto.toFixed(2) : '';
            }
            // ColumnsType es ColumnGroupType | ColumnType y ColumnGroupType omite
            // dataIndex: hay que comprobar que la columna lo tenga antes de leerlo.
            if (!('dataIndex' in col)) return '';
            // Además dataIndex admite number y rutas anidadas (array): solo se indexa
            // el registro cuando la columna apunta a una propiedad simple.
            const campo = Array.isArray(col.dataIndex) ? col.dataIndex[0] : col.dataIndex;
            if (typeof campo !== 'string') return '';
            const val = item[campo as keyof VisanetVoucherDTO];
            return val !== null && val !== undefined ? String(val) : '';
          })
        ),
      });
    } finally {
      finalizarOperacion();
    }
  };

  // Obtiene el JSON del cierre para la fecha seleccionada (GET vouchers-cierre) y abre el Drawer.
  const handleObtenerCierre = async () => {
    if (!iniciarOperacion('obtenerCierre', 'la consulta del cierre')) return;
    setObteniendoCierre(true);
    try {
      const fecha = (fechaFiltro ?? dayjs()).format('YYYYMMDD');
      const data = await visanetApi.obtenerVouchersCierre(sucursalActiva, fecha, fecha);
      setCierreVouchers(data || []);
      setCierreDrawerOpen(true);
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al obtener el cierre');
    } finally {
      setObteniendoCierre(false);
      finalizarOperacion();
    }
  };

  // Convierte las filas planas de vouchers-cierre al shape acquirers[].data[] que
  // entiende la plantilla VSNT_CIERRE (mismo contrato que la respuesta CLOSE).
  const mapearCierreParaPlantilla = (rows: VisanetCierreDTO[]): VisanetCierreImpresionDTO => {
    const grupos = new Map<string, { host: string; lote: string; rows: VisanetCierreDTO[] }>();
    rows.forEach((row) => {
      const host = marcaCierre(row.nTipoTC || row.host);
      const lote = loteCierre(row.noLote);
      const clave = `${host}::${lote}`;
      const grupo = grupos.get(clave);
      if (grupo) {
        grupo.rows.push(row);
      } else {
        grupos.set(clave, { host, lote, rows: [row] });
      }
    });

    const acquirers = Array.from(grupos.values()).map(({ host, lote, rows: filas }) => ({
      acquirerName: host,
      batchNumber: lote,
      data: filas.map((fila) => {
        const monto = Number(fila.monto || 0);
        const anulada = esAnulado(fila.anulado);
        return {
          acquirerName: host,
          issuerName: host,
          transactionName: anulada ? 'TrxVoid' : 'TrxSale',
          // El constructor del cierre interpreta totalAmount en centavos.
          totalAmount: anulada ? -(monto * 100) : monto * 100,
          transactionDate: fila.fecha ?? undefined,
          transactionTime: fila.hora,
          approval: fila.noAprob,
          authorization: fila.noAprob,
          rrn: fila.rrn,
          pan: fila.notarjeta,
          panMasked: fila.notarjeta,
          merchantId: fila.merchantId,
          terminalId: fila.terminalId,
          batchNumber: lote,
        };
      }),
    }));

    return construirCierreImpresion(acquirers, { exitoso: true });
  };

  // Envía el cierre consultado a la impresora térmica usando la plantilla VSNT_CIERRE.
  const handleImprimirCierre = async () => {
    if (!cierreVouchers?.length) {
      message.warning('No hay vouchers para imprimir.');
      return;
    }
    if (!iniciarOperacion('imprimirCierre', 'la impresion del cierre')) return;
    setImprimiendoCierre(true);
    try {
      await imprimirVoucherConDatos('cierre', mapearCierreParaPlantilla(cierreVouchers), 0, undefined);
    } catch {
      message.error('No fue posible imprimir el cierre.');
    } finally {
      setImprimiendoCierre(false);
      finalizarOperacion();
    }
  };

  const handleReimprimirCierreGuardado = async (registro: VisanetCierreGuardadoDTO) => {
    if (!iniciarOperacion('reimprimirCierreGuardado', 'la reimpresion del cierre')) return;
    setReimprimiendoCierreId(registro.id);
    try {
      const detalle = registro.respuestaJson
        ? registro
        : await visanetApi.obtenerCierre(sucursalActiva, registro.id);
      if (!detalle?.respuestaJson) {
        message.warning('El cierre guardado no tiene JSON para reimprimir.');
        return;
      }
      await imprimirVoucherConDatos('cierre', parseCierre(detalle.respuestaJson), 0);
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'No se pudo reimprimir el cierre');
    } finally {
      setReimprimiendoCierreId(null);
      finalizarOperacion();
    }
  };

  const handleVerJsonCierreGuardado = async (registro: VisanetCierreGuardadoDTO) => {
    try {
      const detalle = registro.respuestaJson
        ? registro
        : await visanetApi.obtenerCierre(sucursalActiva, registro.id);
      if (!detalle?.respuestaJson) {
        message.warning('El cierre guardado no tiene JSON.');
        return;
      }
      let texto = detalle.respuestaJson;
      try {
        texto = JSON.stringify(JSON.parse(texto), null, 2);
      } catch {
        // Se conserva el texto original si no es JSON.
      }
      setCierreGuardadoJson(texto);
      setCierreGuardadoJsonOpen(true);
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'No se pudo obtener el JSON del cierre');
    }
  };

  const jsonCierreTexto = (): string => JSON.stringify(cierreVouchers, null, 2);

  const handleCopiarJsonCierre = () => {
    navigator.clipboard.writeText(jsonCierreTexto());
    message.success('JSON del cierre copiado al portapapeles');
  };

  return (
    <div style={{ padding: 24 }}>
      {/* Toolbar superior: Volver + título, acciones alineadas a la derecha */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/CCENTRALSUPERVISION')}>
          Volver
        </Button>
        <Title level={4} style={{ margin: 0 }}>Cobro con Tarjeta (Visanet)</Title>
        <div style={{ flex: 1 }} />
        <Button
          type="primary"
          icon={<CreditCardOutlined />}
          style={{ height: 40 }}
          loading={loading === 'vender'}
          disabled={operacionEnProceso}
          onClick={() => {
            setVenderMonto(null);
            setVenderTokenECR('');
            setVenderModalOpen(true);
          }}
        >
          Vender
        </Button>
        <Button
          danger
          icon={<StopOutlined />}
          style={{ height: 40 }}
          loading={loading === 'anular'}
          disabled={operacionEnProceso}
          onClick={() => {
            setAnularTokenId('');
            setAnularModalOpen(true);
          }}
        >
          Anular
        </Button>
        <Button
          icon={<FolderOpenOutlined />}
          style={{ height: 40 }}
          loading={loading === 'cerrar'}
          disabled={operacionEnProceso}
          onClick={() => setCerrarLoteModalOpen(true)}
        >
          Cerrar Lote
        </Button>
          <Button
            icon={<EyeOutlined />}
            style={{ height: 40 }}
            disabled={operacionEnProceso}
            onClick={() => setCierrePruebaModalOpen(true)}
  title="Generar un comprobante desde una respuesta JSON sin enviarlo al terminal"
>
  Generar cierre PDF
          </Button>
      </div>

      {/* KPIs de subsidios prioritarios + Subsidio */}
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        {/* KPIs de subsidios prioritarios */}
        <Col xs={24} sm={12}>
          <Card title="Subsidios prioritarios" size="small" className="paces-card">
            <Row gutter={[12, 12]}>
              {Object.entries(SUBSIDIO_MONTOS).map(([id, monto]) => {
                const KPI_CONFIG: Record<string, { color: string; bg: string; icon: React.ReactNode }> = {
                  ' ': { color: '#34c38f', bg: 'rgba(52,195,143,0.1)', icon: <HeartOutlined /> },
                  'E': { color: '#556ee6', bg: 'rgba(85,110,230,0.1)', icon: <IdcardOutlined /> },
                  'F': { color: '#f0b345', bg: 'rgba(240,179,69,0.1)', icon: <ReadOutlined /> },
                };
                const kpi = KPI_CONFIG[id] || { color: '#556ee6', bg: 'rgba(85,110,230,0.1)', icon: <CreditCardOutlined /> };
                return (
                  <Col xs={24} sm={8} key={id}>
                    <div
                      className="dashboard-kpi-card"
                      style={{
                        cursor: operacionEnProceso ? 'default' : 'pointer',
                        opacity: operacionEnProceso ? 0.6 : 1,
                        '--kpi-accent': kpi.color,
                      } as React.CSSProperties}
                      onClick={() => {
                        if (operacionEnProceso) return;
                        setSubsidioConfirmacion({ subsidyId: id, montoPesos: monto });
                      }}
                    >
                      <div className="dashboard-kpi-top">
                        <div className="dashboard-kpi-icon" style={{ background: kpi.bg, color: kpi.color }}>
                          {kpi.icon}
                        </div>
                        <span className="dashboard-kpi-chip">Monto</span>
                      </div>
                      <div className="dashboard-kpi-value">
                        {simMoneda}{' '}
                        {monto.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                      <p className="dashboard-kpi-label">{SUBSIDIO_NOMBRES[id] || 'SUBSIDIO'}</p>
                    </div>
                  </Col>
                );
              })}
            </Row>
          </Card>
        </Col>

        {/* Subsidio */}
        <Col xs={24} sm={12}>
          <Card title="🎫 Subsidio" size="small" className="paces-card">
            <Space direction="vertical" style={{ width: '100%' }}>
              <InputNumber
                placeholder="Monto en pesos (ej: 500.00)"
                style={{ width: '100%' }}
                precision={2}
                min={0}
                value={subsidioMontoPesos}
                disabled={operacionEnProceso}
                onChange={(v) => setSubsidioMontoPesos(v ?? null)}
                onPressEnter={handleVenderSubsidio}
              />
              <Select
                placeholder="Seleccionar subsidio"
                style={{ width: '100%' }}
                allowClear
                options={SUBSIDIO_OPCIONES}
                value={subsidyId || undefined}
                disabled={operacionEnProceso}
                onChange={(val) => {
                  const value = val ?? '';
                  setSubsidyId(value);
                  const montoDefinido = SUBSIDIO_MONTOS[value];
                  if (montoDefinido != null) {
                    setSubsidioMontoPesos(montoDefinido);
                  }
                }}
              />
              <Button
                type="primary"
                block
                loading={loading === 'subsidio'}
                disabled={operacionEnProceso}
                onClick={handleVenderSubsidio}
              >
                Vender
              </Button>
            </Space>
          </Card>
        </Col>
      </Row>

      {/* Área de resultado */}
      {operacionEnProceso && operacionActual && (
        <Alert
          type="info"
          showIcon
          message={`Procesando ${operacionActual}...`}
          description="Espera a que termine la operacion antes de ejecutar o abrir otra accion."
          style={{ marginTop: 16 }}
        />
      )}

      {error && (
        <Alert type="error" message="Error" description={error} showIcon style={{ marginTop: 16 }} />
      )}

      {resultado && !error && (
        <Space style={{ marginTop: 16 }}>
          {typeof resultado === 'object' && 'exitoso' in resultado && (
            <Button
              icon={<PrinterOutlined />}
              disabled={operacionEnProceso}
              onClick={() => setVoucherVisible(true)}
            >
              Ver Voucher
            </Button>
          )}
          <Button
            icon={<EyeOutlined />}
            disabled={operacionEnProceso}
            onClick={handleVisualizar}
          >
            Visualizar ESC/POS
          </Button>
          <Button
            icon={<CodeOutlined />}
            disabled={operacionEnProceso}
            onClick={() => setJsonDrawerOpen(true)}
          >
            Ver JSON (soporte)
          </Button>
        </Space>
      )}

      <VisanetVoucher
        visible={voucherVisible}
        onClose={() => setVoucherVisible(false)}
        respuesta={
          resultado && typeof resultado === 'object' && 'exitoso' in resultado
            ? (resultado as VisanetResponseDTO)
            : ({} as VisanetResponseDTO)
        }
        montoPesos={tipoOperacion === 'venta' ? (montoPesos || 0) : (subsidioMontoPesos || 0)}
        transacId={0}
        onPrintQZ={handlePrint}
        companyName={companyName}
        sucursalName={sucursalName}
        simMoneda={simMoneda}
        subsidioLabel={subsidioLabel}
      />

      {/* Registros */}
      <Card
        className="paces-card-erp"
        title="Registros"
        style={{ borderRadius: 8, overflow: 'hidden', marginTop: 16 }}
        styles={{ body: { padding: 0 } }}
      >
        <div style={{ padding: '16px 24px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: 16, flexWrap: 'wrap' }}>
            <DatePicker
              value={fechaFiltro}
              onChange={(date) => {
                setFechaFiltro(date);
                if (!iniciarOperacion('cargar', 'la carga de vouchers')) return;
                void Promise.all([
                  cargarVouchersDelDia(date ?? dayjs()),
                  cargarCierresGuardados(date ?? dayjs()),
                ]).finally(() => finalizarOperacion());
              }}
              format="DD/MM/YYYY"
              style={{ width: 140, maxWidth: '100%' }}
              disabled={operacionEnProceso}
            />
            <div style={{ flex: 1 }} />
            <Button
              icon={<EyeOutlined />}
              loading={generandoCierre}
              disabled={operacionEnProceso || !vouchers.length}
              onClick={handleVisualizarCierre}
            >
              Ver cierre
            </Button>
            <Button
              icon={<PrinterOutlined />}
              loading={obteniendoCierre}
              disabled={operacionEnProceso}
              onClick={handleObtenerCierre}
            >
              Cierre por vouchers
            </Button>
            <Tooltip title="Exportar a Excel">
              <Button
                icon={<FileExcelOutlined />}
                disabled={operacionEnProceso}
                onClick={handleExportarExcelVouchers}
              />
            </Tooltip>
            <Tooltip title="Actualiza los registros del día">
              <Button
                icon={<ReloadOutlined />}
                disabled={operacionEnProceso}
                onClick={() => {
                  if (!iniciarOperacion('actualizar', 'la actualizacion de vouchers')) return;
                  void Promise.all([
                    cargarVouchersDelDia(fechaFiltro ?? dayjs()),
                    cargarCierresGuardados(fechaFiltro ?? dayjs()),
                  ]).finally(() => finalizarOperacion());
                }}
              />
            </Tooltip>
          </div>
        </div>
        <Table
          rowKey="noSec"
          className="paces-border-top paces-list-table"
          size="middle"
          columns={columnasVouchers}
          dataSource={vouchers}
          loading={vouchersLoading}
          scroll={{ x: 1350 }}
          pagination={{ showTotal: (t) => `${t} registros` }}
          rowClassName={(record) => (esAnulado(record.anulado) ? 'paces-text-secondary' : '')}
        />
      </Card>

      <Card
        className="paces-card-erp"
        title="Cierres guardados"
        style={{ borderRadius: 8, overflow: 'hidden', marginTop: 16 }}
        styles={{ body: { padding: 0 } }}
      >
        <div style={{ padding: '16px 24px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: 16, flexWrap: 'wrap' }}>
            <span className="paces-text-secondary">
              Cierres de lote guardados para la fecha seleccionada. Reimprime directamente desde el JSON del terminal.
            </span>
            <div style={{ flex: 1 }} />
            <Tooltip title="Actualizar cierres guardados">
              <Button
                icon={<ReloadOutlined />}
                disabled={operacionEnProceso}
                onClick={() => void cargarCierresGuardados(fechaFiltro ?? dayjs())}
              />
            </Tooltip>
          </div>
        </div>
        <Table
          rowKey="id"
          className="paces-border-top paces-list-table"
          size="middle"
          columns={columnasCierresGuardados}
          dataSource={cierresGuardados}
          loading={cierresLoading}
          scroll={{ x: 1100 }}
          pagination={{ showTotal: (t) => `${t} registros` }}
        />
      </Card>

      <Modal
        title="Generar cierre desde JSON"
        open={cierrePruebaModalOpen}
        onCancel={() => {
          if (operacionEnProceso) return;
          setCierrePruebaModalOpen(false);
        }}
        onOk={handleVisualizarCierrePrueba}
        okText="Abrir comprobante"
        cancelText="Cancelar"
        confirmLoading={generandoCierre}
        okButtonProps={{ disabled: operacionEnProceso }}
        cancelButtonProps={{ disabled: operacionEnProceso }}
        closable={!operacionEnProceso}
        maskClosable={!operacionEnProceso}
        keyboard={!operacionEnProceso}
        width="min(760px, 100vw)"
      >
        <Alert
          type="info"
          showIcon
          message="No envia operaciones al terminal"
          description="Genera una vista continua de 80 mm. Desde ella puedes abrir un PDF de una sola pagina o descargar una imagen."
          style={{ marginBottom: 16 }}
        />
        <Text strong>Respuesta JSON del cierre</Text>
        <Input.TextArea
          value={jsonCierrePrueba}
          onChange={(event) => setJsonCierrePrueba(event.target.value)}
          autoSize={{ minRows: 14, maxRows: 22 }}
          placeholder="Pega aqui la respuesta JSON del cierre de Visanet."
          spellCheck={false}
          disabled={operacionEnProceso}
          style={{ marginTop: 8, fontFamily: 'Consolas, monospace' }}
        />
      </Modal>

      <Modal
        title="Cierre Visanet"
        open={vistaCierrePruebaOpen}
        onCancel={() => {
          if (exportandoCierrePrueba) return;
          setVistaCierrePruebaOpen(false);
        }}
        footer={[
          <Button
            key="cerrar"
            disabled={exportandoCierrePrueba}
            onClick={() => setVistaCierrePruebaOpen(false)}
          >
            Cerrar
          </Button>,
          <Button
            key="png"
            onClick={handleDescargarCierrePruebaPng}
            loading={exportandoCierrePrueba}
            disabled={exportandoCierrePrueba}
          >
            Descargar PNG
          </Button>,
          <Button
            key="pdf"
            type="primary"
            onClick={handleGuardarCierrePruebaPdf}
            loading={exportandoCierrePrueba}
            disabled={exportandoCierrePrueba}
          >
            Abrir PDF de 80 mm
          </Button>,
        ]}
        closable={!exportandoCierrePrueba}
        maskClosable={!exportandoCierrePrueba}
        keyboard={!exportandoCierrePrueba}
        width="min(560px, 100vw)"
      >
        <div
          style={{
            maxHeight: '70vh',
            overflow: 'auto',
            padding: '12px 0',
            background: token.colorFillTertiary,
          }}
        >
          <style>{ESTILOS_COMPROBANTE_CIERRE_VISANET}</style>
          <div
            ref={comprobanteCierrePruebaRef}
            className="comprobante-cierre-visanet"
            dangerouslySetInnerHTML={{ __html: contenidoCierrePrueba }}
            style={{ margin: '0 auto' }}
          />
        </div>
      </Modal>

      {/* Modal de confirmación de subsidio rápido */}
      <Modal
        title="Confirmar venta de subsidio"
        open={subsidioConfirmacion !== null}
        onCancel={() => {
          if (operacionEnProceso) return;
          setSubsidioConfirmacion(null);
        }}
        onOk={async () => {
          const confirmacion = subsidioConfirmacion;
          if (!confirmacion) return;
          const { subsidyId: subsId, montoPesos: monto } = confirmacion;
          setSubsidyId(subsId);
          setSubsidioMontoPesos(monto);
          // El modal permanece abierto durante el procesamiento: se cierra solo si la venta fue exitosa.
          const exitoso = await ejecutarVentaSubsidio(subsId, monto);
          if (exitoso) {
            setSubsidioConfirmacion(null);
          }
        }}
        okText="Vender"
        cancelText="Cancelar"
        okButtonProps={{ loading: loading === 'subsidio', disabled: operacionEnProceso }}
        cancelButtonProps={{ disabled: operacionEnProceso }}
        closable={!operacionEnProceso}
        maskClosable={!operacionEnProceso}
        keyboard={!operacionEnProceso}
      >
        {subsidioConfirmacion && (
          <p style={{ margin: 0 }}>
            ¿Deseas vender el subsidio{' '}
            <strong>{SUBSIDIO_NOMBRES[subsidioConfirmacion.subsidyId] || 'SUBSIDIO'}</strong> por un
            monto de{' '}
            <strong>
              {simMoneda}{' '}
              {subsidioConfirmacion.montoPesos.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </strong>
            ?
          </p>
        )}
      </Modal>

      {/* Modal de venta */}
      <Modal
        title="Vender (PAX)"
        open={venderModalOpen}
        onCancel={() => {
          if (operacionEnProceso) return;
          setVenderModalOpen(false);
        }}
        onOk={confirmarVentaModal}
        okText="Vender"
        cancelText="Cancelar"
        okButtonProps={{ loading: loading === 'vender', disabled: operacionEnProceso }}
        cancelButtonProps={{ disabled: operacionEnProceso }}
        closable={!operacionEnProceso}
        maskClosable={!operacionEnProceso}
        keyboard={!operacionEnProceso}
        width="min(520px, 100vw)"
      >
        <Space direction="vertical" style={{ width: '100%' }} size="small">
          <div>
            <Text type="secondary">Monto en pesos</Text>
            <InputNumber
              style={{ width: '100%' }}
              precision={2}
              min={0}
              value={venderMonto}
              disabled={operacionEnProceso}
              onChange={(v) => setVenderMonto(v ?? null)}
              onPressEnter={confirmarVentaModal}
              placeholder="Ej: 1500.00"
              autoFocus
            />
          </div>
          <div>
            <Text type="secondary">TokenECR (opcional)</Text>
            <Input
              placeholder="TokenECR"
              value={venderTokenECR}
              disabled={operacionEnProceso}
              onChange={(e) => setVenderTokenECR(e.target.value)}
            />
          </div>
        </Space>
      </Modal>

      {/* Modal de anulación */}
      <Modal
        title="Anular (PAX)"
        open={anularModalOpen}
        onCancel={() => {
          if (operacionEnProceso) return;
          setAnularModalOpen(false);
        }}
        onOk={confirmarAnularModal}
        okText="Anular"
        cancelText="Cancelar"
        okButtonProps={{ loading: loading === 'anular', danger: true, disabled: operacionEnProceso }}
        cancelButtonProps={{ disabled: operacionEnProceso }}
        closable={!operacionEnProceso}
        maskClosable={!operacionEnProceso}
        keyboard={!operacionEnProceso}
        width="min(520px, 100vw)"
      >
        <div>
          <Text type="secondary">TokenId a anular</Text>
          <Input
            placeholder="TokenId"
            value={anularTokenId}
            disabled={operacionEnProceso}
            onChange={(e) => setAnularTokenId(e.target.value)}
            autoFocus
          />
        </div>
      </Modal>

      {/* Modal de cierre de lote */}
      <Modal
        title="Cerrar Lote (PAX)"
        open={cerrarLoteModalOpen}
        onCancel={() => {
          if (operacionEnProceso) return;
          setCerrarLoteModalOpen(false);
        }}
        onOk={confirmarCerrarLoteModal}
        okText="Cerrar Lote"
        cancelText="Cancelar"
        okButtonProps={{ loading: loading === 'cerrar', disabled: operacionEnProceso }}
        cancelButtonProps={{ disabled: operacionEnProceso }}
        closable={!operacionEnProceso}
        maskClosable={!operacionEnProceso}
        keyboard={!operacionEnProceso}
        width="min(480px, 100vw)"
      >
        <p style={{ margin: 0 }}>
          ¿Deseas cerrar el lote de transacciones del PAX? Esta acción no se puede deshacer.
        </p>
      </Modal>

      {/* Modal Visualizar ESC/POS (salida exacta que se envía a la impresora) */}
      <Modal
        title={escposContenido?.titulo || 'ESC/POS'}
        open={escposModalOpen}
        onCancel={() => setEscposModalOpen(false)}
        width="min(720px, 100vw)"
        footer={[
          <Button key="copiar" icon={<CopyOutlined />} onClick={handleCopiarEscPos}>
            Copiar ESC/POS
          </Button>,
          <Button key="cerrar" type="primary" onClick={() => setEscposModalOpen(false)}>
            Cerrar
          </Button>,
        ]}
      >
        <Tabs
          items={[
            {
              key: 'vista',
              label: 'Vista previa',
              children: (
                <div
                  style={{
                    background: token.colorBgContainer,
                    color: token.colorText,
                    width: `${(escposContenido?.anchoLinea ?? 42) * 10}px`,
                    minWidth: `${(escposContenido?.anchoLinea ?? 42) * 8.5}px`,
                    maxWidth: '100%',
                    margin: '0 auto',
                    padding: '16px 20px',
                    fontFamily: escposContenido?.fontFamily ? `'${escposContenido.fontFamily}', monospace` : "'Courier New', Courier, monospace",
                    fontSize: 14,
                    lineHeight: 1.5,
                    border: `1px solid ${token.colorBorder}`,
                    borderRadius: 4,
                    boxShadow: token.boxShadowTertiary,
                    maxHeight: 'calc(100vh - 300px)',
                    overflowY: 'auto',
                  }}
                  dangerouslySetInnerHTML={{ __html: escposContenido?.html || '' }}
                />
              ),
            },
            {
              key: 'crudo',
              label: 'ESC/POS crudo',
              children: (
                <pre
                  style={{
                    maxHeight: 'calc(100vh - 300px)',
                    overflow: 'auto',
                    background: token.colorFillTertiary,
                    color: token.colorText,
                    padding: 12,
                    borderRadius: 4,
                    fontSize: 12,
                    margin: 0,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                  }}
                >
                  {escposContenido ? escposCrudoVisible(escposContenido.raw) : ''}
                </pre>
              ),
            },
          ]}
        />
      </Modal>

      {/* Drawer JSON de respuesta (soporte) */}
      <Drawer
        title="JSON de respuesta"
        open={jsonDrawerOpen}
        onClose={() => setJsonDrawerOpen(false)}
        width="min(560px, 100vw)"
      >
        <p style={{ marginTop: 0 }}>
          Si necesitas soporte técnico, copia este JSON y envíalo al equipo de desarrollo.
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
          <Button size="small" icon={<CopyOutlined />} onClick={handleCopiarJson}>
            Copiar JSON
          </Button>
        </div>
        <pre
          style={{
            maxHeight: 'calc(100vh - 260px)',
            overflow: 'auto',
            background: token.colorFillTertiary,
            color: token.colorText,
            padding: 12,
            borderRadius: 4,
            fontSize: 12,
            margin: 0,
          }}
        >
          {jsonSoporteTexto()}
        </pre>
      </Drawer>

      {/* Drawer JSON del cierre consultado (vouchers-cierre) + impresión térmica */}
      <Drawer
        title={`Cierre del ${(fechaFiltro ?? dayjs()).format('DD/MM/YYYY')}`}
        open={cierreDrawerOpen}
        onClose={() => setCierreDrawerOpen(false)}
        width="min(560px, 100vw)"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
          <Button size="small" icon={<CopyOutlined />} onClick={handleCopiarJsonCierre}>
            Copiar JSON
          </Button>
          <Button
            size="small"
            type="primary"
            icon={<PrinterOutlined />}
            loading={imprimiendoCierre}
            disabled={operacionEnProceso || !cierreVouchers?.length}
            onClick={handleImprimirCierre}
          >
            Enviar a impresora térmica
          </Button>
        </div>
        <p style={{ marginTop: 0, marginBottom: 8 }}>
          {cierreVouchers && cierreVouchers.length > 0
            ? `${cierreVouchers.length} vouchers del cierre. Revisa el JSON o envíalo a la impresora térmica con la plantilla VSNT_CIERRE.`
            : 'No hay vouchers para la fecha seleccionada.'}
        </p>
        <pre
          style={{
            maxHeight: 'calc(100vh - 260px)',
            overflow: 'auto',
            background: token.colorFillTertiary,
            color: token.colorText,
            padding: 12,
            borderRadius: 4,
            fontSize: 12,
            margin: 0,
          }}
        >
          {jsonCierreTexto()}
        </pre>
      </Drawer>

      {/* JSON del cierre guardado en CIERRES_VISANET */}
      <Drawer
        title="JSON del cierre guardado"
        open={cierreGuardadoJsonOpen}
        onClose={() => setCierreGuardadoJsonOpen(false)}
        width="min(560px, 100vw)"
      >
        <pre
          style={{
            maxHeight: 'calc(100vh - 160px)',
            overflow: 'auto',
            background: token.colorFillTertiary,
            color: token.colorText,
            padding: 12,
            borderRadius: 4,
            fontSize: 12,
            margin: 0,
          }}
        >
          {cierreGuardadoJson}
        </pre>
      </Drawer>
    </div>
  );
};

export default VisanetTest;
