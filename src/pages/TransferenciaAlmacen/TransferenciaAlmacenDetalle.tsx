import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Card, Descriptions, Table, Tabs, Tag, Spin, Button, Space, Divider, Input, Typography, Tooltip, Modal, Alert, App, Switch
} from 'antd';
import ColumnVisibilityToggle from '../../components/ColumnVisibilityToggle';
import type { ColumnConfig } from '../../components/ColumnVisibilityToggle';
import {
  InboxOutlined,
  LockFilled,
  FileTextOutlined,
  FileSearchOutlined,
  HistoryOutlined,
} from '@ant-design/icons';
import DetalleToolbar from '../../components/DetalleToolbar';
import dayjs from 'dayjs';
import { useAuthStore } from '../../stores/authStore';
import { useCompanyStore } from '../../stores/companyStore';
import { useUIStore } from '../../stores/uiStore';
import { useScreenConfig } from '../../hooks/useScreenConfig';
import { apiClient } from '../../api/client';
import { documentoImpresionApi } from '../../api/documentoImpresionApi';
import { transferenciaAlmacenApi } from '../../api/transferenciaAlmacenApi';
import { obtenerNombreEnumSucursal } from '../../utils/sucursalEnumMapper';
import SucursalField from '../../components/SucursalField';
import LogTable from '../../components/LogTable';
import AsientosContableTable from '../../components/AsientosContableTable';
import { useAplicar } from '../../hooks/useAplicar';
import { ModalProgreso } from '../../components/ModalProgreso/ModalProgreso';
import ModalDesaplicar from '../../components/ModalDesaplicar/ModalDesaplicar';
import ModalAnular from '../../components/ModalAnular/ModalAnular';
import ModalVisorScanner from '../../components/ModalVisorScanner/ModalVisorScanner';
import { documentoRelacionApi, type DocumentoRelacionDTO } from '../../api/documentoRelacionApi';
import DocumentosRelacionadosCard from '../../components/DocumentosRelacionadosCard';
import ConceptoInfoLabel from '../../components/ConceptoInfoLabel/ConceptoInfoLabel';
import { formatNumber, toTitleCase, formatDate } from '../../utils/formats';
import { resolveEstado, toEstadoNum, toPeriodoNum } from '../../utils/estadoDocumento';
import ErrorDetalle from '../../components/ErrorDetalle';

const { Text } = Typography;

const DETALLE_COLUMNS_CONFIG: ColumnConfig[] = [
  { key: 'codigo', label: 'Código', defaultVisible: true },
  { key: 'articulo', label: 'Artículo', defaultVisible: true },
  { key: 'cantidad', label: 'Cantidad', defaultVisible: true },
  { key: 'costo', label: 'Costo', defaultVisible: true },
  { key: 'factor', label: 'Factor', defaultVisible: false },
];

const DETALLE_DEFAULT_VISIBLE_KEYS = DETALLE_COLUMNS_CONFIG
  .filter((c) => c.defaultVisible !== false)
  .map((c) => c.key);

const LS_DETALLE_VISIBLE_COLUMNS_KEY = 'tsa_detalle_visibleColumns';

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

const TransferenciaAlmacenDetalle: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const { data: { fechasCierre } } = useCompanyStore();
  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const { screenCode, documentCode } = useScreenConfig();
  const [data, setData] = useState<any>(null);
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
  const operacion = useAplicar();
  const [operacionTitulo, setOperacionTitulo] = useState('');
  const [modalDesaplicarOpen, setModalDesaplicarOpen] = useState(false);
  const [modalAnularOpen, setModalAnularOpen] = useState(false);
  const [sucursalDestino, setSucursalDestino] = useState<number | undefined>(undefined);
  const [mostrandoReverso, setMostrandoReverso] = useState(false);
  const [reversoData, setReversoData] = useState<any>(null);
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

  useEffect(() => {
    setActiveModule(screenCode);
    return () => setPageTitleOverride('');
  }, [setActiveModule, setPageTitleOverride]);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setLoadingError(false);
    transferenciaAlmacenApi.obtenerPorId(sucursalActiva, parseInt(id))
      .then((res) => {
        setData(res);
        setPageTitleOverride(`${res.documento.codigo}-${res.noDocumento}`);
        // Si el documento está anulado y tiene reversoId, cargar el reverso
        if (toEstadoNum(res.estado) === 3 && (res as any).reversoID) {
          transferenciaAlmacenApi.obtenerPorId(sucursalActiva, (res as any).reversoID)
            .then((revRes) => setReversoData(revRes))
            .catch(() => setReversoData(null));
        } else {
          setReversoData(null);
          setMostrandoReverso(false);
        }
        // Verificar si tiene documento escaneado
        transferenciaAlmacenApi.verificarScan(sucursalActiva, parseInt(id))
          .then((scanRes) => setTieneScan(scanRes.existe))
          .catch(() => setTieneScan(false));
      })
      .catch((err: any) => {
        const msg = extraerMensajeError(err, 'Error al cargar el documento');
        messageApi.error(msg);
        setLoadingError(true);
      })
      .finally(() => setLoading(false));
  }, [id, sucursalActiva, setPageTitleOverride]);

  // Actualizar el título del header al alternar entre Original/Reverso
  useEffect(() => {
    if (mostrandoReverso && reversoData) {
      const doc = reversoData as any;
      setPageTitleOverride(`${doc.documento?.codigo || 'TRP'}-${doc.noDocumento || ''}`);
    } else if (data) {
      const doc = data as any;
      setPageTitleOverride(`${doc.documento?.codigo || 'TRP'}-${doc.noDocumento || ''}`);
    }
  }, [mostrandoReverso, reversoData, data, setPageTitleOverride]);

  const handleRefresh = useCallback(() => {
    if (!id) return;
    setLoadingError(false);
    transferenciaAlmacenApi.obtenerPorId(sucursalActiva, parseInt(id))
      .then((res) => {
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
          transferenciaAlmacenApi.obtenerPorId(sucursalActiva, (res as any).reversoID)
            .then((revRes) => setReversoData(revRes))
            .catch(() => setReversoData(null));
        } else {
          setReversoData(null);
          setMostrandoReverso(false);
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
  }, [id, sucursalActiva, setPageTitleOverride]);

  const handleVerScanner = async () => {
    if (!id) return;
    setScannerLoading(true);
    try {
      const blob = await transferenciaAlmacenApi.descargarScan(sucursalActiva, parseInt(id));
      const url = URL.createObjectURL(blob);
      setScannerUrl(url);
      setScannerModalOpen(true);
    } catch {
      messageApi.error('Error al cargar el archivo escaneado');
    } finally {
      setScannerLoading(false);
    }
  };

  // Cargar documentos relacionados desde DOCUMENTOS_RELACION
  useEffect(() => {
    if (!data?.id) return;
    documentoRelacionApi.obtenerPorTransaccion(data.id)
      .then(rel => setDocumentosRelacionados(rel || []))
      .catch(() => {
        setDocumentosRelacionados([]);
        messageApi.warning('No se pudieron cargar los documentos relacionados');
      });
  }, [data?.id]);

  if (loading || (!data && !loadingError)) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" />
        <div style={{ marginTop: 16 }} className="paces-text-secondary">Cargando documento...</div>
      </div>
    );
  }
  if (loadingError && !data) { return <ErrorDetalle rutaVolver="/FALM" onRecargar={handleRefresh} />; }

  const documentoActivo = mostrandoReverso && reversoData ? reversoData : data;
  const estadoInfo = resolveEstado(documentoActivo.estado);
  const esCerrado = toPeriodoNum(documentoActivo.periodo) === 6;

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
      title: 'Costo',
      dataIndex: 'costo',
      key: 'costo',
      width: 130,
      align: 'right' as const,
      onCell: () => ({ style: { verticalAlign: 'top' } }),
      responsive: ['md' as const, 'lg' as const, 'xl' as const, 'xxl' as const],
      render: (_: any, record: any) => <div>{formatNumber(record.costo || 0)}</div>,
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

  // asientoColumns reemplazado por AsientosContableTable compartido

  // ===== Handlers de acciones de estado =====
  const handleAplicar = () => {
    if (!id) return;
    // TRP - transferencia no requiere scanner check
    setOperacionTitulo(`Aplicando TRP-${data?.noDocumento || id}`);
    operacion.ejecutar(
      `/TRP/${sucursalActiva}/aplicar/${id}`,
      handleRefresh
    );
  };

  const handleDesaplicarConfirm = async (motivo: string) => {
    if (!id || !data) return;
    try {
      const documento = `${data.documento.codigo}-${data.noDocumento}`;
      await transferenciaAlmacenApi.desaplicar(sucursalActiva, documento);
      messageApi.success('Documento desaplicado exitosamente');
      setModalDesaplicarOpen(false);
      const res = await transferenciaAlmacenApi.obtenerPorId(sucursalActiva, parseInt(id));
      setData(res);
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al desaplicar');
      messageApi.error(msg);
      throw err; // Re-lanzar para que el modal no se cierre en error
    }
  };

  const handleAnularConfirm = async (dataAnular: { fecha: string; motivo: string; recrearAsientos?: boolean }) => {
    if (!data || !id) return;
    try {
      const payload = { ...(data as any), motivo: dataAnular.motivo, fechaDocumento: dataAnular.fecha, recrearAsientos: dataAnular.recrearAsientos ?? false };
      await transferenciaAlmacenApi.anular(sucursalActiva, payload);
      messageApi.success('Documento anulado exitosamente');
      setModalAnularOpen(false);
      const res = await transferenciaAlmacenApi.obtenerPorId(sucursalActiva, parseInt(id));
      setData(res);
      if (res.estado === 3 && (res as any).reversoID) {
        const revRes = await transferenciaAlmacenApi.obtenerPorId(sucursalActiva, (res as any).reversoID);
        setReversoData(revRes);
      } else {
        setReversoData(null);
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al anular');
      messageApi.error(msg);
      throw err;
    }
  };

  const handlePostear = () => {
    if (!data) return;
    setOperacionTitulo(`Posteando TRP-${data?.noDocumento || id}`);
    operacion.ejecutar(
      `/TRP/${sucursalActiva}/postear`,
      handleRefresh,
      data
    );
  };

  const handleRevisado = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await transferenciaAlmacenApi.revisado(sucursalActiva, parseInt(id));
      messageApi.success('Documento marcado como revisado');
      const res = await transferenciaAlmacenApi.obtenerPorId(sucursalActiva, parseInt(id));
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
      await transferenciaAlmacenApi.reversar(sucursalActiva, parseInt(id));
      messageApi.success('Documento reversado exitosamente');
      const res = await transferenciaAlmacenApi.obtenerPorId(sucursalActiva, parseInt(id));
      setData(res);
      if (res.estado === 3 && (res as any).reversoID) {
        const revRes = await transferenciaAlmacenApi.obtenerPorId(sucursalActiva, (res as any).reversoID);
        setReversoData(revRes);
      } else {
        setReversoData(null);
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al reversar');
      messageApi.error(msg);
    } finally {
      setSaving(false);
    }
  };

  // ===== Datos Generales card (compartido desktop/mobile) =====
  const renderDatosGenerales = (columnCount: number) => (
    <Card className="paces-card" size="small" title={
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>Datos Generales</span>
        <Space>
          {esCerrado && (
            <Tooltip title="Período contable cerrado">
              <LockFilled style={{ fontSize: 14, color: '#595959' }} />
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
    } style={{ marginBottom: 16 }}>
      <Descriptions bordered size="small" column={columnCount} styles={{ content: { background: 'transparent' } }}>
        {/* Fila 1 */}
        <Descriptions.Item label="Fecha Doc.:">
          {formatDate(documentoActivo.fechaDocumento)}
        </Descriptions.Item>
        <Descriptions.Item label="Concepto:">
          {documentoActivo.concepto?.codigo ? `${documentoActivo.concepto.codigo} - ${toTitleCase(documentoActivo.concepto.nombre || '')}` : (documentoActivo.concepto?.nombre ? toTitleCase(documentoActivo.concepto.nombre) : '-')}
          <ConceptoInfoLabel concepto={documentoActivo.concepto} />
        </Descriptions.Item>
        <Descriptions.Item label="Tipo:">{documentoActivo.tipo?.nombre || documentoActivo.codigoTipo || '-'}</Descriptions.Item>

        {/* Fila 2 */}
        <Descriptions.Item label="Almacén Origen:">
          {documentoActivo.almacen?.nombre ? toTitleCase(documentoActivo.almacen.nombre) : '-'}
        </Descriptions.Item>
        <Descriptions.Item label="Almacén Destino:">
          {documentoActivo.almacenDestino?.nombre ? toTitleCase(documentoActivo.almacenDestino.nombre) : '-'}
        </Descriptions.Item>
        <Descriptions.Item label="Sucursal:">
          <SucursalField codigoSucursal={documentoActivo.codigoSucursal} sucursal={documentoActivo.sucursal} />
        </Descriptions.Item>

        {/* Fila 3 */}
        <Descriptions.Item label="Nota:" span={columnCount}>
          <span className="paces-nota-memo">{documentoActivo.nota || '-'}</span>
        </Descriptions.Item>
      </Descriptions>
    </Card>
  );

  // ===== Tabs (compartido desktop/mobile) =====
  const renderTabs = () => (
    <Tabs
      defaultActiveKey="detalles"
      type="card"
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
          icon: <InboxOutlined />, label: `Productos/Servicios (${detallesFiltrados.length}${detalleSearch ? `/${documentoActivo.detalles?.length || 0}` : ''})`,
          children: (
            <Table dataSource={detallesFiltrados} columns={detalleColumnsFiltered} rowKey="id" size="small" pagination={false} scroll={{ x: 1130 }} />
          ),
        },
        {
          key: 'asientos',
          label: `Asientos (${documentoActivo.asientos?.length || 0})`,
          children: (
            <AsientosContableTable asientos={documentoActivo.asientos || []} scroll={{ x: 600 }} rowKey={(r: any) => r.id || r.asientoID} />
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
  );

  return (
    <div>
      {loadingError && (
        <Alert
          message="Error al cargar detalle de transferencia de almacén"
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
        modulo="FTRP"
        estado={documentoActivo.estado}
        periodo={documentoActivo.periodo}
        revisado={documentoActivo.revisado}
        saving={saving}
        imprimiendo={imprimiendo}
        operacionLoading={operacion?.loading}
        onVolver={() => navigate(-1)}
        onImprimir={async () => {
          setImprimiendo(true);
          try {
            try {
              await documentoImpresionApi.marcarImpreso('TRP', sucursalActiva, parseInt(id ?? '0'));
            } catch (errImprimir: any) {
              messageApi.error(errImprimir?.response?.data?.errorMessage || errImprimir?.response?.data?.ErrorMessage || 'Error al marcar el documento como impreso');
              return;
            }
            const sucursalParam = documentoActivo.codigoSucursal
              ? obtenerNombreEnumSucursal(documentoActivo.codigoSucursal)
              : sucursalActiva;
            const res = await apiClient.post('/reportes/inventario/transferencia', data, {
              responseType: 'blob',
            });
            const blobUrl = URL.createObjectURL(res.data);
            window.open(blobUrl, '_blank');
          } catch {
            messageApi.error('Error al generar el PDF');
          } finally {
            setImprimiendo(false);
          }
        }}
        onEditar={() => navigate(`/FTRP/${id}/editar`)}
        onAplicar={handleAplicar}
        confirmActions={false}
        onAnular={async () => setModalAnularOpen(true)}
        onPostear={handlePostear}
        onRevisado={handleRevisado}
        onDesaplicar={async () => setModalDesaplicarOpen(true)}
        onReversar={handleReversar}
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

      {/* Siempre una sola columna — no hay TotalesCard ni EntidadCard */}
      <div>
        {renderDatosGenerales(3)}
        {renderTabs()}
        <DocumentosRelacionadosCard
          documentos={documentosRelacionados}
          currentId={data?.id}
        />
      </div>

      <ModalVisorScanner
        open={scannerModalOpen}
        titulo="Documento Escaneado"
        url={scannerUrl}
        loading={scannerLoading}
        onClose={() => { setScannerModalOpen(false); setScannerUrl(null); }}
      />

      {/* Modal Desaplicar */}
      <ModalDesaplicar
        open={modalDesaplicarOpen}
        onClose={() => setModalDesaplicarOpen(false)}
        onConfirm={handleDesaplicarConfirm}
        tituloDocumento={`${data?.documento?.codigo || 'TRP'}-${data?.noDocumento || id}`}
        loading={saving}
      />

      {/* Modal Anular */}
      <ModalAnular
        open={modalAnularOpen}
        onClose={() => setModalAnularOpen(false)}
        onConfirm={handleAnularConfirm}
        documento={`${data?.documento?.codigo || 'TRP'}-${data?.noDocumento || ''}`}
        fechaDocumento={data?.fechaDocumento || ''}
        periodoCerrado={toPeriodoNum(data?.periodo) === 6}
        periodoCerradoSinCierre={toPeriodoNum(data?.periodo) === 6 && !fechasCierre?.[sucursalActiva]}
        fechaMinima={
          toPeriodoNum(data?.periodo) === 6 && fechasCierre?.[sucursalActiva]
            ? dayjs(fechasCierre[sucursalActiva]).add(1, 'day').format('YYYY-MM-DD')
            : undefined
        }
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
    </div>
  );
};

export default TransferenciaAlmacenDetalle;
