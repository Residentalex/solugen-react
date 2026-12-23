import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Card, Tabs, Tag, Spin, Button, Space, Row, Col, Divider, Grid, Typography, Tooltip, Descriptions, Alert, Switch, App, Modal,
} from 'antd';
import {
  LockFilled,
  HistoryOutlined,
  FileTextOutlined,
  EyeOutlined,
  PrinterOutlined,
} from '@ant-design/icons';
import DetalleToolbar from '../../components/DetalleToolbar';
import dayjs from 'dayjs';
import { useAuthStore } from '../../stores/authStore';
import { useCompanyStore } from '../../stores/companyStore';
import { useUIStore } from '../../stores/uiStore';
import { useScreenConfig } from '../../hooks/useScreenConfig';
import { apiClient } from '../../api/client';
import { transaccionBancariaApi } from '../../api/transaccionBancariaApi';
import TransaccionesAsociadasCard from '../../components/TransaccionesAsociadasCard/TransaccionesAsociadasCard';
import SucursalField from '../../components/SucursalField';
import LogTable from '../../components/LogTable';
import AsientosContableTable from '../../components/AsientosContableTable';
import type { AsientoContableDTO, LogDTO } from '../../types/entradaAlmacen';
import EntidadCard from '../../components/EntidadCard';
import ModalAnular from '../../components/ModalAnular/ModalAnular';
import TotalesCard from '../../components/TotalesCard';
import ConceptoInfoLabel from '../../components/ConceptoInfoLabel/ConceptoInfoLabel';
import { formatNumber, toTitleCase, formatDate } from '../../utils/formats';
import { getMonedaPorCodigo, getMonedaSucursalActiva } from '../../utils/moneda';
import { ESTADO_DOCUMENTO_MAP, toEstadoNum, toPeriodoNum } from '../../utils/estadoDocumento';
import ErrorDetalle from '../../components/ErrorDetalle';
import type { TransaccionDTO } from '../../types/transaccion';
import { cuentaBancariaApi } from '../../api/cuentaBancariaApi';
import { reporteChequePopularApi } from '../../api/reporteChequePopularApi';
import type { ReporteChequePopularDTO } from '../../types/reporteChequePopular';

const { Text } = Typography;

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

// Helper para obtener string de fields que pueden ser string u objeto
function strVal(val: any, fallback = '-'): string {
  if (!val) return fallback;
  if (typeof val === 'string') return val;
  if (typeof val === 'object') return val.nombre || val.codigo || fallback;
  return String(val);
}

// Normaliza TransaccionDTO a un objeto compatible con el template existente
function normalizarTransaccion(t: TransaccionDTO): any {
  // El simbolo y el nombre salen del catalogo MONEDAS. Antes se deducia con un ternario
  // binario (`'DOP' ? 'RD$' : 'USD' ? 'US$' : '$'`), que etiquetaba cualquier otra moneda
  // como '$'. Si el catalogo aun no esta cargado se cae a la moneda de la sucursal activa.
  const monedaCatalogo = getMonedaPorCodigo(t.codigoMoneda);
  const monedaSucursal = getMonedaSucursalActiva();
  const monedaSimbolo = monedaCatalogo?.simbolo?.trim() || monedaSucursal.simbolo;
  const monedaNombre = monedaCatalogo?.nombre?.trim() || t.codigoMoneda || monedaSucursal.nombre;
  return {
    ...t,
    // Alias para compatibilidad con el template
    fecha: t.fechaDocumento,
    cuentaBancaria: t.ctaBancaria || '',
    moneda: t.codigoMoneda ? { simbolo: monedaSimbolo, nombre: monedaNombre } : undefined,
    // entidad: si es objeto {codigo, nombre}, usar el nombre como string; si ya es string, dejarlo
    entidad:
      typeof t.entidad === 'object' && t.entidad !== null
        ? (t.entidad as any).nombre || (t.entidad as any).codigo || '-'
        : t.entidad || '-',
    // documento: normalizar a objeto {codigo, nombre}
    documento:
      typeof t.documento === 'object' && t.documento !== null
        ? t.documento
        : { codigo: t.documento || (t as any).codigoTipo || '', nombre: '' },
    // concepto: normalizar a objeto {codigo, nombre}
    concepto:
      typeof t.concepto === 'object' && t.concepto !== null
        ? t.concepto
        : { codigo: '', nombre: t.concepto || '' },
  };
}

const TransaccionBancariaDetalle: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const sucursalActiva = useAuthStore((s: any) => s.sucursalActiva);
  const { data: { fechasCierre } } = useCompanyStore();
  const setActiveModule = useUIStore((s: any) => s.setActiveModule);
  const setPageTitleOverride = useUIStore((s: any) => s.setPageTitleOverride);
  const { screenCode, documentCode } = useScreenConfig();
  const { message } = App.useApp();
  const screens = Grid.useBreakpoint();

  const [data, setData] = useState<any>(null);
  const [rawData, setRawData] = useState<TransaccionDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingError, setLoadingError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalAnularOpen, setModalAnularOpen] = useState(false);
  const [modalChequeOpen, setModalChequeOpen] = useState(false);
  const [esChequePopular, setEsChequePopular] = useState(false);
  const [imprimiendoCheque, setImprimiendoCheque] = useState(false);
  const monedaDefault = getMonedaSucursalActiva();
  const [mostrandoReverso, setMostrandoReverso] = useState(false);
  const [reversoData, setReversoData] = useState<any>(null);
  const [rawReversoData, setRawReversoData] = useState<TransaccionDTO | null>(null);

  // Módulo activo
  useEffect(() => {
    setActiveModule(screenCode);
    return () => setPageTitleOverride('');
  }, [setActiveModule, setPageTitleOverride]);

  // Carga inicial
  useEffect(() => {
    if (!id) return;
    setLoading(true);
    transaccionBancariaApi.obtenerPorId(sucursalActiva, parseInt(id))
      .then((res) => {
        if (!res) {
          message.error('Documento no encontrado en la sucursal seleccionada.');
          setLoadingError(true);
          return;
        }
        const normalizado = normalizarTransaccion(res);
        setData(normalizado);
        setRawData(res);
        setPageTitleOverride(`${strVal(normalizado.documento)}-${normalizado.noDocumento || id}`);
        // Si el documento está anulado y tiene reversoID, cargar el reverso
        if (toEstadoNum(res.estado) === 3 && (res as any).reversoID) {
          transaccionBancariaApi.obtenerPorId(sucursalActiva, (res as any).reversoID)
            .then((revRes) => {
              setReversoData(normalizarTransaccion(revRes));
              setRawReversoData(revRes);
            })
            .catch(() => {
              setReversoData(null);
              setRawReversoData(null);
            });
        } else {
          setReversoData(null);
          setRawReversoData(null);
          setMostrandoReverso(false);
        }
      })
      .catch((err: any) => {
        const msg = err?.response?.data?.errorMessage || 'Error al cargar la transacción bancaria';
        message.error(msg);
        setLoadingError(true);
      })
      .finally(() => setLoading(false));
  }, [id, sucursalActiva, setPageTitleOverride]);

  const handleRefresh = useCallback(() => {
    if (!id) return;
    setLoadingError(false);
    transaccionBancariaApi.obtenerPorId(sucursalActiva, parseInt(id))
      .then((res) => {
        if (!res) {
          message.error('Documento no encontrado en la sucursal seleccionada.');
          setLoadingError(true);
          return;
        }
        const normalizado = normalizarTransaccion(res);
        setData(normalizado);
        setRawData(res);
        setPageTitleOverride(`${strVal(normalizado.documento)}-${normalizado.noDocumento || id}`);
        if (toEstadoNum(res.estado) === 3 && (res as any).reversoID) {
          transaccionBancariaApi.obtenerPorId(sucursalActiva, (res as any).reversoID)
            .then((revRes) => {
              setReversoData(normalizarTransaccion(revRes));
              setRawReversoData(revRes);
            })
            .catch(() => {
              setReversoData(null);
              setRawReversoData(null);
            });
        } else {
          setReversoData(null);
          setRawReversoData(null);
          setMostrandoReverso(false);
        }
      })
      .catch((err: any) => {
        const msg = err?.response?.data?.errorMessage || 'Error al recargar';
        message.error(msg);
        setLoadingError(true);
      })
  }, [id, sucursalActiva, setPageTitleOverride]);

  // === Cheque de Banco Popular ===
  // El formato de cheque Popular solo aplica a documentos de tipo Cheque (CHK) cuya
  // cuenta bancaria pertenezca al Banco Popular. Los demas conservan el reporte anterior.
  useEffect(() => {
    const documento = rawData;
    if (!documento) {
      setEsChequePopular(false);
      return;
    }

    const tipo = String(
      (documento.documento?.codigo || documento.codigoTipo || documento.tipoDocumento || '')
    ).trim().toUpperCase();
    const cuenta = documento.ctaBancaria || '';

    if (tipo !== 'CHK' || !cuenta) {
      setEsChequePopular(false);
      return;
    }

    let cancelado = false;
    cuentaBancariaApi.obtenerPorId(sucursalActiva, cuenta)
      .then((res) => {
        if (cancelado) return;
        const codigoBanco = (res?.codigoBanco || '').trim();
        const banco = (res?.banco || '').toUpperCase();
        setEsChequePopular(codigoBanco === '001' || banco.includes('POPULAR'));
      })
      .catch(() => {
        if (!cancelado) setEsChequePopular(false);
      });

    return () => { cancelado = true; };
  }, [rawData, sucursalActiva]);

  /** Mensaje de error del backend cuando la respuesta viene como Blob. */
  const mensajeErrorBlob = async (err: any, fallback: string): Promise<string> => {
    const cuerpo = err?.response?.data;
    if (cuerpo instanceof Blob) {
      try {
        const texto = await cuerpo.text();
        if (texto) {
          const parsed = JSON.parse(texto);
          if (parsed?.errorMessage) return parsed.errorMessage;
        }
      } catch {
        // Respuesta no JSON: se usa el mensaje generico.
      }
    }
    return extraerMensajeError(err, fallback);
  };

  /** Vista previa / impresion sobre preimpreso del cheque Popular de este documento. */
  const imprimirChequePopular = async (accion: 'vista-previa' | 'imprimir') => {
    if (!rawData) return;

    setImprimiendoCheque(true);
    try {
      const payload: ReporteChequePopularDTO = {
        id: rawData.id ?? 0,
        fechaDocumento: rawData.fechaDocumento || '',
        tipoDocumento: rawData.documento?.codigo || rawData.codigoTipo || 'CHK',
        noDocumento: rawData.noDocumento || '',
        codigoEntidad: rawData.codigoEntidad || '',
        nombreEntidad: rawData.entidad?.nombre || rawData.nombreEntidad || '',
        ctaBancaria: rawData.ctaBancaria || '',
        concepto: rawData.concepto?.nombre || '',
        referencia: rawData.referencia || '',
        total: rawData.total || 0,
        nombreBeneficiario: rawData.nombreBeneficiario || '',
        montoEnLetras: '',
        estado: rawData.estado ?? 0,
        notas: rawData.nota || '',
      };

      const blob = accion === 'vista-previa'
        ? await reporteChequePopularApi.vistaPrevia(sucursalActiva, payload)
        : await reporteChequePopularApi.imprimir(sucursalActiva, payload);

      window.open(URL.createObjectURL(blob), '_blank');
      setModalChequeOpen(false);
    } catch (err: any) {
      message.error(await mensajeErrorBlob(err, 'Error al generar el cheque de Banco Popular'));
    } finally {
      setImprimiendoCheque(false);
    }
  };

  // === Handlers de estado ===
  const handleDesaplicar = async () => {
    if (!id || !data) return;
    setSaving(true);
    try {
      const docCodigo = data.documento?.codigo || (typeof data.documento === 'string' ? data.documento : '');
      const documento = `${docCodigo}-${data.noDocumento}`;
      await transaccionBancariaApi.desaplicarDocBancario(
        sucursalActiva,
        documento,
        data.ctaBancaria || ''
      );
      message.success('Documento desaplicado exitosamente');
      handleRefresh();
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al desaplicar');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleAplicar = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await transaccionBancariaApi.aplicar(sucursalActiva, parseInt(id));
      message.success('Documento aplicado exitosamente');
      handleRefresh();
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al aplicar');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleAnularConfirm = async (dataAnular: { fecha: string; motivo: string; recrearAsientos?: boolean }) => {
    if (!rawData) return;
    setSaving(true);
    try {
      const dto = {
        ...rawData,
        fechaDocumento: dataAnular.fecha,
        nota: `${rawData.nota || ''} Documento anulado por: ${dataAnular.motivo}.`,
        recrearAsientos: dataAnular.recrearAsientos ?? false,
      };
      await transaccionBancariaApi.anular(sucursalActiva, dto as any);
      message.success('Documento anulado exitosamente');
      setModalAnularOpen(false);
      const res = await transaccionBancariaApi.obtenerPorId(sucursalActiva, parseInt(id!));
      const normalizado = normalizarTransaccion(res);
      setData(normalizado);
      setRawData(res);
      if (toEstadoNum(res.estado) === 3 && (res as any).reversoID) {
        const revRes = await transaccionBancariaApi.obtenerPorId(sucursalActiva, (res as any).reversoID);
        setReversoData(normalizarTransaccion(revRes));
        setRawReversoData(revRes);
      } else {
        setReversoData(null);
        setRawReversoData(null);
      }
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al anular');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handlePostear = async () => {
    if (!rawData) return;
    setSaving(true);
    try {
      await transaccionBancariaApi.postearDocumentoBancario(sucursalActiva, rawData as any);
      message.success('Documento posteado exitosamente');
      handleRefresh();
    } catch (err: any) {
      const msg = extraerMensajeError(err, 'Error al postear');
      message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  // Actualizar el título del header al alternar entre Original/Reverso
  useEffect(() => {
    if (mostrandoReverso && reversoData) {
      const doc = reversoData as any;
      setPageTitleOverride(`${strVal(doc.documento)}-${doc.noDocumento || ''}`);
    } else if (data) {
      const doc = data as any;
      setPageTitleOverride(`${strVal(doc.documento)}-${doc.noDocumento || ''}`);
    }
  }, [mostrandoReverso, reversoData, data, setPageTitleOverride]);

  // === Early returns ===
  if (loading || (!data && !loadingError)) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" />
        <div style={{ marginTop: 16 }} className="paces-text-secondary">Cargando transacción bancaria...</div>
      </div>
    );
  }

  if (loadingError && !data) { return <ErrorDetalle rutaVolver="/FTransBanco" onRecargar={handleRefresh} />; }

  if (!data) return null;

  const documentoActivo = mostrandoReverso && reversoData ? reversoData : data;
  const isLarge = screens.xxl === true;
  const estadoInfo = ESTADO_DOCUMENTO_MAP[toEstadoNum(documentoActivo.estado)] || { label: 'Desconocido', color: 'default' };
  const esCerrado = toPeriodoNum(documentoActivo.periodo) === 6;
  const cuentaBancariaVolver = (location.state as any)?.cuentaCodigo || documentoActivo.cuentaBancaria || undefined;
  const searchTextVolver = (location.state as any)?.searchText || undefined;
  const volverState = (cuentaBancariaVolver || searchTextVolver) ? { cuentaCodigo: cuentaBancariaVolver, searchText: searchTextVolver } : undefined;

  return (
    <div>
      {loadingError && (
        <Alert
          message="Error al cargar detalle de transacción bancaria"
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
        modulo="FTransBanco"
        estado={documentoActivo.estado}
        periodo={documentoActivo.periodo}
        saving={saving}
        onVolver={() => navigate('/FTransBanco', volverState ? { state: volverState } : undefined)}
        onEditar={() => navigate(`/FTransBanco/${id}/editar`)}
        onAplicar={handleAplicar}
        onAnular={async () => setModalAnularOpen(true)}
        onPostear={handlePostear}
        onDesaplicar={handleDesaplicar}
        showImprimir={true}
        onImprimir={async () => {
          if (esChequePopular) {
            setModalChequeOpen(true);
            return;
          }

          const payload: any = {
            id: parseInt(id || '0'),
            fechaDocumento: rawData?.fechaDocumento || '',
            tipoDocumento: rawData?.tipoDocumento || '',
            noDocumento: rawData?.noDocumento || '',
            codigoEntidad: rawData?.codigoEntidad || '',
            nombreEntidad: rawData?.entidad?.nombre || rawData?.entidad || '',
            ctaBancaria: rawData?.ctaBancaria || data?.cuentaBancaria || '',
            concepto: rawData?.concepto?.nombre || rawData?.concepto || '',
            referencia: rawData?.referencia || '',
            total: rawData?.total || 0,
            nombreBeneficiario: rawData?.nombreBeneficiario || '',
            montoEnLetras: '',
            estado: rawData?.estado || 0,
            notas: rawData?.nota || '',
            documentosAsociados: (data as any)?.transaccionesAsociadas || [],
          };
          try {
            const { data: blobData } = await apiClient.post('/reportes/banco/cheque', payload, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([blobData], { type: 'application/pdf' }));
            window.open(url, '_blank');
          } catch (err: any) {
            message.error(err?.response?.data?.errorMessage || 'Error al imprimir el reporte');
          }
        }}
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

      {isLarge ? (
        /* === DESKTOP LAYOUT (≥ xxl) === */
        <Row gutter={16}>
          <Col xxl={18}>
            {/* Datos Generales */}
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
                </Space>
              </div>
            } style={{ marginBottom: 16 }}>
              <Descriptions bordered size="small" column={3} styles={{ content: { background: 'transparent' } }}>
                {/* Fila 1: Documento | Concepto | Cuenta Bancaria */}
                <Descriptions.Item label="Documento">{strVal(documentoActivo.documento)}</Descriptions.Item>
                <Descriptions.Item label="Concepto">{strVal(documentoActivo.concepto)}<ConceptoInfoLabel concepto={documentoActivo.concepto} /></Descriptions.Item>
                <Descriptions.Item label="Cuenta Bancaria">
                  <Text strong style={{ color: '#556ee6' }}>{documentoActivo.cuentaBancaria || '-'}</Text>
                </Descriptions.Item>

                {/* Fila 2: Fecha Doc | Entidad | Referencia */}
                <Descriptions.Item label="Fecha Doc">{formatDate(documentoActivo.fecha)}</Descriptions.Item>
                <Descriptions.Item label="Entidad">{strVal(documentoActivo.entidad)}</Descriptions.Item>
                <Descriptions.Item label="Referencia">{documentoActivo.referencia || '-'}</Descriptions.Item>

                {/* Fila 3: Sucursal | Beneficiario */}
                <Descriptions.Item label="Sucursal">
                  <SucursalField codigoSucursal={documentoActivo.codigoSucursal} sucursal={documentoActivo.sucursal} />
                </Descriptions.Item>
                <Descriptions.Item label="Beneficiario">{(documentoActivo as any)?.nombreBeneficiario || '-'}</Descriptions.Item>
                <Descriptions.Item label=""> </Descriptions.Item>

                {/* Fila 4: Nota (span 3) */}
                <Descriptions.Item label="Nota" span={3}>
                  <span className="paces-nota-memo">{documentoActivo.nota || '-'}</span>
                </Descriptions.Item>
              </Descriptions>
            </Card>

            {/* Tabs */}
            <Tabs
              defaultActiveKey="detalles"
              type="card"
              items={[
                {
                  key: 'detalles',
                  icon: <FileTextOutlined />,
                  label: `Documentos Relacionados (${(data as any)?.transaccionesAsociadas?.length || 0})`,
                  children: (
                    <TransaccionesAsociadasCard
                      documentos={(data as any)?.transaccionesAsociadas || []}
                      readOnly={false}
                    />
                  ),
                },
                {
                  key: 'asientos',
                  label: `Asientos (${documentoActivo.asientos?.length || 0})`,
                  children: (
                    <AsientosContableTable asientos={documentoActivo.asientos || []} scroll={{ x: 900 }} />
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
            <EntidadCard entidad={{
              nombre: typeof documentoActivo.entidad === 'string' ? documentoActivo.entidad : documentoActivo.entidad?.nombre || '',
              codigo: documentoActivo.entidad?.codigo || '',
              identificacion: documentoActivo.entidad?.identificacion || '',
              telefono: documentoActivo.entidad?.telefono || '',
              direccion: documentoActivo.entidad?.direccion || '',
            }} fallbackTitulo="Entidad" />
            <TotalesCard
              subTotal={documentoActivo.subTotal ?? documentoActivo.total ?? 0}
              descuento={documentoActivo.descuento ?? 0}
              impuestos={documentoActivo.impuestos ?? 0}
              retenciones={documentoActivo.retenciones ?? 0}
              total={documentoActivo.total ?? 0}
              alignRight={false}
              monedaSimbolo={documentoActivo.moneda?.simbolo || monedaDefault.simbolo}
              monedaNombre={documentoActivo.moneda?.nombre || monedaDefault.nombre}
              tasa={documentoActivo.tasa ?? 1}
            />
          </Col>
        </Row>
      ) : (
        /* === MOBILE LAYOUT (< xxl) === */
        <div>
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
                </Space>
              </div>
            } style={{ marginBottom: 16 }}>
              <Descriptions bordered size="small" column={1} styles={{ content: { background: 'transparent' } }}>
                <Descriptions.Item label="Documento">{strVal(documentoActivo.documento)}</Descriptions.Item>
                <Descriptions.Item label="Concepto">{strVal(documentoActivo.concepto)}<ConceptoInfoLabel concepto={documentoActivo.concepto} /></Descriptions.Item>
                <Descriptions.Item label="Cuenta Bancaria">
                  <Text strong style={{ color: '#556ee6' }}>{documentoActivo.cuentaBancaria || '-'}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="Fecha Doc">{formatDate(documentoActivo.fecha)}</Descriptions.Item>
                <Descriptions.Item label="Entidad">{strVal(documentoActivo.entidad)}</Descriptions.Item>
                <Descriptions.Item label="Referencia">{documentoActivo.referencia || '-'}</Descriptions.Item>
                <Descriptions.Item label="Sucursal">
                  <SucursalField codigoSucursal={documentoActivo.codigoSucursal} sucursal={documentoActivo.sucursal} />
                </Descriptions.Item>
                <Descriptions.Item label="Beneficiario">{(documentoActivo as any)?.nombreBeneficiario || '-'}</Descriptions.Item>
                <Descriptions.Item label="Nota">
                  <span className="paces-nota-memo">{documentoActivo.nota || '-'}</span>
                </Descriptions.Item>
              </Descriptions>
          </Card>

          <Tabs
            defaultActiveKey="detalles"
            type="card"
            items={[
              {
                key: 'detalles',
                icon: <FileTextOutlined />,
                label: `Documentos Relacionados (${(data as any)?.transaccionesAsociadas?.length || 0})`,
                children: (
                  <TransaccionesAsociadasCard
                    documentos={(data as any)?.transaccionesAsociadas || []}
                    readOnly={false}
                  />
                ),
              },
              {
                key: 'asientos',
                label: `Asientos (${documentoActivo.asientos?.length || 0})`,
                children: (
                  <AsientosContableTable asientos={documentoActivo.asientos || []} scroll={{ x: 900 }} />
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
            <TotalesCard
              subTotal={documentoActivo.subTotal ?? documentoActivo.total ?? 0}
              descuento={documentoActivo.descuento ?? 0}
              impuestos={documentoActivo.impuestos ?? 0}
              retenciones={documentoActivo.retenciones ?? 0}
              total={documentoActivo.total ?? 0}
              alignRight={true}
              monedaSimbolo={documentoActivo.moneda?.simbolo || monedaDefault.simbolo}
              monedaNombre={documentoActivo.moneda?.nombre || monedaDefault.nombre}
              tasa={documentoActivo.tasa ?? 1}
            />
          </div>
        </div>
      )}
      <ModalAnular
        open={modalAnularOpen}
        onClose={() => setModalAnularOpen(false)}
        onConfirm={handleAnularConfirm}
        documento={`${data?.documento?.codigo || data?.codigoTipo || ''}-${data?.noDocumento || ''}`}
        fechaDocumento={rawData?.fechaDocumento || ''}
        periodoCerrado={esCerrado}
        periodoCerradoSinCierre={esCerrado && !fechasCierre?.[sucursalActiva]}
        fechaMinima={
          esCerrado && fechasCierre?.[sucursalActiva]
            ? dayjs(fechasCierre[sucursalActiva]).add(1, 'day').format('YYYY-MM-DD')
            : undefined
        }
      />

      <Modal
        open={modalChequeOpen}
        title="Cheque de Banco Popular"
        onCancel={() => setModalChequeOpen(false)}
        footer={null}
        width={420}
        destroyOnClose
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Button
            block
            icon={<EyeOutlined />}
            loading={imprimiendoCheque}
            onClick={() => imprimirChequePopular('vista-previa')}
          >
            Vista previa del cheque
          </Button>
          <Button
            block
            type="primary"
            icon={<PrinterOutlined />}
            loading={imprimiendoCheque}
            onClick={() => imprimirChequePopular('imprimir')}
          >
            Imprimir sobre papel preimpreso
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            La vista previa incluye el fondo del cheque y el numero. La impresion sobre papel
            preimpreso solo lleva fecha, beneficiario e importes.
          </Text>
        </Space>
      </Modal>
    </div>
  );
};

export default TransaccionBancariaDetalle;
