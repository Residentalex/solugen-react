import React, { useState, useCallback, useEffect } from 'react';
import {
  Card,
  Table,
  Input,
  Button,
  Row,
  Col,
  Typography,
  Space,
  Alert,
  App,
  Avatar,
  Divider,
  Tag,
} from 'antd';
import {
  SearchOutlined,
  ShopOutlined,
  EyeOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useAuthStore } from '../../stores/authStore';
import { useAnalisisProducto } from '../../hooks/useAnalisisProducto';
import AnalisisSucursalesGrid from '../../components/AnalisisProducto/AnalisisSucursalesGrid';
import PreciosCompetenciaCard from '../../components/AnalisisProducto/PreciosCompetenciaCard';
import { Sucursal } from '../../types/auth';
import { entradaAlmacenApi } from '../../api/entradaAlmacenApi';
import { ordenCompraApi } from '../../api/ordenCompraApi';
import { generadorOrcApi } from '../../api/generadorOrcApi';
import { formatNumber, formatDate, toTitleCase } from '../../utils/formats';
import ModalMovimientosPosteriores from '../../components/ModalMovimientosPosteriores/ModalMovimientosPosteriores';
import type { ColumnsType } from 'antd/es/table';
import type { ProductoRmovdoc, ResultadoRmovdoc } from '../../types/rmovdoc';

const { Text } = Typography;

// Prefijos = códigos de documento (tipo_doc), NO códigos de pantalla.
const PREFIJOS_VALIDOS = ['ENP', 'ORC', 'GORC'];

// Centro de costo en el número de ENP -> sucursal de operaciones.
// 01 OrensePlaza, 02 HiperRomana, 03 OrenseVillaHermosa.
const CENTRO_COSTO_SUCURSAL: Record<string, number> = {
  '01': Sucursal.OrensePlaza,
  '02': Sucursal.HiperRomana,
  '03': Sucursal.OrenseVillaHermosa,
};

function normalizarNumero(valor: string): string {
  return (valor || '').replace(/[^0-9]/g, '');
}

function parseReferencia(input: string): { prefijo: string; numero: string } | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;
  const partes = trimmed.split(/[-/\s]+/).filter(Boolean);
  if (partes.length < 2) return null;
  const prefijo = partes[0].toUpperCase();
  const numero = partes.slice(1).join('');
  if (!PREFIJOS_VALIDOS.includes(prefijo)) return null;
  if (!numero) return null;
  return { prefijo, numero };
}

// Suma de cantidades por sucursal (DetalleGeneradorDTO no tiene campo `cantidad`).
function sumarCantidades(cantidades: Record<string, number> | null | undefined): number {
  return Object.values(cantidades || {}).reduce((s, v) => s + (v || 0), 0);
}

const columnasProducto: ColumnsType<ProductoRmovdoc> = [
  {
    title: 'Código',
    dataIndex: 'codigo',
    key: 'codigo',
    width: 120,
    fixed: 'left',
    render: (codigo: string) => <span>{codigo || '-'}</span>,
  },
  {
    title: 'Artículo',
    dataIndex: 'articulo',
    key: 'articulo',
    render: (articulo: string) => <span>{toTitleCase(articulo || '')}</span>,
  },
  {
    title: 'Cantidad',
    dataIndex: 'cantidad',
    key: 'cantidad',
    width: 120,
    align: 'right',
    render: (v: number) => formatNumber(v || 0),
  },
  {
    title: 'Costo',
    dataIndex: 'costo',
    key: 'costo',
    width: 130,
    align: 'right',
    responsive: ['md', 'lg', 'xl', 'xxl'],
    render: (v: number) => formatNumber(v || 0),
  },
  {
    title: 'Descuento',
    dataIndex: 'descuento',
    key: 'descuento',
    width: 120,
    align: 'right',
    responsive: ['lg', 'xl', 'xxl'],
    render: (v: number) => formatNumber(v || 0),
  },
  {
    title: 'SubTotal',
    dataIndex: 'subTotal',
    key: 'subTotal',
    width: 120,
    align: 'right',
    responsive: ['lg', 'xl', 'xxl'],
    render: (v: number) => formatNumber(v || 0),
  },
  {
    title: 'Impuestos',
    dataIndex: 'impuestos',
    key: 'impuestos',
    width: 140,
    align: 'right',
    responsive: ['lg', 'xl', 'xxl'],
    render: (v: number) => formatNumber(v || 0),
  },
  {
    title: 'Total',
    dataIndex: 'total',
    key: 'total',
    width: 120,
    align: 'right',
    render: (v: number) => <Text strong>{formatNumber(v || 0)}</Text>,
  },
];

const Rmovdoc: React.FC = () => {
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const { message } = App.useApp();

  const [valor, setValor] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoRmovdoc | null>(null);
  const [detallesRaw, setDetallesRaw] = useState<any[]>([]);
  const [selectedDetalle, setSelectedDetalle] = useState<any | null>(null);

  // Análisis de producto (replica el drawer de FGORC) - carga resiliente por sucursal
  const {
    analisisData,
    analisisLoading,
    analisisError,
    analisisResumenLoading,
    preciosCompetencia,
    preciosCompetenciaLoading,
    preciosCompetenciaError,
    cargarAnalisis,
    invalidarAnalisis,
  } = useAnalisisProducto();
  const [movimientosModalOpen, setMovimientosModalOpen] = useState(false);
  const [movimientosSucursal, setMovimientosSucursal] = useState('');
  const [movimientosData, setMovimientosData] = useState<any[]>([]);
  const [movimientosLoading, setMovimientosLoading] = useState(false);

  const buscar = useCallback(async () => {
    const parsed = parseReferencia(valor);
    if (!parsed) {
      message.error('Formato inválido. Use CODIGO-NUMERO (ej. GORC-0000089327, ORC-..., ENP-...).');
      return;
    }
    const { prefijo, numero } = parsed;
    setLoading(true);
    setError(null);
    setResultado(null);
    setSelectedDetalle(null);
    setDetallesRaw([]);
    try {
      let productos: ProductoRmovdoc[] = [];
      let encabezado: ResultadoRmovdoc['encabezado'] = {};
      let raw: any[] = [];

      if (prefijo === 'GORC') {
        // genorc vive en BD Compra (sucursal 5)
        const filt = await generadorOrcApi.filtrar(Sucursal.Compra, { documento: numero, cantidad: 25, salto: 0 });
        const match = filt.find((d: any) => normalizarNumero(d.numero) === normalizarNumero(numero));
        if (!match) throw new Error('Documento no encontrado');
        const doc: any = await generadorOrcApi.obtenerPorId(Sucursal.Compra, match.idExterno);
        if (!doc) throw new Error('Documento no encontrado');
        // El detalle de GORC no trae cantidad/subTotal/descuento/impuestos/total calculados;
        // se derivan igual que en GeneradorORCDetalle (calcularFilaGORC).
        // Se filtran las líneas con cantidad 0.
        const todosGORC = doc.detalles || [];
        const mapeadosGORC = todosGORC.map((d: any) => {
          const cantTotal = sumarCantidades(d.cantidades);
          const costo = d.costo || 0;
          const pctDesc = d.porcentajeDescuento || 0;
          const pctImp = d.impuesto?.porcentaje ?? 0;
          const subTotal = Math.round(cantTotal * costo * 100) / 100;
          const descuento = Math.round(subTotal * (pctDesc / 100) * 100) / 100;
          const base = subTotal - descuento;
          const impuestos = Math.round(base * (pctImp / 100) * 100) / 100;
          const total = Math.round((base + impuestos) * 100) / 100;
          return {
            raw: d,
            producto: {
              codigo: d.codigo,
              articulo: d.producto,
              cantidad: cantTotal,
              costo,
              descuento,
              subTotal,
              impuestos,
              total,
            } as ProductoRmovdoc,
          };
        });
        const conCantidadGORC = mapeadosGORC.filter((x) => x.producto.cantidad > 0);
        productos = conCantidadGORC.map((x) => x.producto);
        raw = conCantidadGORC.map((x) => x.raw);
        encabezado = {
          noDocumento: doc.numero,
          fecha: doc.fecha,
          suplidor: doc.suplidor?.nombre,
          total: doc.total,
        };
      } else if (prefijo === 'ORC') {
        // ctransac tipo_doc ORC en BD Compra (sucursal 5)
        const filt = await ordenCompraApi.filtrar(Sucursal.Compra, Sucursal.Compra, { documento: numero, cantidad: 25, salto: 0 });
        // El backend filtra por num_doc (ORC); pero noDocumento trae num_orden (GENORC) por un
        // alias en la SQL, así que no sirve para comparar. El servidor ya filtró por el número
        // buscado, así que tomamos el primer resultado.
        const match = filt.data[0];
        if (!match) throw new Error('Documento no encontrado');
        const doc: any = await ordenCompraApi.obtenerPorId(Sucursal.Compra, match.id);
        raw = doc.detalles || [];
        productos = raw.map((d: any) => ({
          codigo: d.codigo,
          articulo: d.articulo,
          cantidad: d.cantidad,
          costo: d.costo,
          descuento: d.descuento,
          subTotal: d.subTotal,
          impuestos: d.impuestos,
          total: d.total,
        }));
        encabezado = {
          noDocumento: doc.noDocumento,
          fecha: doc.fechaDocumento,
          suplidor: doc.suplidor?.nombre,
          total: doc.total,
          monedaSimbolo: doc.moneda?.simbolo,
          monedaNombre: doc.moneda?.nombre,
        };
      } else if (prefijo === 'ENP') {
        // ctransac en BD de operaciones; sucursal por centro de costo del número.
        const cc = numero.slice(0, 2);
        const sucursalENP = CENTRO_COSTO_SUCURSAL[cc];
        const sucursal = sucursalENP !== undefined ? sucursalENP : (sucursalActiva as number);
        const filt = await entradaAlmacenApi.filtrar(sucursal, { documento: numero, cantidad: 25, salto: 0 });
        const match = filt.data.find((d: any) => normalizarNumero(d.documento) === normalizarNumero(numero));
        if (!match) throw new Error('Documento no encontrado');
        const doc: any = await entradaAlmacenApi.obtenerPorId(sucursal, match.id);
        raw = doc.detalles || [];
        productos = raw.map((d: any) => ({
          codigo: d.codigo,
          articulo: d.articulo,
          cantidad: d.cantidad,
          costo: d.costo,
          descuento: d.descuento,
          subTotal: d.subTotal,
          impuestos: d.impuestos,
          total: d.total,
        }));
        encabezado = {
          noDocumento: doc.noDocumento,
          fecha: doc.fechaDocumento,
          suplidor: doc.suplidor?.nombre,
          total: doc.total,
          monedaSimbolo: doc.moneda?.simbolo,
          monedaNombre: doc.moneda?.nombre,
        };
      }

      setDetallesRaw(raw);
      setResultado({
        prefijo,
        numero,
        referencia: `/${prefijo}/${numero}`,
        encabezado,
        productos,
      });
    } catch (err: any) {
      const msg = err?.response?.data?.errorMessage || err?.message || 'Error al consultar el documento';
      message.error(msg);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [valor, sucursalActiva, message]);

  // Cargar análisis del producto seleccionado (cacheado y resiliente por sucursal)
  useEffect(() => {
    if (!selectedDetalle) return;
    cargarAnalisis(selectedDetalle.codigo, sucursalActiva);
  }, [selectedDetalle, cargarAnalisis, sucursalActiva]);

  const handleVerMovimientos = useCallback(async (item: any) => {
    if (!selectedDetalle) return;
    setMovimientosSucursal(item.sucursalNombre);
    setMovimientosModalOpen(true);
    setMovimientosLoading(true);
    setMovimientosData([]);
    try {
      const data = await entradaAlmacenApi.obtenerDetalleMovimientosPosteriores(
        item.sucursal,
        selectedDetalle.codigo,
        dayjs(item.fecha).format('YYYYMMDDHHmmss'),
        item.sucursal
      );
      setMovimientosData(data ?? []);
    } catch {
      message.error('Error al cargar movimientos');
      setMovimientosData([]);
    } finally {
      setMovimientosLoading(false);
    }
  }, [selectedDetalle]);

  const referenciaCard = resultado ? (
    <Card className="paces-card" size="small" style={{ marginBottom: 16 }}>
      <Space size={[28, 8]} wrap align="center">
        <div>
          <div className="paces-text-secondary" style={{ fontSize: 11 }}>Referencia</div>
          <Text strong>{resultado.referencia}</Text>
        </div>
        {resultado.encabezado.noDocumento && (
          <div>
            <div className="paces-text-secondary" style={{ fontSize: 11 }}>Documento</div>
            <Text strong>{resultado.encabezado.noDocumento}</Text>
          </div>
        )}
        {resultado.encabezado.fecha && (
          <div>
            <div className="paces-text-secondary" style={{ fontSize: 11 }}>Fecha</div>
            <Text strong>{formatDate(resultado.encabezado.fecha)}</Text>
          </div>
        )}
        {resultado.encabezado.suplidor && (
          <div>
            <div className="paces-text-secondary" style={{ fontSize: 11 }}>Suplidor</div>
            <Text strong>{toTitleCase(resultado.encabezado.suplidor)}</Text>
          </div>
        )}
        <div>
          <div className="paces-text-secondary" style={{ fontSize: 11 }}>Total</div>
          {resultado.encabezado.total ? (
            <Text strong style={{ fontSize: 16, color: 'var(--paces-primary)' }}>
              {resultado.encabezado.monedaSimbolo || ''} {formatNumber(resultado.encabezado.total)}
              {resultado.encabezado.monedaNombre ? ` (${resultado.encabezado.monedaNombre})` : ''}
            </Text>
          ) : (
            <Tag color="warning" style={{ fontSize: 13, margin: 0 }}>
              {resultado.encabezado.monedaSimbolo || ''} 0{resultado.encabezado.monedaNombre ? ` (${resultado.encabezado.monedaNombre})` : ''} · Total en 0
            </Tag>
          )}
        </div>
      </Space>
    </Card>
  ) : null;

  const analisisCard = (
    <Card className="paces-card" size="small" title="Análisis de Producto">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {/* SECCIÓN A — Identidad del producto */}
        {selectedDetalle ? (
          <Space align="start" size={12} style={{ marginBottom: 16, width: '100%' }}>
            <Avatar size={40} style={{ backgroundColor: 'rgba(85,110,230,0.12)', color: 'var(--paces-primary)', fontWeight: 600, flexShrink: 0 }}>
              {(selectedDetalle?.producto || selectedDetalle?.articulo || '?')[0].toUpperCase()}
            </Avatar>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Typography.Title level={5} style={{ margin: 0, fontSize: 18 }}>{toTitleCase(selectedDetalle?.producto || selectedDetalle?.articulo || '')}</Typography.Title>
              <Typography.Text className="paces-text-secondary" style={{ fontSize: 12 }}>
                Código: {selectedDetalle?.codigo}
                {selectedDetalle?.referencia ? <span> · Ref: {selectedDetalle.referencia}</span> : ''}
                {selectedDetalle?.medida?.nombre ? <span> · Medida: {selectedDetalle.medida.nombre}</span> : ''}
              </Typography.Text>
            </div>
          </Space>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <Avatar size={40} style={{ backgroundColor: 'rgba(0,0,0,0.04)', color: '#8c8c8c', fontWeight: 600, flexShrink: 0 }}>?</Avatar>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Typography.Title level={5} style={{ margin: 0, color: '#8c8c8c' }}>Sin producto seleccionado</Typography.Title>
              <Typography.Text className="paces-text-secondary" style={{ fontSize: 12 }}>
                Seleccione un producto de la lista para ver su análisis.
              </Typography.Text>
            </div>
          </div>
        )}
        <Divider style={{ margin: '0 0 16px 0' }} />

        {/* SECCIÓN B — Última Entrada por sucursal (cada sucursal independiente) */}
        {!selectedDetalle ? (
          <Alert type="info" message="Seleccione un producto para ver su análisis de movimientos." style={{ marginBottom: 16 }} />
        ) : (
          <AnalisisSucursalesGrid
            items={analisisData}
            codigoProducto={selectedDetalle.codigo}
            onReintentar={() => { if (selectedDetalle) { invalidarAnalisis(selectedDetalle.codigo); setSelectedDetalle({ ...selectedDetalle }); } }}
            onVerMovimientos={handleVerMovimientos}
          />
        )}

        {/* SECCIÓN C — Costos y Precio */}
        <PreciosCompetenciaCard
          data={preciosCompetencia}
          costo={selectedDetalle?.costo}
          loading={preciosCompetenciaLoading}
          error={preciosCompetenciaError}
        />
        <Divider orientation={"left" as any} style={{ fontSize: 12, color: '#8c8c8c' }}>Costos y Precio</Divider>
        <div style={{ background: '#fafafa', borderRadius: 8, border: '1px solid #f0f0f0', padding: '12px 0', marginBottom: 16 }}>
          <Row gutter={0}>
            <Col span={8} style={{ borderRight: '1px solid #f0f0f0', textAlign: 'center' }}>
              <Typography.Text className="paces-text-secondary" style={{ fontSize: 11, display: 'block' }}>Costo</Typography.Text>
              <Typography.Text strong style={{ fontSize: 16, color: 'var(--paces-primary)' }}>
                {selectedDetalle ? formatNumber(selectedDetalle?.costo || 0) : '—'}
              </Typography.Text>
            </Col>
            <Col span={8} style={{ borderRight: '1px solid #f0f0f0', textAlign: 'center' }}>
              <Typography.Text className="paces-text-secondary" style={{ fontSize: 11, display: 'block' }}>Margen %</Typography.Text>
              <Typography.Text strong style={{ fontSize: 16, color: selectedDetalle && (selectedDetalle?.margen || 0) > 0 ? '#34c38f' : '#ff4d4f' }}>
                {selectedDetalle ? `${(selectedDetalle?.margen || 0).toFixed(2)}%` : '—'}
              </Typography.Text>
            </Col>
            <Col span={8} style={{ textAlign: 'center' }}>
              <Typography.Text className="paces-text-secondary" style={{ fontSize: 11, display: 'block' }}>Precio</Typography.Text>
              <Typography.Text strong style={{ fontSize: 16 }}>
                {selectedDetalle ? formatNumber(selectedDetalle?.precioSugerido || 0) : '—'}
              </Typography.Text>
            </Col>
          </Row>
        </div>
      </div>
    </Card>
  );

  const productosTable = (resultado?.productos?.length ?? 0) > 0 ? (
    <Card className="paces-card" size="small" title={`Productos (${resultado!.productos.length})`}>
      <Table
        dataSource={resultado!.productos}
        columns={columnasProducto}
        rowKey={(_, index) => String(index)}
        size="small"
        pagination={false}
        scroll={{ x: 1100 }}
        rowClassName={(record, index) =>
          selectedDetalle && detallesRaw[index ?? 0]?.codigo === selectedDetalle?.codigo
            ? 'paces-row-selected'
            : ''
        }
        onRow={(record, index) => ({
          onClick: () => setSelectedDetalle(detallesRaw[index ?? 0] ?? null),
          style: { cursor: 'pointer' },
        })}
        locale={{ emptyText: 'Sin productos' }}
      />
    </Card>
  ) : null;

  return (
    <div>
      <Row gutter={[16, 16]}>
        <Col xxl={18}>
          <Card className="paces-card" size="small" style={{ marginBottom: 16 }}>
            <Space direction="vertical" style={{ width: '100%' }} size="middle">
              <Text strong style={{ fontSize: 16 }}>Consulta de Documentos por Referencia</Text>
              <Space.Compact style={{ width: '100%', maxWidth: 600 }}>
                <Input
                  placeholder="Referencia (ej. GORC-0000089327)"
                  value={valor}
                  onChange={(e) => setValor(e.target.value)}
                  onPressEnter={buscar}
                  prefix={<SearchOutlined className="paces-text-icon" />}
                  allowClear
                />
                <Button type="primary" icon={<SearchOutlined />} loading={loading} onClick={buscar}>
                  Buscar
                </Button>
              </Space.Compact>
            </Space>
          </Card>

          {error && !resultado && (
            <Alert type="error" message={error} style={{ marginBottom: 16 }} />
          )}

          {resultado && (
            <>
              {referenciaCard}
              {productosTable}
            </>
          )}
        </Col>
        <Col xxl={6}>
          {analisisCard}
        </Col>
      </Row>

      <ModalMovimientosPosteriores
        open={movimientosModalOpen}
        sucursal={movimientosSucursal}
        codigo={selectedDetalle?.codigo || ''}
        dataSource={movimientosData}
        loading={movimientosLoading}
        onClose={() => setMovimientosModalOpen(false)}
      />
    </div>
  );
};

export default Rmovdoc;
