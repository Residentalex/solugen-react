import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Card, Table, Button, Space, Row, Col, Steps,
  message, Form, Input, InputNumber,  DatePicker, Typography, Modal, Descriptions, Alert,
} from 'antd';
import { Select } from '../../components/Select';
import {
  SaveOutlined,
  CloseOutlined,
  DeleteOutlined,
  PlusOutlined,
  SearchOutlined,
  UploadOutlined,
  DownloadOutlined,
  ExclamationCircleOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import * as XLSX from 'xlsx';
import { useAuthStore } from '../../stores/authStore';
import { useCompanyStore } from '../../stores/companyStore';
import { useUIStore } from '../../stores/uiStore';
import { importarInventarioApi } from '../../api/importarInventarioApi';
import { entradaAlmacenApi } from '../../api/entradaAlmacenApi';
import { salidaAlmacenApi } from '../../api/salidaAlmacenApi';
import { transferenciaAlmacenApi } from '../../api/transferenciaAlmacenApi';
import { devolucionCompraApi } from '../../api/devolucionCompraApi';
import type {
  TipoDocInventario,
  DetalleImportarDTO,
} from '../../types/importarInventario';
import BuscarConceptoModal from '../../components/BuscarConceptoModal/BuscarConceptoModal';
import { getMonedaSucursalActiva } from '../../utils/moneda';
import TotalesCard from '../../components/TotalesCard';
import ConceptoInfoLabel from '../../components/ConceptoInfoLabel/ConceptoInfoLabel';
import { TIPO_DOC_LABELS, TIPO_DOC_ROUTES } from '../../types/importarInventario';
import type { ConceptoDTO, AlmacenDTO, SuplidorDTO, EntradaAlmacenDTO, DetalleEntradaAlmacenDTO } from '../../types/entradaAlmacen';
import type { SalidaAlmacenFullDTO, DetalleSalidaAlmacenDTO } from '../../types/salidaAlmacen';
import type { TransferenciaAlmacenFullDTO, DetalleTransferenciaAlmacenDTO } from '../../types/transferenciaAlmacen';
import type { DevolucionCompraFullDTO, DetalleDevolucionCompraDTO } from '../../types/devolucionCompra';

const { Text } = Typography;
const { TextArea } = Input;

// ===== Helpers =====
function formatNumber(n: number): string {
  return new Intl.NumberFormat('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function toTitleCase(str: string): string {
  if (!str) return str;
  return str.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function toISOFormat(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dividirEnBloques<T>(items: T[], tamanio: number): T[][] {
  const bloques: T[][] = [];
  for (let i = 0; i < items.length; i += tamanio) {
    bloques.push(items.slice(i, i + tamanio));
  }
  return bloques;
}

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

// ===== Columnas de plantilla por tipo de documento =====
const columnasPorTipo: Record<TipoDocInventario, string[]> = {
  ENP: ['codigo', 'articulo', 'cantidad', 'costo', 'porcentajedescuento', 'porcentajeimpuesto', 'fechaVencimiento'],
  SAP: ['codigo', 'articulo', 'cantidad', 'costo', 'porcentajedescuento', 'porcentajeimpuesto'],
  TRP: ['codigo', 'articulo', 'cantidad', 'costo'],
  DVC: ['codigo', 'articulo', 'cantidad', 'costo', 'porcentajedescuento', 'porcentajeimpuesto'],
};

// ===== Generación de plantilla CSV =====
function generarPlantillaCSV(tipo: TipoDocInventario): string {
  const columnas = columnasPorTipo[tipo] || columnasPorTipo.ENP;
  const sep = (1.1).toLocaleString().indexOf(',') >= 0 ? ';' : ',';
  return '\uFEFF' + columnas.join(sep) + '\n';
}

function handleDescargarPlantilla(tipo: TipoDocInventario) {
  const columnas = columnasPorTipo[tipo] || columnasPorTipo.ENP;
  const data = [columnas.reduce((acc, col) => ({ ...acc, [col]: '' }), {})];

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(data);
  worksheet['!cols'] = columnas.map(() => ({ wch: 20 }));
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Plantilla');

  const label = TIPO_DOC_LABELS[tipo];
  XLSX.writeFile(workbook, `plantilla_${label.replace(/\s+/g, '_')}.xlsx`);
}

// ===== Cálculo de fila =====
function calcularFila(fila: DetalleImportarDTO): DetalleImportarDTO {
  const cantidad = fila.cantidad || 0;
  const costo = fila.costo || 0;
  const pctDesc = fila.porcentajeDescuento || 0;
  const pctImp = fila.porcentajeImpuesto || 0;

  const subTotal = Math.round(cantidad * costo * 100) / 100;
  const descuento = Math.round(subTotal * (pctDesc / 100) * 100) / 100;
  const baseImponible = subTotal - descuento;
  const impuestos = Math.round(baseImponible * (pctImp / 100) * 100) / 100;
  const total = Math.round((baseImponible + impuestos) * 100) / 100;

  return {
    ...fila,
    subTotal,
    descuento,
    impuestos,
    total,
  };
}

function filaVacia(): DetalleImportarDTO {
  return {
    id: 0,
    codigo: '',
    articulo: '',
    referencia: '',
    cantidad: 0,
    costo: 0,
    precio: 0,
    subTotal: 0,
    descuento: 0,
    porcentajeDescuento: 0,
    impuestos: 0,
    porcentajeImpuesto: 0,
    total: 0,
    tipoArticulo: 'Producto',
  };
}

// ===== Validación =====
function validarFila(fila: DetalleImportarDTO): string[] {
  const errores: string[] = [];

  if (!fila.codigo?.trim()) errores.push('El campo Código es requerido');
  if (!fila.articulo?.trim()) errores.push('El campo Artículo es requerido');
  if (fila.cantidad === undefined || fila.cantidad <= 0)
    errores.push('La Cantidad debe ser un número mayor que 0');
  if (fila.costo === undefined || fila.costo < 0)
    errores.push('El Costo no puede ser negativo');
  if (
    fila.porcentajeDescuento !== undefined &&
    (isNaN(fila.porcentajeDescuento) || fila.porcentajeDescuento < 0 || fila.porcentajeDescuento > 100)
  )
    errores.push('El Porcentaje Descuento debe estar entre 0 y 100');
  if (
    fila.porcentajeImpuesto !== undefined &&
    (isNaN(fila.porcentajeImpuesto) || fila.porcentajeImpuesto < 0 || fila.porcentajeImpuesto > 100)
  )
    errores.push('El Porcentaje Impuesto debe estar entre 0 y 100');

  return errores;
}

// ===== Parser CSV básico =====
function parseCSV(text: string): DetalleImportarDTO[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];

  // Inferir headers de la primera línea
  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idxCodigo = headers.indexOf('codigo');
  const idxArticulo = headers.indexOf('articulo');
  const idxRef = headers.indexOf('referencia');
  const idxCant = headers.indexOf('cantidad');
  const idxCosto = headers.indexOf('costo');
  const idxPctDesc = headers.indexOf('porcentajedescuento');
  const idxPctImp = headers.indexOf('porcentajeimpuesto');

  const resultados: DetalleImportarDTO[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const fila: DetalleImportarDTO = {
      ...filaVacia(),
      id: -(i),
      codigo: idxCodigo >= 0 ? cols[idxCodigo] || '' : '',
      articulo: idxArticulo >= 0 ? cols[idxArticulo] || '' : '',
      referencia: idxRef >= 0 ? cols[idxRef] || '' : '',
      cantidad: idxCant >= 0 ? parseFloat(cols[idxCant]) || 0 : 0,
      costo: idxCosto >= 0 ? parseFloat(cols[idxCosto]) || 0 : 0,
      porcentajeDescuento: idxPctDesc >= 0 ? parseFloat(cols[idxPctDesc]) || 0 : 0,
      porcentajeImpuesto: idxPctImp >= 0 ? parseFloat(cols[idxPctImp]) || 0 : 0,
    };
    resultados.push(calcularFila(fila));
  }

  return resultados;
}

const PASOS = ['Cargar', 'Validar', 'Completar documento', 'Confirmar'];

const ImportarInventario: React.FC = () => {
  const navigate = useNavigate();
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const resetToolbar = useUIStore((s) => s.resetToolbar);
  const { data: { fechasCierre, fechasCierreInv } } = useCompanyStore();
  const monedaDefault = getMonedaSucursalActiva();

  // Concepto
  const [conceptoModalOpen, setConceptoModalOpen] = useState(false);
  const [selectedConcepto, setSelectedConcepto] = useState<ConceptoDTO | null>(null);
  const [conceptoSearchText, setConceptoSearchText] = useState('');

  // Catálogo de entidades
  const [suplidoresCache, setSuplidoresCache] = useState<SuplidorDTO[]>([]);
  const [almacenesCache, setAlmacenesCache] = useState<AlmacenDTO[]>([]);

  // Entidad Desde/Hasta
  const [entidadDesdeVal, setEntidadDesdeVal] = useState<string>('');
  const [entidadHastaVal, setEntidadHastaVal] = useState<string>('');

  const impuestosBackupRef = useRef<Map<number, { impuestos: number; porcentajeImpuesto: number }>>(new Map());

  // File input ref
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [form] = Form.useForm();

  // ===== Wizard state =====

  const [currentStep, setCurrentStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [validationErrors, setValidationErrors] = useState<Map<number, string[]>>(new Map());
  const [detalles, setDetalles] = useState<DetalleImportarDTO[]>([]);
  const [saving, setSaving] = useState(false);
  const [tipoDocumento, setTipoDocumento] = useState<TipoDocInventario>('ENP');
  const [maximoPorDocumento, setMaximoPorDocumento] = useState<number | null>(500);
  const [documentosCreados, setDocumentosCreados] = useState<
    { id: number; noDocumento?: string; lineas: number }[]
  >([]);
  const [documentosPlanificados, setDocumentosPlanificados] = useState(0);
  const [errorCreacion, setErrorCreacion] = useState<string | null>(null);
  const [resultadoModalOpen, setResultadoModalOpen] = useState(false);

  // ===== Determinar labels de entidad según tipo de documento =====
  const entidadLabels = useMemo(() => {
    switch (tipoDocumento) {
      case 'ENP':  return { desde: 'Proveedor', hasta: 'Almacén Destino' };
      case 'SAP':  return { desde: 'Almacén Origen', hasta: 'Suplidor' };
      case 'TRP':  return { desde: 'Almacén Origen', hasta: 'Almacén Destino' };
      case 'DVC':  return { desde: 'Proveedor', hasta: 'Almacén' };
      default:     return { desde: 'Desde', hasta: 'Hasta' };
    }
  }, [tipoDocumento]);

  // ===== Al cambiar tipo de documento =====
  const handleTipoDocumentoChange = (value: TipoDocInventario) => {
    setTipoDocumento(value);
    // Limpiar selecciones dependientes
    setSelectedConcepto(null);
    setConceptoSearchText('');
    setEntidadDesdeVal('');
    setEntidadHastaVal('');
    setDetalles([]);
    setFile(null);
    setValidationErrors(new Map());
    setCurrentStep(0);
    form.setFieldsValue({
      conceptoNombre: '',
      entidadDesde: undefined,
      entidadHasta: undefined,
    });
  };

  // ===== Cargar catálogos al montar =====
  useEffect(() => {
    setActiveModule('OImportarINV');
    setPageTitleOverride('Importar Inventario');

    importarInventarioApi.obtenerSuplidores(sucursalActiva)
      .then(setSuplidoresCache)
      .catch((err) => console.warn('Error al cargar suplidores cache', err));
    importarInventarioApi.obtenerAlmacenes(sucursalActiva)
      .then(setAlmacenesCache)
      .catch((err) => console.warn('Error al cargar almacenes cache', err));

    form.setFieldsValue({ fechaDocumento: dayjs() });

    return () => {
      resetToolbar();
      setPageTitleOverride('');
    };
  }, [setActiveModule, setPageTitleOverride, resetToolbar, sucursalActiva, form]);

  // ===== Handlers =====
  const handleCancelar = () => {
    if (saving) return;
    Modal.confirm({
      title: 'Cancelar',
      icon: <ExclamationCircleOutlined />,
      content: '¿Está seguro que desea cancelar? Se perderán los datos ingresados.',
      okText: 'Si, cancelar',
      cancelText: 'No, continuar',
      okButtonProps: { danger: true },
      onOk: () => navigate('/'),
    });
  };

  // ===== Concepto =====
  const handleConceptoSelect = (concepto: ConceptoDTO) => {
    setSelectedConcepto(concepto);
    setConceptoSearchText(`${concepto.codigo || ''} - ${toTitleCase(concepto.nombre)}`);

    // === ConfigurarMoneda ===
    const monedaObj = concepto.moneda || getMonedaSucursalActiva();
    form.setFieldsValue({
      conceptoNombre: concepto.nombre,
      moneda: monedaObj.nombre,
      tasa: (monedaObj as { tasa?: number }).tasa ?? 1,
    });

    // === NoImpuesto: si el concepto no acepta impuestos, limpiarlos ===
    const prevNoImpuesto = selectedConcepto?.noImpuesto;
    if (concepto.noImpuesto) {
      const hayImpuestos = detalles.some((d) => (d.porcentajeImpuesto || 0) > 0);
      if (hayImpuestos) {
        const backup = new Map<number, { impuestos: number; porcentajeImpuesto: number }>();
        detalles.forEach((d) => {
          if ((d.porcentajeImpuesto || 0) > 0) {
            backup.set(d.id, { impuestos: d.impuestos || 0, porcentajeImpuesto: d.porcentajeImpuesto || 0 });
          }
        });
        impuestosBackupRef.current = backup;
        message.warning('El Concepto no acepta Impuestos, por lo que serán eliminados.');
        setDetalles((prev) =>
          prev.map((d) => calcularFila({ ...d, porcentajeImpuesto: 0, impuestos: 0 }))
        );
      }
    } else if (prevNoImpuesto && !concepto.noImpuesto) {
      const backup = impuestosBackupRef.current;
      if (backup.size > 0) {
        setDetalles((prev) =>
          prev.map((d) => {
            const saved = backup.get(d.id);
            if (saved) {
              return calcularFila({ ...d, impuestos: saved.impuestos, porcentajeImpuesto: saved.porcentajeImpuesto });
            }
            return d;
          })
        );
        impuestosBackupRef.current = new Map();
      }
    }
  };

  const handleConceptoSearchClick = () => {
    setConceptoModalOpen(true);
  };

  // ===== Detalles =====
  const handleAgregarFila = () => {
    setDetalles((prev) => [{ ...filaVacia(), id: -(prev.length + 1) }, ...prev]);
  };

  const handleEliminarFila = (id: number) => {
    setDetalles((prev) => prev.filter((d) => d.id !== id));
  };

  const handleDetalleUpdate = (id: number, field: string, value: any) => {
    setDetalles((prev) =>
      prev.map((d) => (d.id !== id ? d : { ...d, [field]: value }))
    );
  };

  const handleDetalleCalculate = (id: number, field: string, value: any) => {
    setDetalles((prev) =>
      prev.map((d) => {
        if (d.id !== id) return d;
        const updated = { ...d, [field]: value };
        return calcularFila(updated);
      })
    );
  };

  // ===== Carga de CSV/Excel =====
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    const isExcel = file.name.endsWith('.xlsx');

    reader.onload = (evt) => {
      try {
        let parsed: DetalleImportarDTO[];

        if (isExcel) {
          const data = new Uint8Array(evt.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

          if (rows.length < 2) {
            message.warning('El archivo no contiene datos válidos.');
            return;
          }

          const headers = (rows[0] as string[]).map((h) => String(h).trim().toLowerCase());
          const idxCodigo = headers.indexOf('codigo');
          const idxArticulo = headers.indexOf('articulo');
          const idxRef = headers.indexOf('referencia');
          const idxCant = headers.indexOf('cantidad');
          const idxCosto = headers.indexOf('costo');
          const idxPctDesc = headers.indexOf('porcentajedescuento');
          const idxPctImp = headers.indexOf('porcentajeimpuesto');

          parsed = [];
          for (let i = 1; i < rows.length; i++) {
            const cols = rows[i].map((c: any) => String(c ?? '').trim());
            if (cols.every((c: string) => !c)) continue;

            const fila: DetalleImportarDTO = {
              ...filaVacia(),
              id: -i,
              codigo: idxCodigo >= 0 ? cols[idxCodigo] || '' : '',
              articulo: idxArticulo >= 0 ? cols[idxArticulo] || '' : '',
              referencia: idxRef >= 0 ? cols[idxRef] || '' : '',
              cantidad: idxCant >= 0 ? parseFloat(cols[idxCant]) || 0 : 0,
              costo: idxCosto >= 0 ? parseFloat(cols[idxCosto]) || 0 : 0,
              porcentajeDescuento: idxPctDesc >= 0 ? parseFloat(cols[idxPctDesc]) || 0 : 0,
              porcentajeImpuesto: idxPctImp >= 0 ? parseFloat(cols[idxPctImp]) || 0 : 0,
            };
            parsed.push(calcularFila(fila));
          }
        } else {
          const text = evt.target?.result as string;
          if (!text) {
            message.error('No se pudo leer el archivo');
            return;
          }
          parsed = parseCSV(text);
        }

        if (parsed.length === 0) {
          message.warning('El archivo no contiene datos válidos.');
          return;
        }

        setDetalles((prev) => {
          const maxId = prev.length > 0 ? Math.min(...prev.map((d) => d.id)) : 0;
          const nuevos = parsed.map((d, idx) => ({ ...d, id: maxId - 1 - idx }));
          return [...prev, ...nuevos];
        });
        setFile(file);
        message.success(`${parsed.length} filas cargadas desde ${isExcel ? 'Excel' : 'CSV'}`);
      } catch (err) {
        message.error('Error al leer el archivo. Verifique el formato.');
      }
    };

    reader.onerror = () => {
      message.error('Error al leer el archivo');
    };

    if (isExcel) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file, 'UTF-8');
    }

    // Resetear input para permitir recargar el mismo archivo
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // ===== Totales calculados con useMemo =====
  const totales = useMemo(() => ({
    subTotal: detalles.reduce((s, d) => s + (d.subTotal || 0), 0),
    descuento: detalles.reduce((s, d) => s + (d.descuento || 0), 0),
    impuestos: detalles.reduce((s, d) => s + (d.impuestos || 0), 0),
    total: detalles.reduce((s, d) => s + (d.total || 0), 0),
  }), [detalles]);

  const maximoDocumento = useMemo(() => {
    const valor = Math.floor(Number(maximoPorDocumento) || 0);
    return valor >= 1 ? Math.min(500, valor) : 500;
  }, [maximoPorDocumento]);

  const documentosACrear = useMemo(
    () => Math.max(1, Math.ceil(detalles.length / maximoDocumento)),
    [detalles.length, maximoDocumento]
  );

  // ===== Validación =====
  const validarFormulario = (): string | null => {
    if (!entidadDesdeVal) return `La entidad "${entidadLabels.desde}" es requerida`;
    if (!entidadHastaVal) return `La entidad "${entidadLabels.hasta}" es requerida`;
    if (detalles.length === 0) return 'Debe agregar al menos un detalle';
    if (!detalles.some((d) => (d.cantidad || 0) > 0)) return 'Debe tener al menos un detalle con cantidad > 0';
    return null;
  };

  // ===== Validación por fila =====
  const validationErrorsComputed = useMemo(() => {
    const errors = new Map<number, string[]>();
    detalles.forEach((d) => {
      const errs = validarFila(d);
      if (errs.length > 0) errors.set(d.id, errs);
    });
    return errors;
  }, [detalles]);

  // ===== Construir DTO según tipo =====
  const construirDTO = (detalles: DetalleImportarDTO[]): any => {
    const values = form.getFieldsValue(true);

    const fechaDoc = values.fechaDocumento
      ? (typeof values.fechaDocumento === 'object' && values.fechaDocumento.toDate
          ? toISOFormat(values.fechaDocumento.toDate())
          : values.fechaDocumento)
      : toISOFormat(new Date());

    const encabezadoBase = {
      id: 0,
      noDocumento: '',
      estado: 0,
      periodo: new Date().getMonth() + 1,
      referencia: '',
      ncf: '',
      nota: values.nota || '',
      tasa: 1,
      fechaDocumento: fechaDoc,
      documento: { codigo: tipoDocumento },
      noAplicar: true,
    };

    switch (tipoDocumento) {
      case 'ENP': {
        const suplidorSel = suplidoresCache.find((s) => s.codigo === entidadDesdeVal);
        const almacenSel = almacenesCache.find((a) => a.codigo === entidadHastaVal);
        return {
          ...encabezadoBase,
          tipoDocumento: 0,
          ncfModificado: '',
          diasCredito: 0,
          retenciones: 0,
          subTotal: detalles.reduce((s, d) => s + (d.subTotal || 0), 0),
          descuento: detalles.reduce((s, d) => s + (d.descuento || 0), 0),
          impuestos: detalles.reduce((s, d) => s + (d.impuestos || 0), 0),
          total: detalles.reduce((s, d) => s + (d.total || 0), 0),
          concepto: selectedConcepto || { nombre: '', codigo: '' },
          suplidor: suplidorSel || { nombre: '', codigo: '', identificacion: '' },
          almacen: almacenSel || { nombre: '', codigo: '' },
          entidad: suplidorSel
            ? { nombre: suplidorSel.nombre, codigo: suplidorSel.codigo, identificacion: suplidorSel.identificacion || '', telefono: suplidorSel.telefono, direccion: suplidorSel.direccion }
            : { nombre: '', codigo: '', identificacion: '' },
          moneda: getMonedaSucursalActiva(),
          sucursal: (() => {
            const sucActual = useAuthStore.getState().sucursalesPermitidas
              .find(s => s.sucursal === sucursalActiva);
            return sucActual
              ? { nombre: sucActual.nombre, codigo: String(sucActual.sucursal), identificacion: '' }
              : { nombre: '', codigo: '', identificacion: '' };
          })(),
          ordenCompra: { id: 0, noDocumento: '' },
          detalles: detalles.map((d) => ({
            id: d.id,
            codigo: d.codigo,
            articulo: d.articulo,
            referencia: d.referencia,
            cantidad: d.cantidad || 0,
            costo: d.costo || 0,
            precio: d.costo || 0,
            subTotal: d.subTotal || 0,
            descuento: d.descuento || 0,
            porcentajeDescuento: d.porcentajeDescuento || 0,
            impuestos: d.impuestos || 0,
            porcentajeImpuesto: d.porcentajeImpuesto || 0,
            total: d.total || 0,
            tipoArticulo: d.tipoArticulo || 'Producto',
            flete: 0,
            costoActual: 0,
            ajustado: false,
            cantidadBonificable: 0,
          } as DetalleEntradaAlmacenDTO)),
          asientos: [],
          logs: [],
        } as unknown as EntradaAlmacenDTO;
      }

      case 'SAP': {
        const almacenSel = almacenesCache.find((a) => a.codigo === entidadDesdeVal);
        const suplidorSel = suplidoresCache.find((s) => s.codigo === entidadHastaVal);
        return {
          ...encabezadoBase,
          fechaRecibo: undefined,
          subTotal: detalles.reduce((s, d) => s + (d.subTotal || 0), 0),
          descuento: detalles.reduce((s, d) => s + (d.descuento || 0), 0),
          impuestos: detalles.reduce((s, d) => s + (d.impuestos || 0), 0),
          total: detalles.reduce((s, d) => s + (d.total || 0), 0),
          concepto: selectedConcepto || { nombre: '', codigo: '' },
          almacen: almacenSel || { nombre: '', codigo: '' },
          suplidor: suplidorSel || { nombre: entidadHastaVal || '', codigo: '', identificacion: '' },
          entidad: suplidorSel
            ? { nombre: suplidorSel.nombre, codigo: suplidorSel.codigo, identificacion: suplidorSel.identificacion || '' }
            : { nombre: entidadHastaVal || '', codigo: '', identificacion: '' },
          moneda: getMonedaSucursalActiva(),
          detalles: detalles.map((d) => ({
            id: d.id,
            codigo: d.codigo,
            articulo: d.articulo,
            referencia: d.referencia,
            cantidad: d.cantidad || 0,
            costo: d.costo || 0,
            subTotal: d.subTotal || 0,
            porcentajeDescuento: d.porcentajeDescuento || 0,
            descuento: d.descuento || 0,
            porcentajeImpuesto: d.porcentajeImpuesto || 0,
            impuestos: d.impuestos || 0,
            total: d.total || 0,
            tipoArticulo: d.tipoArticulo || 'Producto',
          } as DetalleSalidaAlmacenDTO)),
          asientos: [],
          logs: [],
        } as unknown as SalidaAlmacenFullDTO;
      }

      case 'TRP': {
        const almacenOrigenSel = almacenesCache.find((a) => a.codigo === entidadDesdeVal);
        const almacenDestinoSel = almacenesCache.find((a) => a.codigo === entidadHastaVal);
        return {
          ...encabezadoBase,
          respetarCostoPlantilla: true,
          subTotal: detalles.reduce((s, d) => s + (d.subTotal || 0), 0),
          total: detalles.reduce((s, d) => s + (d.total || 0), 0),
          concepto: selectedConcepto || { nombre: '', codigo: '' },
          almacen: almacenOrigenSel || { nombre: '', codigo: '' },
          almacenDestino: almacenDestinoSel || { nombre: '', codigo: '' },
          moneda: getMonedaSucursalActiva(),
          detalles: detalles.map((d) => ({
            id: d.id,
            codigo: d.codigo,
            articulo: d.articulo,
            referencia: d.referencia,
            cantidad: d.cantidad || 0,
            costo: d.costo || 0,
            precio: d.costo || 0,
            subTotal: d.subTotal || 0,
            total: d.total || 0,
            tipoArticulo: d.tipoArticulo || 'Producto',
          } as DetalleTransferenciaAlmacenDTO)),
          asientos: [],
          logs: [],
        } as unknown as TransferenciaAlmacenFullDTO;
      }

      case 'DVC': {
        const suplidorSel = suplidoresCache.find((s) => s.codigo === entidadDesdeVal);
        const almacenSel = almacenesCache.find((a) => a.codigo === entidadHastaVal);
        return {
          ...encabezadoBase,
          subTotal: detalles.reduce((s, d) => s + (d.subTotal || 0), 0),
          descuento: detalles.reduce((s, d) => s + (d.descuento || 0), 0),
          impuestos: detalles.reduce((s, d) => s + (d.impuestos || 0), 0),
          total: detalles.reduce((s, d) => s + (d.total || 0), 0),
          concepto: selectedConcepto || { nombre: '', codigo: '' },
          almacen: almacenSel || { nombre: '', codigo: '' },
          suplidor: suplidorSel || { nombre: '', codigo: '', identificacion: '' },
          entidad: suplidorSel
            ? { nombre: suplidorSel.nombre, codigo: suplidorSel.codigo, identificacion: suplidorSel.identificacion || '', telefono: suplidorSel.telefono, direccion: suplidorSel.direccion }
            : { nombre: '', codigo: '', identificacion: '' },
          tipo: null,
          entrada: null,
          moneda: getMonedaSucursalActiva(),
          detalles: detalles.map((d) => ({
            id: d.id,
            codigo: d.codigo,
            articulo: d.articulo,
            referencia: d.referencia,
            cantidad: d.cantidad || 0,
            devuelto: 0,
            costo: d.costo || 0,
            subTotal: d.subTotal || 0,
            porcentajeDescuento: d.porcentajeDescuento || 0,
            descuento: d.descuento || 0,
            impuestos: d.impuestos || 0,
            total: d.total || 0,
            tipoArticulo: d.tipoArticulo || 'Producto',
            nota: '',
          } as DetalleDevolucionCompraDTO)),
          asientos: [],
          logs: [],
        } as unknown as DevolucionCompraFullDTO;
      }

      default:
        throw new Error(`Tipo de documento no soportado: ${tipoDocumento}`);
    }
  };

// ===== Guardar =====
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);

  const handleGuardar = async () => {
    const error = validarFormulario();
    if (error) {
      message.error(error);
      return;
    }
    setConfirmModalOpen(true);
  };

  const crearDocumento = async (dto: any): Promise<any> => {
    switch (tipoDocumento) {
      case 'ENP':
        return entradaAlmacenApi.crear(sucursalActiva, dto);
      case 'SAP':
        return salidaAlmacenApi.crear(sucursalActiva, dto);
      case 'TRP':
        return transferenciaAlmacenApi.crear(sucursalActiva, dto);
      case 'DVC':
        return devolucionCompraApi.crear(sucursalActiva, dto);
      default:
        throw new Error(`Tipo de documento no soportado: ${tipoDocumento}`);
    }
  };

  const handleConfirmarGuardar = async () => {
    if (saving) return;
    setConfirmModalOpen(false);
    setSaving(true);
    setErrorCreacion(null);
    setDocumentosCreados([]);

    const bloques = dividirEnBloques(detalles, maximoDocumento);
    const creados: { id: number; noDocumento?: string; lineas: number }[] = [];
    const key = 'importarInventario';
    let indiceFallido = 0;

    setDocumentosPlanificados(bloques.length);

    try {
      for (let i = 0; i < bloques.length; i++) {
        indiceFallido = i;
        message.loading({
          content: `Creando documento ${i + 1} de ${bloques.length}...`,
          key,
          duration: 0,
        });

        const dto = construirDTO(bloques[i]);
        const result = await crearDocumento(dto);
        creados.push({ id: result.id, noDocumento: result.noDocumento, lineas: bloques[i].length });
      }

      message.success({
        content: `${creados.length} documento(s) creado(s) correctamente`,
        key,
        duration: 3,
      });
      setDocumentosCreados(creados);
      setResultadoModalOpen(true);
      setDetalles([]);
      setFile(null);
      setValidationErrors(new Map());
      setCurrentStep(0);
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al guardar');
      message.error({ content: msg, key, duration: 5 });
      setErrorCreacion(msg);
      setDocumentosCreados(creados);
      setDetalles(bloques.slice(indiceFallido).flat());
      setResultadoModalOpen(true);
    } finally {
      setSaving(false);
    }
  };

  // ===== Toolbar con Steps =====
  const pasosValidos = [
    true, // Cargar
    !!file, // Validar
    !!file && validationErrorsComputed.size === 0, // Completar documento
    !!file && validationErrorsComputed.size === 0 && detalles.length > 0, // Confirmar
  ];

  const renderSteps = () => (
    <div style={{ marginBottom: 16 }}>
      <Steps
        current={currentStep}
        onChange={(s) => {
          if (saving) return;
          if (s < currentStep || pasosValidos[s]) setCurrentStep(s);
        }}
        size="small"
        items={PASOS.map((label, i) => ({
          title: label,
          status: i < currentStep ? 'finish' : i === currentStep ? 'process' : 'wait',
        }))}
      />
    </div>
  );

  const renderToolbar = () => (
    <div style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <Button icon={<DownloadOutlined />} onClick={() => handleDescargarPlantilla(tipoDocumento)}>
        Descargar plantilla
      </Button>
      <div style={{ flex: 1 }} />
      <Button
        disabled={currentStep === 0 || saving}
        onClick={() => setCurrentStep((s) => Math.max(0, s - 1))}
      >
        Atrás
      </Button>
      {currentStep < 3 && (
        <Button
          type="primary"
          disabled={(currentStep === 0 && !file) || saving}
          onClick={() => {
            if (saving) return;
            if (currentStep === 0 && file) setCurrentStep(1);
            if (currentStep === 1 && validationErrorsComputed.size === 0) setCurrentStep(2);
            if (currentStep === 2) setCurrentStep(3);
          }}
        >
          Siguiente
        </Button>
      )}
      {currentStep === 3 && (
        <Button type="primary" icon={<SaveOutlined />} onClick={handleGuardar} loading={saving} disabled={saving}>
          Confirmar y Guardar
        </Button>
      )}
      <Button icon={<CloseOutlined />} onClick={handleCancelar} disabled={saving}>
        Cancelar
      </Button>
    </div>
  );

  // ===== Columnas de detalles =====
  const detalleColumns = [
    {
      title: 'Código',
      dataIndex: 'codigo',
      key: 'codigo',
      width: 120,
      render: (_: any, record: DetalleImportarDTO) => (
        <div style={{ fontSize: 13 }}>{record.codigo}</div>
      ),
    },
    {
      title: 'Artículo',
      dataIndex: 'articulo',
      key: 'articulo',
      ellipsis: true,
      render: (_: any, record: DetalleImportarDTO) => toTitleCase(record.articulo),
    },
    {
      title: 'Cantidad',
      dataIndex: 'cantidad',
      key: 'cantidad',
      width: 100,
      align: 'right' as const,
      render: (_: any, record: DetalleImportarDTO) => (
        <InputNumber
          size="small"
          style={{ width: '100%' }}
          min={0}
          step={0.01}
          precision={2}
          value={record.cantidad}
          onChange={(val) => handleDetalleUpdate(record.id, 'cantidad', val || 0)}
          onBlur={() => handleDetalleCalculate(record.id, 'cantidad', record.cantidad || 0)}
          onPressEnter={() => handleDetalleCalculate(record.id, 'cantidad', record.cantidad || 0)}
        />
      ),
    },
    {
      title: 'Costo',
      dataIndex: 'costo',
      key: 'costo',
      width: 110,
      align: 'right' as const,
      responsive: ['sm' as const, 'md' as const, 'lg' as const],
      render: (_: any, record: DetalleImportarDTO) => (
        <InputNumber
          size="small"
          style={{ width: '100%' }}
          min={0}
          step={0.01}
          precision={2}
          value={record.costo}
          onChange={(val) => handleDetalleUpdate(record.id, 'costo', val || 0)}
          onBlur={() => handleDetalleCalculate(record.id, 'costo', record.costo || 0)}
          onPressEnter={() => handleDetalleCalculate(record.id, 'costo', record.costo || 0)}
        />
      ),
    },
    {
      title: 'Desc %',
      key: 'descuento',
      width: 100,
      align: 'right' as const,
      render: (_: any, record: DetalleImportarDTO) => (
        <div>
          <InputNumber
            size="small"
            style={{ width: '100%' }}
            min={0}
            max={100}
            step={0.01}
            precision={2}
            value={record.porcentajeDescuento}
            onChange={(val) => handleDetalleUpdate(record.id, 'porcentajeDescuento', val || 0)}
            onBlur={() => handleDetalleCalculate(record.id, 'porcentajeDescuento', record.porcentajeDescuento || 0)}
            onPressEnter={() => handleDetalleCalculate(record.id, 'porcentajeDescuento', record.porcentajeDescuento || 0)}
            addonAfter="%"
          />
        </div>
      ),
    },
    {
      title: 'Imp %',
      key: 'impuestos',
      width: 100,
      align: 'right' as const,
      render: (_: any, record: DetalleImportarDTO) => (
        <div>
          <InputNumber
            size="small"
            style={{ width: '100%' }}
            min={0}
            max={100}
            step={0.01}
            precision={2}
            value={record.porcentajeImpuesto}
            onChange={(val) => handleDetalleUpdate(record.id, 'porcentajeImpuesto', val || 0)}
            onBlur={() => handleDetalleCalculate(record.id, 'porcentajeImpuesto', record.porcentajeImpuesto || 0)}
            onPressEnter={() => handleDetalleCalculate(record.id, 'porcentajeImpuesto', record.porcentajeImpuesto || 0)}
            addonAfter="%"
          />
        </div>
      ),
    },
    {
      title: 'SubTotal',
      dataIndex: 'subTotal',
      key: 'subTotal',
      width: 110,
      align: 'right' as const,
      responsive: ['md' as const, 'lg' as const],
      render: (_: any, record: DetalleImportarDTO) => (
        <Text>{formatNumber(record.subTotal || 0)}</Text>
      ),
    },
    {
      title: 'Total',
      dataIndex: 'total',
      key: 'total',
      width: 110,
      align: 'right' as const,
      render: (_: any, record: DetalleImportarDTO) => (
        <Text strong>{formatNumber(record.total || 0)}</Text>
      ),
    },
    {
      title: '',
      key: 'acciones',
      width: 50,
      render: (_: any, record: DetalleImportarDTO) => (
        <Button
          type="text"
          danger
          size="small"
          icon={<DeleteOutlined />}
          onClick={() => handleEliminarFila(record.id)}
        />
      ),
    },
  ];

  // ===== Opciones para entidad Desde/Hasta según tipo =====
  const opcionesDesde = useMemo(() => {
    if (tipoDocumento === 'ENP' || tipoDocumento === 'DVC') {
      return suplidoresCache.map((s) => ({
        value: s.codigo,
        label: `${toTitleCase(s.nombre)}${s.identificacion ? ` (${s.identificacion})` : ''}`,
      }));
    }
    // TRP, SAP: desde = Almacén
    return almacenesCache.map((a) => ({
      value: a.codigo,
      label: toTitleCase(a.nombre),
    }));
  }, [tipoDocumento, suplidoresCache, almacenesCache]);

  const opcionesHasta = useMemo(() => {
    if (tipoDocumento === 'SAP') {
      return suplidoresCache.map((s) => ({
        value: s.codigo,
        label: `${toTitleCase(s.nombre)}${s.identificacion ? ` (${s.identificacion})` : ''}`,
      }));
    }
    // ENP, DVC, TRP: hasta = Almacén
    return almacenesCache.map((a) => ({
      value: a.codigo,
      label: toTitleCase(a.nombre),
    }));
  }, [tipoDocumento, almacenesCache, suplidoresCache]);

  // ===== Encabezado del formulario =====
  const renderEncabezado = () => (
    <Card className="paces-card" size="small" title="Datos del Documento" style={{ marginBottom: 16 }}>
      <Form form={form} layout="vertical" size="small" style={{ paddingTop: 24 }}>
        <Row gutter={[16, 24]}>
          {/* Fila 1: Tipo Documento */}
          <Col xs={24} sm={12} lg={8}>
            <Form.Item label="Tipo Documento" required style={{ marginBottom: 0 }}>
              <Select
                value={tipoDocumento}
                onChange={handleTipoDocumentoChange}
                options={[
                  { value: 'ENP', label: 'Entrada de Almacén (ENP)' },
                  { value: 'SAP', label: 'Salida de Almacén (SAP)' },
                  { value: 'TRP', label: 'Transferencia (TRP)' },
                  { value: 'DVC', label: 'Devolución Compra (DVC)' },
                ]}
              />
            </Form.Item>
          </Col>

          {/* Fila 1: Concepto */}
          <Col xs={24} sm={12} lg={16}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 0 }}>
              <div style={{ flex: 1 }}>
                <Form.Item label="Concepto" style={{ marginBottom: 0 }}>
                  <Input
                    placeholder="Buscar concepto..."
                    value={conceptoSearchText}
                    readOnly
                    style={{ cursor: 'pointer' }}
                    onClick={handleConceptoSearchClick}
                  />
                </Form.Item>
              </div>
              <Button icon={<SearchOutlined />} onClick={handleConceptoSearchClick} />
            </div>
            <Form.Item name="conceptoNombre" hidden><Input /></Form.Item>
            <ConceptoInfoLabel concepto={selectedConcepto} />
          </Col>

          {/* Fila 2: Entidad Desde */}
          <Col xs={24} sm={12} lg={8}>
            <Form.Item label={entidadLabels.desde} required style={{ marginBottom: 0 }}>
              {tipoDocumento === 'SAP' || tipoDocumento === 'TRP' ? (
                <Select
                  value={entidadDesdeVal || undefined}
                  onChange={setEntidadDesdeVal}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder={`Seleccionar ${entidadLabels.desde}`}
                  options={opcionesDesde}
                />
              ) : (
                <Select
                  value={entidadDesdeVal || undefined}
                  onChange={setEntidadDesdeVal}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder={`Seleccionar ${entidadLabels.desde}`}
                  options={opcionesDesde}
                />
              )}
            </Form.Item>
          </Col>

          {/* Fila 2: Entidad Hasta */}
          <Col xs={24} sm={12} lg={8}>
            <Form.Item label={entidadLabels.hasta} required style={{ marginBottom: 0 }}>
              <Select
                value={entidadHastaVal || undefined}
                onChange={setEntidadHastaVal}
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder={`Seleccionar ${entidadLabels.hasta}`}
                options={opcionesHasta}
              />
            </Form.Item>
          </Col>

          {/* Fila 2: Fecha */}
          <Col xs={24} sm={12} lg={8}>
            <Form.Item name="fechaDocumento" label="Fecha" required style={{ marginBottom: 0 }}>
              <DatePicker style={{ width: '100%' }}
                disabledDate={(current) => {
                  if (!current) return false;
                  const cierre = fechasCierre?.[sucursalActiva];
                  if (cierre && !current.isAfter(dayjs(cierre).startOf('day'), 'day')) return true;
                  const cierreInv = fechasCierreInv?.[sucursalActiva];
                  if (cierreInv && !current.isAfter(dayjs(cierreInv).startOf('day'), 'day')) return true;
                  return false;
                }} />
            </Form.Item>
          </Col>

          {/* Fila 3: Máximo por documento */}
          <Col xs={24} sm={12} lg={8}>
            <Form.Item label="Máximo de productos por documento" required style={{ marginBottom: 0 }}>
              <InputNumber
                style={{ width: '100%' }}
                min={1}
                max={500}
                precision={0}
                value={maximoPorDocumento ?? undefined}
                onChange={(val) => setMaximoPorDocumento(val ?? null)}
                addonAfter="máx. 500"
              />
            </Form.Item>
          </Col>

          {/* Fila 3: Nota */}
          <Col xs={24}>
            <Form.Item name="nota" label="Nota" style={{ marginBottom: 0 }}>
              <TextArea rows={3} autoSize={{ minRows: 3, maxRows: 8 }} maxLength={500} showCount placeholder="Nota opcional del documento..." />
            </Form.Item>
          </Col>
        </Row>
      </Form>
    </Card>
  );

  // ===== Render por paso =====
  const renderStepCargar = () => (
    <div>
      <Card className="paces-card" size="small" title="Cargar Archivo" style={{ marginBottom: 16 }}>
        <div style={{ padding: 16 }}>
          <div style={{ marginBottom: 16 }}>
            <Form form={form} layout="vertical" size="small">
              <Row gutter={[16, 24]}>
                <Col xs={24} sm={12} lg={8}>
                  <Form.Item label="Tipo Documento" required style={{ marginBottom: 0 }}>
                    <Select
                      value={tipoDocumento}
                      onChange={handleTipoDocumentoChange}
                      options={[
                        { value: 'ENP', label: 'Entrada de Almacén (ENP)' },
                        { value: 'SAP', label: 'Salida de Almacén (SAP)' },
                        { value: 'TRP', label: 'Transferencia (TRP)' },
                        { value: 'DVC', label: 'Devolución Compra (DVC)' },
                      ]}
                    />
                  </Form.Item>
                </Col>
              </Row>
            </Form>
          </div>

          {!file && (
            <div style={{ border: '2px dashed #d9d9d9', borderRadius: 8, padding: 24, textAlign: 'center', cursor: 'pointer', transition: 'all 0.3s', background: '#fafafa' }} onClick={() => fileInputRef.current?.click()}>
              <UploadOutlined style={{ fontSize: 32, color: '#556ee6', marginBottom: 8 }} />
              <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 4 }}>Arrastrar y soltar archivo CSV/Excel</div>
              <div style={{ fontSize: 12, color: '#999' }}>o haga clic para seleccionar</div>
            </div>
          )}
          <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
            Formato CSV: codigo,articulo,referencia,cantidad,costo,porcentajedescuento,porcentajeimpuesto
          </Text>
          <input
            type="file"
            accept=".csv,.txt,.xlsx"
            ref={fileInputRef}
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />
        </div>
      </Card>

      {detalles.length > 0 && (
        <Card className="paces-card" size="small" title={`Detalles Cargados (${detalles.length})`} style={{ marginBottom: 16 }}>
          <Table
            dataSource={detalles}
            columns={detalleColumns}
            rowKey="id"
            size="small"
            pagination={{ defaultPageSize: 50, pageSizeOptions: [25, 50, 100], showSizeChanger: true, showTotal: (t) => `${t} registros` }}
            scroll={{ x: 1000 }}
          />
        </Card>
      )}
    </div>
  );

  const renderStepValidar = () => (
    <div>
      {validationErrorsComputed.size > 0 && (
        <Card className="paces-card" size="small" title={`Errores de Validación (${validationErrorsComputed.size} filas)`} style={{ marginBottom: 16, borderColor: '#ff4d4f' }}>
          <div style={{ padding: 16 }}>
            {Array.from(validationErrorsComputed.entries()).slice(0, 100).map(([rowId, errors]) => (
              <Alert
                key={rowId}
                type="error"
                message={`Fila ${detalles.findIndex((d) => d.id === rowId) + 1}`}
                description={errors.join('; ')}
                style={{ marginBottom: 8 }}
                closable={false}
              />
            ))}
            {validationErrorsComputed.size > 100 && (
              <Text type="secondary">
                Mostrando las primeras 100 filas con errores de {validationErrorsComputed.size}.
              </Text>
            )}
          </div>
        </Card>
      )}

      <Card className="paces-card" size="small" title={`Detalles (${detalles.length})`} style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Space>
            <Button type="dashed" icon={<PlusOutlined />} onClick={handleAgregarFila}>
              Agregar fila
            </Button>
            <Button icon={<UploadOutlined />} onClick={() => fileInputRef.current?.click()}>
              Cargar archivo
            </Button>
          </Space>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Formato CSV: codigo,articulo,referencia,cantidad,costo,porcentajedescuento,porcentajeimpuesto
          </Text>
        </div>

        <Table
          dataSource={detalles}
          columns={detalleColumns}
          rowKey="id"
          size="small"
          pagination={{ defaultPageSize: 50, pageSizeOptions: [25, 50, 100], showSizeChanger: true, showTotal: (t) => `${t} registros` }}
          scroll={{ x: 1000 }}
        />
      </Card>
    </div>
  );

  const renderStepCompletar = () => (
    <div>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} lg={16}>{renderEncabezado()}</Col>
        <Col xs={24} lg={8}>
          <TotalesCard
            subTotal={totales.subTotal}
            descuento={totales.descuento}
            impuestos={totales.impuestos}
            total={totales.total}
            monedaSimbolo={selectedConcepto?.moneda?.simbolo || monedaDefault.simbolo}
            monedaNombre={selectedConcepto?.moneda?.nombre || monedaDefault.nombre}
            tasa={1}
          />
        </Col>
      </Row>

      <Card className="paces-card" size="small" title={`Detalles (${detalles.length})`} style={{ marginBottom: 16 }}>
        <Table
          dataSource={detalles}
          columns={detalleColumns}
          rowKey="id"
          size="small"
          pagination={{ defaultPageSize: 50, pageSizeOptions: [25, 50, 100], showSizeChanger: true, showTotal: (t) => `${t} registros` }}
          scroll={{ x: 1000 }}
        />
      </Card>
    </div>
  );

  const renderStepConfirmar = () => (
    <div>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} lg={16}>
          <Card className="paces-card" size="small" title="Resumen del Documento" style={{ marginBottom: 16 }}>
            <Descriptions size="small" column={2} layout="horizontal">
              <Descriptions.Item label="Tipo Documento">{TIPO_DOC_LABELS[tipoDocumento]}</Descriptions.Item>
              <Descriptions.Item label="Concepto">{selectedConcepto?.nombre || '(Sin concepto)'}</Descriptions.Item>
              <Descriptions.Item label={entidadLabels.desde}>
                {entidadDesdeVal ? (opcionesDesde.find((o) => o.value === entidadDesdeVal)?.label || entidadDesdeVal) : '-'}
              </Descriptions.Item>
              <Descriptions.Item label={entidadLabels.hasta}>
                {entidadHastaVal ? (opcionesHasta.find((o) => o.value === entidadHastaVal)?.label || entidadHastaVal) : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Fecha">{form.getFieldValue('fechaDocumento')?.format('DD/MM/YYYY') || '-'}</Descriptions.Item>
              <Descriptions.Item label="Filas">{detalles.length}</Descriptions.Item>
              <Descriptions.Item label="Documentos a crear">{documentosACrear}</Descriptions.Item>
              <Descriptions.Item label="Máximo por documento">{maximoDocumento}</Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <TotalesCard
            subTotal={totales.subTotal}
            descuento={totales.descuento}
            impuestos={totales.impuestos}
            total={totales.total}
            monedaSimbolo={selectedConcepto?.moneda?.simbolo || monedaDefault.simbolo}
            monedaNombre={selectedConcepto?.moneda?.nombre || monedaDefault.nombre}
            tasa={1}
          />
        </Col>
      </Row>

      <Card className="paces-card" size="small" title={`Detalles (${detalles.length})`} style={{ marginBottom: 16 }}>
        <Table
          dataSource={detalles}
          columns={detalleColumns}
          rowKey="id"
          size="small"
          pagination={{ defaultPageSize: 50, pageSizeOptions: [25, 50, 100], showSizeChanger: true, showTotal: (t) => `${t} registros` }}
          scroll={{ x: 1000 }}
        />
      </Card>
    </div>
  );

  return (
    <div>
      {renderSteps()}
      {renderToolbar()}

      <BuscarConceptoModal
        open={conceptoModalOpen}
        onClose={() => setConceptoModalOpen(false)}
        onSelect={handleConceptoSelect}
        sucursal={sucursalActiva}
        documento={tipoDocumento}
      />

      <Modal
        open={confirmModalOpen}
        onOk={handleConfirmarGuardar}
        onCancel={() => { if (!saving) setConfirmModalOpen(false); }}
        title="Confirmar Guardado"
        okText="Sí, guardar"
        cancelText="Cancelar"
        okButtonProps={{ danger: false, loading: saving, disabled: saving }}
        cancelButtonProps={{ disabled: saving }}
        width={500}
      >
        <p>
          ¿Confirma la creación de <strong>{documentosACrear}</strong> documento(s){' '}
          <strong>{TIPO_DOC_LABELS[tipoDocumento]}</strong>?
        </p>
        <p style={{ color: '#999', marginTop: 8 }}>
          Se crearán {detalles.length} líneas en {documentosACrear} documento(s) de hasta{' '}
          {maximoDocumento} líneas cada uno.
        </p>
      </Modal>

      <Modal
        open={resultadoModalOpen}
        onCancel={() => { if (!saving) setResultadoModalOpen(false); }}
        title={errorCreacion ? 'Importación incompleta' : 'Documentos creados'}
        width={560}
        footer={[
          <Button
            key="listado"
            onClick={() => {
              setResultadoModalOpen(false);
              navigate(TIPO_DOC_ROUTES[tipoDocumento].replace(/\/$/, ''));
            }}
          >
            Ir al listado
          </Button>,
          <Button key="cerrar" type="primary" onClick={() => setResultadoModalOpen(false)}>
            Cerrar
          </Button>,
        ]}
      >
        {errorCreacion && (
          <Alert
            type="error"
            showIcon
            message="Se detuvo la creación de documentos"
            description={errorCreacion}
            style={{ marginBottom: 12 }}
          />
        )}

        <p style={{ marginBottom: 8 }}>
          Documentos creados: {documentosCreados.length}
          {errorCreacion ? ` de ${documentosPlanificados}` : ''}
        </p>

        {documentosCreados.length > 0 ? (
          <Table
            dataSource={documentosCreados}
            rowKey="id"
            size="small"
            style={{ marginTop: 8 }}
            columns={[
              {
                title: 'Documento',
                dataIndex: 'noDocumento',
                key: 'noDocumento',
                render: (_: unknown, doc) => (
                  <a onClick={() => navigate(`${TIPO_DOC_ROUTES[tipoDocumento]}${doc.id}`)}>
                    {doc.noDocumento || `#${doc.id}`}
                  </a>
                ),
              },
              {
                title: 'Líneas',
                dataIndex: 'lineas',
                key: 'lineas',
                width: 110,
                align: 'right',
                render: (lineas: number) => <Text type="secondary">{lineas} líneas</Text>,
              },
            ]}
            pagination={{
              defaultPageSize: 10,
              pageSizeOptions: [10, 25, 50],
              showSizeChanger: true,
              showTotal: (t) => `${t} documentos`,
            }}
          />
        ) : (
          !errorCreacion && <p>No se creó ningún documento.</p>
        )}
      </Modal>

      {currentStep === 0 && renderStepCargar()}
      {currentStep === 1 && renderStepValidar()}
      {currentStep === 2 && renderStepCompletar()}
      {currentStep === 3 && renderStepConfirmar()}
    </div>
  );
};

export default ImportarInventario;
