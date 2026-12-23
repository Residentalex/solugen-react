# AGENTS.md - Solugen React

## Alcance

Aplica a `solugen-react/`. Leer junto con `D:\Desarrollo\AGENTS.md`.

## Esencial

- App visual: Genesis.
- Stack: React 19, TypeScript, Vite, Ant Design, Zustand, Axios, React Router.
- UI: estilo Skote-like, Ant Design + CSS plano, color primario `#556ee6`.
- No agregar Bootstrap, Tailwind, styled-components ni otras librerias CSS.
- Sidebar desde `usuario.pantallas`, agrupado por modulo.
- Orden de grupos en el sidebar: Maestro → Operaciones → Consultas → Reportes. Definido como constante `ORDEN_GRUPOS` en `Sidebar.tsx`. Cualquier grupo nuevo que no esté en esa lista se coloca al final automáticamente.
- En formularios de edicion con toolbar contextual que cambia segun el estado del documento, usar toolbar inline (dentro del componente) en lugar del toolbar global, para evitar duplicacion de botones Guardar/Cancelar.
- Modulos/pantallas vienen de `AUTH_MODULO` y `AUTH_PANTALLA`.
- Si el backend espera fecha string, enviar `yyyyMMddHHmmss`.
- Despues de modificar frontend, ejecutar `npm run build` o `npx tsc --noEmit`.

## Comandos

```bash
npm run dev
npm run build
npm run lint
npx tsc --noEmit
```

## Boton Exportar Excel estandar

Toda pantalla de listado con datos tabulares debe incluir el boton "Exportar Excel" con este patron exacto:

```tsx
<Button icon={<FileExcelOutlined />} onClick={handleExportarExcel} />
```

**Posicion:** Siempre despues de `<div style={{ flex: 1 }} />` y antes del boton de recargar.

**Handler:**
```tsx
const handleExportarExcel = async () => {
  const companyName = await getCompanyName(sucursalActiva);
  exportToExcel({
    fileName: `NombrePantalla_${new Date().toISOString().slice(0,10).replace(/-/g, '')}`,
    sheetName: 'NombrePantalla',
    companyName,
    columns: COLUMNAS_VISIBLES_SIN_ACCIONES,
    dataSource: datosFiltrados || data,
  });
};
```

**Imports requeridos:**
```tsx
import { FileExcelOutlined } from '@ant-design/icons';
import { exportToExcel, getCompanyName } from '../../utils/exportToExcel';
```

**Si la pantalla usa `CatalogoListadoToolbar`:** solo pasar la prop `onExportarExcel={handleExportarExcel}` (el boton ya esta integrado en el componente compartido).

**Reglas:**
- El boton debe ser solo icono `FileExcelOutlined`, sin texto (consistente con el boton de recargar `ReloadOutlined`).
- Excluir siempre la columna "Acciones" del export.
- Si la columna usa `render` sin `dataIndex`, mapear manualmente el valor renderizado.
- Usar `datosFiltrados` si existe, sino la variable de datos completa.
- No importar `dayjs` solo para el nombre del archivo; usar `new Date().toISOString().slice(0,10).replace(/-/g, '')`.

## Select de Ant Design

- Todo `<Select>` se importa desde el wrapper compartido `src/components/Select.tsx`, nunca directamente de `'antd'`.
- El wrapper fija `listHeight = 170` (5 filas visibles con scroll despues) y expone `Select.Option` / `Select.OptGroup`.
- El wrapper activa `showSearch` por defecto (se respeta si el caller pasa `showSearch={false}`).
- Con la prop `options` (array) y sin `optionFilterProp`/`filterOption` del caller, el wrapper busca por `['label', 'value']` (label visible y value/codigo). Con children (`Select.Option`) no se fuerza `optionFilterProp` para conservar el filtrado nativo por texto.
- Unica excepcion permitida: importar el tipo `SelectProps` desde `'antd'`, o usar componentes que envuelvan Select (`MonedaDocumentoSelect`, `PageSizeSelect`, `BuscarEntidadSelect`, etc.).
- Si el modulo ya no usa `<Select>`, no dejar imports del wrapper sin usar; eliminar la linea completa.

## Campos de texto con lupa que abren modal

- Todo campo `Input` en modo `readOnly` que tenga un boton/lupa que abre un modal (BuscarEntidad, BuscarConcepto, BuscarPlantilla, etc.) debe abrir el modal **tambien** al hacer clic sobre el campo de texto, no solo desde el boton.
- El `onClick` del `Input` debe respetar los mismos estados de bloqueo/deshabilitado que el boton (`procesando`, `bloqueado`, `ocupadoRef`, `disabled`), y exponer `cursor: 'pointer'` (o `'not-allowed'` cuando aplica).

## Referencia bajo demanda

- Cargar `docs-ai/frontend.md` solo si el cambio requiere detalles de estructura, UI o API.
- Al crear o ajustar una vista de listado, cargar y seguir `docs-ai/frontend-patron-listado.md` como referencia obligatoria antes de escribir código.
- Al crear o ajustar una vista de detalle, cargar y seguir `docs-ai/frontend-patron-detalle.md` como referencia obligatoria antes de escribir código.
- Al crear o ajustar un formulario, cargar y seguir `docs-ai/frontend-patron-formulario.md` como referencia obligatoria antes de escribir código.

## Listados sin columna Acciones redundante

- En las vistas de listado, si la columna primaria (Código, Nombre, Documento, Tipo Comprobante, etc.) ya es clickeable para abrir el detalle, **no debe existir una columna "Acciones" separada** con botón `EyeOutlined`.
- La acción de ver detalle se realiza mediante clic en el campo primario de la fila.
- Esto aplica a todos los módulos de catálogo y listados.

## Manejo de errores de API

- En llamadas a API dentro de `useEffect` o handlers, los errores deben mostrarse al usuario via Ant Design `message.error()`.
- Usar el mensaje devuelto por el backend: `err?.response?.data?.errorMessage`.
- No usar `catch` vacíos (`.catch(() => {})`) porque ocultan fallos al usuario.

## Búsqueda en listados

- La barra de búsqueda en todas las vistas de listado debe ser consistente con Entrada Almacén:
  - `Input.Search` **sin** `value` controlado (no usar `value={searchText}`).
  - La búsqueda se activa **al presionar Enter o el botón de lupa** (`onSearch`), no al escribir cada tecla.
  - `handleSearch` actualiza `searchText` y resetea la página a 1.
  - El botón limpiar (X) de `allowClear` dispara `onSearch('')`, que restaura el listado completo.
  - No usar `onChange` para actualizar `searchText` en tiempo real; solo `onSearch`.
  - Si se necesita búsqueda automática al escribir, usar debounce con al menos 300ms.
- Visualmente, la barra de búsqueda debe replicar EXACTAMENTE el layout de `EntradaAlmacen.tsx`:
  - `Input.Search` sin `enterButton`, con `prefix={<SearchOutlined className="paces-text-icon" />}` y `style={{ width: '100%', maxWidth: 400 }}`.
  - Botón de recargar con solo icono `ReloadOutlined`, sin texto.
  - Layout flex con `gap: '8px'`, `flexWrap: 'wrap'`, `<div style={{ flex: 1 }} />` como spacer antes de botones.
  - Ver `docs-ai/frontend-patron-listado.md` sección "Barra de búsqueda y filtros (layout visual)" para el patrón completo.

## Reglas de hooks de React

- Todos los hooks (useState, useEffect, useCallback, useMemo, useContext, etc.) deben declararse SIEMPRE antes de cualquier early return (return condicional).
- Un early return con `if (condicion) return <Componente />` hace que los hooks declarados DESPUES de esa linea no se ejecuten en ese render, rompiendo las Reglas de los Hooks.
- Esto aplica especialmente a hooks como `useCallback` y `useMemo` que suelen definirse tarde en el componente.
- Patron correcto: hooks al inicio, early return despues, handlers y JSX al final.

## Reglas visuales consolidadas del sistema

### Canon visual

Tres pantallas definen el canon visual del sistema. Cualquier pantalla nueva debe alinearse a estos patrones:

- **Listado/visualización**: `src/pages/EntradaAlmacen/EntradaAlmacen.tsx`
- **Detalle/consulta**: `src/pages/EntradaAlmacen/EntradaAlmacenDetalle.tsx`
- **Crear/editar**: `src/pages/EntradaAlmacen/EntradaAlmacenFormulario.tsx`

> **Estos tres archivos son el canon visual y estructural del sistema y no deben modificarse.** Cualquier ajuste visual, nuevo patrón o mejora debe implementarse en el módulo destino correspondiente, no alterando los archivos plantilla `EntradaAlmacen.tsx`, `EntradaAlmacenDetalle.tsx` ni `EntradaAlmacenFormulario.tsx`.

## Tipos TypeScript (DTOs)

- No definir interfaces DTO inline en componentes (`.tsx`). Usar las de `src/types/`.
- Si se necesita un subset, usar `Pick<Tipo, 'prop1' | 'prop2'>` o `Partial<Tipo>`.
- No duplicar tipos entre archivos de `src/types/` (ej: `ImpuestoDTO` solo en `contabilidad.ts`).
- Los nombres de propiedades deben coincidir con el backend DTO en camelCase.
- Referencia completa: `docs-ai/dto-mapeos.md`.

## Exportación a Excel

### Exportación a Excel con nombre de compañía

Toda exportación a Excel debe incluir una fila de encabezado con el nombre de la compañía con las primeras 3 columnas fusionadas (A+B+C). Usar el util compartido `src/utils/exportToExcel.ts` (`exportToExcel()` + `getCompanyName()`) en lugar de llamar directamente a `XLSX.*`. No importar `* as XLSX from 'xlsx'` directamente en páginas; centralizar toda la lógica de exportación en el util.

## Modulos protegidos (no modificar sin notificar)

Los siguientes modulos completos (listado, detalle y formulario) estan protegidos y **no deben modificarse** sin notificar explicitamente al usuario y recibir confirmacion:

- `src/pages/EntradaAlmacen/`
- `src/pages/SalidaAlmacen/`
- `src/pages/DevolucionCompra/`
- `src/pages/TransferenciaAlmacen/`

Cualquier cambio propuesto en estos archivos debe explicarse al usuario y esperar su confirmacion antes de implementarse.

### Patrón de listado (aplica a todas las listas)

Estructura obligatoria:

```tsx
<>
  {loadingError && <Alert ... />}
  <Card className="paces-card-erp" style={{ borderRadius: 8, overflow: 'hidden' }}
    styles={{ body: { padding: 0 } }}>
    <div style={{ padding: '16px 24px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: 16, flexWrap: 'wrap' }}>
        <Input.Search placeholder="Buscar..." allowClear onSearch={handleSearch}
          style={{ width: '100%', maxWidth: 400 }} prefix={<SearchOutlined className="paces-text-icon" />} />
        <div style={{ flex: 1 }} />
        <PermissionGate accion="CREAR">
          <Button type="primary" icon={<PlusOutlined />}>Nuevo</Button>
        </PermissionGate>
        <Button icon={<ReloadOutlined />} onClick={handleRefresh} />
      </div>
    </div>
    <Table className="paces-border-top paces-list-table"
      rowClassName={(record) => selectedRow?.id === record.id ? 'paces-row-selected' : 'paces-row-hover'}
      pagination={{ showTotal: (t) => `${t} registros` }} />
  </Card>
</>
```

Reglas:
- Card siempre con `className="paces-card-erp"`, `borderRadius: 8`, `overflow: 'hidden'`, `styles={{ body: { padding: 0 } }}`
- Toolbar con flex, gap 8px, flexWrap wrap
- Search sin `value` controlado, solo `onSearch`, con `allowClear`
- `<div style={{ flex: 1 }} />` como spacer entre filtros y acciones
- Botón Nuevo envuelto en `PermissionGate accion="CREAR"` con `type="primary"` e `icon={<PlusOutlined />}`
- Botón Reload solo icono, sin texto
- Table con `className="paces-border-top paces-list-table"`, `rowClassName` con patrón hover/selected
- Pagination con `showTotal: (t) => \`${t} registros\``
- No usar columna "Acciones" separada si la columna primaria ya es clickeable

### Patrón de detalle (aplica a todas las consultas)

- Toolbar inline con Volver, spacer, acciones contextuales
- Layout responsive: `isLarge = screens.xxl === true` (NO `screens.lg ?? true`)
- Desktop (≥xxl, ≥1600px): `Row gutter={16}` con `Col xxl={18}` (contenido) + `Col xxl={6}` (sidebar)
- Compacto/mobile (<xxl): una columna sin sidebar, TotalesCard debajo de Tabs con `marginTop: 24`
- En compacto NO mostrar EntidadCard ni DocumentosRelacionadosCard
- Datos generales en Card con `Descriptions bordered size="small"`
- Tabs con `type="card"` usando `items={[]}` API (NO TabPane deprecated)
- Columnas estándar: Código (sticky left, width 120) + Artículo (auto) + Cantidad (120) + Costo (130, responsive md+) + Descuento (120, responsive lg+) + SubTotal (120, responsive lg+) + Impuestos (140, responsive lg+) + Total (120)
- `scroll.x`: `1100`
- Primera columna (Código) con `verticalAlign: 'top'`
- Línea secundaria de Artículo: familia como `<Tag>` a la izquierda, fecha vencimiento a la derecha
- Línea secundaria de Código: referencia debajo en 11px

### Patrón de formulario (aplica a todos los crear/editar)

- Toolbar inline con Guardar (primary) + Cancelar, alineados a la derecha
- Encabezado en Card con Form layout vertical, size small
- Layout: Row con Col izquierda (formulario, xxl={18}) + Col derecha (TotalesCard con `hideTitle`, xxl={6})
- En mobile (<xxl): TotalesCard apilado debajo del formulario
- TotalesCard DENTRO del Card Datos Generales, no en sidebar externo
- Tabla de detalles editable con drag-and-drop
- Columnas estándar: Drag(40) + Código(sticky 120) + Artículo(auto) + Cantidad(100) + Medida(160, condicional sinOC) + Costo(130, md+) + Descuento(120, lg+) + SubTotal(120, lg+) + Impuestos(140, lg+) + Total(120) + Acciones(50)
- `scroll.x`: `1300`
- Columna Medida: solo cuando no hay OC. Usar `...(sinOC ? [{...}] : [])`. Select con `idExterno` como value
- Tabs de info secundaria (asientos, historial) con `items={[]}` API

### Clases CSS del sistema

- `paces-card-erp`: Card base para todas las pantallas
- `paces-card`: Card para contenedores secundarios
- `paces-list-table`: Table en vistas de listado (padding estandarizado en celdas)
- `paces-border-top`: Borde superior en tablas listado
- `paces-row-hover`: Hover en filas de tabla
- `paces-row-selected`: Fila seleccionada
- `paces-doc-link`: Enlace de documento (color primario)
- `paces-avatar-initials`: Avatar circular con inicial
- `paces-text-total`: Texto de total (negrita, color heading)
- `paces-text-secondary`: Texto secundario
- `paces-text-dark`: Texto oscuro
- `paces-text-icon`: Icono en toolbar

### Prohibiciones visuales
- No usar TabPane (deprecated en Ant Design v5) - usar `items={[]}` API
- No usar `value` controlado en Input.Search de listados
- No usar `onChange` en Search de listados para búsqueda en tiempo real (usar debounce >= 300ms si es necesario)
- No crear columna "Acciones" redundante si la columna primaria es clickeable
- No duplicar SuplidorCard/TotalesCard - extraer a componentes compartidos si se necesitan en múltiples pantallas
- No usar estilos inline repetidos que puedan reemplazarse con clases CSS existentes
- Todo modal de busqueda o seleccion (BuscarConcepto, BuscarDocumento, BuscarEntidad, etc.) debe ser un componente compartido en `src/components/`, no definido dentro de la misma pagina donde se usa. Unica excepcion: modales especificos de una sola pantalla que no se reutilizan en otro modulo, o diferencias funcionales reales justificadas y comentadas.

## Toolbar única

- Una sola barra de herramientas por pantalla.
- `Volver` va fijo a la izquierda y NO cuenta dentro del límite de acciones.
- Máximo 2 acciones visibles usando `ToolbarAcciones`; el resto va dentro del botón de menú `⋯`.
- Las acciones destructivas van SIEMPRE al menú `⋯`.
- `DetalleToolbar.extraButtons` es solo para controles (Switch, Tag, Divider, Select); los botones de acción van en `extraAcciones`.
- No renderizar dos toolbars en la misma pantalla (prohibido `FormularioToolbar` + `DetalleCatalogoLayout` en la misma pantalla).

## Anular y período contable

- La acción **Anular** no se condiciona al período contable. Un documento de período cerrado se puede anular desde el detalle.
- Con período cerrado, `ModalAnular` deshabilita "Fecha del Documento" y el usuario debe elegir la fecha del día (o una fecha posterior al cierre); el reverso se crea en el período abierto.
- `fechaMinima` se pasa a `ModalAnular` con el valor `fecha de cierre de la sucursal + 1 día`, tomado de `useCompanyStore().data.fechasCierre[sucursalActiva]`.
- Si el período está cerrado pero no hay fecha de cierre cargada, se pasa `periodoCerradoSinCierre` para bloquear la anulación con aviso explícito; nunca degradar a "período abierto".
- Las demás acciones (`editar`, `aplicar`, `postear`, `revisado`, `desaplicar`, `reversar`) **sí** siguen bloqueadas con período cerrado en `DetalleToolbar`.
- El payload de anulación debe enviar la fecha elegida en `fechaDocumento`; el campo `fechaAnulacion` no existe en los DTOs.

## Filtros tipo Excel en columnas

Existe un componente compartido `src/components/FiltroSeleccionDropdown.tsx` que implementa filtros estilo Excel en columnas de tablas:

- Muestra valores únicos extraídos del `dataSource` con checkboxes
- Incluye `Input.Search` dentro del dropdown para filtrar opciones
- Botones Aceptar y Limpiar
- Icono de filtro que cambia de color (azul si activo, gris si no)
- Tags mostrando filtros activos arriba de la tabla

### Cómo usar

```tsx
import FiltroSeleccionDropdown from '../../components/FiltroSeleccionDropdown';

// En la definición de columnas:
{
  title: 'Columna',
  key: 'miColumna',
  filterDropdown: ({ confirm, clearFilters }: any) => (
    <FiltroSeleccionDropdown
      dataSource={miDataSource}
      dataIndex="miPropiedad"        // Para propiedades directas
      // render={(r) => r.objeto?.propiedad || ''}  // Para propiedades anidadas
      filtroKey="miColumna"
      filtrosActivos={stateFiltros}
      setFiltrosActivos={setStateFiltros}
      confirm={confirm}
      clearFilters={clearFilters}
    />
  ),
  filterIcon: () => stateFiltros.miColumna
    ? <FilterFilled style={{ color: '#556ee6', fontSize: 12 }} />
    : <FilterOutlined style={{ color: '#8c8c8c', fontSize: 12 }} />,
}
```

### Lógica de filtrado (useMemo)
Los valores seleccionados llegan como `filtro.valor` (array de strings). Filtrar así:
```tsx
const datosFiltrados = useMemo(() => {
  let result = datosOriginales;
  Object.entries(filtrosActivos).forEach(([key, filtro]) => {
    if (filtro?.valor?.length > 0) {
      result = result.filter((item: any) => {
        const val = item[key]?.toString() || '';
        return filtro.valor.includes(val);
      });
    }
  });
  return result;
}, [datosOriginales, filtrosActivos]);
```

### Proyecto actual
- `src/pages/Turnos/TurnoDetalle.tsx` (7 filtros: noDocumento, cliente, codigo x2, articulo x2, impuesto)

## Reglas de impresión de reportes

- Todos los reportes PDF deben abrirse en una nueva pestaña del navegador usando `window.open(blobUrl, '_blank')`.
- No usar iframes ocultos, Drawers ni `print()` programático para previsualizar reportes.
- El componente `PdfPreviewDrawer` existe como adaptador legacy pero su uso directo está deprecated para nuevos reportes.

## Preseleccion de sucursal activa en formularios

En todo formulario con `Form.Item name="sucursal"`, el campo debe preseleccionarse con la `sucursalActiva` del `useAuthStore` cuando se entra en modo crear.

- Si el Select se controla mediante `value={selectedSucursal...}`, basta con llamar `setSelectedSucursal(match)`.
- Si el Select no tiene `value` explícito (controlado por Form.Item), debe ademas llamarse `form.setFieldsValue({ sucursal: match.codigo || match.idExterno })`.
- El efecto debe ejecutarse solo cuando `mode === 'crear'`, `sucursalesCache.length > 0` y `!selectedSucursal`.

## Conciliación Bancaria

- En `ConciliacionBancariaFormulario.tsx`, el campo `numeroCta` debe estar bloqueado en modo edición: `disabled={mode === 'editar'}` (sin condiciones adicionales), en los bloques desktop y mobile.
- El campo `fecha` es editable en modo edición. Al cambiarla se muestra un loading (`Spin`) y se recargan automáticamente: transacciones en tránsito, resumen general, conciliadas/transito, y se recalcula `balLibros`.
- El campo `balLibros` NO es editable en modo edición (`disabled={mode === 'editar' || cargandoSaldoLibros}`). Solo se recalcula automáticamente al cambiar la fecha.
- `fechaAnt` sigue bloqueado en modo edición (solo autocalcula al crear).

## Tab de Devoluciones en Nota Débito Suplidor (FNDSUP)

- En `NotaDebitoFormulario.tsx` con `tipoEntidad="SUP"`, el tab "Devoluciones" debe usar `BuscarDocumentoModal` con `esDocumentoInventario={true}`.
- Esto hace que el modal consulte el endpoint `pendienteInv` (documentos de inventario pendientes / devoluciones DVC), no el endpoint `pendiente` regular (documentos CxP).
- No debe cambiarse `esDocumentoInventario` a `false` ni removerse esta prop.
- En documentos de inventario el filtro por `origen` no aplica: el SQL de `pendienteInv` ya filtra por `tipo_doc = 'DVC'`.

## Modal Buscar Documentos Relacionados (`BuscarDocumentoModal`)

- La columna "Doc. Asociado" (`doc.referencia`) con prefijo `SPA-` es **informativa**: `ServicioTransaccion.ObtenerDocumentosPendientes` llena `referencia` con la última SPA asociada solo para mostrarla en pantalla. **No debe usarse para bloquear la selección.**
- El bloqueo real lo decide el endpoint `GET /SPA/{sucursal}/bloqueo-documento/{id}`, que solo bloquea cuando la SPA asociada **no** ha generado su documento de pago (`ObtenerSolicitudBloqueante`). Un documento con SPA que ya generó pago y tiene saldo pendiente **sí** debe poder seleccionarse y asignarse.
- La regla por `referencia` se mantiene solo para referencias que no son SPA (documento asociado no aplicado) y sigue excluyendo `documentoEnviado`.
- Siguen sin ser seleccionables: documentos con saldo a favor (`pagado > montoOriginal`) y con moneda distinta a la del documento principal.
- El chequeo de bloqueo corre en los 7 módulos que usan el modal, solo para documentos con Doc. Asociado SPA, y es **fail-closed**: si la verificación falla, el documento queda bloqueado y se avisa con `message.error`.
- No comparar la sucursal con falsy (`!sucursal`): `Sucursal.OrensePlaza = 0` es válida. Usar `== null`.

## Tab de Asientos Contables

En todos los formularios que tengan tab de asientos contables, la visibilidad del tab editable con botón GENERAR debe regirse exclusivamente por esta condición:

```
permisoModificarAsientos && estado === 0 && !selectedConcepto?.noAsientos
```

Donde:
- `permisoModificarAsientos`: verifica el permiso especial `pe_modificar_asientos` del usuario (`usuario?.permisosEspeciales?.some(p => p.codigo === 'pe_modificar_asientos' && p.valor === true)`)
- `estado === 0`: el documento debe estar en estado Borrador
- `!selectedConcepto?.noAsientos`: el concepto del documento debe permitir generar asientos

Si la condición es verdadera → mostrar `AsientosContableEditables` con `onGenerar={handleGenerarAsientos}` y `editable={true}`.
Si la condición es falsa → mostrar `AsientosContableTable` en modo solo lectura.

El botón GENERAR **nunca** debe estar restringido por `!id` o `disableGenerar={!id}`. El backend acepta `id=0` (documento no persistido).

## Fila de campos rápidos (NCF / Referencia / Tasa / Moneda)

Todo formulario de documento que exponga NCF, Referencia, NCF Modificado, Días Crédito, Tasa o Moneda debe usar el componente compartido `src/components/CamposRapidosFila/CamposRapidosFila.tsx`. **No escribir el markup a mano** (Tags con `padding: '6px 16px'`, `<Space size={[8,8]} wrap>`, editores inline) en ningún `*Formulario.tsx`.

- Orden de render fijo: `ncf`, `ncfModificado`, `referencia`, `diasCredito`, `tasa`, `moneda`.
- La Tasa se delega a `TagTasaDocumento` y la Moneda a `MonedaDocumentoSelect` via las props `tasa` y `moneda`. No importarlos directamente en la fila.
- Los `Form.Item` ocultos van en el prop `ocultos` (`{ name, editor?: 'number' }`), NO sueltos en el `Row`. Así quedan siempre dentro del mismo `Col` que la fila.
- El componente ya emite su `<Col xs={24}>` y su `div` con `marginBottom: 16`: **no envolverlo en otro `Col`** ni pasar `style`.
- El componente es presentacional: cada formulario conserva su maquina de estado de edicion inline (`editingField`, `editingValueRef`, `editingOriginalValue`, `fieldCloseHandledRef`, `openFieldEditor`, `commitFieldEditor`, `cancelFieldEditor`) y sus confirmaciones de negocio (p. ej. FENP "Actualizar costos" al cambiar la tasa).
- Pasar `containerRef` solo si el `<XGuide>` del modulo declara la prop `ncfRef` (hoy solo `EntradaAlmacen` y `NotaCredito`).
- Solo pasar los campos que el dominio del documento tenga. No agregar `moneda` a documentos sin campo `moneda` (`TransaccionBancaria`, `ReciboIngreso`, `DevolucionVenta`).

Ejemplo:

```tsx
<CamposRapidosFila
  ncf={{ valor: ncfValue, editando: editingField === 'ncf', etiqueta: 'NCF', prefijo: 'NCF: ',
    placeholder: 'NCF', maxLength: 19, onEdit: () => openFieldEditor('ncf'),
    onCommit: commitFieldEditor, onCancel: cancelFieldEditor,
    onChange: (v) => { editingValueRef.current = v; } }}
  tasa={{ tasa: tasaValue, editable: tasaEditable, editando: editingField === 'tasa',
    onEdit: () => openFieldEditor('tasa'), onChange: (v) => { editingValueRef.current = v ?? 1; },
    onCommit: commitFieldEditor, onCancel: cancelFieldEditor }}
  moneda={{ value: monedaCodigo, onChange: seleccionarMoneda, monedas, loading: monedasLoading }}
  ocultos={[{ name: 'ncf' }, { name: 'referencia' }, { name: 'tasa', editor: 'number' }, { name: 'moneda' }]}
/>
```

## Documentos Asociados en Solicitud de Pago (FSPA)

- En el tab "Documentos Asociados" de `SolicitudPagoDetalle.tsx` y en la tabla de documentos del `SolicitudPagoFormulario.tsx`, la columna **Retención** va entre **Monto Original** y **Acreditado/Abonado**.
- Regla por `origenCuenta`: si es `Debito` (documento de pago: Nota de Débito, Transacción Bancaria, recibos) las celdas **Retención** y **Abonado/Pagado** quedan vacías; si es `Credito` (facturas/CxP) se muestran. El backend envía el valor como texto (`Debito`/`Credito`) por `JsonStringEnumConverter`.
- `TransaccionesAsociadasCard` expone la prop `mostrarRetencion` (default `false`). La columna y la regla de `Debito` solo aplican cuando la prop está activa; no activarla en otros módulos sin decisión explícita.
