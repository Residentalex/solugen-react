import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Card, Table, Tabs, Tag, Spin, Button, Space, Row, Col, Divider, Grid,
  message, Form, Input, InputNumber,  DatePicker, Modal, Alert,
  Switch, Typography, Empty,
} from 'antd';
import { Select } from '../../components/Select';
import {
  InboxOutlined,
  SaveOutlined,
  CloseOutlined,
  DeleteOutlined,
  PlusOutlined,
  SearchOutlined,
  ClearOutlined,
  ExclamationCircleOutlined,
  HistoryOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useAuthStore } from '../../stores/authStore';
import { useCompanyStore } from '../../stores/companyStore';
import { useUIStore } from '../../stores/uiStore';
import { notaCreditoApi } from '../../api/notaCreditoApi';
import { conceptosApi } from '../../api/conceptosApi';
import { entidadApi } from '../../api/entidadApi';
import { tipoApi } from '../../api/tipoApi';
import { clienteApi } from '../../api/clienteApi';
import FloatingField from '../../components/FloatingLabel/FloatingField';
import '../../components/FloatingLabel/FloatingField.css';
import type { ConceptoDTO, AsientoContableDTO, LogDTO } from '../../types/entradaAlmacen';
import type { UnidadMedidaDTO } from '../../types/productos';
import type {
  NotaCreditoFullDTO,
  TransaccionAsociadaDTO,
  DetalleMovimientoDTO, DevolucionDTO,
  TipoNCSelectDTO,
} from '../../types/notaCredito';
import { unidadMedidaApi } from '../../api/unidadMedidaApi';
import { parametrosApi } from '../../api/parametrosApi';
import LogTable from '../../components/LogTable';
import AsientosContableEditables from '../../components/AsientosContableEditables/AsientosContableEditables';
import SeleccionarImpuestosModal from '../../components/SeleccionarImpuestosModal';
import type { ImpuestoSeleccionado } from '../../components/SeleccionarImpuestosModal';
import { OrigenCuenta } from '../../types/contabilidad';
import BuscarConceptoModal from '../../components/BuscarConceptoModal/BuscarConceptoModal';
import BuscarDocumentoModal, { normalizarOrigen } from '../../components/BuscarDocumentoModal/BuscarDocumentoModal';
import BuscarEntidadSelect from '../../components/BuscarEntidadSelect/BuscarEntidadSelect';
import BuscarCuentaContableModal from '../../components/BuscarCuentaContableModal/BuscarCuentaContableModal';
import AsientosContableTable from '../../components/AsientosContableTable';

import EntidadCard from '../../components/EntidadCard';
import TotalesCard from '../../components/TotalesCard';
import FormularioToolbar, { EstadoTag } from '../../components/FormularioToolbar';
import LoadingSpinner from '../../components/LoadingSpinner';
import { useFormularioNavigation } from '../../hooks/useFormularioNavigation';
import { useCargaDocumento } from '../../hooks/useCargaDocumento';
import { useScreenConfig } from '../../hooks/useScreenConfig';
import { useMonedaDocumento } from '../../hooks/useMonedaDocumento';
import CamposRapidosFila from '../../components/CamposRapidosFila/CamposRapidosFila';
import { formatNumber, toTitleCase, formatDate, parseDateRaw, toISOFormat, extraerMensajeError, redondear2 } from '../../utils/formats';
import { getMonedaSucursalActiva } from '../../utils/moneda';
import { ESTADO_DOCUMENTO_MAP, toEstadoNum } from '../../utils/estadoDocumento';
import { NotaCreditoGuide } from './NotaCreditoGuide';
import ConceptoInfoLabel from '../../components/ConceptoInfoLabel/ConceptoInfoLabel';
import MemoField from '../../components/MemoField/MemoField';

const { Text } = Typography;

const TIPO_IMPUESTO_ENUM: Record<string, 'I' | 'R' | 'L' | 'V'> = {
  I: 'I', R: 'R', L: 'L', V: 'V',
  Impuesto: 'I', Retencion: 'R', Informativo: 'V', Otro: 'L', 'Liquidación': 'L',
};

function resolverTipoImpuesto(imp: any): 'I' | 'R' | 'L' | 'V' {
  return TIPO_IMPUESTO_ENUM[imp?.tipoImpuesto || ''] || TIPO_IMPUESTO_ENUM[imp?.tipo || ''] || 'I';
}

// ===== Validación de formato NCF Modificado =====
function validarNcfModificado(val: string): boolean {
  if (!val) return true;
  const b0Pattern = /^B0\d{9}$/;
  const e3Pattern = /^E3\d{10,11}$/;
  return b0Pattern.test(val) || e3Pattern.test(val);
}

// ===== Componente principal =====
interface NotaCreditoFormularioProps {
  tipoEntidad: 'SUP' | 'CLI';
}

const NotaCreditoFormulario: React.FC<NotaCreditoFormularioProps> = ({ tipoEntidad }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const cloneData = (location.state as any)?.cloneData;
  const sucursalActiva = useAuthStore((s: any) => s.sucursalActiva);
  const usuario = useAuthStore((s: any) => s.usuario);
  const { data: { fechasCierre, fechasCierreInv } } = useCompanyStore();
  const resetToolbar = useUIStore((s: any) => s.resetToolbar);
  const setActiveModule = useUIStore((s: any) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s: any) => s.setPageTitleOverride);
  const screens = Grid.useBreakpoint();
  const navigationConfirmedRef = useFormularioNavigation();

  const mode: 'crear' | 'editar' = id ? 'editar' : 'crear';
  const codigoPantalla = tipoEntidad === 'SUP' ? 'FNCSUP' : 'FNCCLI';
  const { documentCode } = useScreenConfig('FNC');
  const pantallaActiva = usuario?.pantallas?.find((p: any) => p.codigo?.toUpperCase() === codigoPantalla?.toUpperCase());
  const tienePermisoPostear = pantallaActiva?.acciones?.includes('POSTEAR') ?? false;

  const permisoModificarAsientos = usuario?.permisosEspeciales?.some(
    (p: any) => p.codigo?.toUpperCase() === 'PE_MODIFICAR_ASIENTOS' && p.valor === true
  ) ?? false;

  const entidadLabel = tipoEntidad === 'SUP' ? 'Suplidor' : 'Cliente';

  // ===== Hook de carga de documento (encabezado primero + auto secciones) =====
  const { data, setData, loading, loadingError, recargar } = useCargaDocumento<NotaCreditoFullDTO>({
    id,
    sucursal: sucursalActiva,
    obtenerEncabezado: async (suc: number, docId: number) => {
      const res = await notaCreditoApi.obtenerEncabezado(suc, docId);
      return res;
    },
    secciones: {
      detalles: {
        cargar: (suc: number, docId: number) => notaCreditoApi.obtenerDetalles(suc, docId),
        prop: 'detallesMovimiento',
      },
      asientos: {
        cargar: (suc: number, docId: number) => notaCreditoApi.obtenerAsientos(suc, docId),
        prop: 'asientos',
      },
      impuestos: {
        cargar: (suc: number, docId: number) => notaCreditoApi.obtenerImpuestos(suc, docId),
        prop: 'impuestosFactura',
      },
      relacionados: {
        cargar: (suc: number, docId: number) => notaCreditoApi.obtenerRelacionados(suc, docId),
        prop: 'transaccionesAsociadas',
      },
    },
    onEncabezadoCargado: (enc) => {
      // Sincronizar estado local editable
      setSelectedConcepto(enc.concepto || null);
      setSelectedEntidad(enc.entidad || null);
      setSelectedSucursal(enc.sucursal || null);
      if (enc.tipo) {
        setSelectedTipo(enc.tipo);
      } else if (enc.codigoTipo) {
        const encontrado = tiposCache.find(t => t.codigo === enc.codigoTipo);
        if (encontrado) setSelectedTipo(encontrado);
      }
      setNcfModificadoVal(enc.ncfModificado || '');
      setNcfTipo(enc.ncfModificado ? 'modificado' : 'documento');
      setLogs(enc.logs || []);

      // Normalizar impuestos: estructura anidada → plana para la UI
      setImpuestosFactura((enc.impuestosFactura || []).map((imp: any) => ({
        codigo: imp.impuesto?.codigo,
        idExterno: imp.impuesto?.idExterno,
        nombre: imp.impuesto?.nombre,
        porcentaje: imp.impuesto?.porcentaje,
        tipo: imp.tipo,
        tipoImpuesto: imp.impuesto?.tipo,
        asientos: imp.impuesto?.asientos ?? true,
        noCuenta: imp.impuesto?.noCuenta || '',
        monto: imp.monto,
      }))); // Note: secciones pueden llegar después y sobreescribir asientos/detalles

      // Sincronizar Form
      const fechaDoc = enc.fechaDocumento ? parseDateRaw(enc.fechaDocumento) : null;
      form.setFieldsValue({
        tipo: enc.tipo?.codigo || enc.codigoTipo || '',
        concepto: enc.concepto?.codigo || '',
        entidad: enc.entidad?.codigo || enc.codigoEntidad || '',
        fechaDocumento: fechaDoc ? dayjs(fechaDoc) : null,
        ncf: enc.ncf || '',
        referencia: enc.referencia || '',
        tasa: enc.tasa || 1,
        nota: enc.nota || '',
        total: enc.total || 0,
        bienes: enc.bienes || 0,
        servicios: enc.servicios || 0,
        sucursal: enc.sucursal?.codigo || enc.codigoSucursal || '',
      });

      // Cargar entidades según el concepto
      if (enc.concepto?.codigo) {
        cargarEntidades(enc.concepto.codigo);
      }
      // Actualizar título con documento en modo editar
      if (mode === 'editar') {
        const docCodigo = enc.documento?.codigo || 'NC';
        const docNum = enc.noDocumento || '';
        setPageTitleOverride(`Editar Nota de Crédito ${docCodigo}-${docNum} - ${entidadLabel}`);
      }
    },
  });

  // ===== States =====
  const [saving, setSaving] = useState(false);
  const [tiposCache, setTiposCache] = useState<TipoNCSelectDTO[]>([]);
  const [entidadesCache, setEntidadesCache] = useState<any[]>([]);
  const [selectedTipo, setSelectedTipo] = useState<TipoNCSelectDTO | null>(null);
  const [selectedConcepto, setSelectedConcepto] = useState<ConceptoDTO | null>(null);
  const [selectedEntidad, setSelectedEntidad] = useState<any>(null);
  const [transaccionesAsociadas, setTransaccionesAsociadas] = useState<TransaccionAsociadaDTO[]>([]);
  const [detallesMovimiento, setDetallesMovimiento] = useState<DetalleMovimientoDTO[]>([]);
  const [devoluciones, setDevoluciones] = useState<DevolucionDTO[]>([]);
  const [impuestosFactura, setImpuestosFactura] = useState<ImpuestoFacturaDTO[]>([]);
  const [medidasCache, setMedidasCache] = useState<UnidadMedidaDTO[]>([]);
const [asientos, setAsientos] = useState<AsientoContableDTO[]>([]);
   const [errorGeneracion, setErrorGeneracion] = useState<string | null>(null);
   const [logs, setLogs] = useState<LogDTO[]>([]);
  const [fechaCierreContable, setFechaCierreContable] = useState<string | null>(null);
  const [sucursalesCache, setSucursalesCache] = useState<any[]>([]);
  const [selectedSucursal, setSelectedSucursal] = useState<any>(null);

  // NCF Modificado
  const [ncfTipo, setNcfTipo] = useState<'documento' | 'modificado'>('documento');
  const [ncfModificadoVal, setNcfModificadoVal] = useState('');

  // Modal de selección de impuestos
  const [modalImpuestosOpen, setModalImpuestosOpen] = useState(false);

  // Modal de búsqueda de cuenta contable para asientos manuales
  const [cuentaModalAsientoOpen, setCuentaModalAsientoOpen] = useState(false);

  // Concepto modal
  const [conceptoModalOpen, setConceptoModalOpen] = useState(false);
  const [conceptoSearchText, setConceptoSearchText] = useState('');

  // Documentos relacionados modal
  const [buscarDocModalOpen, setBuscarDocModalOpen] = useState(false);

  const impuestosBackupRef = useRef<Map<number, { impuesto?: any; porcentajeImpuesto: number }>>(new Map());

  // Sincronizar estados locales con data del hook de carga
  useEffect(() => {
    if (data?.detallesMovimiento) {
      setDetallesMovimiento(data.detallesMovimiento);
    }
    if (data?.asientos) {
      setAsientos(data.asientos);
    }
    if (data?.impuestosFactura) {
      setImpuestosFactura(data.impuestosFactura.map((imp: any) => ({
        codigo: imp.impuesto?.codigo,
        idExterno: imp.impuesto?.idExterno,
        nombre: imp.impuesto?.nombre,
        porcentaje: imp.impuesto?.porcentaje,
        tipo: imp.tipo,
        tipoImpuesto: imp.impuesto?.tipo,
        asientos: imp.impuesto?.asientos ?? true,
        noCuenta: imp.impuesto?.noCuenta || '',
        monto: imp.monto,
      })));
    }
    if (data?.logs) {
      setLogs(data.logs);
    }
    if (data?.transaccionesAsociadas !== undefined) {
      setTransaccionesAsociadas(data.transaccionesAsociadas);
    }
  }, [data]);

  // Refs para la guía
  const conceptoRef = useRef<HTMLDivElement>(null);
  const sucursalRef = useRef<HTMLDivElement>(null);
  const entidadRef = useRef<HTMLDivElement>(null);
  const documentosRef = useRef<HTMLDivElement>(null);
  const tipoRef = useRef<HTMLDivElement>(null);
  const montoRef = useRef<HTMLDivElement>(null);
  const ncfRef = useRef<HTMLDivElement>(null);

  // Quick fields
  const [editingField, setEditingField] = useState<string | null>(null);
  const editingOriginalValue = useRef<string | number>('');
  const editingValueRef = useRef<string | number>('');
  const fieldCloseHandledRef = useRef(false);

  const [form] = Form.useForm();

  // Moneda del documento (selector sobre el catalogo de MONEDAS)
  const { monedas, monedasLoading, monedaCodigo, tasaEditable, tasaParaMoneda, seleccionarMoneda } = useMonedaDocumento(
    sucursalActiva,
    form,
    data,
    setData,
    selectedConcepto?.moneda,
  );

  // Watchers
  const ncfValue = Form.useWatch('ncf', form) || '';
  const refValue = Form.useWatch('referencia', form) || '';
  const tasaValue = Form.useWatch('tasa', form) ?? 1;
  const totalValue = Form.useWatch('total', form) ?? 0;

  const sinOC = true;
  const isLarge = screens.xxl === true;

  // Estado
  const estado = data?.estado ?? 0;
  const esCerrado = data?.periodo === 6;
  const esBorrador = estado === 0;
  const esAplicado = estado === 1;
  const esAnulado = estado === 3;

  // ===== Quick field editors =====
  const openFieldEditor = (field: string) => {
    const val = form.getFieldValue(field);
    const defaultVal = field === 'tasa' ? 1 : '';
    editingOriginalValue.current = val ?? defaultVal;
    editingValueRef.current = val ?? defaultVal;
    setEditingField(field);
    fieldCloseHandledRef.current = false;
  };

  const commitFieldEditor = () => {
    if (fieldCloseHandledRef.current) return;
    fieldCloseHandledRef.current = true;
    const field = editingField;
    if (field) {
      form.setFieldsValue({ [field]: editingValueRef.current });
    }
    setEditingField(null);
  };

  const cancelFieldEditor = () => {
    if (fieldCloseHandledRef.current) return;
    fieldCloseHandledRef.current = true;
    const field = editingField;
    if (field) {
      form.setFieldsValue({ [field]: editingOriginalValue.current });
    }
    setEditingField(null);
  };

  // ===== Cargar catálogos al montar =====
  useEffect(() => {
    setActiveModule(codigoPantalla);
    const pageTitle = mode === 'crear'
      ? `Nueva Nota de Crédito - ${entidadLabel}`
      : `Editar Nota de Crédito - ${entidadLabel}`;
    setPageTitleOverride(pageTitle);

    // Cargar catálogos necesarios (tipos y sucursales)
    tipoApi.obtenerPorDocumento(sucursalActiva, 'NC')
      .then((tipos) => {
        setTiposCache(tipos as any);
      })
      .catch((err) => console.warn('Error al cargar tipos cache', err));
    conceptosApi.obtenerSucursales(sucursalActiva).then(setSucursalesCache).catch((err) => console.warn('Error al cargar sucursales cache', err));

    const cleanup = () => {
      resetToolbar();
      setPageTitleOverride('');
    };

    // === Si viene de Clonar ===
    if (cloneData) {
      console.log('[DEBUG cloneData]', cloneData);
      console.log('[DEBUG entidad]', cloneData.entidad);
      console.log('[DEBUG entidad.codigo]', cloneData.entidad?.codigo);
      setSelectedConcepto(cloneData.concepto || null);
      const entidadCloneNorm = cloneData.entidad ? {
        ...cloneData.entidad,
        codigo: cloneData.entidad.codigo || cloneData.entidad.idExterno || '',
      } : null;
      setSelectedEntidad(entidadCloneNorm);
      setSelectedSucursal(cloneData.sucursal || null);
      if (cloneData.tipo) {
        setSelectedTipo(cloneData.tipo);
      }
      setTransaccionesAsociadas(cloneData.transaccionesAsociadas || []);
      setDetallesMovimiento(cloneData.detallesMovimiento || cloneData.detalles || []);
      setDevoluciones(cloneData.devoluciones || []);
      // Normalizar desde impuestosFactura (anidado) si viene de clon
      setImpuestosFactura((cloneData.impuestosFactura || []).map((imp: any) => ({
        codigo: imp.impuesto?.codigo,
        idExterno: imp.impuesto?.idExterno,
        nombre: imp.impuesto?.nombre,
        porcentaje: imp.impuesto?.porcentaje,
        tipo: imp.tipo,
        tipoImpuesto: imp.impuesto?.tipo,
        asientos: imp.impuesto?.asientos ?? true,
        noCuenta: imp.impuesto?.noCuenta || '',
        monto: imp.monto,
      })));
      setAsientos(cloneData.asientos || []);
      setLogs(cloneData.logs || []);
      setNcfModificadoVal(cloneData.ncfModificado || '');
      setNcfTipo(cloneData.ncfModificado ? 'modificado' : 'documento');

      // Cargar entidades para el select de entidad
      if (cloneData.concepto?.codigo) {
        cargarEntidades(cloneData.concepto.codigo);
      }
      // Si la entidad viene en cloneData, agregarla al cache directamente
      if (cloneData.entidad?.codigo) {
        // Forzar la entidad en el cache inmediatamente
        setEntidadesCache([cloneData.entidad as any]);
        console.log('[DEBUG entidadesCache set]', cloneData.entidad);
        // También intentar cargar las demás entidades desde la API
        if (cloneData.concepto?.codigo) {
          entidadApi.obtenerActivos(sucursalActiva, cloneData.concepto.codigo, tipoEntidad)
            .then((res) => {
              if (Array.isArray(res) && res.length > 0) setEntidadesCache(res as any);
            })
            .catch(() => {});
        }
      }

      const fechaDoc = cloneData.fechaDocumento ? parseDateRaw(cloneData.fechaDocumento) : null;
      form.setFieldsValue({
        concepto: cloneData.concepto?.codigo || '',
        entidad: entidadCloneNorm?.codigo || '',
        sucursal: cloneData.sucursal?.codigo || '',
        fechaDocumento: fechaDoc ? dayjs(fechaDoc) : dayjs(),
        ncf: cloneData.ncf || '',
        referencia: cloneData.referencia || '',
        moneda: cloneData.moneda?.nombre || '',
        tasa: cloneData.tasa || 1,
        nota: cloneData.nota || '',
        total: cloneData.total || 0,
        bienes: cloneData.bienes || 0,
        servicios: cloneData.servicios || 0,
      });

      // Cargar medidas y fecha cierre fiscal
      unidadMedidaApi.obtenerListado(sucursalActiva).then(setMedidasCache).catch((err) => console.warn('Error al cargar medidas cache', err));
      parametrosApi.obtenerFechaCierreFiscal(sucursalActiva).then(setFechaCierreContable).catch((err) => console.warn('Error al obtener fecha cierre fiscal', err));

      return cleanup;
    }

    if (mode === 'crear') {
      form.setFieldsValue({
        fechaDocumento: dayjs(),
        tasa: 1,
        total: 0,
      });
    }

    return cleanup;
  }, [setActiveModule, setPageTitleOverride, resetToolbar, mode, sucursalActiva, form, codigoPantalla, entidadLabel, cloneData]);

  // Seleccionar sucursal activa por defecto en modo crear
  useEffect(() => {
    if (mode === 'crear' && sucursalesCache.length > 0 && !selectedSucursal) {
      const match = sucursalesCache.find((s: any) =>
        String(s.sucursal ?? s.codigo ?? s.idExterno) === String(sucursalActiva)
      );
      if (match) {
        setSelectedSucursal(match);
        form.setFieldsValue({ sucursal: match.codigo || match.idExterno });
      }
    }
  }, [sucursalesCache, mode, sucursalActiva, selectedSucursal, form]);

  // ===== Cargar entidades (clientes o suplidores) =====
  const cargarEntidades = async (conceptoCodigo?: string) => {
    try {
      // Cargar desde el endpoint de entidades
      const res = await entidadApi.obtenerActivos(sucursalActiva, conceptoCodigo || selectedConcepto?.codigo, tipoEntidad);
      setEntidadesCache(Array.isArray(res) ? res : []);
    } catch {
      // Fallback: cargar clientes o suplidores
      try {
        if (tipoEntidad === 'CLI') {
          const clientes = await clienteApi.obtenerActivos(sucursalActiva);
          setEntidadesCache(Array.isArray(clientes) ? clientes : []);
        } else {
          const suplidores = await conceptosApi.obtenerSuplidores(sucursalActiva);
          setEntidadesCache(Array.isArray(suplidores) ? suplidores : []);
        }
      } catch {
        message.error(`Error al cargar ${entidadLabel.toLowerCase()}s`);
      }
    }
  };

  // ===== Handlers =====
  const handleCancelar = () => {
    Modal.confirm({
      title: 'Cancelar',
      icon: <ExclamationCircleOutlined />,
      content: '¿Está seguro que desea cancelar los cambios realizados?',
      okText: 'Sí, cancelar',
      cancelText: 'No, continuar editando',
      okButtonProps: { danger: true },
      onOk: () => {
        setEditingField(null);
        if (mode === 'crear') {
          navigationConfirmedRef.current = true;
          navigate(`/${codigoPantalla}`, { replace: true });
        } else if (id) {
          navigationConfirmedRef.current = true;
          navigate(`/${codigoPantalla}/${id}`, { replace: true });
        }
      },
    });
  };

  // ===== Validación =====
  const validarFormulario = async (): Promise<string | null> => {
    const values = form.getFieldsValue();

    if (!selectedConcepto) return 'Debe elegir un Concepto';
    if (!selectedEntidad && !values.entidad) return `Debe elegir un ${entidadLabel}`;

    const fechaDoc = values.fechaDocumento;
    if (fechaDoc) {
      const hoy = dayjs().endOf('day');
      if (dayjs(fechaDoc).isAfter(hoy)) {
        return 'La fecha del documento no puede ser mayor a hoy';
      }
    }

    // Validar fecha contra cierre contable
    if (fechaCierreContable) {
      const cierreDate = parseDateRaw(fechaCierreContable);
      if (cierreDate) {
        const cierreTs = dayjs(cierreDate).startOf('day').valueOf();
        if (fechaDoc && dayjs(fechaDoc).startOf('day').valueOf() <= cierreTs) {
          return 'La fecha del documento no puede ser menor o igual a la fecha de cierre';
        }
      }
    }

    // Validar margen de impuestos
    if (impuestosFactura.length > 0) {
      const total = form.getFieldsValue().total || 0;
      for (const imp of impuestosFactura) {
        const porcentaje = Number((imp as any).porcentaje) || 0;
        const nombre = (imp as any).nombre || '';
        const monto = Number(imp.monto) || 0;
        if (porcentaje > 0 && total > 0) {
          const maxConImpuesto = total * (porcentaje / (100 + porcentaje)); // total incluye impuesto
          const maxSinImpuesto = total * (porcentaje / 100);                // total es la base
          const montoMaximo = Math.max(maxConImpuesto, maxSinImpuesto) * 1.01 + 0.01;
          if (monto > montoMaximo) {
            return `El monto del impuesto ${nombre} superó el margen permitido.`;
          }
        }
      }
    }

    // Validar distribución: si hay transacciones asociadas, suma debe coincidir con total
    if (transaccionesAsociadas.length > 0) {
      const sumaMontos = transaccionesAsociadas.reduce((s, t) => s + (t.monto || 0), 0);
      if (Math.abs(sumaMontos - (values.total || 0)) > 0.01) {
        return 'La suma de montos en Documentos Relacionados debe ser igual al Total';
      }
    }

    // Validar distribución: si hay devoluciones y es SUP
    if (tipoEntidad === 'SUP' && devoluciones.length > 0) {
      const sumaDVCs = devoluciones.reduce((s, d) => s + (d.monto || 0), 0);
      if (Math.abs(sumaDVCs - (values.total || 0)) > 0.01) {
        return 'La suma de montos en Devoluciones debe ser igual al Total';
      }
    }

    // Validar asientos cuadrados
    if (asientos.length > 0) {
      const totalDebitos = asientos.reduce((s, r) => s + (r.tipoAsiento === 'D' || r.tipoAsiento === 0 ? r.monto : 0), 0);
      const totalCreditos = asientos.reduce((s, r) => s + (r.tipoAsiento === 'C' || r.tipoAsiento === 1 ? r.monto : 0), 0);
      if (Math.abs(totalDebitos - totalCreditos) > 0.01) {
        return 'Los asientos contables no están cuadrados';
      }
    }

    // Validar NCF Modificado
    if (ncfTipo === 'modificado' && ncfModificadoVal && !validarNcfModificado(ncfModificadoVal)) {
      return 'El formato del NCF Modificado no es válido (B0 + 9 dígitos o E3 + 10 u 11 dígitos)';
    }

    if (values.nota && values.nota.length > 500) {
      return 'La nota no puede exceder 500 caracteres';
    }

    // Validar NCF si tiene
    if (values.ncf) {
      const ncf = values.ncf.trim();
      const validoB0 = /^B0\d{9}$/.test(ncf);
      const validoE3 = /^E3\d{10,11}$/.test(ncf);
      if (!validoB0 && !validoE3) {
        return 'El NCF debe tener formato B0 + 9 dígitos o E3 + 10 u 11 dígitos';
      }

      // Validar NCF duplicado. Al editar, el propio documento ya tiene ese NCF:
      // no debe tratarse como "usado en otro documento" si no cambio.
      const ncfOriginal = (((data as any)?.ncf as string) ?? '').trim();
      const ncfSinCambios = mode === 'editar' && ncf === ncfOriginal;
      if (!ncfSinCambios && selectedEntidad?.codigo) {
        try {
          const ncfExiste = await notaCreditoApi.verificarNCF(sucursalActiva, ncf, selectedEntidad.codigo);
          if (ncfExiste) {
            return `El NCF ${ncf} ya fue usado en otro documento`;
          }
        } catch {
          // Si falla la verificación, continuar (no bloquear)
        }
      }
    }

    return null;
  };

  // ===== Construir DTO =====
  const construirDTO = (): any => {
    const values = form.getFieldsValue();
    const base: any = data || {};

    const entidadSel = entidadesCache.find((e: any) => e.codigo === values.entidad) || selectedEntidad;

    const fechaDoc = values.fechaDocumento
      ? (typeof values.fechaDocumento === 'object' && values.fechaDocumento.toDate
        ? toISOFormat(values.fechaDocumento.toDate())
        : values.fechaDocumento)
      : toISOFormat(new Date());

    // Calcular impuestos desde la tabla de impuestos factura
    const retenciones = impuestosFactura
      .filter((i) => i.tipo === 'R' || i.tipo === 'Retencion' || i.tipo === 'Retenciones')
      .reduce((s, i) => s + (i.monto || 0), 0);
    const impuestosCalc = impuestosFactura
      .filter((i) => i.tipo === 'I' || i.tipo === 'Impuesto' || i.tipo === 'V' || i.tipo === 'Informativo')
      .reduce((s, i) => s + (i.monto || 0), 0);
    const otrosImpuestos = impuestosFactura
      .filter((i) => i.tipo !== 'R' && i.tipo !== 'Retencion' && i.tipo !== 'Retenciones' && i.tipo !== 'I' && i.tipo !== 'Impuesto' && i.tipo !== 'V' && i.tipo !== 'Informativo')
      .reduce((s, i) => s + (i.monto || 0), 0);

    const totalImpuestos = impuestosCalc + otrosImpuestos;
    const subTotal = (values.total || 0) - totalImpuestos;

    // Asegurar documento con origenCuenta desde companyStore
    const { documentos } = useCompanyStore.getState().data;
    const docConfig = documentos.find((d: any) => d.codigo === documentCode);
    const docOrigenCuenta = base.documento?.origenCuenta ?? docConfig?.origenCuenta ?? OrigenCuenta.Desconocido;
    const documento = base.documento?.codigo
      ? { ...base.documento, origenCuenta: docOrigenCuenta }
      : { codigo: documentCode, origenCuenta: docOrigenCuenta };

    // Asegurar entidad con tipoEntidad
    const tipoEntidadStr = tipoEntidad;
    const entidadBase = entidadSel || base.entidad || { nombre: '', codigo: '', identificacion: '' };
    const entidad = {
      ...entidadBase,
      cuentaContable: entidadBase.cuentaContable,
      tipoEntidad: entidadBase.tipoEntidad ?? {
        codigo: tipoEntidadStr,
        origenCuenta: docOrigenCuenta,
      },
    };

    return {
      id: base.id || 0,
      fechaDocumento: fechaDoc,
      noDocumento: base.noDocumento || '',
      estado: base.estado || 0,
      periodo: base.periodo || new Date().getMonth() + 1,
      ncf: values.ncf || '',
      ncfModificado: ncfTipo === 'modificado' ? ncfModificadoVal : '',
      referencia: values.referencia || '',
      nota: values.nota || '',
      tasa: values.tasa || 1,
      diasCredito: selectedEntidad?.diasCredito || 0,
      total: values.total || 0,
      bienes: values.bienes || 0,
      servicios: values.servicios || 0,
      subTotal: Math.round(subTotal * 100) / 100,
      descuento: base.descuento || 0,
      impuestos: Math.round(totalImpuestos * 100) / 100,
      retenciones: Math.round(retenciones * 100) / 100,
      tipoDocumento: base.tipoDocumento ?? 39,
      tipoEntidad,
      documento,
      concepto: selectedConcepto || { nombre: '', codigo: '' },
      codigoTipo: selectedTipo?.codigo || values.tipo || '',
      codigoEntidad: entidadSel?.codigo || selectedEntidad?.codigo || entidad.codigo || base.codigoEntidad || '',
      codigoConcepto: selectedConcepto?.codigo || base.codigoConcepto || '',
      codigoMoneda: (base.moneda || getMonedaSucursalActiva())?.codigo || base.codigoMoneda || '',
      codigoSucursal: (selectedSucursal as any)?.idExterno || (selectedSucursal as any)?.codigo || base.codigoSucursal || '',
      nombreEntidad: entidad.nombre || base.nombreEntidad || '',
      entidad,
      moneda: base.moneda || getMonedaSucursalActiva(),
      sucursal: selectedSucursal ?? undefined,
      // Colecciones
      transaccionesAsociadas: transaccionesAsociadas.map((t) => ({
        ...t,
        transaccionAsociadaID: t.transaccionAsociadaID || t.id,
        saldoPendiente: pendienteEfectivo(t),
      })),
      detallesMovimiento: tipoEntidad === 'CLI' ? detallesMovimiento : [],
      devoluciones: tipoEntidad === 'SUP' ? devoluciones : [],
      // Transformar estructura plana → anidada para el backend
      impuestosFactura: impuestosFactura.map((imp: any) => ({
        monto: imp.monto || 0,
        tipo: imp.tipo || 'Impuesto',
        impuesto: {
          codigo: imp.codigo || '',
          idExterno: imp.idExterno || (imp.codigo || '').replace(/^IMP-0*/, '') || null,
          nombre: imp.nombre || '',
          porcentaje: imp.porcentaje || 0,
          noCuenta: imp.noCuenta || '',
          asientos: imp.asientos !== false,
          tipo: resolverTipoImpuesto(imp),
        },
      })),
      asientos: asientos || [],
      logs: logs || [],
    };
  };

  // ===== Acciones =====
  const handleGuardar = async () => {
    const error = await validarFormulario();
    if (error) {
      message.error(error);
      return;
    }

    setSaving(true);
    try {
      const dto = construirDTO();
      if (mode === 'crear') {
        const result = await notaCreditoApi.crear(sucursalActiva, dto);
        message.success('Nota de crédito creada exitosamente');
        navigationConfirmedRef.current = true;
        navigate(`/${codigoPantalla}/${result.id}`, { replace: true });
      } else {
        await notaCreditoApi.actualizar(sucursalActiva, dto);
        message.success('Nota de crédito actualizada exitosamente');
        navigationConfirmedRef.current = true;
        navigate(`/${codigoPantalla}/${id}`, { replace: true });
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al guardar');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleGenerarAsientos = async () => {
    if (sucursalActiva === undefined) return;
    setSaving(true);
    setErrorGeneracion(null);
    try {
      const dto = construirDTO();
      const asientosGenerados = await notaCreditoApi.generarAsientos(sucursalActiva, dto);
      setAsientos(asientosGenerados);
      message.success(`Se generaron ${asientosGenerados.length} asientos`);
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al generar asientos');
      setErrorGeneracion(msg);
    } finally {
      setSaving(false);
    }
  };

  // ===== Handlers de concepto =====
  const handleConceptoSelect = (concepto: ConceptoDTO) => {
    setSelectedConcepto(concepto);
    setEditingField(null);
    setConceptoSearchText('');

    // Cargar entidades según concepto
    cargarEntidades(concepto.codigo);

    // === ConfigurarMoneda (siempre desde concepto) ===
    const monedaObj = concepto.moneda || getMonedaSucursalActiva();
    const monedaFull = { nombre: monedaObj.nombre, simbolo: (monedaObj as any).simbolo || getMonedaSucursalActiva().simbolo, codigo: monedaObj.codigo };
    setData((prev: any) => {
      if (!prev) return prev;
      return { ...prev, moneda: monedaFull };
    });

    form.setFieldsValue({
      concepto: concepto.codigo,
      moneda: monedaObj.nombre,
      tasa: tasaParaMoneda(monedaObj),
    });

    // === NoImpuesto: si el concepto no acepta impuestos, limpiarlos ===
    const prevNoImpuesto = selectedConcepto?.noImpuesto;
    if (concepto.noImpuesto) {
      // Limpiar impuestosFactura si existe alguno
      const hayImpuestos = impuestosFactura.length > 0;
      if (hayImpuestos) {
        const backup = new Map<number, { impuesto?: any; porcentajeImpuesto: number }>();
        impuestosFactura.forEach((i, idx) => {
          if ((i.monto || 0) > 0) {
            backup.set(idx, { impuesto: i, porcentajeImpuesto: i.porcentaje || 0 });
          }
        });
        (impuestosBackupRef as any).current = backup;
        message.warning('El Concepto no acepta Impuestos, por lo que serán eliminados.');
        setImpuestosFactura([]);
      }
    } else if (prevNoImpuesto && !concepto.noImpuesto) {
      // Restoration not implemented for NC since impuestosFactura are managed via modal
    }
  };

  const handleConceptoClear = () => {
    setSelectedConcepto(null);
    setConceptoSearchText('');
    setEntidadesCache([]);
    setSelectedEntidad(null);
    form.setFieldsValue({ concepto: '', entidad: undefined });
  };

  // ===== Handlers de documentos relacionados =====
  const handleDocRelacionadoSelect = (docs: any[]) => {
    setTransaccionesAsociadas((prev) => {
      const existentes = new Set(prev.map((d) => d.transaccionAsociadaID));
      const nuevos = docs.filter((d) => !existentes.has(d.transaccionAsociadaID));
      return [...prev, ...nuevos];
    });
  };

  // ===== Handler del modal de impuestos compartido =====
  const handleConfirmarImpuestos = (items: ImpuestoSeleccionado[]) => {
    setImpuestosFactura((prev) => {
      const existentes = new Map(prev.map((i) => [i.codigo, i]));
      for (const n of items) {
        const existente = existentes.get(n.codigo) as any;
        if (existente) {
          existentes.set(n.codigo, {
            ...existente,
            monto: existente.monto ?? n.monto,
            noCuenta: existente.noCuenta || n.noCuenta || '',
            asientos: existente.asientos ?? true,
            tipoImpuesto: existente.tipoImpuesto || n.tipoCodigo,
          } as any);
        } else {
          existentes.set(n.codigo, {
            id: Date.now() + Math.random(),
            codigo: n.codigo,
            idExterno: n.idExterno,
            nombre: n.nombre,
            porcentaje: n.porcentaje,
            tipo: n.tipo,
            monto: n.monto,
            noCuenta: n.noCuenta || '',
            asientos: true,
            tipoImpuesto: n.tipoCodigo,
          } as any);
        }
      }
      return Array.from(existentes.values());
    });
  };

  // ===== NCF Modificado =====
  const handleNcfTipoChange = (value: 'documento' | 'modificado') => {
    setNcfTipo(value);
    if (value === 'documento') setNcfModificadoVal('');
  };

  // ===== Handler para agregar asiento manual =====
  const handleAgregarAsientoManual = (cuenta: any) => {
    const nuevoAsiento = {
      id: Date.now(),
      cuentaContable: { noCuenta: cuenta.noCuenta, nombre: cuenta.nombre },
      monto: 0,
      tipoAsiento: 'D',
      generado: false,
      descripcion: '',
    };
    setAsientos((prev: any[]) => [...prev, nuevoAsiento]);
  };

  // ===== Handlers de tipo =====
  const handleTipoChange = (val: string) => {
    const t = tiposCache.find((tc) => tc.codigo === val);
    setSelectedTipo(t || null);
    // Resetear concepto al cambiar tipo
    setSelectedConcepto(null);
    setConceptoSearchText('');
    setEntidadesCache([]);
    setSelectedEntidad(null);
    form.setFieldsValue({ concepto: '', entidad: undefined });
  };

  // ===== Totales calculados =====
  const totalImpuestosCalc = impuestosFactura
    .filter((i) => i.tipo === 'I' || i.tipo === 'Impuesto' || i.tipo === 'V' || i.tipo === 'Informativo')
    .reduce((s, i) => s + (i.monto || 0), 0);

  const totales = {
    subTotal: (totalValue || 0) - totalImpuestosCalc,
    descuento: 0,
    impuestos: totalImpuestosCalc,
    total: totalValue || 0,
  };

  // ===== Handlers =====
  const handleRemoveDocumento = (idx: number) => {
    setTransaccionesAsociadas((prev) => prev.filter((_, i) => i !== idx));
  };

  // ===== Pendiente efectivo por fila =====
  // DOCASOC.PENDIENTE puede venir mal (0) cuando en realidad DEBITADO - ACREDITADO != 0.
  // El pendiente efectivo se calcula como max(montoOriginal - pagado, saldoPendiente), nunca negativo.
  const pendienteEfectivo = (t: TransaccionAsociadaDTO): number => {
    const v = Math.max(0, (t.montoOriginal || 0) - (t.pagado || 0), t.saldoPendiente || 0);
    return redondear2(v);
  };

  // ===== Totales documentos relacionados =====
  const totalesDocRel = transaccionesAsociadas.reduce(
    (acc, t) => ({
      montoOriginal: acc.montoOriginal + (t.montoOriginal || 0),
      pagado: acc.pagado + (t.pagado || 0),
      pendiente: acc.pendiente + pendienteEfectivo(t),
    }),
    { montoOriginal: 0, pagado: 0, pendiente: 0 }
  );

  const detalleMovimientoColumns = [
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
    { title: 'Tipo', dataIndex: 'tipo', key: 'tipo', width: 100, onCell: () => ({ style: { verticalAlign: 'top' } }) },
    { title: 'Cantidad', dataIndex: 'cantidad', key: 'cantidad', width: 100, align: 'right' as const, onCell: () => ({ style: { verticalAlign: 'top' } }), render: (v: number) => formatNumber(v) },
    { title: 'Medida', dataIndex: 'udm', key: 'medida', width: 80, onCell: () => ({ style: { verticalAlign: 'top' } }), render: (v: string) => v || '-' },
    { title: 'Precio', dataIndex: 'precio', key: 'precio', width: 110, align: 'right' as const, responsive: ['md' as const, 'lg' as const, 'xl' as const, 'xxl' as const], onCell: () => ({ style: { verticalAlign: 'top' } }), render: (v: number) => formatNumber(v) },
    { title: 'SubTotal', dataIndex: 'subTotal', key: 'subTotal', width: 120, align: 'right' as const, responsive: ['lg' as const, 'xl' as const, 'xxl' as const], onCell: () => ({ style: { verticalAlign: 'top' } }), render: (v: number) => formatNumber(v) },
    { title: 'Impuestos', dataIndex: 'impuestos', key: 'impuestos', width: 140, align: 'right' as const, responsive: ['lg' as const, 'xl' as const, 'xxl' as const], onCell: () => ({ style: { verticalAlign: 'top' } }), render: (v: number) => formatNumber(v) },
    { title: 'Descuento', dataIndex: 'descuento', key: 'descuento', width: 120, align: 'right' as const, responsive: ['lg' as const, 'xl' as const, 'xxl' as const], onCell: () => ({ style: { verticalAlign: 'top' } }), render: (v: number) => formatNumber(v) },
    { title: 'Total', dataIndex: 'total', key: 'total', width: 120, align: 'right' as const, onCell: () => ({ style: { verticalAlign: 'top' } }), render: (v: number) => <strong>{formatNumber(v)}</strong> },
  ];

  const devolucionesColumns = [
    { title: 'Documento', dataIndex: 'documento', key: 'documento', width: 150 },
{ title: 'Monto', dataIndex: 'monto', key: 'monto', width: 130, align: 'right' as const, render: (v: number) => formatNumber(v) },
{ title: 'Pérdida', dataIndex: 'perdida', key: 'perdida', width: 130, align: 'right' as const, render: (v: number) => formatNumber(v) },
    {
      title: 'Generar Pérdida', dataIndex: 'generarPerdida', key: 'generarPerdida', width: 130,
      render: (_: any, record: DevolucionDTO, idx: number) => (
        <Switch
          checked={record.generarPerdida}
          onChange={(checked) => {
            setDevoluciones((prev) =>
              prev.map((d, i) => i === idx ? { 
                ...d, 
                generarPerdida: checked,
                perdida: checked ? ((d.montoOriginal || 0) - ((d.pagado || 0) + (d.monto || 0))) : 0 
              } : d)
            );
          }}
        />
      ),
    },
  ];

  const impuestoFacturaColumns = [
    {
      title: 'Tipo',
      dataIndex: 'tipo',
      key: 'tipo',
      width: 120,
      render: (v: string) => <Text>{v || '-'}</Text>,
    },
    {
      title: 'Nombre',
      dataIndex: 'nombre',
      key: 'nombre',
      ellipsis: true,
      render: (v: string) => <Text>{v || '-'}</Text>,
    },
    {
      title: '%',
      dataIndex: 'porcentaje',
      key: 'porcentaje',
      width: 80,
      align: 'right' as const,
      render: (v: number) => <Text>{v != null ? `${v}%` : '-'}</Text>,
    },
    {
      title: 'Monto',
      dataIndex: 'monto',
      key: 'monto',
      width: 140,
      align: 'right' as const,
      render: (_: any, _record: ImpuestoFacturaDTO, idx: number) => (
        <InputNumber
          size="small"
          style={{ width: 120 }}
          min={0}
          step={0.01}
          precision={2}
          value={impuestosFactura[idx]?.monto}
          onChange={(val) => {
            setImpuestosFactura((prev) =>
              prev.map((im, i) => i === idx ? { ...im, monto: val || 0 } : im)
            );
          }}
        />
      ),
    },
    {
      title: '',
      key: 'accion',
      width: 50,
      render: (_: any, record: ImpuestoFacturaDTO, idx: number) => (
        <Button
          type="text"
          danger
          size="small"
          icon={<DeleteOutlined />}
          onClick={() => {
            setImpuestosFactura((prev) => prev.filter((_, i) => i !== idx));
          }}
        />
      ),
    },
  ];

  // ===== Estado info =====
  const estadoInfo = ESTADO_DOCUMENTO_MAP[estado] || { label: 'Borrador', color: 'default' };

  // ===== Encabezado =====
  const documentoTieneTipos = tiposCache.length > 0;
  const renderEncabezado = () => (
    <Card className="paces-card" size="small" title="Datos Generales" extra={<EstadoTag estado={estado} periodo={data?.periodo} />} style={{ marginBottom: 16, paddingBottom: 32 }}>
      <Row gutter={16}>
        <Col xs={24} xxl={18}>
          <Form form={form} layout="vertical" size="small" style={{ paddingTop: 24 }}>
        <Row gutter={[16, 24]}>
          {/* Fila 1: Fecha + Concepto */}
          <Col xs={24} sm={12} lg={6}>
            <Form.Item name="fechaDocumento" required style={{ marginBottom: 0 }}>
              <FloatingField label="Fecha" required>
                <DatePicker style={{ width: '100%' }}
                  disabledDate={(current) => {
                    if (!current) return false;
                    const cierre = fechasCierre?.[sucursalActiva];
                    if (cierre && !current.isAfter(dayjs(cierre).startOf('day'), 'day')) return true;
                    const cierreInv = fechasCierreInv?.[sucursalActiva];
                    if (cierreInv && !current.isAfter(dayjs(cierreInv).startOf('day'), 'day')) return true;
                    return false;
                  }} />
              </FloatingField>
            </Form.Item>
          </Col>

          <Col xs={24} sm={12} lg={18}>
            <div ref={conceptoRef}>
              <FloatingField label="Concepto" required>
                <Input
                  placeholder=" "
                  value={selectedConcepto ? `${selectedConcepto.codigo} - ${toTitleCase(selectedConcepto.nombre)}` : ''}
                  readOnly
                  disabled={documentoTieneTipos && !selectedTipo}
                  suffix={
                    <Space size={4}>
                      <SearchOutlined
                        onClick={() => (!documentoTieneTipos || selectedTipo) && setConceptoModalOpen(true)}
                        style={{ cursor: (!documentoTieneTipos || selectedTipo) ? 'pointer' : 'not-allowed', color: 'rgba(0,0,0,0.45)' }}
                      />
                      {selectedConcepto && <ClearOutlined onClick={handleConceptoClear} style={{ cursor: 'pointer' }} />}
                    </Space>
                  }
                  onClick={() => (!documentoTieneTipos || selectedTipo) && setConceptoModalOpen(true)}
                />
              </FloatingField>
            </div>
            <Form.Item name="concepto" hidden><Input /></Form.Item>
            <ConceptoInfoLabel concepto={selectedConcepto} />
          </Col>

          {/* Fila 2: Tipo + Entidad */}
          <Col xs={24} sm={12} lg={6}>
            <div ref={tipoRef}>
              <Form.Item name="tipo" style={{ marginBottom: 0 }}>
                <FloatingField label="Tipo">
                  <Select
                    allowClear
                    showSearch
                    optionFilterProp="children"
                    value={selectedTipo?.codigo}
                    onChange={handleTipoChange}
                  >
                    {tiposCache.map((tc) => (
                      <Select.Option key={tc.codigo} value={tc.codigo}>
                        {tc.codigo} - {toTitleCase(tc.nombre)}
                      </Select.Option>
                    ))}
                  </Select>
                </FloatingField>
              </Form.Item>
            </div>
          </Col>

          <Col xs={24} sm={12} lg={18}>
            <div ref={entidadRef}>
              <Form.Item name="entidad" required style={{ marginBottom: 0 }}>
                <BuscarEntidadSelect
                  entidades={entidadesCache as any}
                  value={selectedEntidad?.codigo}
                  label={entidadLabel}
                  required
                  tieneDocumentosAsociados={transaccionesAsociadas.length > 0 || devoluciones.length > 0}
                  conceptoSeleccionado={!!selectedConcepto}
                  onChange={(codigo, entidad) => {
                    setSelectedEntidad(entidad || null);
                  }}
                />
              </Form.Item>
            </div>
          </Col>

          {/* Fila 3: Sucursal + Monto Total + Bienes + Servicios */}
          <Col xs={24} sm={12} lg={6} ref={sucursalRef}>
            <Form.Item name="sucursal" style={{ marginBottom: 0 }}>
              <FloatingField label="Sucursal">
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="children"
                  onChange={(val) => {
                    const s = sucursalesCache.find((x: any) => x.codigo === val || x.idExterno === val);
                    setSelectedSucursal(s || null);
                  }}
                >
                  {sucursalesCache.map((s: any) => (
                    <Select.Option key={s.codigo || s.idExterno} value={s.codigo || s.idExterno}>
                      {toTitleCase(s.nombre)}
                    </Select.Option>
                  ))}
                </Select>
              </FloatingField>
            </Form.Item>
          </Col>

          <Col xs={24} sm={12} lg={6}>
            <div ref={montoRef}>
              <Form.Item name="total" required style={{ marginBottom: 0 }}>
                <FloatingField label="Monto Total" required>
                  <InputNumber style={{ width: '100%' }} min={0} step={0.01} precision={2} />
                </FloatingField>
              </Form.Item>
            </div>
          </Col>

          <Col xs={24} sm={12} lg={6}>
            <Form.Item name="bienes" style={{ marginBottom: 0 }}>
              <FloatingField label="Bienes">
                <InputNumber style={{ width: '100%' }} min={0} step={0.01} precision={2} />
              </FloatingField>
            </Form.Item>
          </Col>

          <Col xs={24} sm={12} lg={6}>
            <Form.Item name="servicios" style={{ marginBottom: 0 }}>
              <FloatingField label="Servicios">
                <InputNumber style={{ width: '100%' }} min={0} step={0.01} precision={2} />
              </FloatingField>
            </Form.Item>
          </Col>

          {/* Fila 4: Campos rápidos (NCF, NCF Mod, Referencia, Tasa, Moneda) */}
          <CamposRapidosFila
            ncf={{
              valor: ncfValue,
              editando: editingField === 'ncf',
              etiqueta: 'NCF',
              prefijo: 'NCF: ',
              placeholder: 'NCF',
              maxLength: 19,
              containerRef: ncfRef,
              onEdit: () => openFieldEditor('ncf'),
              onCommit: commitFieldEditor,
              onCancel: cancelFieldEditor,
              onChange: (v) => { editingValueRef.current = v; },
            }}
            ncfModificado={{
              valor: ncfModificadoVal,
              editando: editingField === 'ncfModificado',
              etiqueta: 'NCF Mod',
              prefijo: 'NCF Mod: ',
              placeholder: 'NCF Modificado',
              maxLength: 20,
              status:
                editingField === 'ncfModificado' &&
                editingValueRef.current &&
                !validarNcfModificado(editingValueRef.current as string)
                  ? 'error'
                  : undefined,
              onEdit: () => { setNcfTipo('modificado'); openFieldEditor('ncfModificado'); },
              onCommit: commitFieldEditor,
              onCancel: cancelFieldEditor,
              onChange: (v) => { editingValueRef.current = v.toUpperCase(); },
            }}
            referencia={{
              valor: refValue,
              editando: editingField === 'referencia',
              etiqueta: 'Referencia',
              prefijo: 'Ref: ',
              placeholder: 'Referencia',
              onEdit: () => openFieldEditor('referencia'),
              onCommit: commitFieldEditor,
              onCancel: cancelFieldEditor,
              onChange: (v) => { editingValueRef.current = v; },
            }}
            tasa={{
              tasa: tasaValue,
              editable: tasaEditable,
              editando: editingField === 'tasa',
              onEdit: () => openFieldEditor('tasa'),
              onChange: (val) => { editingValueRef.current = val ?? 1; },
              onCommit: commitFieldEditor,
              onCancel: cancelFieldEditor,
            }}
            moneda={{ value: monedaCodigo, onChange: seleccionarMoneda, monedas, loading: monedasLoading }}
            ocultos={[
              { name: 'ncf' },
              { name: 'referencia' },
              { name: 'tasa', editor: 'number' },
              { name: 'moneda' },
            ]}
          />

          {/* Fila 5: Nota */}
          <Col xs={24}>
            <Form.Item name="nota" style={{ marginBottom: 0 }}>
              <MemoField label="Nota" />
            </Form.Item>
          </Col>
        </Row>
      </Form>
        </Col>
        <Col xs={24} xxl={6}>
          <div style={{ marginTop: 24 }}>
            <TotalesCard
              subTotal={totales.subTotal}
              descuento={totales.descuento}
              impuestos={totales.impuestos}
              total={totales.total}
              hideTitle
              monedaSimbolo={data?.moneda?.simbolo || selectedConcepto?.moneda?.simbolo || getMonedaSucursalActiva().simbolo}
              monedaNombre={data?.moneda?.nombre || selectedConcepto?.moneda?.nombre || getMonedaSucursalActiva().nombre}
              tasa={tasaValue ?? data?.tasa ?? 1}
            />
          </div>
        </Col>
      </Row>
    </Card>
  );



  // ===== Tabs =====
  const tabItems: any[] = [];

  // ===== Tabla documentos relacionados =====
  const asociadasDataSource = [
    ...transaccionesAsociadas,
    {
      transaccionAsociadaID: '__resumen__',
      fecha: '',
      documento: 'TOTALES',
      montoOriginal: totalesDocRel.montoOriginal,
      pagado: totalesDocRel.pagado,
      saldoPendiente: totalesDocRel.pendiente,
      monto: transaccionesAsociadas.reduce((sum, r) => sum + (r.monto || 0), 0),
      nCF: '',
    } as any,
  ];

  const asociadasColumns = [
    { title: 'Fecha', dataIndex: 'fecha', key: 'fecha', width: 110, render: (v: string) => formatDate(v) },
    {
      title: 'Documento', dataIndex: 'documento', key: 'documento', width: 150,
      render: (doc: string, record: any) => {
        if (record.transaccionAsociadaID === '__resumen__') {
          return <strong>{doc}</strong>;
        }
        return <span style={{ color: '#6c5ffc', fontWeight: 500 }}>{doc}</span>;
      },
    },
    { title: 'Monto Original', dataIndex: 'montoOriginal', key: 'montoOriginal', width: 130, align: 'right' as const, render: (v: number, record: any) => <strong>{formatNumber(v)}</strong> },
    { title: 'Abonado', dataIndex: 'pagado', key: 'pagado', width: 120, align: 'right' as const, render: (v: number, record: any) => <strong>{formatNumber(v)}</strong> },
    { title: 'Pendiente', dataIndex: 'saldoPendiente', key: 'saldoPendiente', width: 120, align: 'right' as const, render: (_: any, record: any) => <strong>{formatNumber(pendienteEfectivo(record))}</strong> },
    {
      title: 'Monto a Aplicar', dataIndex: 'monto', key: 'monto', width: 130, align: 'right' as const,
      render: (_: any, record: any, idx: number) => {
        if (record.transaccionAsociadaID === '__resumen__') {
          return <strong>{formatNumber(record.monto)}</strong>;
        }
        return (
          <InputNumber
            size="small"
            style={{ width: '100%' }}
            styles={{ input: { textAlign: 'right' } }}
            min={0}
            max={pendienteEfectivo(record)}
            step={0.01}
            precision={2}
            value={transaccionesAsociadas[idx]?.monto}
            onChange={(val) => {
              const monto = val ?? 0;
              setTransaccionesAsociadas((prev) =>
                prev.map((t, i) => i === idx ? { ...t, monto: Math.min(monto, pendienteEfectivo(t)) } : t)
              );
            }}
          />
        );
      },
    },
    { title: 'NCF', dataIndex: 'nCF', key: 'nCF', width: 140, render: (v: string) => v || '-' },
    {
      title: 'Acciones',
      key: 'acciones',
      width: 60,
      fixed: 'right' as const,
      render: (_: any, record: any, idx: number) => {
        if (record.transaccionAsociadaID === '__resumen__') return null;
        return (
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleRemoveDocumento(idx)}
          />
        );
      },
    },
  ];

  // Tab 1: Documentos Relacionados
  tabItems.push({
    key: 'documentos',
    icon: <FileTextOutlined />,
    label: `Documentos Relacionados (${transaccionesAsociadas.length})`,
    children: (
      <div ref={documentosRef}>
        <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'flex-start' }}>
          <Button type="dashed" icon={<PlusOutlined />} onClick={() => setBuscarDocModalOpen(true)}>
            Agregar Documento
          </Button>
        </div>
        <Table
          dataSource={asociadasDataSource}
          columns={asociadasColumns}
          rowKey={(r) => r.transaccionAsociadaID || r.id || Math.random()}
          size="small"
          pagination={false}
          scroll={{ x: 900 }}
          bordered={false}
        />
      </div>
    ),
  });

  // Tab 2: Artículos (solo CLI)
  if (tipoEntidad === 'CLI') {
    tabItems.push({
      key: 'articulos',
      icon: <InboxOutlined />, label: `Productos/Servicios (${detallesMovimiento.length})`,
      children: (
        <div>
          <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'flex-start', alignItems: 'center' }}>
            <Space>
              <Button
                type="dashed"
                icon={<PlusOutlined />}
                onClick={() => {
                  const nuevoId = -(detallesMovimiento.length + 1);
                  setDetallesMovimiento((prev) => [
                    ...prev,
                    {
                      id: nuevoId,
                      codigo: '',
                      articulo: '',
                      cantidad: 0,
                      precio: 0,
                      subTotal: 0,
                      impuestos: 0,
                      descuento: 0,
                      total: 0,
                      tipoArticulo: 'Producto',
                    },
                  ]);
                }}
              >
                Agregar fila
              </Button>
            </Space>
          </div>
          <Table
            dataSource={detallesMovimiento}
            columns={detalleMovimientoColumns}
            rowKey="id"
            size="small"
            pagination={false}
            scroll={{ x: 1200 }}
            locale={{
              emptyText: (
                <div style={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Empty description="Sin registros" />
                </div>
              ),
            }}
          />
        </div>
      ),
    });
  }

  // Tab 3: Devoluciones (solo SUP)
  if (tipoEntidad === 'SUP') {
    tabItems.push({
      key: 'devoluciones',
      label: `Devoluciones (${devoluciones.length})`,
      children: (
        <Table
          dataSource={devoluciones}
          columns={devolucionesColumns}
          rowKey={(r) => r.id || Math.random()}
          size="small"
          pagination={false}
          scroll={{ x: 600 }}
        />
      ),
    });
  }

  // Tab 4: Impuestos y Retenciones
  tabItems.push({
    key: 'impuestos',
    icon: <FileTextOutlined />,
    label: `Impuestos y Retenciones (${impuestosFactura.length})`,
    children: (
      <>
        <div style={{ marginBottom: 8 }}>
          <Button type="primary" ghost icon={<SearchOutlined />} onClick={() => setModalImpuestosOpen(true)}>
            Seleccionar del catálogo
          </Button>
          {impuestosFactura.length > 0 && (
            <Button type="link" danger style={{ marginLeft: 8 }} onClick={() => setImpuestosFactura([])}>
              Limpiar todos
            </Button>
          )}
        </div>
        <Table
          dataSource={impuestosFactura}
          columns={impuestoFacturaColumns}
          rowKey={(r) => r.id || Math.random()}
          size="small"
          pagination={false}
          scroll={{ x: 600 }}
          locale={{ emptyText: 'Sin impuestos seleccionados' }}
        />
      </>
    ),
  });

  // Tab 5: Asientos Contables
  tabItems.push({
    key: 'asientos',
    label: `Asientos Contables (${asientos.length})`,
    children: (permisoModificarAsientos && estado === 0 && !selectedConcepto?.noAsientos) ? (
      <>
        <div style={{ marginBottom: 8, display: 'flex', gap: 8 }}>
          <Button icon={<PlusOutlined />} onClick={() => setCuentaModalAsientoOpen(true)}>
            Agregar asiento manual
          </Button>
        </div>
        <AsientosContableEditables
          asientos={asientos}
          onChange={setAsientos}
          editable={true}
          onGenerar={handleGenerarAsientos}
          generando={saving}
        />
      </>
    ) : (
      <AsientosContableTable
        asientos={asientos}
        scroll={{ x: 600 }}
        rowKey={(r: any) => r.id || r.asientoID}
      />
    ),
  });

  // Tab 6: Historial
  tabItems.push({
    key: 'historial',
    icon: <HistoryOutlined />, label: `Historial (${logs.length})`,
    children: (
      <LogTable dataSource={logs} scroll={{ x: 900 }} />
    ),
  });

  const handleRefresh = useCallback(() => {
    if (mode === 'crear') return;
    if (!id) return;
    recargar();
  }, [id, mode, recargar]);

  // ===== Render principal =====
  return (
    <div>
      {loading && <LoadingSpinner mensaje="Cargando documento..." />}
      {!loading && (
        <>
          <FormularioToolbar saving={saving} estado={estado} periodo={data?.periodo} onGuardar={handleGuardar} onCancelar={handleCancelar} />

{loadingError && (
         <Alert
           message="Error al cargar formulario de nota de crédito"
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
       {errorGeneracion && (
         <Alert
           message="Error al generar asientos"
           type="error"
           showIcon
           style={{ marginBottom: 16 }}
           description={errorGeneracion}
           closable
           onClose={() => setErrorGeneracion(null)}
         />
       )}

      <BuscarConceptoModal
        open={conceptoModalOpen}
        onClose={() => setConceptoModalOpen(false)}
        onSelect={handleConceptoSelect}
        sucursal={sucursalActiva}
        documento="NC"
        tipo={selectedTipo?.codigo}
      />

      <BuscarDocumentoModal
        open={buscarDocModalOpen}
        onClose={() => setBuscarDocModalOpen(false)}
        onSelect={handleDocRelacionadoSelect}
        tipoEntidad={tipoEntidad}
        codEntidad={selectedEntidad?.idExterno || selectedEntidad?.codigo || ''}
        origen={(() => {
          const { documentos } = useCompanyStore.getState().data;
          const docConfig = documentos.find((d: any) => d.codigo === documentCode);
          return normalizarOrigen(docConfig?.origenCuenta ?? OrigenCuenta.Desconocido);
        })()}
        montoTotal={Number(form.getFieldValue('total') || 0)}
        codigoMonedaPrincipal={monedaCodigo}
        documentosIniciales={transaccionesAsociadas.map((d: any) => d.transaccionAsociadaID ?? d.id)}
        documentoEnviado={data?.noDocumento ? `${documentCode}-${data.noDocumento}` : undefined}
      />

      {/* Modal de selección de impuestos */}
      <SeleccionarImpuestosModal
        open={modalImpuestosOpen}
        onClose={() => setModalImpuestosOpen(false)}
        onConfirm={handleConfirmarImpuestos}
        tipoEntidad={tipoEntidad}
        sucursal={sucursalActiva}
        existentes={impuestosFactura.map((i) => ({
          codigo: i.codigo || '',
          idExterno: i.idExterno || '',
          nombre: i.nombre || '',
          porcentaje: i.porcentaje || 0,
          tipo: i.tipo || 'Impuesto',
          monto: i.monto,
        }))}
      />

      {/* Modal de búsqueda de cuenta contable para asientos manuales */}
      <BuscarCuentaContableModal
        open={cuentaModalAsientoOpen}
        onClose={() => setCuentaModalAsientoOpen(false)}
        onSelect={(cuenta) => {
          handleAgregarAsientoManual(cuenta);
          setCuentaModalAsientoOpen(false);
        }}
        sucursal={sucursalActiva}
      />

      {isLarge ? (
        /* === DESKTOP === */
        <Row gutter={16}>
          <Col xxl={24}>
            {renderEncabezado()}
            <Tabs
              defaultActiveKey="documentos"
              type="card"
              style={{ borderRadius: 8, padding: '0 16px' }}
              items={tabItems}
            />
          </Col>
          </Row>
      ) : (
        /* === MOBILE === */
        <div>
          {renderEncabezado()}
          <Tabs
            defaultActiveKey="documentos"
            type="card"
            style={{ borderRadius: 8, padding: '0 16px' }}
            items={tabItems}
          />
          </div>
      )}

      {/* Guía paso a paso (solo en modo crear o editar borrador) */}
      {(mode === 'crear' || esBorrador) && (
        <NotaCreditoGuide
          mode={mode}
          tipo={selectedTipo?.codigo || ''}
          concepto={selectedConcepto}
          entidad={selectedEntidad}
          total={totalValue || 0}
          detallesCount={transaccionesAsociadas.length + devoluciones.length}
          conceptoRef={conceptoRef}
          entidadRef={entidadRef}
          documentosRef={documentosRef}
          tipoRef={tipoRef}
          montoRef={montoRef}
          ncfRef={ncfRef}
          sucursal={selectedSucursal}
          sucursalRef={sucursalRef}
        />
      )}
        </>
      )}
    </div>
  );
};

export default NotaCreditoFormulario;

