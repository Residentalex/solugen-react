import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { Card, Form, Input, Button, message, Row, Col, Table, DatePicker, Switch, InputNumber, Modal, Spin } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { SaveOutlined, CloseOutlined, PlusOutlined, DeleteOutlined, TagOutlined } from '@ant-design/icons';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import { ofertaApi } from '../../api/ofertaApi';
import type { OfertaDTO, DetalleOfertaDTO } from '../../types/oferta';
import BuscarProductoModal from '../../components/BuscarProductoModal/BuscarProductoModal';
import type { ProductoSeleccionado } from '../../components/BuscarProductoModal/BuscarProductoModal';
import { toTitleCase } from '../../utils/formats';
import dayjs from 'dayjs';

interface Props {
  mode: 'crear' | 'editar';
}

const OfertaFormulario: React.FC<Props> = ({ mode }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ codigo?: string }>();
  const codigo = params.codigo;
  const [form] = Form.useForm();

  const setActiveModule = useUIStore((s: any) => s.setActiveModule);
  const resetToolbar = useUIStore((s: any) => s.resetToolbar);
  const sucursalActiva = useAuthStore((s: any) => s.sucursalActiva);

  const guardandoRef = useRef(false);
  const [guardando, setGuardando] = useState(false);
  const [loading, setLoading] = useState(mode === 'editar');
  const [detalles, setDetalles] = useState<DetalleOfertaDTO[]>([]);
  const [modalProductoOpen, setModalProductoOpen] = useState(false);

  const titulo = mode === 'crear' ? 'Nueva Oferta' : 'Editar Oferta';

  const cargarDatos = useCallback(async () => {
    if (mode !== 'editar' || !codigo || sucursalActiva === undefined) {
      if (mode === 'crear') {
        form.setFieldsValue({ activo: true, aplicaClienteCredito: false });
        setDetalles([]);
      }
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const resultados = await ofertaApi.obtenerPorCodigo(sucursalActiva, codigo);
      const encontrada = resultados?.[0];
      if (!encontrada) {
        message.error('No se encontró la oferta');
        navigate('/FOfertas');
        return;
      }

      form.setFieldsValue({
        nombre: encontrada.nombre,
        fechaInicio: encontrada.fechaInicio ? dayjs(encontrada.fechaInicio) : undefined,
        fechaFinal: encontrada.fechaFinal ? dayjs(encontrada.fechaFinal) : undefined,
        activo: encontrada.activo,
        aplicaClienteCredito: encontrada.aplicaClienteCredito,
      });
      setDetalles((encontrada.detalles || []).map((d) => ({
        ofertaID: d.ofertaID || codigo || '',
        codigo: d.codigo,
        articulo: d.articulo,
        precioActual: Number(d.precioActual) || 0,
        precio: Number(d.precio) || 0,
        cantidad: Number(d.cantidad) || 0,
        cantidadOferta: Number(d.cantidadOferta) || 0,
        cantidadMaxima: Number(d.cantidadMaxima) || 0,
        porcentajeDescuento: Number(d.porcentajeDescuento) || 0,
        modificar: false,
      })));
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al cargar la oferta');
      navigate('/FOfertas');
    } finally {
      setLoading(false);
    }
  }, [mode, codigo, sucursalActiva, form, navigate]);

  useEffect(() => {
    setActiveModule('FOfertas');
    cargarDatos();
    return () => resetToolbar();
  }, [setActiveModule, resetToolbar, cargarDatos]);

  const handleAgregarProducto = (producto: ProductoSeleccionado) => {
    setDetalles((prev) => {
      if (prev.some((d) => d.codigo === producto.codigo)) {
        message.warning('El producto ya está en la oferta');
        return prev;
      }
      return [
        ...prev,
        {
          ofertaID: codigo || '',
          codigo: producto.codigo,
          articulo: producto.articulo,
          precioActual: Number(producto.precio) || 0,
          precio: Number(producto.precio) || 0,
          cantidad: 0,
          cantidadOferta: 0,
          cantidadMaxima: 0,
          porcentajeDescuento: 0,
          modificar: false,
        },
      ];
    });
  };

  const handleEliminarDetalle = (codigoProd: string) => {
    setDetalles((prev) => prev.filter((d) => d.codigo !== codigoProd));
  };

  const actualizarDetalle = (codigoProd: string, campo: keyof DetalleOfertaDTO, valor: any) => {
    setDetalles((prev) =>
      prev.map((d) => (d.codigo === codigoProd ? { ...d, [campo]: valor } : d))
    );
  };

  const handleFinish = async (values: any) => {
    if (guardandoRef.current) return;
    guardandoRef.current = true;
    setGuardando(true);
    try {
      const fechaInicio = values.fechaInicio ? values.fechaInicio.format('YYYY-MM-DDTHH:mm:ss') : dayjs().format('YYYY-MM-DDTHH:mm:ss');
      const fechaFinal = values.fechaFinal ? values.fechaFinal.format('YYYY-MM-DDTHH:mm:ss') : fechaInicio;

      const dto: OfertaDTO = {
        nombre: values.nombre,
        fechaInicio,
        fechaFinal,
        activo: values.activo ?? false,
        aplicaClienteCredito: values.aplicaClienteCredito ?? false,
        codigo: codigo || '',
        detalles: detalles.map((d) => ({
          ...d,
          ofertaID: codigo || d.ofertaID || '',
        })),
      };

      if (mode === 'crear') {
        const creado = await ofertaApi.crear(sucursalActiva as number, dto);
        message.success('Oferta creada correctamente');
        navigate(`/FOfertas/${encodeURIComponent(creado.codigo || '')}`);
      } else if (codigo) {
        await ofertaApi.actualizar(sucursalActiva as number, codigo, dto);
        message.success('Oferta actualizada correctamente');
        navigate(`/FOfertas/${encodeURIComponent(codigo)}`);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.errorMessage || 'Error al guardar la oferta');
    } finally {
      guardandoRef.current = false;
      setGuardando(false);
    }
  };

  const handleCancel = () => {
    if (guardando) return;
    navigate(mode === 'editar' && codigo ? `/FOfertas/${encodeURIComponent(codigo)}` : '/FOfertas');
  };

  const columns: ColumnsType<DetalleOfertaDTO> = [
    { title: 'Código', dataIndex: 'codigo', key: 'codigo', width: 120 },
    {
      title: 'Artículo',
      dataIndex: 'articulo',
      key: 'articulo',
      render: (val: string) => toTitleCase(val ?? ''),
    },
    {
      title: 'Precio Actual',
      key: 'precioActual',
      width: 120,
      render: (_: any, record: DetalleOfertaDTO) => (
        <InputNumber
          size="small"
          value={record.precioActual}
          disabled
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: 'Precio Final',
      key: 'precio',
      width: 120,
      render: (_: any, record: DetalleOfertaDTO) => (
        <InputNumber
          size="small"
          value={record.precio}
          onChange={(v) => actualizarDetalle(record.codigo, 'precio', v ?? 0)}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: 'Cantidad',
      key: 'cantidad',
      width: 110,
      render: (_: any, record: DetalleOfertaDTO) => (
        <InputNumber
          size="small"
          value={record.cantidad}
          disabled
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: 'Cant. Oferta',
      key: 'cantidadOferta',
      width: 120,
      render: (_: any, record: DetalleOfertaDTO) => (
        <InputNumber
          size="small"
          value={record.cantidadOferta}
          onChange={(v) => actualizarDetalle(record.codigo, 'cantidadOferta', v ?? 0)}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: 'Cant. Máxima',
      key: 'cantidadMaxima',
      width: 120,
      render: (_: any, record: DetalleOfertaDTO) => (
        <InputNumber
          size="small"
          value={record.cantidadMaxima}
          onChange={(v) => actualizarDetalle(record.codigo, 'cantidadMaxima', v ?? 0)}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: 'Dto %',
      key: 'porcentajeDescuento',
      width: 90,
      render: (_: any, record: DetalleOfertaDTO) => (
        <InputNumber
          size="small"
          value={record.porcentajeDescuento}
          onChange={(v) => actualizarDetalle(record.codigo, 'porcentajeDescuento', v ?? 0)}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: '',
      key: 'acciones',
      width: 50,
      render: (_: any, record: DetalleOfertaDTO) => (
        <Button
          type="text"
          danger
          size="small"
          icon={<DeleteOutlined />}
          onClick={() => handleEliminarDetalle(record.codigo)}
        />
      ),
    },
  ];

  if (loading) {
    return (
      <div style={{ padding: 24, textAlign: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div style={{ padding: '24px' }}>
      <Card className="paces-card-erp" styles={{ body: { padding: 0 } }}>
        <Spin spinning={guardando} tip="Guardando oferta..." size="large">
          <div style={{ padding: '20px 24px', borderBottom: '1px solid rgba(0,0,0,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 40, height: 40, borderRadius: 8, background: 'linear-gradient(135deg, #556ee6 0%, #6c7ff0 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <TagOutlined style={{ fontSize: 20, color: '#fff' }} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{titulo}</h3>
                <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.45)' }}>
                  {mode === 'crear' ? 'Ingrese los datos de la nueva oferta' : 'Modifique los datos de la oferta'}
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button icon={<CloseOutlined />} onClick={handleCancel} disabled={guardando}>Cancelar</Button>
              <Button type="primary" icon={<SaveOutlined />} onClick={() => form.submit()} loading={guardando}>Guardar</Button>
            </div>
          </div>

          <div style={{ padding: '24px' }}>
            <Form form={form} layout="vertical" onFinish={handleFinish} size="small">
              <Row gutter={[16, 0]}>
                <Col xs={24} lg={12}>
                  <Form.Item name="nombre" label="Nombre" rules={[{ required: true, message: 'El nombre es requerido' }]}>
                    <Input placeholder="Nombre de la oferta" />
                  </Form.Item>
                </Col>
                <Col xs={24} lg={6}>
                  <Form.Item name="fechaInicio" label="Fecha Inicio" rules={[{ required: true, message: 'La fecha de inicio es requerida' }]}>
                    <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                  </Form.Item>
                </Col>
                <Col xs={24} lg={6}>
                  <Form.Item name="fechaFinal" label="Fecha Final" rules={[{ required: true, message: 'La fecha final es requerida' }]}>
                    <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                  </Form.Item>
                </Col>
              </Row>

              <Row gutter={[16, 0]} align="middle">
                <Col xs={24} lg={6}>
                  <Form.Item name="activo" label="Activa" valuePropName="checked">
                    <Switch checkedChildren="Sí" unCheckedChildren="No" />
                  </Form.Item>
                </Col>
                <Col xs={24} lg={6}>
                  <Form.Item name="aplicaClienteCredito" label="Aplica Crédito" valuePropName="checked">
                    <Switch checkedChildren="Sí" unCheckedChildren="No" />
                  </Form.Item>
                </Col>
              </Row>
            </Form>

            <div style={{ marginTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontWeight: 600 }}>Productos</span>
                <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setModalProductoOpen(true)}>
                  Agregar Producto
                </Button>
              </div>
              <Table<DetalleOfertaDTO>
                dataSource={detalles}
                columns={columns}
                rowKey="codigo"
                size="small"
                pagination={false}
                scroll={{ x: 900 }}
                locale={{ emptyText: 'No hay productos en la oferta' }}
              />
            </div>
          </div>
        </Spin>
      </Card>

      <BuscarProductoModal
        open={modalProductoOpen}
        onClose={() => setModalProductoOpen(false)}
        onSelect={handleAgregarProducto}
        mode="venta"
      />
    </div>
  );
};

export default OfertaFormulario;