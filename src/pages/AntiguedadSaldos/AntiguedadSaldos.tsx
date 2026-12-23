import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  Card, Table, Input, Select, Button, Typography, message, Spin, DatePicker, Checkbox,
  Modal, Space, Row, Col, Empty, Tabs,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  SearchOutlined, ReloadOutlined, PrinterOutlined, DownloadOutlined, CloseOutlined, EyeOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import FechaColumnCell from '../../components/FechaColumnCell';
import { antiguedadSaldosApi } from '../../api/antiguedadSaldosApi';
import { conceptosApi } from '../../api/conceptosApi';
import { proveedorApi } from '../../api/proveedorApi';
import { clienteApi } from '../../api/clienteApi';
import { facturaClienteApi } from '../../api/facturaClienteApi';
import { facturaPOSApi } from '../../api/facturaPOSApi';
import CobrosMinimal from '../../components/CobrosCard/CobrosMinimal';
import type { CobroDTO } from '../../types/facturaPOS';
import { getMonedaSucursalActiva } from '../../utils/moneda';
import { toTitleCase, formatCurrency } from '../../utils/formats';
import ToolbarAcciones from '../../components/ToolbarAcciones';
import { exportToExcel, getCompanyName } from '../../utils/exportToExcel';
import type { TransaccionBalanceDTO, ResumenAgingDTO, CategoriaEntidadDTO } from '../../types/antiguedadSaldos';
import type { SuplidorDTO, CompaniaDTO } from '../../types/entradaAlmacen';
import type { ClienteDTO } from '../../types/facturacion';

const { Text } = Typography;

/* ───── Helpers de formato ───── */

function formatDate(val: string): string {
  if (!val) return '';
  const d = dayjs(val);
  if (!d.isValid()) return val;
  return d.format('DD/MM/YYYY');
}

function formatDateParam(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${y}${m}${day}${hh}${mm}${ss}`;
}

/* ───── Helpers de aging ───── */

interface AgingValues {
  monto0_30: number;
  monto31_60: number;
  monto61_90: number;
  monto91_120: number;
  montoMas120: number;
}

const FILAS_POR_PAGINA = 25;

const TIPOS_CON_COBROS = ['FAC', 'PV', 'PVC'];

/* ───── Componente principal ───── */

const AntiguedadSaldos: React.FC<{ tipoEntidad: string }> = ({ tipoEntidad }) => {
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const updateToolbar = useUIStore((s) => s.updateToolbar);
  const resetToolbar = useUIStore((s) => s.resetToolbar);

  const esCxP = tipoEntidad === 'SUP';
  const titulo = esCxP ? 'Antigüedad de Saldos - CxP' : 'Antigüedad de Saldos - CxC';
  const codigoPantalla = esCxP ? 'RAntiguedadCXP' : 'RAntiguedaCXC';
  const entidadLabel = esCxP ? 'Suplidor' : 'Cliente';

  /* ───── Estados ───── */

  // Filtros
  const [fechaHasta, setFechaHasta] = useState<dayjs.Dayjs>(dayjs());
  const [codEntidad, setCodEntidad] = useState<string>('');
  const [nomEntidad, setNomEntidad] = useState<string>('');
  const [codCategoria, setCodCategoria] = useState<string>('');
  const [nomCategoria, setNomCategoria] = useState<string>('');
  const [detallado, setDetallado] = useState<boolean>(true);
  const [searchParams] = useSearchParams();

  // Datos
  const [data, setData] = useState<TransaccionBalanceDTO[]>([]);
  const [loading, setLoading] = useState(false);

  // Impresión PDF
  const [imprimiendo, setImprimiendo] = useState(false);

  // Búsqueda y paginación
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(FILAS_POR_PAGINA);

  // Modal de búsqueda de entidad
  const [modalEntidadAbierto, setModalEntidadAbierto] = useState(false);
  const [entidades, setEntidades] = useState<(SuplidorDTO | ClienteDTO)[]>([]);
  const [entidadesOrig, setEntidadesOrig] = useState<(SuplidorDTO | ClienteDTO)[]>([]);
  const [buscandoEntidad, setBuscandoEntidad] = useState(false);
  const [_searchEntidad, setSearchEntidad] = useState('');
  const [tabActiva, setTabActiva] = useState<'activos' | 'inactivos'>('activos');

  // Modal de búsqueda de categoría
  const [modalCategoriaAbierto, setModalCategoriaAbierto] = useState(false);
  const [categorias, setCategorias] = useState<CategoriaEntidadDTO[]>([]);
  const [categoriasOrig, setCategoriasOrig] = useState<CategoriaEntidadDTO[]>([]);
  const [buscandoCategoria, setBuscandoCategoria] = useState(false);
  const [_searchCategoria, setSearchCategoria] = useState('');
  // Modal de búsqueda de sucursal/compañía
  const [modalSucursalAbierto, setModalSucursalAbierto] = useState(false);
  const [sucursales, setSucursales] = useState<CompaniaDTO[]>([]);
  const [sucursalesOrig, setSucursalesOrig] = useState<CompaniaDTO[]>([]);
  const [buscandoSucursal, setBuscandoSucursal] = useState(false);
  const [_searchSucursal, setSearchSucursal] = useState('');
  const [codSucursalFiltro, setCodSucursalFiltro] = useState<string>('');
  const [nomSucursalFiltro, setNomSucursalFiltro] = useState<string>('');

  // Modal de documentos relacionados
  const [modalRelacionadosAbierto, setModalRelacionadosAbierto] = useState(false);
  const [documentosRelacionados, setDocumentosRelacionados] = useState<any[]>([]);
  const [documentoActual, setDocumentoActual] = useState<TransaccionBalanceDTO | null>(null);
  const [cobrosOriginal, setCobrosOriginal] = useState<CobroDTO | undefined>(undefined);
  const [cobrosLoading, setCobrosLoading] = useState(false);

  const entidadSearchRef = useRef<any>(null);
  const categoriaSearchRef = useRef<any>(null);
  const sucursalSearchRef = useRef<any>(null);

  useEffect(() => {
    if (modalEntidadAbierto) {
      const timer = setTimeout(() => {
        entidadSearchRef.current?.focus?.();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [modalEntidadAbierto]);

  useEffect(() => {
    if (modalCategoriaAbierto) {
      const timer = setTimeout(() => {
        categoriaSearchRef.current?.focus?.();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [modalCategoriaAbierto]);

  useEffect(() => {
    if (modalSucursalAbierto) {
      const timer = setTimeout(() => {
        sucursalSearchRef.current?.focus?.();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [modalSucursalAbierto]);

  /* ───── Inicializar desde parámetros URL ───── */

  useEffect(() => {
    const codFromUrl = searchParams.get('codEntidad');
    const nomFromUrl = searchParams.get('nomEntidad');
    const detFromUrl = searchParams.get('detallado');

    if (codFromUrl) {
      setCodEntidad(codFromUrl);
      setNomEntidad(nomFromUrl || '');
      if (detFromUrl === 'true') {
        setDetallado(true);
      }
      // Auto-ejecutar reporte después de un breve delay
      setTimeout(() => generarReporte(), 100);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ───── Cargar datos ───── */

  const generarReporte = useCallback(async () => {
    if (loading) return;
    setLoading(true);
    try {
      const hasta = formatDateParam(fechaHasta.toDate());
      const resultados = await antiguedadSaldosApi.obtenerBalances(
        sucursalActiva,
        tipoEntidad,
        hasta,
        codEntidad || undefined,
        codCategoria || undefined,
        codSucursalFiltro || undefined,
      );
      setData(resultados || []);
      setSearchText('');
      setPage(1);
      if (!resultados || resultados.length === 0) {
        message.info('No se encontraron registros para los filtros seleccionados');
      }
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al generar el reporte');
    } finally {
      setLoading(false);
    }
  }, [sucursalActiva, tipoEntidad, fechaHasta, codEntidad, codCategoria, codSucursalFiltro]);

  /* ───── UI setup ───── */

  useEffect(() => {
    setActiveModule(codigoPantalla);
    setPageTitleOverride(titulo);
    updateToolbar({});
    return () => {
      resetToolbar();
      setPageTitleOverride('');
    };
  }, [setActiveModule, setPageTitleOverride, updateToolbar, resetToolbar, codigoPantalla, titulo]);

  /* ───── Handlers ───── */

  // Bloqueo uniforme de acciones durante generar/imprimir
  const procesando = loading || imprimiendo;

  const handleSearch = (value: string) => {
    setSearchText(value);
    setPage(1);
  };

  const handleRefresh = () => {
    generarReporte();
  };

  const cargarCobrosOriginal = async (record: TransaccionBalanceDTO) => {
    const tipo = String(record.tipoDocumento || '').toUpperCase();
    if (!TIPOS_CON_COBROS.includes(tipo)) {
      setCobrosOriginal(undefined);
      return;
    }
    setCobrosLoading(true);
    try {
      const cobros = tipo === 'FAC'
        ? await facturaClienteApi.obtenerCobros(sucursalActiva, record.id)
        : await facturaPOSApi.obtenerCobros(sucursalActiva, record.id);
      setCobrosOriginal(cobros?.[0]);
    } catch (err: any) {
      setCobrosOriginal(undefined);
      message.error(err?.response?.data?.errorMessage || 'Error al cargar los cobros del documento');
    } finally {
      setCobrosLoading(false);
    }
  };

  const verDocumentosRelacionados = (record: TransaccionBalanceDTO) => {
    setDocumentoActual(record);
    setModalRelacionadosAbierto(true);
    setDocumentosRelacionados(
      ((record as any).transaccionesAsociadas || [])
        .slice()
        .sort((a: any, b: any) => (a.fecha || '').localeCompare(b.fecha || ''))
    );
    setCobrosOriginal(undefined);
    void cargarCobrosOriginal(record);
  };

  const handlePrint = async () => {
    if (loading || imprimiendo) return;
    if (!fechaHasta || data.length === 0) {
      message.warning('No hay datos para imprimir');
      return;
    }
    setImprimiendo(true);
    try {
      const hasta = formatDateParam(fechaHasta.toDate());
      // Enviar los datos ya cargados en pantalla, mapeando campos anidados a planos
      // para que coincidan con el DTO esperado por el backend (monedaNombre, entidadNombre, categoriaNombre)
      const datosParaPdf = data.map((item) => ({
        ...item,
        monedaNombre: item.moneda?.nombre || '',
        entidadNombre: item.entidad?.nombre || item.nombreEntidad || '',
        codigoEntidad: item.entidad?.codigo || item.codigoEntidad || '',
        categoriaNombre: item.entidad?.categoria?.nombre || '',
      }));
      const blob = await antiguedadSaldosApi.generarPDF(
        sucursalActiva,
        tipoEntidad,
        { hasta, detallado, datos: datosParaPdf },
      );
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank');
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al generar el PDF');
    } finally {
      setImprimiendo(false);
    }
  };

  const limpiarFiltros = () => {
    setFechaHasta(dayjs());
    setCodEntidad('');
    setNomEntidad('');
    setCodCategoria('');
    setNomCategoria('');
    setCodSucursalFiltro('');
    setNomSucursalFiltro('');
    setDetallado(true);
    setData([]);
    setSearchText('');
    setPage(1);
  };

  /* ───── Handlers de búsqueda de entidad ───── */

  const abrirModalEntidad = async () => {
    setModalEntidadAbierto(true);
    setSearchEntidad('');
    setTabActiva('activos');
    setBuscandoEntidad(true);
    try {
      if (esCxP) {
        const lista = await proveedorApi.obtenerListado(sucursalActiva);
        setEntidades(lista || []);
        setEntidadesOrig(lista || []);
      } else {
        const lista = await clienteApi.obtenerListado(sucursalActiva);
        setEntidades(lista || []);
        setEntidadesOrig(lista || []);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || `Error al cargar ${entidadLabel.toLowerCase()}s`);
    } finally {
      setBuscandoEntidad(false);
    }
  };

  const buscarEntidad = (valor: string) => {
    setSearchEntidad(valor);
    const soloActivos = !esCxP && tabActiva === 'activos';
    const soloInactivos = !esCxP && tabActiva === 'inactivos';

    let base = entidadesOrig;
    if (soloActivos) base = base.filter(e => (e as ClienteDTO).activo === true);
    if (soloInactivos) base = base.filter(e => (e as ClienteDTO).activo === false);

    if (!valor) {
      setEntidades([...base]);
      return;
    }
    const term = valor.toLowerCase();
    const filtradas = base.filter(
      (e) =>
        e.codigo?.toLowerCase().includes(term) ||
        e.nombre?.toLowerCase().includes(term) ||
        ((e as any).identificacion?.toLowerCase() || '').includes(term),
    );
    setEntidades(filtradas);
  };

  const seleccionarEntidad = (item: SuplidorDTO | ClienteDTO) => {
    setCodEntidad(item.codigo);
    setNomEntidad(item.nombre);
    setModalEntidadAbierto(false);
  };

  const limpiarEntidad = () => {
    setCodEntidad('');
    setNomEntidad('');
  };

  /* ───── Handlers de búsqueda de categoría ───── */

  const abrirModalCategoria = async () => {
    setModalCategoriaAbierto(true);
    setSearchCategoria('');
    setBuscandoCategoria(true);
    try {
      const lista = await antiguedadSaldosApi.obtenerCategorias(sucursalActiva, tipoEntidad);
      setCategorias(lista || []);
      setCategoriasOrig(lista || []);
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al cargar categorías');
    } finally {
      setBuscandoCategoria(false);
    }
  };

  const buscarCategoria = (valor: string) => {
    setSearchCategoria(valor);
    if (!valor) {
      setCategorias(categoriasOrig);
      return;
    }
    const filtradas = categoriasOrig.filter(
      (c) =>
        c.nombre?.toLowerCase().includes(valor.toLowerCase()) ||
        c.codigo?.toLowerCase().includes(valor.toLowerCase()),
    );
    setCategorias(filtradas);
  };

  const seleccionarCategoria = (item: CategoriaEntidadDTO) => {
    setCodCategoria(item.codigo);
    setNomCategoria(item.nombre);
    setModalCategoriaAbierto(false);
  };

  const limpiarCategoria = () => {
    setCodCategoria('');
    setNomCategoria('');
  };

  /* ───── Handlers de búsqueda de sucursal/compañía ───── */

  const abrirModalSucursal = async () => {
    setModalSucursalAbierto(true);
    setSearchSucursal('');
    setBuscandoSucursal(true);
    try {
      const lista = await conceptosApi.obtenerSucursales(sucursalActiva);
      setSucursales(lista || []);
      setSucursalesOrig(lista || []);
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al cargar sucursales');
    } finally {
      setBuscandoSucursal(false);
    }
  };

  const buscarSucursal = (valor: string) => {
    setSearchSucursal(valor);
    if (!valor) {
      setSucursales(sucursalesOrig);
      return;
    }
    const term = valor.toLowerCase();
    const filtradas = sucursalesOrig.filter(
      (s) =>
        s.nombre?.toLowerCase().includes(term) ||
        s.codigo?.toLowerCase().includes(term),
    );
    setSucursales(filtradas);
  };

  const seleccionarSucursal = (item: CompaniaDTO) => {
    setCodSucursalFiltro(item.codigo);
    setNomSucursalFiltro(item.nombre);
    setModalSucursalAbierto(false);
  };

  const limpiarSucursal = () => {
    setCodSucursalFiltro('');
    setNomSucursalFiltro('');
  };

  /* ───── Procesar datos: filtro local ───── */

  const filteredData = useMemo(() => {
    if (!searchText) return data;
    const term = searchText.toLowerCase();
    return data.filter(
      (item) =>
        (item.noDocumento || '').toLowerCase().includes(term) ||
        (item.tipoDocumento || '').toLowerCase().includes(term) ||
        `${(item.tipoDocumento || '')}-${(item.noDocumento || '')}`.toLowerCase().includes(term) ||
        (item.ncf || '').toLowerCase().includes(term) ||
        (item.entidad?.nombre || item.nombreEntidad || '').toLowerCase().includes(term),
    );
  }, [data, searchText]);

  /* ───── Procesar datos: aging ───── */

  const calcAging = useCallback(
    (item: TransaccionBalanceDTO): AgingValues => {
      const diff = fechaHasta.diff(dayjs(item.fechaDocumento), 'day');
      const balance = (item.creditos || 0) - (item.debitos || 0);
      return {
        monto0_30: diff >= 0 && diff <= 30 ? balance : 0,
        monto31_60: diff >= 31 && diff <= 60 ? balance : 0,
        monto61_90: diff >= 61 && diff <= 90 ? balance : 0,
        monto91_120: diff >= 91 && diff <= 120 ? balance : 0,
        montoMas120: diff > 120 ? balance : 0,
      };
    },
    [fechaHasta],
  );

  const agingData = useMemo(() => {
    return filteredData.map((item) => ({
      ...item,
      ...calcAging(item),
      total: (item.creditos || 0) - (item.debitos || 0),
    }));
  }, [filteredData, calcAging]);

  const resumenData = useMemo(() => {
    const map = new Map<string, ResumenAgingDTO>();
    for (const item of filteredData) {
      const key = item.entidad?.codigo || item.codigoEntidad || '';
      const nombre = item.entidad?.nombre || item.nombreEntidad || '';
      const moneda = item.moneda?.nombre || getMonedaSucursalActiva().codigo;
      const aging = calcAging(item);
      const existente = map.get(key);
      if (existente) {
        existente.total += (item.creditos || 0) - (item.debitos || 0);
        existente.monto0_30 += aging.monto0_30;
        existente.monto31_60 += aging.monto31_60;
        existente.monto61_90 += aging.monto61_90;
        existente.monto91_120 += aging.monto91_120;
        existente.montoMas120 += aging.montoMas120;
      } else {
        map.set(key, {
          key,
          codigoEntidad: key,
          nombreEntidad: nombre,
          categoriaNombre: item.entidad?.categoria?.nombre || '',
          total: (item.creditos || 0) - (item.debitos || 0),
          monto0_30: aging.monto0_30,
          monto31_60: aging.monto31_60,
          monto61_90: aging.monto61_90,
          monto91_120: aging.monto91_120,
          montoMas120: aging.montoMas120,
          moneda,
        });
      }
    }
    return Array.from(map.values());
  }, [filteredData, calcAging]);

  /* ───── Totales para summary ───── */

  const summaryTotals = useMemo(() => {
    const items: Array<{ total: number; monto0_30: number; monto31_60: number; monto61_90: number; monto91_120: number; montoMas120: number }> =
      detallado ? agingData : resumenData;
    let total = 0;
    let m0_30 = 0;
    let m31_60 = 0;
    let m61_90 = 0;
    let m91_120 = 0;
    let mMas120 = 0;
    for (const item of items) {
      total += item.total || 0;
      m0_30 += item.monto0_30 || 0;
      m31_60 += item.monto31_60 || 0;
      m61_90 += item.monto61_90 || 0;
      m91_120 += item.monto91_120 || 0;
      mMas120 += item.montoMas120 || 0;
    }
    return { total, m0_30, m31_60, m61_90, m91_120, mMas120 };
  }, [detallado, agingData, resumenData]);

  /* ───── Exportar Excel ───── */

  const exportarExcel = useCallback(async () => {
    const items = detallado ? agingData : resumenData;
    if (items.length === 0) {
      message.warning('No hay datos para exportar');
      return;
    }

    const companyName = await getCompanyName(sucursalActiva);

    if (detallado) {
      const columnHeaders = ['Código', entidadLabel, 'Categoría', 'Documento', 'NCF', 'Fecha', 'Total', '0-30 días', '31-60 días', '61-90 días', '91-120 días', 'Más 120 días'];
      const dataRows = agingData.map((item) => [
        item.entidad?.codigo || item.codigoEntidad || '',
        item.entidad?.nombre || item.nombreEntidad || '',
        item.entidad?.categoria?.nombre || '',
        item.tipoDocumento && item.noDocumento
          ? `${item.tipoDocumento}-${item.noDocumento}`
          : item.noDocumento || '',
        item.ncf || '',
        formatDate(item.fechaDocumento),
        item.total ?? 0,
        item.monto0_30 ?? 0,
        item.monto31_60 ?? 0,
        item.monto61_90 ?? 0,
        item.monto91_120 ?? 0,
        item.montoMas120 ?? 0,
      ]);
      dataRows.push([
        'Totales', '', '', '', '', '', summaryTotals.total,
        summaryTotals.m0_30, summaryTotals.m31_60, summaryTotals.m61_90,
        summaryTotals.m91_120, summaryTotals.mMas120,
      ]);
      exportToExcel({
        companyName,
        columnHeaders,
        dataRows,
        sheetName: 'Antigüedad',
        columnWidths: columnHeaders.map(() => ({ wch: 18 })),
      });
    } else {
      const columnHeaders = ['Código', entidadLabel, 'Categoría', 'Total', '0-30 días', '31-60 días', '61-90 días', '91-120 días', 'Más 120 días'];
      const dataRows = resumenData.map((item) => [
        item.codigoEntidad,
        item.nombreEntidad,
        item.categoriaNombre || '',
        item.total,
        item.monto0_30,
        item.monto31_60,
        item.monto61_90,
        item.monto91_120,
        item.montoMas120,
      ]);
      dataRows.push([
        'Totales', '', '', summaryTotals.total,
        summaryTotals.m0_30, summaryTotals.m31_60, summaryTotals.m61_90,
        summaryTotals.m91_120, summaryTotals.mMas120,
      ]);
      exportToExcel({
        companyName,
        columnHeaders,
        dataRows,
        sheetName: 'Antigüedad',
        columnWidths: columnHeaders.map(() => ({ wch: 18 })),
      });
    }
  }, [sucursalActiva, detallado, agingData, resumenData, summaryTotals, titulo, entidadLabel]);

  /* ───── Columnas vista detallada ───── */

  type AgingRow = TransaccionBalanceDTO & AgingValues;

  const columnsDetallado: ColumnsType<AgingRow> = [
    {
      title: 'Documento',
      key: 'documento',
      width: 180,
      render: (_: any, record: TransaccionBalanceDTO) => {
        const doc = record.tipoDocumento && record.noDocumento
          ? `${record.tipoDocumento}-${record.noDocumento}`
          : record.noDocumento || '';
        return <Text strong>{doc}</Text>;
      },
    },
    {
      title: 'NCF',
      dataIndex: 'ncf',
      key: 'ncf',
      width: 140,
      render: (ncf: string) => <Text>{toTitleCase(ncf || '')}</Text>,
    },
    {
      title: 'Fecha',
      dataIndex: 'fechaDocumento',
      key: 'fechaDocumento',
      width: 110,
      render: (f: string) => <FechaColumnCell fecha={f} />,
    },
    {
      title: 'Balance',
      dataIndex: 'total',
      key: 'total',
      width: 170,
      align: 'right',
      render: (val: number) => <Text strong className="paces-text-total">{formatCurrency(val || 0)}</Text>,
    },
    {
      title: '0-30 días',
      dataIndex: 'monto0_30',
      key: 'monto0_30',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: '31-60 días',
      dataIndex: 'monto31_60',
      key: 'monto31_60',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: '61-90 días',
      dataIndex: 'monto61_90',
      key: 'monto61_90',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: '91-120 días',
      dataIndex: 'monto91_120',
      key: 'monto91_120',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: 'Más 120 días',
      dataIndex: 'montoMas120',
      key: 'montoMas120',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: 'Acción',
      key: 'accion',
      width: 80,
      align: 'center',
      render: (_: any, record: TransaccionBalanceDTO) => (
        <Button
          type="text"
          icon={<EyeOutlined />}
          title="Ver documentos relacionados"
          onClick={() => verDocumentosRelacionados(record)}
        />
      ),
    },
  ];

  /* ───── Columnas vista resumida ───── */

  const columnsResumen: ColumnsType<ResumenAgingDTO> = [
    {
      title: entidadLabel,
      key: 'entidad',
      width: 260,
      render: (_: any, record: ResumenAgingDTO) => (
        <a
          style={{ cursor: 'pointer' }}
          onClick={() => {
            // Guardar datos en sessionStorage para que la nueva pestaña los lea sin re-consultar
            const datosParaDetalle = {
              codEntidad: record.codigoEntidad,
              nomEntidad: record.nombreEntidad || '',
              tipoEntidad: esCxP ? 'SUP' : 'CLI',
            };
            const storageKey = `detalleSuplidor_data_${esCxP ? 'SUP' : 'CLI'}`;
            localStorage.setItem(storageKey, JSON.stringify(datosParaDetalle));

            const basePath = window.location.pathname.split('/')[1] === 'saas' ? '/saas' : '';
            const url = `${basePath}/${codigoPantalla}/detalle?codEntidad=${record.codigoEntidad}&nomEntidad=${encodeURIComponent(record.nombreEntidad || '')}&skipGuard=1`;
            window.open(url, '_blank');
          }}
        >
          <Text strong style={{ color: '#556ee6' }}>{toTitleCase(record.nombreEntidad || '')}</Text>
        </a>
      ),
    },
    {
      title: 'Balance',
      dataIndex: 'total',
      key: 'total',
      width: 170,
      align: 'right',
      render: (val: number) => <Text strong className="paces-text-total">{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: '0-30 días',
      dataIndex: 'monto0_30',
      key: 'monto0_30',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: '31-60 días',
      dataIndex: 'monto31_60',
      key: 'monto31_60',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: '61-90 días',
      dataIndex: 'monto61_90',
      key: 'monto61_90',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: '91-120 días',
      dataIndex: 'monto91_120',
      key: 'monto91_120',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
    {
      title: 'Más 120 días',
      dataIndex: 'montoMas120',
      key: 'montoMas120',
      width: 150,
      align: 'right',
      render: (val: number) => <Text>{formatCurrency(val ?? 0)}</Text>,
    },
  ];

  /* ───── Summary row ───── */

  const renderSummaryDetallado = () => (
    <Table.Summary fixed>
      <Table.Summary.Row>
        <Table.Summary.Cell index={0} colSpan={3}>
          <Text strong style={{ fontSize: 13 }}>Totales</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={3} align="right">
          <Text strong className="paces-text-total">{formatCurrency(summaryTotals.total)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={4} align="right">
          <Text strong>{formatCurrency(summaryTotals.m0_30)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={5} align="right">
          <Text strong>{formatCurrency(summaryTotals.m31_60)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={6} align="right">
          <Text strong>{formatCurrency(summaryTotals.m61_90)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={7} align="right">
          <Text strong>{formatCurrency(summaryTotals.m91_120)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={8} align="right">
          <Text strong>{formatCurrency(summaryTotals.mMas120)}</Text>
        </Table.Summary.Cell>
      </Table.Summary.Row>
    </Table.Summary>
  );

  const renderSummaryResumen = () => (
    <Table.Summary fixed>
      <Table.Summary.Row>
        <Table.Summary.Cell index={0}>
          <Text strong style={{ fontSize: 13 }}>Totales</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={1} align="right">
          <Text strong className="paces-text-total">{formatCurrency(summaryTotals.total)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={2} align="right">
          <Text strong>{formatCurrency(summaryTotals.m0_30)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={3} align="right">
          <Text strong>{formatCurrency(summaryTotals.m31_60)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={4} align="right">
          <Text strong>{formatCurrency(summaryTotals.m61_90)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={5} align="right">
          <Text strong>{formatCurrency(summaryTotals.m91_120)}</Text>
        </Table.Summary.Cell>
        <Table.Summary.Cell index={6} align="right">
          <Text strong>{formatCurrency(summaryTotals.mMas120)}</Text>
        </Table.Summary.Cell>
      </Table.Summary.Row>
    </Table.Summary>
  );

  /* ───── Paginación ───── */

  const paginationProps = {
    current: page,
    pageSize,
    showSizeChanger: false,
    showTotal: (t: number) => `${t} registros`,
    onChange: (p: number) => setPage(p),
  };

  /* ───── Render ───── */

  return (
    <>
      {/* Print CSS */}
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
          .paces-card-erp { box-shadow: none !important; border: none !important; }
          .ant-table { font-size: 9pt; }
          .ant-table-thead > tr > th { background: #f0f0f0 !important; }
          .ant-table-pagination { display: none !important; }
          .ant-spin-nested-loading { overflow: visible !important; }
        }
      `}</style>

      {/* ───── Filtros ───── */}
      <Card className="paces-card no-print" style={{ marginBottom: 16 }}>
        <div style={{ padding: '16px 24px' }}>
          <Row gutter={[16, 12]}>
            <Col xs={24} sm={12} md={4}>
              <div style={{ marginBottom: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>Fecha corte</Text>
              </div>
              <DatePicker
                value={fechaHasta}
                onChange={(d) => d && setFechaHasta(d)}
                style={{ width: '100%' }}
                format="DD/MM/YYYY"
                disabled={procesando}
              />
            </Col>

            <Col xs={24} sm={12} md={5}>
              <div style={{ marginBottom: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>{entidadLabel}</Text>
              </div>
              <Space.Compact style={{ width: '100%' }}>
                <Input
                  placeholder={`Buscar ${entidadLabel.toLowerCase()}...`}
                  value={toTitleCase(nomEntidad)}
                  readOnly
                  style={{ width: '100%', cursor: procesando ? 'not-allowed' : 'pointer' }}
                  onClick={() => { if (!procesando) abrirModalEntidad(); }}
                />
                <Button icon={<SearchOutlined />} onClick={abrirModalEntidad} disabled={procesando} />
                {nomEntidad ? (
                  <Button icon={<CloseOutlined />} onClick={limpiarEntidad} disabled={procesando} />
                ) : null}
              </Space.Compact>
            </Col>

            <Col xs={24} sm={12} md={5}>
              <div style={{ marginBottom: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>Categoría</Text>
              </div>
              <Input
                placeholder="Buscar categoría..."
                value={nomCategoria}
                readOnly
                style={{ width: '100%' }}
                prefix={<SearchOutlined className="paces-text-icon" />}
                suffix={
                  nomCategoria ? (
                    <Button
                      type="text"
                      size="small"
                      onClick={limpiarCategoria}
                      style={{ color: '#999' }}
                      disabled={procesando}
                    >
                      ×
                    </Button>
                  ) : undefined
                }
                onClick={abrirModalCategoria}
                disabled={procesando}
              />
            </Col>

            <Col xs={24} sm={12} md={5}>
              <div style={{ marginBottom: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>Sucursal</Text>
              </div>
              <Input
                placeholder="Buscar sucursal..."
                value={nomSucursalFiltro}
                readOnly
                style={{ width: '100%' }}
                prefix={<SearchOutlined className="paces-text-icon" />}
                suffix={
                  nomSucursalFiltro ? (
                    <Button
                      type="text"
                      size="small"
                      onClick={limpiarSucursal}
                      style={{ color: '#999' }}
                      disabled={procesando}
                    >
                      ×
                    </Button>
                  ) : undefined
                }
                onClick={abrirModalSucursal}
                disabled={procesando}
              />
            </Col>

            <Col xs={24} sm={12} md={2}>
              <div style={{ marginBottom: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>&nbsp;</Text>
              </div>
              <Checkbox checked={detallado} onChange={(e) => setDetallado(e.target.checked)} disabled={procesando}>
                Detallado
              </Checkbox>
            </Col>
          </Row>

          <Row style={{ marginTop: 16 }}>
            <Col>
              <Space>
                <Button type="primary" onClick={generarReporte} loading={loading} disabled={procesando}>
                  Generar
                </Button>
                <Button icon={<ReloadOutlined />} onClick={limpiarFiltros} disabled={procesando} />
              </Space>
            </Col>
          </Row>
        </div>
      </Card>

      {/* ───── Resultados ───── */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin size="large" />
        </div>
      ) : data.length > 0 ? (
        <>
          {/* ───── Resumen de rangos (siempre visible) ───── */}
          <Card
            className="paces-card-erp"
            style={{ borderRadius: 8, overflow: 'hidden', marginBottom: 16 }}
            styles={{ body: { padding: 0 } }}
          >
            <div style={{ padding: '12px 16px' }}>
              <Row gutter={[16, 12]} align="middle">
                <Col xs={24} sm={12} md={4}>
                  <div style={{ fontSize: 11, color: '#666', marginBottom: 4 }}>
                    Total
                  </div>
                  <Text strong className="paces-text-total" style={{ fontSize: 17 }}>
                    {formatCurrency(summaryTotals.total)}
                  </Text>
                </Col>
                <Col xs={24} sm={12} md={4}>
                  <div style={{ fontSize: 11, color: '#666', marginBottom: 4 }}>
                    0-30 días
                  </div>
                  <Text strong style={{ fontSize: 17, color: '#52c41a' }}>
                    {formatCurrency(summaryTotals.m0_30)}
                  </Text>
                </Col>
                <Col xs={24} sm={12} md={4}>
                  <div style={{ fontSize: 11, color: '#666', marginBottom: 4 }}>
                    31-60 días
                  </div>
                  <Text strong style={{ fontSize: 17, color: '#1890ff' }}>
                    {formatCurrency(summaryTotals.m31_60)}
                  </Text>
                </Col>
                <Col xs={24} sm={12} md={4}>
                  <div style={{ fontSize: 11, color: '#666', marginBottom: 4 }}>
                    61-90 días
                  </div>
                  <Text strong style={{ fontSize: 17, color: '#1890ff' }}>
                    {formatCurrency(summaryTotals.m61_90)}
                  </Text>
                </Col>
                <Col xs={24} sm={12} md={4}>
                  <div style={{ fontSize: 11, color: '#666', marginBottom: 4 }}>
                    91-120 días
                  </div>
                  <Text strong style={{ fontSize: 17, color: '#faad14' }}>
                    {formatCurrency(summaryTotals.m91_120)}
                  </Text>
                </Col>
                <Col xs={24} sm={12} md={4}>
                  <div style={{ fontSize: 11, color: '#666', marginBottom: 4 }}>
                    Más 120 días
                  </div>
                  <Text strong style={{ fontSize: 17, color: '#f5222d' }}>
                    {formatCurrency(summaryTotals.mMas120)}
                  </Text>
                </Col>
              </Row>
            </div>
          </Card>

          {/* ───── Resultados principales ───── */}
          <Card
            className="paces-card-erp"
            styles={{ body: { padding: 0 } }}
            style={{ borderRadius: 8, overflow: 'hidden' }}
          >
            {/* Encabezado de resultados (no-print) */}
            <div className="no-print" style={{ padding: '16px 24px 0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: 12, flexWrap: 'wrap' }}>
                <div style={{ flex: 1 }}>
                  <Text strong style={{ fontSize: 14 }}>
                    {nomEntidad || 'Todas las entidades'}
                  </Text>
                  <div style={{ fontSize: 12, color: '#666' }}>
                    {resumenData.length} ${entidadLabel}s registrados
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                    Saldo total
                  </Text>
                  <Text strong className="paces-text-total" style={{ fontSize: 20 }}>
                    {formatCurrency(summaryTotals.total)}
                  </Text>
                </div>
              </div>
            </div>

            {/* Barra de búsqueda y acciones (no-print) */}
            <div className="no-print" style={{ padding: '16px 24px 0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: 16, flexWrap: 'wrap' }}>
                <Input.Search
                  placeholder="Buscar por documento, entidad o NCF..."
                  allowClear
                  onSearch={handleSearch}
                  disabled={procesando}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      (e.target as HTMLInputElement).blur();
                      handleSearch('');
                    }
                  }}
                  style={{ width: 400 }}
                  prefix={<SearchOutlined className="paces-text-icon" />}
                />
                <Select
                  style={{ width: 65 }}
                  value={pageSize}
                  onChange={(v) => { setPageSize(v); setPage(1); }}
                  disabled={procesando}
                  options={[
                    { value: 25, label: '25' },
                    { value: 50, label: '50' },
                    { value: 100, label: '100' },
                  ]}
                />
                <div style={{ flex: 1 }} />
                <ToolbarAcciones acciones={[
                  {
                    key: 'actualizar',
                    label: 'Actualizar',
                    icon: <ReloadOutlined />,
                    onClick: handleRefresh,
                    disabled: procesando,
                    prioridad: 90,
                  },
                  {
                    key: 'imprimir',
                    label: 'Imprimir PDF',
                    icon: <PrinterOutlined />,
                    soloIcono: true,
                    tooltip: 'Imprimir PDF',
                    onClick: handlePrint,
                    loading: imprimiendo,
                    disabled: procesando,
                    prioridad: 50,
                  },
                  {
                    key: 'excel',
                    label: 'Exportar a Excel',
                    icon: <DownloadOutlined />,
                    soloIcono: true,
                    tooltip: 'Exportar a Excel',
                    onClick: exportarExcel,
                    disabled: procesando,
                    permiso: { accion: 'EXPORTAR' },
                    prioridad: 50,
                  },
                ]} />
              </div>
            </div>

            {/* Tabla con aging */}
            {detallado ? (
              <Table<AgingRow>
                columns={columnsDetallado}
                dataSource={agingData}
                rowKey="id"
                loading={false}
                scroll={{ x: 1300 }}
                size="middle"
                pagination={paginationProps}
                summary={renderSummaryDetallado}
                className="paces-border-top paces-list-table"
              />
            ) : (
              <Table<ResumenAgingDTO>
                columns={columnsResumen}
                dataSource={resumenData}
                rowKey="key"
                loading={false}
                scroll={{ x: 1100 }}
                size="middle"
                pagination={paginationProps}
                summary={renderSummaryResumen}
                className="paces-border-top paces-list-table"
              />
            )}
          </Card>
        </>
      ) : null}

      {/* ───── Modal búsqueda entidad ───── */}
      {esCxP ? (
        <Modal
          title={`Buscar ${entidadLabel}`}
          open={modalEntidadAbierto}
          onCancel={() => setModalEntidadAbierto(false)}
          footer={null}
          width={800}
          destroyOnHidden
          styles={{ body: { padding: '12px 16px' } }}
        >
          <Input.Search
            ref={entidadSearchRef}
            placeholder="Buscar por nombre o código..."
            allowClear
            onSearch={buscarEntidad}
            style={{ marginBottom: 12 }}
          />
          <Table
            columns={[
              { title: 'Código', dataIndex: 'codigo', key: 'codigo', width: 100 },
              { title: 'Nombre', dataIndex: 'nombre', key: 'nombre', render: (val: string) => toTitleCase(val) },
              { title: 'RNC', dataIndex: 'identificacion' as string, key: 'identificacion', width: 120 },
            ]}
            dataSource={entidades}
            rowKey="codigo"
            loading={buscandoEntidad}
            size="small"
            pagination={{ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true }}
            onRow={(record: any) => ({
              onClick: () => seleccionarEntidad(record),
              style: { cursor: 'pointer' },
            })}
            locale={{ emptyText: <div style={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Empty description="Sin resultados" /></div> }}
          />
        </Modal>
      ) : (
        <Modal
          title={`Buscar ${entidadLabel}`}
          open={modalEntidadAbierto}
          onCancel={() => setModalEntidadAbierto(false)}
          footer={null}
          width={800}
          destroyOnHidden
          styles={{ body: { padding: '12px 16px' } }}
        >
          <Input.Search
            ref={entidadSearchRef}
            placeholder="Buscar por nombre o código..."
            allowClear
            onSearch={buscarEntidad}
            style={{ marginBottom: 12 }}
          />
          <Tabs
            activeKey={tabActiva}
            onChange={(key) => { setTabActiva(key as 'activos' | 'inactivos'); setSearchEntidad(''); setEntidades(entidadesOrig.filter(e => (e as ClienteDTO).activo === (key === 'activos'))); }}
            size="small"
            items={[
              {
                key: 'activos',
                label: `Activos (${entidadesOrig.filter(e => (e as ClienteDTO).activo === true).length})`,
                children: (
                  <Table
                    columns={[
                      { title: 'Código', dataIndex: 'codigo', key: 'codigo', width: 100 },
                      { title: 'Nombre', dataIndex: 'nombre', key: 'nombre', render: (val: string) => toTitleCase(val) },
                      { title: 'Identificación', dataIndex: 'identificacion' as string, key: 'identificacion', width: 120 },
                    ]}
                    dataSource={entidades.filter(e => (e as ClienteDTO).activo === true)}
                    rowKey="codigo"
                    loading={buscandoEntidad}
                    size="small"
                    pagination={{ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true }}
                    onRow={(record: any) => ({
                      onClick: () => seleccionarEntidad(record),
                      style: { cursor: 'pointer' },
                    })}
                    locale={{ emptyText: <div style={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Empty description="Sin resultados" /></div> }}
                  />
                ),
              },
              {
                key: 'inactivos',
                label: `Inactivos (${entidadesOrig.filter(e => (e as ClienteDTO).activo === false).length})`,
                children: (
                  <Table
                    columns={[
                      { title: 'Código', dataIndex: 'codigo', key: 'codigo', width: 100 },
                      { title: 'Nombre', dataIndex: 'nombre', key: 'nombre', render: (val: string) => toTitleCase(val) },
                      { title: 'Identificación', dataIndex: 'identificacion' as string, key: 'identificacion', width: 120 },
                    ]}
                    dataSource={entidades.filter(e => (e as ClienteDTO).activo === false)}
                    rowKey="codigo"
                    loading={buscandoEntidad}
                    size="small"
                    pagination={{ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true }}
                    onRow={(record: any) => ({
                      onClick: () => seleccionarEntidad(record),
                      style: { cursor: 'pointer' },
                    })}
                    locale={{ emptyText: <div style={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Empty description="Sin resultados" /></div> }}
                  />
                ),
              },
            ]}
          />
        </Modal>
      )}

      {/* ───── Modal búsqueda categoría ───── */}
      <Modal
        title=" Buscar Categoría"
        open={modalCategoriaAbierto}
        onCancel={() => setModalCategoriaAbierto(false)}
        footer={null}
        width={500}
        destroyOnHidden
        styles={{ body: { padding: '12px 16px' } }}
      >
        <Input.Search
          ref={categoriaSearchRef}
          placeholder=" Buscar por nombre o código..."
          allowClear
          onSearch={buscarCategoria}
          style={{ marginBottom: 12 }}
        />
        <Table
          columns={[
            { title: 'Código', dataIndex: 'codigo', key: 'codigo', width: 100 },
            { title: 'Nombre', dataIndex: 'nombre', key: 'nombre' },
          ]}
          dataSource={categorias}
          rowKey={(r) => r.id || r.codigo}
          loading={buscandoCategoria}
          size="small"
          pagination={{ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true }}
          onRow={(record: any) => ({
            onClick: () => seleccionarCategoria(record),
            style: { cursor: 'pointer' },
          })}
          locale={{ emptyText: <div style={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Empty description="Sin resultados" /></div> }}
        />
      </Modal>

      {/* ───── Modal búsqueda sucursal/compañía ───── */}
      <Modal
        title=" Buscar Sucursal/Compañía"
        open={modalSucursalAbierto}
        onCancel={() => setModalSucursalAbierto(false)}
        footer={null}
        width={500}
        destroyOnHidden
        styles={{ body: { padding: '12px 16px' } }}
      >
        <Input.Search
          ref={sucursalSearchRef}
          placeholder=" Buscar por nombre o código..."
          allowClear
          onSearch={buscarSucursal}
          style={{ marginBottom: 12 }}
        />
        <Table
          columns={[
            { title: 'Código', dataIndex: 'codigo', key: 'codigo', width: 100 },
            { title: 'Nombre', dataIndex: 'nombre', key: 'nombre' },
          ]}
          dataSource={sucursales}
          rowKey={(r) => r.id || r.codigo}
          loading={buscandoSucursal}
          size="small"
          pagination={{ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true }}
          onRow={(record: any) => ({
            onClick: () => seleccionarSucursal(record),
            style: { cursor: 'pointer' },
          })}
          locale={{ emptyText: <div style={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Empty description="Sin resultados" /></div> }}
        />
      </Modal>

      {/* Modal de documentos relacionados */}
      <Modal
        title="Documentos Relacionados"
        open={modalRelacionadosAbierto}
        onCancel={() => setModalRelacionadosAbierto(false)}
        footer={null}
        width={900}
        destroyOnHidden
      >
        {documentoActual && (
          <div style={{ marginBottom: 16, padding: 12, background: '#f6f8fa', borderRadius: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
            <div>
              <Text strong style={{ fontSize: 15 }}>
                Documento original: {documentoActual.tipoDocumento}-{documentoActual.noDocumento}
              </Text>
              <div style={{ marginTop: 4 }}>
                <Text type="secondary">Monto original: {formatCurrency((documentoActual as any)?.creditos ?? (documentoActual as any)?.total ?? 0)}</Text>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <Text strong style={{ fontSize: 15 }}>
                Pendiente
              </Text>
              <div style={{ marginTop: 4 }}>
                <Text type="secondary">{formatCurrency(((documentoActual as any)?.creditos || 0) - ((documentoActual as any)?.debitos || 0))}</Text>
              </div>
            </div>
          </div>
        )}
        {documentoActual && TIPOS_CON_COBROS.includes(String(documentoActual.tipoDocumento || '').toUpperCase()) && (
          <CobrosMinimal cobrosPOS={cobrosOriginal} loading={cobrosLoading} />
        )}
        <Table
          columns={[
            { title: 'Documento', dataIndex: 'documento', key: 'documento', width: 200 },
            { title: 'Fecha', dataIndex: 'fecha', key: 'fecha', width: 120, render: (v: string) => v ? v.slice(0, 10) : '' },
            { title: 'Monto Original', dataIndex: 'montoOriginal', key: 'montoOriginal', width: 140, align: 'right', render: (v: number) => v?.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
            { title: 'Monto', dataIndex: 'monto', key: 'monto', width: 120, align: 'right', render: (v: number) => v?.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
            { title: 'Pendiente', dataIndex: 'saldoPendiente', key: 'saldoPendiente', width: 120, align: 'right', render: (v: number) => v?.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
          ]}
          dataSource={documentosRelacionados}
          rowKey={(r: any) => r.transaccionAsociadaID || r.id || JSON.stringify(r)}
          size="small"
          pagination={{ pageSize: 5 }}
          scroll={{ y: 200 }}
        />
      </Modal>
    </>
  );
};

export default AntiguedadSaldos;
