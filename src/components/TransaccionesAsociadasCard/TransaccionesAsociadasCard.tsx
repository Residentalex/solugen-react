import React, { useMemo } from 'react';
import { Card, Table, Typography, Empty, Skeleton, Tag } from 'antd';
import { FileTextOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { formatNumber, formatDate } from '../../utils/formats';

const { Text } = Typography;

export interface DocumentoAsociadoItem {
  id: number;
  transaccionAsociadaID?: number;
  documento?: string;
  tipoDocumento?: string;
  noDocumento?: string;
  nCF?: string;
  montoOriginal?: number;
  pagado?: number;
  saldoPendiente?: number;
  monto?: number;
  fecha?: string;
  estado?: number;
  perdida?: number;
  descuento?: number;
  retencion?: number;
  /** Origen de la cuenta del documento: "Debito" | "Credito" (viene de ENTDOC.DEB_CRED). */
  origenCuenta?: string;
  esDocumentoInventario?: boolean;
  /** Codigo de MONEDAS.CODIGO. Debe igualar al del documento principal. */
  codigoMoneda?: string;
  /** Tasa del documento relacionado frente a la moneda nacional */
  tasa?: number;
}

export interface TransaccionesAsociadasCardProps {
  documentos: DocumentoAsociadoItem[];
  readOnly?: boolean;
  loading?: boolean;
  scrollX?: number;
  emptyText?: string;
  onDocumentoClick?: (doc: DocumentoAsociadoItem) => void;
  rutas?: Record<string, string>;
  ocultarPerdida?: boolean;
  /** Muestra la columna "Retención" entre "Monto Original" y "Pagado". */
  mostrarRetencion?: boolean;
}

const RUTAS_DEFAULT: Record<string, string> = {
  ND:   '/FNDSUP',
  NC:   '/FNCSUP',
  TRN:  '/FTRN',
  RDE:  '/FRDE',
  ENP:  '/FENP',
  DVC:  '/FDVC',
  SAP:  '/FSAP',
  DEV:  '/FDEV',
  PV:   '/FPV',
};

const TransaccionesAsociadasCard: React.FC<TransaccionesAsociadasCardProps> = ({
  documentos = [],
  readOnly = false,
  loading = false,
  scrollX,
  emptyText,
  onDocumentoClick,
  rutas,
  ocultarPerdida = false,
  mostrarRetencion = false,
}) => {
  const navigate = useNavigate();

  const docsNormalizados = useMemo(() =>
    documentos.map((d: any) => ({ ...d, nCF: d.nCF || d.ncf || '', perdida: d.perdida || 0, descuento: d.descuento || 0, esDocumentoInventario: d.esDocumentoInventario ?? false })),
    [documentos]
  );

  const columns = [
    { title: 'Fecha', dataIndex: 'fecha', key: 'fecha', width: 110, render: (v: string) => v ? formatDate(v) : '-' },
    {
      title: 'Documento',
      key: 'documento',
      width: 140,
      render: (_: any, record: DocumentoAsociadoItem) => {
        const label = record.documento || `${record.tipoDocumento || '?'}-${record.noDocumento || '?'}`;
        const tieneNavegacion = !readOnly || onDocumentoClick || rutas;
        const content = tieneNavegacion
          ? <a className="paces-doc-link" style={{ cursor: 'pointer' }}>{label}</a>
          : <Text>{label}</Text>;

        if (record.esDocumentoInventario) {
          return (
            <div style={{ borderLeft: '3px solid #fa8c16', paddingLeft: 8 }}>
              {content}
            </div>
          );
        }
        return content;
      },
    },
    {
      title: 'NCF',
      dataIndex: 'nCF',
      key: 'nCF',
      width: 130,
      render: (v: string) => v || '-',
    },
    {
      title: 'Monto Original',
      dataIndex: 'montoOriginal',
      key: 'montoOriginal',
      width: 130,
      align: 'right' as const,
      render: (v: number) => formatNumber(v ?? 0),
    },
    ...(mostrarRetencion ? [{
      title: 'Retención',
      dataIndex: 'retencion',
      key: 'retencion',
      width: 110,
      align: 'right' as const,
      render: (v: number, record: DocumentoAsociadoItem) =>
        record.origenCuenta === 'Debito' ? '' : formatNumber(v ?? 0),
    }] : []),
    {
      title: 'Pagado',
      dataIndex: 'pagado',
      key: 'pagado',
      width: 120,
      align: 'right' as const,
      render: (v: number, record: DocumentoAsociadoItem) =>
        mostrarRetencion && record.origenCuenta === 'Debito' ? '' : formatNumber(v ?? 0),
    },
    {
      title: 'Descuento',
      dataIndex: 'descuento',
      key: 'descuento',
      width: 120,
      align: 'right' as const,
      render: (v: number) => formatNumber(v ?? 0),
    },
    {
      title: 'Pendiente',
      key: 'pendiente',
      width: 120,
      align: 'right' as const,
      render: (_: any, record: DocumentoAsociadoItem) =>
        formatNumber(Math.max(0, (record.montoOriginal ?? 0) - (record.pagado ?? 0) - (record.descuento ?? 0))),
    },
    {
      title: 'Monto',
      dataIndex: 'monto',
      key: 'monto',
      width: 120,
      align: 'right' as const,
      render: (v: number) => <Text strong>{formatNumber(v ?? 0)}</Text>,
    },
    ...(!ocultarPerdida ? [{
      title: 'Pérdida',
      dataIndex: 'perdida',
      key: 'perdida',
      width: 110,
      align: 'right' as const,
      render: (v: number) => <Text>{formatNumber(v ?? 0)}</Text>,
    }] : []),
  ];

  const renderContent = () => {
    if (loading) {
      return <Skeleton active paragraph={{ rows: 3 }} />;
    }

    if (documentos.length === 0) {
      return (
        <Empty
          image={<FileTextOutlined style={{ fontSize: 32, color: '#bfbfbf' }} />}
          imageStyle={{ height: 40 }}
          description={
            <span className="paces-text-secondary" style={{ fontSize: 13 }}>
              {emptyText || 'Sin documentos asociados'}
            </span>
          }
        />
      );
    }

    return (
      <Table
        dataSource={docsNormalizados}
        rowKey={(r: DocumentoAsociadoItem) => r.transaccionAsociadaID ?? r.id}
        size="small"
        pagination={false}
        scroll={{ x: scrollX || (mostrarRetencion ? 1100 : 900) }}
        summary={() => {
          const totales = docsNormalizados.reduce(
            (acc, d) => {
              acc.montoOriginal += d.montoOriginal || 0;
              if (!mostrarRetencion || d.origenCuenta !== 'Debito') {
                acc.pagado += d.pagado || 0;
              }
              if (mostrarRetencion && d.origenCuenta !== 'Debito') {
                acc.retencion += d.retencion || 0;
              }
              acc.descuento += d.descuento || 0;
              acc.pendiente += Math.max(0, (d.montoOriginal || 0) - (d.pagado || 0) - (d.descuento || 0));
              acc.monto += d.monto || 0;
              acc.perdida += d.perdida || 0;
              return acc;
            },
            { montoOriginal: 0, pagado: 0, retencion: 0, descuento: 0, pendiente: 0, monto: 0, perdida: 0 }
          );

          const offset = mostrarRetencion ? 1 : 0;

          return (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} align="left">
                <Text strong>Totales</Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell index={1} />
              <Table.Summary.Cell index={2} />
              <Table.Summary.Cell index={3} align="right">
                <Text strong>{formatNumber(totales.montoOriginal)}</Text>
              </Table.Summary.Cell>
              {mostrarRetencion && (
                <Table.Summary.Cell index={4} align="right">
                  <Text strong>{formatNumber(totales.retencion)}</Text>
                </Table.Summary.Cell>
              )}
              <Table.Summary.Cell index={4 + offset} align="right">
                <Text strong>{formatNumber(totales.pagado)}</Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell index={5 + offset} align="right">
                <Text strong>{formatNumber(totales.descuento)}</Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell index={6 + offset} align="right">
                <Text strong>{formatNumber(totales.pendiente)}</Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell index={7 + offset} align="right">
                <Text strong>{formatNumber(totales.monto)}</Text>
              </Table.Summary.Cell>
              {!ocultarPerdida && (
                <Table.Summary.Cell index={8 + offset} align="right">
                  <Text strong>{formatNumber(totales.perdida)}</Text>
                </Table.Summary.Cell>
              )}
            </Table.Summary.Row>
          );
        }}
        onRow={(!readOnly || onDocumentoClick || rutas) ? (record: DocumentoAsociadoItem) => ({
          onClick: () => {
            if (onDocumentoClick) {
              onDocumentoClick(record);
            } else {
              const rutasFinal = { ...RUTAS_DEFAULT, ...rutas };
              const ruta = rutasFinal[record.tipoDocumento || ''] || '/FTRN';
              navigate(`${ruta}/${record.transaccionAsociadaID ?? record.id}`);
            }
          },
          style: { cursor: 'pointer' },
          className: 'paces-row-hover',
        }) : undefined}
        columns={columns}
      />
    );
  };

  return (
    <Card className="paces-card" size="small">
      {renderContent()}
    </Card>
  );
};

export default TransaccionesAsociadasCard;
