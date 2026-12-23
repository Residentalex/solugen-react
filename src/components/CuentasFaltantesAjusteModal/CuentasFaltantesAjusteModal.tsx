import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Modal, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Select } from '../Select';
import type { CuentaContableResumenDTO } from '../../types/contabilidad';
import type {
  AsignacionCuentaAjusteDTO,
  CuentaFaltanteAjusteDTO,
} from '../../types/ajusteAlmacen';
import { formatCurrency } from '../../utils/formats';

const { Text } = Typography;

interface CuentasFaltantesAjusteModalProps {
  open: boolean;
  cuentasFaltantes: CuentaFaltanteAjusteDTO[];
  cuentas: CuentaContableResumenDTO[];
  onCancel: () => void;
  onOk: (asignaciones: AsignacionCuentaAjusteDTO[]) => void;
}

/**
 * Modal previo al posteo de un ajuste: muestra las líneas que no tienen cuenta
 * de inventario (ni en la familia ni en el almacén) y permite elegir la cuenta
 * con la que se contabilizarán. La selección se envía al endpoint de posteo.
 */
const CuentasFaltantesAjusteModal: React.FC<CuentasFaltantesAjusteModalProps> = ({
  open,
  cuentasFaltantes,
  cuentas,
  onCancel,
  onOk,
}) => {
  const [seleccion, setSeleccion] = useState<Record<string, string>>({});
  const [cuentaMasiva, setCuentaMasiva] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    setSeleccion({});
    setCuentaMasiva(undefined);
  }, [open, cuentasFaltantes]);

  const opciones = useMemo(
    () =>
      (cuentas || []).map((cuenta) => ({
        value: cuenta.noCuenta,
        label: `${cuenta.noCuenta} - ${cuenta.nombre}`,
      })),
    [cuentas]
  );

  const faltanCuentas = cuentasFaltantes.some((fila) => !seleccion[fila.clave]);

  const aplicarATodas = (valor?: string) => {
    setCuentaMasiva(valor);
    if (!valor) return;
    setSeleccion(
      Object.fromEntries(cuentasFaltantes.map((fila) => [fila.clave, valor]))
    );
  };

  const columnas: ColumnsType<CuentaFaltanteAjusteDTO> = [
    {
      title: 'Código',
      dataIndex: 'codigo',
      key: 'codigo',
      width: 130,
    },
    {
      title: 'Artículo / Familia',
      key: 'descripcion',
      render: (_: unknown, fila) => (
        <Space direction="vertical" size={0}>
          <Text>{fila.familiaNombre || fila.descripcion || fila.codigo}</Text>
          <Space size={6}>
            <Tag color={fila.origen === 'Familia' ? 'blue' : 'default'}>
              {fila.origen}
            </Tag>
            {fila.familiaId && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                Familia {fila.familiaId}
              </Text>
            )}
          </Space>
        </Space>
      ),
    },
    {
      title: 'Total',
      dataIndex: 'total',
      key: 'total',
      width: 140,
      align: 'right',
      render: (valor: number) => <Text>{formatCurrency(valor ?? 0)}</Text>,
    },
    {
      title: 'Cuenta de inventario',
      key: 'cuenta',
      width: 320,
      render: (_: unknown, fila) => (
        <Select
          showSearch
          allowClear
          optionFilterProp="label"
          placeholder="Seleccionar cuenta"
          style={{ width: '100%' }}
          value={seleccion[fila.clave]}
          options={opciones}
          onChange={(valor) =>
            setSeleccion((previo) => ({ ...previo, [fila.clave]: valor ?? '' }))
          }
        />
      ),
    },
  ];

  return (
    <Modal
      open={open}
      title="Asignar cuenta de inventario"
      width={900}
      onCancel={onCancel}
      onOk={() => {
        if (faltanCuentas) return;
        onOk(
          cuentasFaltantes.map((fila) => ({
            clave: fila.clave,
            noCuenta: seleccion[fila.clave],
          }))
        );
      }}
      okText="Postear"
      okButtonProps={{ disabled: faltanCuentas }}
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Alert
          type="warning"
          showIcon
          message="Estas líneas no tienen cuenta de inventario en su familia ni en el almacén."
          description="Selecciona la cuenta con la que se contabilizarán. La cuenta elegida se usará solo para este posteo; no modifica la familia ni el almacén."
        />
        <Select
          showSearch
          allowClear
          optionFilterProp="label"
          placeholder="Aplicar la misma cuenta a todas las líneas"
          style={{ width: '100%', maxWidth: 420 }}
          value={cuentaMasiva}
          options={opciones}
          onChange={aplicarATodas}
        />
        <Table
          rowKey="clave"
          size="small"
          pagination={false}
          columns={columnas}
          dataSource={cuentasFaltantes}
          scroll={{ y: 360 }}
        />
      </Space>
    </Modal>
  );
};

export default CuentasFaltantesAjusteModal;
