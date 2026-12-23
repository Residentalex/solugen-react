import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Card, Table, Tabs, Tag, Spin, Skeleton, Button, Space, Row, Col, Divider, Grid,
  message, Form, Input, InputNumber,  DatePicker, Typography, Modal, Dropdown, Alert, Empty,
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
  MoreOutlined,
  BarcodeOutlined,
  CreditCardOutlined,
  FileTextOutlined,
  HistoryOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useAuthStore } from '../../stores/authStore';
import { useCompanyStore } from '../../stores/companyStore';
import { useUIStore } from '../../stores/uiStore';
import { facturaPOSApi } from '../../api/facturaPOSApi';
import { devolucionVentaApi } from '../../api/devolucionVentaApi';
import { productoApi } from '../../api/productoApi';
import type { FacturaVistaDTO } from '../../types/facturacion';
import type { DocumentoAsociadoRequest } from '../../types/facturaPOS';
import BuscarProductoModal from '../../components/BuscarProductoModal/BuscarProductoModal';
import BuscarConceptoModal from '../../components/BuscarConceptoModal/BuscarConceptoModal';
import FloatingField from '../../components/FloatingLabel/FloatingField';
import '../../components/FloatingLabel/FloatingField.css';
import type {
  ConceptoDTO, ClienteDTO,
  AsientoContableDTO, DetalleFacturaPOSDTO, FacturaPOSFormularioDTO, CobroDTO,
} from '../../types/facturaPOS';
import type { UnidadMedidaDTO } from '../../types/productos';
import type { VisanetResponseDTO } from '../../types/visanet';
import { visanetApi } from '../../api/visanetApi';
import LogTable from '../../components/LogTable';
import { unidadMedidaApi } from '../../api/unidadMedidaApi';

import EntidadCard from '../../components/EntidadCard';
import TotalesCard from '../../components/TotalesCard';
import FormularioToolbar, { EstadoTag } from '../../components/FormularioToolbar';
import LoadingSpinner from '../../components/LoadingSpinner';
import { useFormularioNavigation } from '../../hooks/useFormularioNavigation';
import { useCargaDocumento } from '../../hooks/useCargaDocumento';
import { useScreenConfig } from '../../hooks/useScreenConfig';
import { useDocumentoConfig } from '../../hooks/useDocumentoConfig';
import { useMonedaDocumento } from '../../hooks/useMonedaDocumento';
import CamposRapidosFila from '../../components/CamposRapidosFila/CamposRapidosFila';
import { formatCurrency, formatNumber, toTitleCase, formatDate, parseDateRaw, toISOFormat, extraerMensajeError } from '../../utils/formats';
import { getMonedaSucursalActiva } from '../../utils/moneda';
import { ESTADO_DOCUMENTO_MAP, toEstadoNum } from '../../utils/estadoDocumento';
import CamposRestringidosAlert from '../../components/CamposRestringidosAlert';
import ConceptoInfoLabel from '../../components/ConceptoInfoLabel/ConceptoInfoLabel';
import MemoField from '../../components/MemoField/MemoField';

const { Text } = Typography;

// ===== Cálculo de fila POS (Precio incluye ITBIS) =====
function calcularFilaPOS(fila: DetalleFacturaPOSDTO): DetalleFacturaPOSDTO {
  const cantidad = fila.cantidad || 0;
  const precio = fila.precio || 0;
  const pctDesc = fila.porcentajeDescuento || 0;
  const pctImp = fila.porcentajeImpuesto || 0;

  // PrecioNeto = Precio / (1 + %Imp/100)
  const factorImp = 1 + pctImp / 100;
  const precioNeto = factorImp > 0 ? Math.round((precio / factorImp) * 100) / 100 : precio;

  const subTotal = Math.round(cantidad * precioNeto * 100) / 100;
  const descuento = Math.round(subTotal * (pctDesc / 100) * 100) / 100;
  const impuestos = Math.round((precio - precioNeto) * cantidad * 100) / 100;
  const total = Math.round((subTotal - descuento) * 100) / 100;

  return {
    ...fila,
    cantidad,
    precio,
    precioNeto,
    subTotal,
    descuento,
    impuestos,
    total,
  };
}

function filaVacia(): DetalleFacturaPOSDTO {
  return {
    id: 0,
    codigo: '',
    articulo: '',
    referencia: '',
    cantidad: 0,
    costo: 0,
    precio: 0,
    subTotal: 0,
    porcentajeDescuento: 0,
    descuento: 0,
    porcentajeImpuesto: 0,
    impuestos: 0,
    total: 0,
    tipoArticulo: 'Producto',
    tieneVencimiento: false,
    idTransaccion: 0,
  };
}

function cobrosVacios(): CobroDTO {
  return {
    efectivo: 0,
    cheque: 0,
    transferencia: 0,
    tarjetaCredito: 0,
    tarjetaDebito: 0,
    bono: 0,
    tarjetaRegalo: 0,
    notaCredito: 0,
    documentosAsociados: [],
  };
}



// ===== Componente principal =====
const FacturaPOSFormulario: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const cloneData = (location.state as any)?.cloneData;
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const authUser = useAuthStore((s) => s.usuario);
  const clienteDefectoPOS = useAuthStore((s) => s.clienteDefectoPOS);
  const { data: { fechasCierre, fechasCierreInv } } = useCompanyStore();
  const resetToolbar = useUIStore((s) => s.resetToolbar);
  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const screens = Grid.useBreakpoint();

  const mode: 'crear' | 'editar' = id ? 'editar' : 'crear';
  const { screenCode, documentCode } = useScreenConfig('FPV');
  const documentoConfig = useDocumentoConfig(sucursalActiva, documentCode);

  // ===== Hook de carga de documento =====
  const { data, setData, loading, loadingError, recargar: recargarDocumento } = useCargaDocumento<FacturaPOSFormularioDTO>({
    id: mode === 'editar' ? id : undefined,
    sucursal: sucursalActiva,
    obtenerEncabezado: async (suc, docId) => {
      const res = await facturaPOSApi.obtenerPorId(suc, docId);
      return {
        id: res.id, fechaDocumento: res.fechaDocumento, noDocumento: res.noDocumento,
        estado: res.estado, periodo: res.periodo, ncf: res.ncf || '', nota: res.nota || '',
        referencia: res.referencia || '', tasa: res.tasa || 1, diasCredito: res.diasCredito || 0,
        turno: res.turno || '', concepto: res.concepto || null, cliente: res.cliente || null,
        almacen: res.almacen || null, moneda: res.moneda || null, documento: res.documento,
        subTotal: res.subTotal, descuento: res.descuento, impuestos: res.impuestos, total: res.total,
        detalles: (res.detalles || []).map((d: any) => ({
          ...d, porcentajeImpuesto: d.porcentajeImpuesto || (d.impuesto?.porcentaje ?? 0),
          tieneVencimiento: d.tieneVencimiento ?? false,
        })),
        cobros: (res.cobros || cobrosVacios()) as unknown as CobroDTO,
        asientos: res.asientos || [], logs: res.logs || [],
      } as FacturaPOSFormularioDTO;
    },
    onEncabezadoCargado: (res) => {
      // Sincronizar estado local editable
      setDetalles(res.detalles || []);
      setCobros((res.cobros || cobrosVacios()) as unknown as CobroDTO);
      setSelectedConcepto(res.concepto);
      setSelectedCliente(res.cliente);
      setSelectedAlmacen(res.almacen);
      const fechaDoc = res.fechaDocumento ? parseDateRaw(res.fechaDocumento) : null;
      form.setFieldsValue({
        concepto: res.concepto?.codigo || '', cliente: res.cliente?.codigo || '',
        almacen: res.almacen?.codigo || '', fechaDocumento: fechaDoc ? dayjs(fechaDoc) : null,
        turno: res.turno || '', ncf: res.ncf || '', referencia: res.referencia || '',
        diasCredito: res.diasCredito || 0, tasa: res.tasa || 1, nota: res.nota || '',
      });
      // Enriquecer detalles con batch pricing
      const codigosUnicos = Array.from(new Set((res.detalles || []).map((d: any) => d.codigo).filter(Boolean))) as string[];
      if (codigosUnicos.length > 0) {
        productoApi.preciosPorSucursal(sucursalActiva, codigosUnicos)
          .then((mapaPrecios) => {
            setDetalles((res.detalles || []).map((d: any) => ({
              ...d,
              precioOferta: mapaPrecios.get(d.codigo)?.precioOferta ?? 0,
              precioRegularOferta: mapaPrecios.get(d.codigo)?.precio ?? 0,
            })));
          })
          .catch(() => undefined);
      }
      if (res.concepto?.codigo) {
        facturaPOSApi.obtenerClientes(sucursalActiva)
          .then(setClientesCache)
          .catch(() => undefined);
      }
      // Actualizar título con documento en modo editar
      if (mode === 'editar') {
        setPageTitleOverride(`Editar Factura POS ${res.documento?.codigo || 'FPV'}-${res.noDocumento || ''}`);
      }
    },
  });
  const [saving, setSaving] = useState(false);
  const [detalles, setDetalles] = useState<DetalleFacturaPOSDTO[]>([]);
  const [cobros, setCobros] = useState<CobroDTO>(cobrosVacios());
  const [clientesCache, setClientesCache] = useState<any[]>([]);
  const [almacenesCache, setAlmacenesCache] = useState<any[]>([]);
  const [selectedConcepto, setSelectedConcepto] = useState<ConceptoDTO | null>(null);
  const [selectedCliente, setSelectedCliente] = useState<ClienteDTO | null>(null);
  const [selectedAlmacen, setSelectedAlmacen] = useState<any | null>(null);
  const [productoModalOpen, setProductoModalOpen] = useState(false);
  const [detalleSearch, setDetalleSearch] = useState('');
  const [medidasCache, setMedidasCache] = useState<UnidadMedidaDTO[]>([]);
  const [visanetModalOpen, setVisanetModalOpen] = useState(false);
  const [visanetProcessing, setVisanetProcessing] = useState(false);
  const [visanetResult, setVisanetResult] = useState<VisanetResponseDTO | null>(null);

  // ===== Estados para selección NC/DEV =====
  const [ncModalOpen, setNcModalOpen] = useState(false);
  const [ncDocumentosDisponibles, setNcDocumentosDisponibles] = useState<FacturaVistaDTO[]>([]);
  const [ncDocsSeleccionados, setNcDocsSeleccionados] = useState<{
    record: FacturaVistaDTO;
    montoAplicar: number;
  }[]>([]);
  const [loadingNC, setLoadingNC] = useState(false);

  // Refs para la guía
  const conceptoRef = useRef<HTMLDivElement>(null);

  // ===== Estado para campos rápidos (NCF, Referencia, Tasa, Días Crédito) =====
  const [editingField, setEditingField] = useState<string | null>(null);
  const editingOriginalValue = useRef<string | number>('');
  const editingValueRef = useRef<string | number>('');
  const fieldCloseHandledRef = useRef(false);

  // Backup de impuestos para restaurar cuando el concepto deje de ser noImpuesto
  const impuestosBackupRef = useRef<Map<number, { impuesto?: any; porcentajeImpuesto: number }>>(new Map());

  const navigationConfirmedRef = useFormularioNavigation();

  const openFieldEditor = (field: string) => {
    const val = form.getFieldValue(field);
    const defaultVal = field === 'tasa' ? 1 : field === 'diasCredito' ? 0 : '';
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

  const [form] = Form.useForm();

  // ===== Moneda del documento (selector sobre el catalogo de MONEDAS) =====
  const { monedas, monedasLoading, monedaCodigo, tasaEditable, tasaParaMoneda, seleccionarMoneda } = useMonedaDocumento(
    sucursalActiva,
    form,
    data,
    setData,
    selectedConcepto?.moneda,
  );

  // ===== Watchers reactivos =====
  const ncfValue = Form.useWatch('ncf', form) || '';
  const refValue = Form.useWatch('referencia', form) || '';
  const tasaValue = Form.useWatch('tasa', form) ?? 1;
  const diasCreditoValue = Form.useWatch('diasCredito', form) ?? 0;

  const sinOC = true;
  const isLarge = screens.xxl === true;

  // ===== Determinar estado =====
  const estado = data?.estado ?? 0;
  const esCerrado = data?.periodo === 6;
  const esBorrador = estado === 0;
  const esAplicado = estado === 1;
  const esAnulado = estado === 3;

  // ===== Determinar si almacén es obligatorio =====
  const tieneProductos = detalles.some((d) => d.tipoArticulo === 'P' || d.tipoArticulo === 'Producto');

  // ===== Cargar datos de apoyo al montar =====
  useEffect(() => {
    setActiveModule(screenCode);
    const pageTitle = mode === 'crear' ? 'Nueva Factura POS' : 'Editar Factura POS';
    setPageTitleOverride(pageTitle);

    // Cargar almacenes
    facturaPOSApi.obtenerAlmacenes(sucursalActiva).then(setAlmacenesCache).catch((err) => console.warn('Error al cargar almacenes cache', err));
    unidadMedidaApi.obtenerListado(sucursalActiva).then(setMedidasCache).catch((err) => console.warn('Error al cargar medidas cache', err));

    // ===== Si viene de Clonar =====
    // Hidrata el documento origen como borrador nuevo. No se llama setData: en modo
    // crear `construirDTO` resuelve documento/moneda/periodo por defecto, igual que FENP y FFAC.
    if (mode === 'crear' && cloneData) {
      setSelectedConcepto(cloneData.concepto || null);
      setSelectedCliente(cloneData.cliente || null);
      setSelectedAlmacen(cloneData.almacen || null);
      setDetalles((cloneData.detalles || []).map((d: DetalleFacturaPOSDTO) => calcularFilaPOS({
        ...d,
        porcentajeImpuesto: d.porcentajeImpuesto || (d.impuesto?.porcentaje ?? 0),
        tieneVencimiento: d.tieneVencimiento ?? false,
        idTransaccion: 0,
      })));

      form.setFieldsValue({
        concepto: cloneData.concepto?.codigo || '',
        cliente: cloneData.cliente?.codigo || '',
        almacen: cloneData.almacen?.codigo || '',
        fechaDocumento: dayjs(),
        turno: 'POS-001',
        ncf: '',
        referencia: cloneData.referencia || '',
        diasCredito: cloneData.diasCredito || 0,
        tasa: cloneData.tasa || 1,
        nota: cloneData.nota || '',
      });

      // El Select de Cliente se arma con clientesCache; sin esto solo mostraria el codigo
      facturaPOSApi.obtenerClientes(sucursalActiva)
        .then(setClientesCache)
        .catch((err) => console.warn('Error al cargar clientes cache al clonar', err));

      // Enriquecer con batch pricing (badge de precio oferta), igual que en modo editar
      const codigosUnicos = Array.from(
        new Set((cloneData.detalles || []).map((d: any) => d.codigo).filter(Boolean))
      ) as string[];
      if (codigosUnicos.length > 0) {
        productoApi.preciosPorSucursal(sucursalActiva, codigosUnicos)
          .then((mapaPrecios) => {
            setDetalles((prev) => prev.map((d) => ({
              ...d,
              precioOferta: mapaPrecios.get(d.codigo)?.precioOferta ?? 0,
              precioRegularOferta: mapaPrecios.get(d.codigo)?.precio ?? 0,
            })));
          })
          .catch(() => undefined);
      }
    }

    // Inicializar valores por defecto en modo crear
    if (mode === 'crear' && !cloneData) {
      form.setFieldsValue({
        fechaDocumento: dayjs(),
        tasa: 1,
        diasCredito: 0,
        turno: 'POS-001', // Placeholder: vendrá del contexto de caja
      });

      // Pre-seleccionar cliente por defecto POS si existe
      if (clienteDefectoPOS && !selectedCliente) {
        facturaPOSApi.obtenerClientes(sucursalActiva).then((clientes) => {
          setClientesCache(clientes);
          const match = clientes.find((c: any) => c.codigo === clienteDefectoPOS.codigo);
          if (match) {
            setSelectedCliente(match);
            form.setFieldsValue({ cliente: match.codigo });
          }
        }).catch((err) => console.warn('Error al precargar cliente por defecto POS', err));
      }
    }

    return () => {
      resetToolbar();
      setPageTitleOverride('');
    };
  }, [setActiveModule, setPageTitleOverride, resetToolbar, mode, sucursalActiva, form, clienteDefectoPOS, selectedCliente, cloneData]);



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
          navigate('/FPV', { replace: true });
        } else if (id) {
          navigationConfirmedRef.current = true;
          navigate(`/FPV/${id}`, { replace: true });
        }
      },
    });
  };

  // Validación del formulario
  const validarFormulario = (): string | null => {
    const values = form.getFieldsValue();

    if (!selectedConcepto) return 'Debe elegir un Concepto para poder continuar';
    if (!values.cliente && !selectedCliente) return 'Debe elegir un Cliente para poder continuar';
    if (tieneProductos && !selectedAlmacen && !values.almacen) return 'Debe elegir un Almacén (hay productos en los detalles)';

    const fechaDoc = values.fechaDocumento;
    if (fechaDoc) {
      const hoy = dayjs().endOf('day');
      if (dayjs(fechaDoc).isAfter(hoy)) {
        return 'La fecha del documento no puede ser mayor a hoy';
      }
    }

    if (detalles.length === 0) return 'No se puede crear una factura sin detalle.';
    if (!detalles.some((d) => (d.cantidad || 0) > 0)) return 'Debe tener al menos un detalle con cantidad > 0';

    return null;
  };

  // Construir DTO desde el formulario
  const construirDTO = (): FacturaPOSFormularioDTO => {
    const values = form.getFieldsValue();
    const base = data || {} as any;

    const clienteSel = clientesCache.find((e: any) => e.codigo === values.cliente) || selectedCliente;

    const fechaDoc = values.fechaDocumento
      ? (typeof values.fechaDocumento === 'object' && values.fechaDocumento.toDate
        ? toISOFormat(values.fechaDocumento.toDate())
        : values.fechaDocumento)
      : toISOFormat(new Date());

    const totalSub = detalles.reduce((s, d) => s + (d.subTotal || 0), 0);
    const totalDesc = detalles.reduce((s, d) => s + (d.descuento || 0), 0);
    const totalImp = detalles.reduce((s, d) => s + (d.impuestos || 0), 0);
    const total = detalles.reduce((s, d) => s + (d.total || 0), 0);

    return {
      id: base.id || 0,
      fechaDocumento: fechaDoc,
      noDocumento: base.noDocumento || '',
      estado: base.estado || 0,
      periodo: base.periodo || new Date().getMonth() + 1,
      ncf: values.ncf || '',
      referencia: values.referencia || '',
      nota: values.nota || '',
      tasa: values.tasa || 1,
      diasCredito: values.diasCredito || 0,
      turno: values.turno || 'POS-001',
      subTotal: Math.round(totalSub * 100) / 100,
      descuento: Math.round(totalDesc * 100) / 100,
      impuestos: Math.round(totalImp * 100) / 100,
      total: Math.round(total * 100) / 100,
      documento: base.documento || { codigo: documentCode },
      concepto: selectedConcepto || { nombre: '', codigo: '' },
      moneda: base.moneda || getMonedaSucursalActiva(),
      almacen: selectedAlmacen || { nombre: '', codigo: '' },
      cliente: clienteSel || { nombre: '', codigo: '', identificacion: '' },
      detalles: detalles.map((d) => calcularFilaPOS(d)),
      cobros,
      asientos: base.asientos || [],
      logs: base.logs || [],
    };
  };

  const handleGuardar = async () => {
    const error = validarFormulario();
    if (error) {
      message.error(error);
      return;
    }

    setSaving(true);
    try {
      const dto = construirDTO();
      if (mode === 'crear') {
        const result = await facturaPOSApi.crear(sucursalActiva, dto);
        message.success('Factura POS creada exitosamente');
        navigationConfirmedRef.current = true;
        navigate(`/FPV/${result.id}`, { replace: true });
      } else {
        await facturaPOSApi.actualizar(sucursalActiva, dto);
        message.success('Factura POS actualizada exitosamente');
        navigationConfirmedRef.current = true;
        navigate(`/FPV/${id}`, { replace: true });
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al guardar');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  // ===== Handlers de concepto =====
  const handleConceptoSelect = (concepto: ConceptoDTO) => {
    setSelectedConcepto(concepto);
    setEditingField(null);

    // === ConfigurarMoneda (siempre desde concepto) ===
    const monedaObj = concepto.moneda || getMonedaSucursalActiva();
    form.setFieldsValue({
      concepto: concepto.codigo,
      moneda: monedaObj.nombre,
      tasa: tasaParaMoneda(monedaObj),
    });
    // Actualizar data local para que la UI lo refleje
    setData((prev) => {
      if (!prev) return prev;
      return { ...prev, moneda: monedaObj };
    });

    // Cargar clientes
    facturaPOSApi.obtenerClientes(sucursalActiva)
      .then((ents) => setClientesCache(ents))
      .catch((err) => console.warn('Error al cargar clientes cache al cambiar concepto', err));

    // Si el concepto es NoImpuesto y hay detalles con impuestos, limpiarlos
    const prevNoImpuesto = selectedConcepto?.noImpuesto;

    if (concepto.noImpuesto) {
      const hayImpuestos = detalles.some((d) => (d.porcentajeImpuesto || 0) > 0);
      if (hayImpuestos) {
        const backup = new Map<number, { impuesto?: any; porcentajeImpuesto: number }>();
        detalles.forEach((d) => {
          if ((d.porcentajeImpuesto || 0) > 0) {
            backup.set(d.id, { impuesto: d.impuesto, porcentajeImpuesto: d.porcentajeImpuesto || 0 });
          }
        });
        impuestosBackupRef.current = backup;

        message.warning('El Concepto no acepta Impuestos, por lo que serán eliminados.');
        setDetalles((prev) =>
          prev.map((d) => calcularFilaPOS({ ...d, porcentajeImpuesto: 0, impuesto: undefined }))
        );
      }
    } else if (prevNoImpuesto && !concepto.noImpuesto) {
      const backup = impuestosBackupRef.current;
      if (backup.size > 0) {
        setDetalles((prev) =>
          prev.map((d) => {
            const saved = backup.get(d.id);
            if (saved) {
              return calcularFilaPOS({ ...d, impuesto: saved.impuesto, porcentajeImpuesto: saved.porcentajeImpuesto });
            }
            return d;
          })
        );
        impuestosBackupRef.current = new Map();
      }
    }

    // Auto-asignar almacén del concepto si tiene
    if ((concepto as any).almacen) {
      const alm = (concepto as any).almacen;
      setSelectedAlmacen(alm);
      form.setFieldsValue({ almacen: alm.codigo });
    }
  };

  const [conceptoModalOpen, setConceptoModalOpen] = useState(false);

  const handleConceptoClear = () => {
    setSelectedConcepto(null);
    setClientesCache([]);
    form.setFieldsValue({ concepto: '', cliente: undefined });
  };

  const handleConceptoSearchClick = () => {
    setConceptoModalOpen(true);
  };

  // ===== Handlers de detalles =====
  const handleAgregarFila = () => {
    setDetalles((prev) => [{ ...filaVacia(), id: -(prev.length + 1) }, ...prev]);
  };

  const handleEliminarFila = (detalleId: number) => {
    Modal.confirm({
      title: 'Eliminar detalle',
      icon: <ExclamationCircleOutlined />,
      content: '¿Está seguro de eliminar este detalle?',
      okText: 'Sí',
      cancelText: 'No',
      okButtonProps: { danger: true },
      onOk: () => {
        setDetalles((prev) => prev.filter((d) => d.id !== detalleId));
      },
    });
  };

  const handleDetalleUpdateValue = (detalleId: number, field: string, value: any) => {
    setDetalles((prev) =>
      prev.map((d) => (d.id !== detalleId ? d : { ...d, [field]: value }))
    );
  };

  const handleDetalleCalculate = (detalleId: number, field: string, value: any) => {
    setDetalles((prev) =>
      prev.map((d) => {
        if (d.id !== detalleId) return d;
        const updated = { ...d, [field]: value };
        return calcularFilaPOS(updated);
      })
    );
  };

  const handleProductoSelect = async (producto: any) => {
    let precioOferta = 0;
    let precioRegularOferta = 0;
    try {
      const oferta = await productoApi.precioSucursal(sucursalActiva, producto.codigo);
      precioOferta = oferta?.precioOferta ?? 0;
      precioRegularOferta = oferta?.precio ?? 0;
    } catch {
      precioOferta = 0;
      precioRegularOferta = 0;
    }
    const filaVaciaIdx = detalles.findIndex((d) => !d.codigo);
    if (filaVaciaIdx === -1) {
      const nuevaFila = filaVacia();
      const nuevoId = -(detalles.length + 1);
      setDetalles((prev) => {
        const filled: DetalleFacturaPOSDTO = {
          ...nuevaFila,
          id: nuevoId,
          codigo: producto.codigo,
          articulo: producto.articulo,
          referencia: producto.referencia || '',
          precio: producto.precio || 0,
          precioOferta,
          precioRegularOferta,
          familia: producto.familia,
          medida: producto.medida,
          impuesto: producto.impuesto,
          porcentajeImpuesto: producto.impuesto?.porcentaje || 0,
          tieneVencimiento: producto.tieneVencimiento,
          modificaPrecio: producto.modificaPrecio ?? false,
          modificaDescripcion: producto.modificaDescripcion ?? false,
        };
        return [calcularFilaPOS(filled), ...prev];
      });
    } else {
      setDetalles((prev) =>
        prev.map((d) => {
          if (d.id !== detalles[filaVaciaIdx].id) return d;
          const filled: DetalleFacturaPOSDTO = {
            ...d,
            codigo: producto.codigo,
            articulo: producto.articulo,
            referencia: producto.referencia || '',
            precio: producto.precio || 0,
            precioOferta,
            precioRegularOferta,
            familia: producto.familia,
            medida: producto.medida,
            impuesto: producto.impuesto,
            porcentajeImpuesto: producto.impuesto?.porcentaje || 0,
            tieneVencimiento: producto.tieneVencimiento,
            modificaPrecio: producto.modificaPrecio ?? false,
            modificaDescripcion: producto.modificaDescripcion ?? false,
          };
          return calcularFilaPOS(filled);
        })
      );
    }
  };

  // ===== Handlers de cobros =====
  const handleCobroChange = (field: keyof CobroDTO, value: number | null) => {
    setCobros((prev) => {
      // Si se edita notaCredito manualmente, limpiar documentos asociados
      if (field === 'notaCredito') {
        return { ...prev, notaCredito: value || 0, documentosAsociados: [] };
      }
      return { ...prev, [field]: value || 0 };
    });
  };

  // ===== Handler para pago con tarjeta Visanet ECRT =====
  const handlePagarConTarjeta = async () => {
    const dto = construirDTO();
    if (!dto.id && mode !== 'editar') {
      message.warning('Debe guardar la factura primero antes de procesar el pago con tarjeta');
      return;
    }

    const idFactura = dto.id || 0;
    if (!idFactura) {
      message.warning('La factura debe estar creada para procesar el pago');
      return;
    }

    setVisanetResult(null);
    setVisanetModalOpen(true);
    setVisanetProcessing(true);

    try {
      // El monto va directo en pesos (el backend lo convierte a centavos)
      const response = await visanetApi.vender(sucursalActiva, idFactura, totales.total);
      setVisanetResult(response);

      if (response.exitoso) {
        // Si la transacción fue exitosa, llenar el cobro con tarjeta
        const montoPagado = parseFloat(response.totalAmount || '0');
        setCobros((prev) => ({
          ...prev,
          tarjetaCredito: (prev.tarjetaCredito || 0) + montoPagado,
        }));
        message.success(`Pago aprobado: ${response.autorizacion}`);
      } else {
        message.error(response.mensajeRespuesta || 'Transacción rechazada');
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al comunicar con el terminal');
      message.error(msg);
      setVisanetResult({ exitoso: false, mensajeRespuesta: msg });
    } finally {
      setVisanetProcessing(false);
    }
  };

  // ===== Handler para seleccionar NC / Devoluciones =====
  const handleAbrirSelectorNC = async () => {
    if (!selectedCliente?.codigo) {
      message.warning('Debe seleccionar un cliente primero');
      return;
    }
    try {
      setLoadingNC(true);
      const result = await devolucionVentaApi.filtrar(sucursalActiva, {
        cliente: selectedCliente.codigo,
        cantidad: 50,
        salto: 0,
      });
      // Filtrar solo documentos no anulados
      const disponibles = (result.data || []).filter(
        (d) => (d.estado || '').toUpperCase() !== 'ANULADO'
      );
      setNcDocumentosDisponibles(disponibles);
      setNcDocsSeleccionados([]);
      setNcModalOpen(true);
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al cargar NC disponibles');
      message.error(msg);
    } finally {
      setLoadingNC(false);
    }
  };

  // ===== Totales calculados =====
  const totales = {
    subTotal: detalles.reduce((s, d) => s + (d.subTotal || 0), 0),
    descuento: detalles.reduce((s, d) => s + (d.descuento || 0), 0),
    impuestos: detalles.reduce((s, d) => s + (d.impuestos || 0), 0),
    total: detalles.reduce((s, d) => s + (d.total || 0), 0),
  };

  const cobradoTotal =
    (cobros.efectivo || 0) +
    (cobros.cheque || 0) +
    (cobros.transferencia || 0) +
    (cobros.tarjetaCredito || 0) +
    (cobros.tarjetaDebito || 0) +
    (cobros.bono || 0) +
    (cobros.tarjetaRegalo || 0) +
    (cobros.notaCredito || 0);

  const diferencia = Math.round((totales.total - cobradoTotal) * 100) / 100;

  // ===== Columnas de la tabla de asientos =====
  function esDebito(tipo: any): boolean { return tipo === 'D' || tipo === 0; }
  function esCredito(tipo: any): boolean { return tipo === 'C' || tipo === 1; }
  const totalDebitos = (data?.asientos || []).reduce((s, r) => s + (esDebito(r.tipoAsiento) ? r.monto : 0), 0);
  const totalCreditos = (data?.asientos || []).reduce((s, r) => s + (esCredito(r.tipoAsiento) ? r.monto : 0), 0);

  const asientoColumns = [
    { title: 'Cuenta', key: 'cuenta', width: 120,
      render: (_: any, r: AsientoContableDTO) => (r as any).cuentaContable?.noCuenta || '-' },
    { title: 'Nombre', key: 'nombre', ellipsis: true,
      render: (_: any, r: AsientoContableDTO) => (r as any).cuentaContable?.nombre ? toTitleCase((r as any).cuentaContable.nombre) : '-' },
    { title: 'Descripcion', dataIndex: 'descripcion', key: 'descripcion', ellipsis: true,
      render: (v: string) => v ? toTitleCase(v) : '-' },
    { title: 'Debito', key: 'debito', width: 130, align: 'right' as const,
      render: (_: any, r: AsientoContableDTO) => esDebito(r.tipoAsiento) ? formatNumber(r.monto) : '' },
    { title: 'Credito', key: 'credito', width: 130, align: 'right' as const,
      render: (_: any, r: AsientoContableDTO) => esCredito(r.tipoAsiento) ? formatNumber(r.monto) : '' },
  ];

  const handleRefresh = useCallback(() => {
    recargarDocumento();
  }, [recargarDocumento]);

  // ===== Loading state =====
  if (loading) {
    return <LoadingSpinner mensaje="Cargando documento..." />;
  }

  // ===== Estado info =====
  const estadoInfo = ESTADO_DOCUMENTO_MAP[estado] || { label: 'Borrador', color: 'default' };

  // ===== Grid de detalles editable =====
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
      render: (_: any, _record: any, idx: number) => {
        const fila = detalles[idx];
        if (!fila) return null;
        const docPermiteDesc = documentoConfig?.modificaDescripcion ?? data?.documento?.modificaDescripcion ?? true;
        if (docPermiteDesc) {
          return (
            <div style={{ fontSize: 13 }}>
              <Input
                size="small"
                style={{ width: '100%' }}
                value={fila.articulo || ''}
                onChange={(e) => handleDetalleUpdateValue(fila.id, 'articulo', e.target.value)}
              />
              <div className="paces-text-secondary" style={{ fontSize: 11, lineHeight: 1.5, display: 'flex', justifyContent: 'space-between' }}>
                {fila.familia?.nombre ? <Tag style={{ fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>{toTitleCase(fila.familia.nombre)}</Tag> : null}
                {fila.fechaVencimiento && <span>V: {formatDate(fila.fechaVencimiento)}</span>}
              </div>
            </div>
          );
        }
        return (
          <div style={{ fontSize: 13 }}>
            <div>{toTitleCase(fila.articulo || '')}</div>
            <div className="paces-text-secondary" style={{ fontSize: 11, lineHeight: 1.5, display: 'flex', justifyContent: 'space-between' }}>
              {fila.familia?.nombre ? <Tag style={{ fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>{toTitleCase(fila.familia.nombre)}</Tag> : null}
              {fila.fechaVencimiento && <span>V: {formatDate(fila.fechaVencimiento)}</span>}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Cantidad',
      dataIndex: 'cantidad',
      key: 'cantidad',
      width: 100,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, _record: DetalleFacturaPOSDTO, idx: number) => (
        <div>
          <InputNumber
            size="small"
            style={{ width: '100%' }}
            styles={{ input: { textAlign: 'right' } }}
            min={0.01}
            step={0.01}
            precision={2}
            controls={false}
            value={detalles[idx]?.cantidad}
            onChange={(val) => handleDetalleUpdateValue(detalles[idx].id, 'cantidad', val || 0)}
            onBlur={() => handleDetalleCalculate(detalles[idx].id, 'cantidad', detalles[idx]?.cantidad || 0)}
            onPressEnter={() => handleDetalleCalculate(detalles[idx].id, 'cantidad', detalles[idx]?.cantidad || 0)}
          />
          {detalles[idx]?.medida?.nombre && !sinOC && (
            <div className="paces-text-secondary" style={{ fontSize: 12, lineHeight: 1.5, marginTop: 2 }}>
              {toTitleCase(detalles[idx].medida!.nombre)}
            </div>
          )}
        </div>
      ),
    },
    ...(sinOC ? [{
      title: 'Medida',
      key: 'medida',
      width: 160,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: any, _idx: number) => {
        const curId = record.medida?.idExterno;
        const hasMatch = medidasCache.some((m) => m.idExterno === curId);
        return (
          <Select
            size="small"
            style={{ width: '100%' }}
            key={medidasCache.length}
            value={hasMatch ? curId : undefined}
            onChange={(idExterno) => {
              const medida = medidasCache.find((m) => m.idExterno === idExterno);
              if (medida) {
                handleDetalleCalculate(record.id, 'medida', {
                  nombre: medida.nombre,
                  codigo: medida.codigo,
                  factor: medida.factor,
                  idExterno: medida.idExterno,
                });
              }
            }}
          >
            {medidasCache.map((m) => (
              <Select.Option key={m.idExterno ?? 0} value={m.idExterno}>
                {toTitleCase(m.nombre || '')}
              </Select.Option>
            ))}
          </Select>
        );
      },
    }] : []),
    {
      title: 'Precio',
      dataIndex: 'precio',
      key: 'precio',
      width: 130,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['md' as const, 'lg' as const, 'xl' as const, 'xxl' as const],
      shouldCellUpdate: (record: DetalleFacturaPOSDTO, prevRecord: DetalleFacturaPOSDTO) => record.precio !== prevRecord.precio || record.porcentajeDescuento !== prevRecord.porcentajeDescuento || record.cantidad !== prevRecord.cantidad || record.medida?.factor !== prevRecord.medida?.factor || record.modificaPrecio !== prevRecord.modificaPrecio,
      render: (_: any, _record: DetalleFacturaPOSDTO, idx: number) => {
        const fila = detalles[idx];
        if (!fila) return null;
        const precioBase = Number(fila.precio) || 0;
        const pctDesc = Number(fila.porcentajeDescuento) || 0;
        const factor = Number(fila.medida?.factor) || 1;
        const precioConDescuento = precioBase - ((precioBase * pctDesc) / 100);
        const precioUnitario = precioConDescuento / factor;
        const docPermiteEditar = documentoConfig?.modificaPrecio ?? data?.documento?.modificaPrecio ?? true;
        if (docPermiteEditar) {
          return (
            <div>
              <InputNumber
                size="small"
                style={{ width: '100%' }}
                styles={{ input: { textAlign: 'right' } }}
                min={0}
                step={0.01}
                precision={2}
                controls={false}
                value={fila.precio}
                onChange={(val) => handleDetalleUpdateValue(fila.id, 'precio', val || 0)}
                onBlur={() => handleDetalleCalculate(fila.id, 'precio', fila.precio || 0)}
                onPressEnter={() => handleDetalleCalculate(fila.id, 'precio', fila.precio || 0)}
              />
              <div style={{ fontSize: 11, lineHeight: 1.5, color: '#999' }}>
                {formatNumber(precioUnitario)} × {factor}
                {fila.precioOferta > 0 && fila.precioOferta < (fila.precioRegularOferta ?? fila.precio) && (
                  <Tag color="red" style={{ marginLeft: 4 }}>Oferta</Tag>
                )}
              </div>
            </div>
          );
        }
        return (
          <div>
            <Text>{formatNumber(precioBase)}</Text>
            <div style={{ fontSize: 11, lineHeight: 1.5, color: '#999' }}>
              {formatNumber(precioUnitario)} × {factor}
              {fila.precioOferta > 0 && fila.precioOferta < (fila.precioRegularOferta ?? fila.precio) && (
                <Tag color="red" style={{ marginLeft: 4 }}>Oferta</Tag>
              )}
            </div>
          </div>
        );
      },
    },
    {
      title: '% Desc',
      key: 'porcentajeDescuento',
      width: 90,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, _record: DetalleFacturaPOSDTO, idx: number) => (
        <InputNumber
          size="small"
          style={{ width: '100%' }}
          min={0}
          max={100}
          step={0.01}
          precision={2}
          value={detalles[idx]?.porcentajeDescuento}
          onChange={(val) => handleDetalleUpdateValue(detalles[idx].id, 'porcentajeDescuento', val || 0)}
          onBlur={() => handleDetalleCalculate(detalles[idx].id, 'porcentajeDescuento', detalles[idx]?.porcentajeDescuento || 0)}
          onPressEnter={() => handleDetalleCalculate(detalles[idx].id, 'porcentajeDescuento', detalles[idx]?.porcentajeDescuento || 0)}
          addonAfter="%"
        />
      ),
    },
    {
      title: 'Descuento $',
      key: 'descuento',
      width: 120,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: DetalleFacturaPOSDTO) => (
        <div>
          <Text>{formatNumber(record.descuento || 0)}</Text>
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
      render: (_: any, record: DetalleFacturaPOSDTO) => (
        <Text>{formatNumber(record.subTotal || 0)}</Text>
      ),
    },
    {
      title: 'Imp.',
      key: 'impuestos',
      width: 140,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: DetalleFacturaPOSDTO) => (
        <div>
          <div>{formatNumber(record.impuestos || 0)}</div>
          {record.impuesto?.nombre && (
            <div className="paces-text-secondary" style={{ fontSize: 12, lineHeight: 1.5 }}>{toTitleCase(record.impuesto.nombre)}</div>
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
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      render: (_: any, record: DetalleFacturaPOSDTO) => (
        <Text strong>{formatNumber(record.total || 0)}</Text>
      ),
    },
    {
      title: '',
      key: 'acciones',
      width: 50,
      onCell: () => ({ style: { paddingRight: 8 } }),
      render: (_: any, _record: DetalleFacturaPOSDTO, idx: number) => {
        const items: any[] = [
          {
            key: 'eliminar',
            label: 'Eliminar',
            icon: <DeleteOutlined />,
            danger: true,
            onClick: () => handleEliminarFila(detalles[idx].id),
          },
        ];

        return (
          <Dropdown menu={{ items }} trigger={['click']}>
            <Button type="text" size="small" icon={<MoreOutlined />} />
          </Dropdown>
        );
      },
    },
  ];

  // ===== Detalles filtrados por búsqueda =====
  const detallesFiltrados = detalleSearch
    ? detalles.filter((d) => {
        const q = detalleSearch.toLowerCase();
        return (
          (d.codigo || '').toLowerCase().includes(q) ||
          (d.articulo || '').toLowerCase().includes(q) ||
          (d.referencia || '').toLowerCase().includes(q)
        );
      })
    : detalles;

  // ===== Encabezado del formulario =====
  const renderEncabezado = () => (
    <Card className="paces-card" size="small" title="Datos Generales" extra={<EstadoTag estado={estado} periodo={data?.periodo} />} style={{ marginBottom: 16 }}>
      <Row gutter={16}>
        <Col xs={24} xxl={18}>
          <Form form={form} layout="vertical" size="small" style={{ paddingTop: 24 }}>
        <Row gutter={[16, 24]}>
          {/* Fila 1: Concepto */}
          <Col xs={24} sm={12} lg={12}>
            <div ref={conceptoRef}>
              <FloatingField label="Concepto" required>
                <Input
                  placeholder=" "
                  value={selectedConcepto ? toTitleCase(selectedConcepto.nombre) : ''}
                  readOnly
                  suffix={
                    <Space size={4}>
                      <SearchOutlined onClick={handleConceptoSearchClick} style={{ cursor: 'pointer', color: 'rgba(0,0,0,0.45)' }} />
                      {selectedConcepto && <ClearOutlined onClick={handleConceptoClear} style={{ cursor: 'pointer' }} />}
                    </Space>
                  }
                  onClick={handleConceptoSearchClick}
                />
              </FloatingField>
              <ConceptoInfoLabel concepto={selectedConcepto} />
            </div>
            <Form.Item name="concepto" hidden><Input /></Form.Item>
          </Col>

          {/* Fila 2: Fecha + Cliente */}
          <Col xs={24} sm={12} lg={8}>
            <Form.Item name="fechaDocumento" required style={{ marginBottom: 0 }}>
              <FloatingField label="Fecha Documento" required>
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
          <Col xs={24} sm={12} lg={16}>
            <Form.Item name="cliente" required style={{ marginBottom: 0 }}>
              <FloatingField label="Cliente" required>
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="children"
                  onChange={(val) => {
                    const cli = clientesCache.find((e: any) => e.codigo === val);
                    setSelectedCliente(cli || null);
                  }}
                >
                  {clientesCache.map((cli: any) => (
                    <Select.Option key={cli.codigo} value={cli.codigo}>
                      {toTitleCase(cli.nombre)}{cli.identificacion ? ` (${cli.identificacion})` : ''}
                    </Select.Option>
                  ))}
                </Select>
              </FloatingField>
            </Form.Item>
          </Col>

          {/* Fila 3: Almacén */}
          <Col xs={24} sm={12} lg={12}>
            <Form.Item name="almacen" required={tieneProductos} style={{ marginBottom: 0 }}>
              <FloatingField label="Almacén" required={tieneProductos}>
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="children"
                  onChange={(val) => {
                    const alm = almacenesCache.find((a: any) => a.codigo === val);
                    setSelectedAlmacen(alm || null);
                  }}
                >
                  {almacenesCache.map((alm: any) => (
                    <Select.Option key={alm.codigo} value={alm.codigo}>
                      {toTitleCase(alm.nombre)}
                    </Select.Option>
                  ))}
                </Select>
              </FloatingField>
            </Form.Item>
          </Col>

          {/* Fila 4: Campos rápidos (NCF, Referencia, Tasa, Días Crédito) */}
          <CamposRapidosFila
            ncf={{
              valor: ncfValue,
              readOnly: true,
              prefijo: 'NCF: ',
              textoReadOnly: 'NCF: Autogenerado',
              onEdit: () => openFieldEditor('ncf'),
              onCommit: commitFieldEditor,
              onCancel: cancelFieldEditor,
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
            diasCredito={{
              valor: diasCreditoValue,
              editando: editingField === 'diasCredito',
              editor: 'numero',
              etiqueta: 'Días Crédito',
              prefijo: 'Crédito: ',
              sufijo: ' días',
              placeholder: 'Días Crédito',
              min: 0,
              max: 365,
              step: 1,
              anchoEditor: 120,
              onEdit: () => openFieldEditor('diasCredito'),
              onCommit: commitFieldEditor,
              onCancel: cancelFieldEditor,
              onChangeNumber: (v) => { editingValueRef.current = v; },
            }}
            tasa={{
              tasa: tasaValue,
              editable: tasaEditable,
              editando: editingField === 'tasa',
              onEdit: () => openFieldEditor('tasa'),
              onChange: (v) => { editingValueRef.current = v ?? 1; },
              onCommit: commitFieldEditor,
              onCancel: cancelFieldEditor,
            }}
            moneda={{ value: monedaCodigo, onChange: seleccionarMoneda, monedas, loading: monedasLoading }}
            ocultos={[
              { name: 'ncf' },
              { name: 'referencia' },
              { name: 'tasa', editor: 'number' },
              { name: 'diasCredito', editor: 'number' },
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

  // ===== Tabla de Cobros =====
  const METODOS_PAGO: { field: keyof CobroDTO; label: string; readonly?: boolean }[] = [
    { field: 'efectivo', label: 'Efectivo' },
    { field: 'cheque', label: 'Cheque' },
    { field: 'transferencia', label: 'Transferencia' },
    { field: 'tarjetaCredito', label: 'Tarjeta Crédito' },
    { field: 'tarjetaDebito', label: 'Tarjeta Débito' },
    { field: 'bono', label: 'Bono', readonly: true },
    { field: 'tarjetaRegalo', label: 'Tarjeta Regalo' },
    { field: 'notaCredito', label: 'Nota Crédito', readonly: true },
  ];

  const renderCobros = () => (
    <div style={{ padding: '8px 0' }}>
      <Row gutter={[16, 16]}>
        {METODOS_PAGO.map((metodo) => (
          <Col xs={12} sm={12} md={8} lg={6} key={metodo.field}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, fontWeight: 500 }}>{metodo.label}</label>
              <InputNumber
                size="middle"
                style={{ width: '100%' }}
                min={0}
                step={0.01}
                precision={2}
                value={cobros[metodo.field]}
                onChange={(val) => handleCobroChange(metodo.field, val)}
                readOnly={metodo.readonly}
                disabled={metodo.readonly}
                formatter={(value) => formatNumber(Number(value || 0))}
                parser={(value) => Number(value?.replace(/[^0-9.-]/g, '') || '0')}
              />
              {metodo.readonly && (
                <Text type="secondary" style={{ fontSize: 11 }}>Solo lectura</Text>
              )}
            </div>
          </Col>
        ))}
      </Row>
      <Row gutter={[16, 16]}>
        <Col xs={24}>
          <Button
            type="primary"
            icon={<CreditCardOutlined />}
            onClick={handlePagarConTarjeta}
            disabled={esAnulado || esCerrado || detalles.length === 0 || totales.total <= 0}
            size="large"
            block
            style={{ marginTop: 8 }}
          >
            Pagar con Tarjeta
          </Button>
        </Col>
        <Col xs={24}>
          <Button
            type="default"
            icon={<FileTextOutlined />}
            onClick={handleAbrirSelectorNC}
            disabled={esAnulado || esCerrado || !selectedCliente?.codigo}
            block
            style={{ marginTop: 8 }}
          >
            Seleccionar NC / Devoluciones
          </Button>
        </Col>
      </Row>
      <Divider />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 32, fontSize: 15 }}>
        <span>
          <strong>Cobrado:</strong> {formatNumber(cobradoTotal)}
        </span>
        <span style={{ color: diferencia > 0 ? '#ff4d4f' : '#52c41a' }}>
          <strong>Diferencia:</strong> {formatNumber(diferencia)}
        </span>
      </div>
    </div>
  );

  return (
    <div>
      <FormularioToolbar saving={saving} estado={estado} periodo={data?.periodo} onGuardar={handleGuardar} onCancelar={handleCancelar} />

      {loadingError && (
        <Alert
          message="Error al cargar formulario de factura POS"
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

      <BuscarConceptoModal
        open={conceptoModalOpen}
        onClose={() => setConceptoModalOpen(false)}
        onSelect={handleConceptoSelect}
        sucursal={sucursalActiva}
        documento="FPV"
      />
      <BuscarProductoModal
        open={productoModalOpen}
        onClose={() => setProductoModalOpen(false)}
        onSelect={handleProductoSelect}
        mode="venta"
      />

      <Modal
        title="Pago con Tarjeta"
        open={visanetModalOpen}
        onCancel={() => {
          if (!visanetProcessing) {
            setVisanetModalOpen(false);
          }
        }}
        footer={[
          <Button key="cerrar" onClick={() => setVisanetModalOpen(false)} disabled={visanetProcessing}>
            Cerrar
          </Button>,
        ]}
        closable={!visanetProcessing}
        maskClosable={false}
      >
        {visanetProcessing ? (
          <div style={{ textAlign: 'center', padding: '24px 0' }}>
            <Skeleton active paragraph={{ rows: 2 }} />
            <p style={{ marginTop: 16, fontSize: 16 }}>
              Procesando pago en el terminal POS...
            </p>
            <p style={{ color: '#999' }}>
              Inserte la tarjeta en el terminal o acérquela al lector NFC
            </p>
            <p style={{ fontSize: 13, color: '#666' }}>
              Monto: {formatCurrency(totales.total)}
            </p>
          </div>
        ) : visanetResult ? (
          <div style={{ padding: '16px 0' }}>
            {visanetResult.exitoso ? (
              <>
                <Alert
                  type="success"
                  showIcon
                  message="Transacción Aprobada"
                  description={
                    <div>
                      <p><strong>Autorización:</strong> {visanetResult.autorizacion}</p>
                      <p><strong>Tarjeta:</strong> {visanetResult.panMasked}</p>
                      <p><strong>Titular:</strong> {visanetResult.cardHolderName || 'N/A'}</p>
                      <p><strong>Monto:</strong> {visanetResult.totalAmount ? parseFloat(visanetResult.totalAmount).toFixed(2) : '0.00'}</p>
                      <p><strong>Voucher:</strong> {visanetResult.stan}</p>
                      <p><strong>RRN:</strong> {visanetResult.rrn}</p>
                      <p><strong>Lote:</strong> {visanetResult.batchNumber}</p>
                      {visanetResult.isDcc && (
                        <p><strong>DCC:</strong> {visanetResult.exchangeRate} - {visanetResult.totalTransactionAmount} {visanetResult.transactionCurrency}</p>
                      )}
                    </div>
                  }
                />
              </>
            ) : (
              <Alert
                type="error"
                showIcon
                message="Transacción Rechazada"
                description={visanetResult.mensajeRespuesta || 'Error desconocido'}
              />
            )}
          </div>
        ) : null}
      </Modal>

      {/* Modal selección NC / Devoluciones */}
      <Modal
        title="Seleccionar Notas de Crédito / Devoluciones disponibles"
        open={ncModalOpen}
        onCancel={() => { setNcDocsSeleccionados([]); setNcModalOpen(false); }}
        onOk={() => {
          // Sumar montos
          const totalNC = ncDocsSeleccionados.reduce((s, d) => s + (d.montoAplicar || 0), 0);
          // Actualizar cobros
          setCobros((prev) => ({
            ...prev,
            notaCredito: totalNC,
            documentosAsociados: ncDocsSeleccionados.map((d) => ({
              transaccionID: d.record.id,
              tipoDocumento: d.record.documento?.startsWith('DEV') ? 'DEV' : 'NC',
              noDocumento: d.record.documento || '',
              monto: d.montoAplicar,
            })),
          }));
          setNcModalOpen(false);
        }}
        width={700}
      >
        <Table
          dataSource={ncDocumentosDisponibles}
          rowKey="id"
          rowSelection={{
            type: 'checkbox',
            onChange: (selectedRowKeys, selectedRows) => {
              // Inicializar montos al seleccionar
              setNcDocsSeleccionados(
                selectedRows.map((r) => ({
                  record: r,
                  montoAplicar: ncDocsSeleccionados.find(
                    (d) => d.record.id === r.id
                  )?.montoAplicar || r.total,
                }))
              );
            },
          }}
          columns={[
            { title: 'Documento', dataIndex: 'documento', width: 140 },
            { title: 'Fecha', dataIndex: 'fecha', width: 110 },
            {
              title: 'Total', dataIndex: 'total', width: 120, align: 'right' as const,
              render: (v: number) => formatNumber(v),
            },
            {
              title: 'Monto a Aplicar', key: 'monto', width: 150,
              render: (_: any, record: FacturaVistaDTO) => {
                const item = ncDocsSeleccionados.find((d) => d.record.id === record.id);
                return (
                  <InputNumber
                    size="small"
                    min={0}
                    max={record.total}
                    step={0.01}
                    precision={2}
                    value={item?.montoAplicar || 0}
                    onChange={(val) => {
                      setNcDocsSeleccionados((prev) =>
                        prev.map((d) =>
                          d.record.id === record.id
                            ? { ...d, montoAplicar: val || 0 }
                            : d
                        )
                      );
                    }}
                  />
                );
              },
            },
          ]}
          pagination={false}
          size="small"
        />
      </Modal>

      {isLarge ? (
        /* === DESKTOP LAYOUT (>= lg) === */
        <Row gutter={16}>
          <Col xxl={24}>
            {renderEncabezado()}

            <Tabs
              defaultActiveKey="detalles"
              type="card"
              style={{ borderRadius: 8, padding: '0 16px' }}
              items={[
                {
                  key: 'detalles',
                  icon: <InboxOutlined />, label: `Productos/Servicios (${detallesFiltrados.length}${detalleSearch ? `/${detalles.length}` : ''})`,
                  children: (
                    <>
                      <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Space>
                          <Button
                            type="dashed"
                            icon={<PlusOutlined />}
                            onClick={handleAgregarFila}
                          >
                            Agregar fila
                          </Button>
                          <Button
                            icon={<SearchOutlined />}
                            onClick={() => setProductoModalOpen(true)}
                          >
                            Buscar Producto
                          </Button>
                          <Button
                            icon={<BarcodeOutlined />}
                            onClick={() => setProductoModalOpen(true)}
                          >
                            Scanner
                          </Button>
                        </Space>
                        <Input.Search
                          placeholder="Buscar detalle..."
                          allowClear
                          style={{ maxWidth: 250 }}
                          onSearch={(value) => setDetalleSearch(value)}
                          onChange={(e) => { if (!e.target.value) setDetalleSearch(''); }}
                        />
                      </div>
                      {(documentoConfig?.modificaPrecio === false || documentoConfig?.modificaDescripcion === false || data?.documento?.modificaPrecio === false || data?.documento?.modificaDescripcion === false) && detalles.length > 0 && (
                        <CamposRestringidosAlert
                          modificaPrecio={documentoConfig?.modificaPrecio ?? data?.documento?.modificaPrecio}
                          modificaDescripcion={documentoConfig?.modificaDescripcion ?? data?.documento?.modificaDescripcion}
                        />
                      )}
                      <Table
                        dataSource={detallesFiltrados}
                        columns={detalleColumns}
                        rowKey="id"
                        size="small"
                        pagination={false}
                        scroll={{ x: 1300 }}
                        locale={{
                          emptyText: (
                            <div style={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <Empty description="Sin registros" />
                            </div>
                          ),
                        }}
                      />
                    </>
                  ),
                },
                {
                  key: 'cobros',
                  label: `Cobros`,
                  children: renderCobros(),
                },
                ...(data?.asientos && data.asientos.length > 0
                  ? [{
                      key: 'asientos',
                      label: `Asientos (${data?.asientos?.length || 0})`,
                      children: (
                        <Table
                          dataSource={data?.asientos || []}
                          columns={asientoColumns}
                          rowKey="id"
                          size="small"
                          pagination={false}
                          scroll={{ x: 900 }}
                          summary={() => (
                            <Table.Summary fixed>
                              <Table.Summary.Row>
                                <Table.Summary.Cell index={0} colSpan={3}><strong>Totales</strong></Table.Summary.Cell>
                                <Table.Summary.Cell index={1} align="right"><strong>{formatNumber(totalDebitos)}</strong></Table.Summary.Cell>
                                <Table.Summary.Cell index={2} align="right"><strong>{formatNumber(totalCreditos)}</strong></Table.Summary.Cell>
                              </Table.Summary.Row>
                            </Table.Summary>
                          )}
                        />
                      ),
                    }]
                  : []),
                ...(data?.logs && data.logs.length > 0
                  ? [{
                      key: 'historial',
                      icon: <HistoryOutlined />, label: `Historial (${data?.logs?.length || 0})`,
                      children: (
                        <LogTable dataSource={data?.logs || []} scroll={{ x: 900 }} />
                      ),
                    }]
                  : []),
              ]}
            />
          </Col>

          </Row>
      ) : (
        /* === MOBILE LAYOUT (< lg) === */
        <div>
          {renderEncabezado()}

          <Tabs
            defaultActiveKey="detalles"
            type="card"
            style={{ borderRadius: 8, padding: '0 16px' }}
            items={[
              {
                key: 'detalles',
                icon: <InboxOutlined />, label: `Productos/Servicios (${detallesFiltrados.length}${detalleSearch ? `/${detalles.length}` : ''})`,
                children: (
                  <>
                    <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Space>
                        <Button
                          type="dashed"
                          icon={<PlusOutlined />}
                          onClick={handleAgregarFila}
                        >
                          Agregar fila
                        </Button>
                        <Button
                          icon={<SearchOutlined />}
                          onClick={() => setProductoModalOpen(true)}
                        >
                          Buscar Prod.
                        </Button>
                      </Space>
                      <Input.Search
                        placeholder="Buscar detalle..."
                        allowClear
                        style={{ maxWidth: 250 }}
                        onSearch={(value) => setDetalleSearch(value)}
                        onChange={(e) => { if (!e.target.value) setDetalleSearch(''); }}
                      />
                    </div>
                    {(documentoConfig?.modificaPrecio === false || documentoConfig?.modificaDescripcion === false || data?.documento?.modificaPrecio === false || data?.documento?.modificaDescripcion === false) && detalles.length > 0 && (
                      <CamposRestringidosAlert
                        modificaPrecio={documentoConfig?.modificaPrecio ?? data?.documento?.modificaPrecio}
                        modificaDescripcion={documentoConfig?.modificaDescripcion ?? data?.documento?.modificaDescripcion}
                      />
                    )}
                    <Table
                      dataSource={detallesFiltrados}
                      columns={detalleColumns}
                      rowKey="id"
                      size="small"
                      pagination={false}
                      scroll={{ x: 1300 }}
                      locale={{
                        emptyText: (
                          <div style={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Empty description="Sin registros" />
                          </div>
                        ),
                      }}
                    />
                  </>
                ),
              },
              {
                key: 'cobros',
                label: 'Cobros',
                children: renderCobros(),
              },
              ...(data?.asientos && data.asientos.length > 0
                ? [{
                    key: 'asientos',
                    label: `Asientos (${data?.asientos?.length || 0})`,
                    children: (
                      <Table
                        dataSource={data?.asientos || []}
                        columns={asientoColumns}
                        rowKey="id"
                        size="small"
                        pagination={false}
                        scroll={{ x: 900 }}
                        summary={() => (
                          <Table.Summary fixed>
                            <Table.Summary.Row>
                              <Table.Summary.Cell index={0} colSpan={3}><strong>Totales</strong></Table.Summary.Cell>
                              <Table.Summary.Cell index={1} align="right"><strong>{formatNumber(totalDebitos)}</strong></Table.Summary.Cell>
                              <Table.Summary.Cell index={2} align="right"><strong>{formatNumber(totalCreditos)}</strong></Table.Summary.Cell>
                            </Table.Summary.Row>
                          </Table.Summary>
                        )}
                      />
                    ),
                  }]
                : []),
              ...(data?.logs && data.logs.length > 0
                ? [{
                    key: 'historial',
                    icon: <HistoryOutlined />, label: `Historial (${data?.logs?.length || 0})`,
                    children: (
                      <LogTable dataSource={data?.logs || []} scroll={{ x: 900 }} />
                    ),
                  }]
                : []),
            ]}
          />

          </div>
      )}
    </div>
  );
};

export default FacturaPOSFormulario;

