import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  DatePicker,
  Divider,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Steps,
  Switch,
  Table,
  Tag,
  TimePicker,
  Tooltip,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined, DeleteOutlined, CheckCircleFilled, CloseCircleFilled } from '@ant-design/icons';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { Select } from '../../components/Select';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import { useScreenConfig } from '../../hooks/useScreenConfig';
import { useFormularioNavigation } from '../../hooks/useFormularioNavigation';
import DetalleCatalogoLayout from '../../components/DetalleCatalogoLayout';
import { promocionApi, mensajeErrorPromocion } from '../../api/promocionApi';
import type {
  PromocionDTO,
  PromocionRangoDTO,
  PromocionCatalogoFamiliaDTO,
  PromocionCatalogoGrupoDTO,
  PromocionCuponesDTO,
} from '../../types/promocion';

// `dayjs('07:00 AM', 'hh:mm A')` requiere el plugin customParseFormat.
// dayjs.extend es idempotente, por lo que es seguro llamarlo aquí aunque otros módulos lo extiendan.
dayjs.extend(customParseFormat);

const HORA_INICIO_DEFECTO = '07:00 AM';
const HORA_FINAL_DEFECTO = '11:00 PM';

type TramoCampo = 'montoInicio' | 'montoFin' | 'cuponPct' | 'cuponMonto' | 'compraMinima';

/** Acumula el catálogo de grupos sin descartar opciones ya cargadas (preserva las seleccionadas). */
function mergeCatalogoGrupos(
  prev: PromocionCatalogoGrupoDTO[],
  nuevos: PromocionCatalogoGrupoDTO[]
): PromocionCatalogoGrupoDTO[] {
  const mapa = new Map<string, PromocionCatalogoGrupoDTO>();
  prev.forEach((g) => mapa.set(g.codigo, g));
  nuevos.forEach((g) => mapa.set(g.codigo, g));
  return Array.from(mapa.values());
}

/** Acumula el catálogo de familias por `id` con el mismo criterio que grupos: sin descartar entradas y sin duplicar. */
function mergeCatalogoFamilias(
  prev: PromocionCatalogoFamiliaDTO[],
  nuevos: PromocionCatalogoFamiliaDTO[]
): PromocionCatalogoFamiliaDTO[] {
  const mapa = new Map<string, PromocionCatalogoFamiliaDTO>();
  prev.forEach((f) => mapa.set(f.id, f));
  nuevos.forEach((f) => mapa.set(f.id, f));
  return Array.from(mapa.values());
}

/** Texto visible de una familia en el Select: solo la descripción (nombre). */
function labelFamilia(f: PromocionCatalogoFamiliaDTO): string {
  return f.nombre || f.id;
}

/** Texto visible de una categoría en el Select: la descripción; el código solo si viene vacía. */
function labelCategoria(g: PromocionCatalogoGrupoDTO): string {
  return g.descripcion || g.codigo;
}

const PromocionFormulario: React.FC = () => {
  const { codigo } = useParams<{ codigo?: string }>();
  const navigate = useNavigate();
  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const setActiveModule = useUIStore((s) => s.setActiveModule);
  const resetToolbar = useUIStore((s) => s.resetToolbar);
  const setPageTitleOverride = useUIStore((s) => s.setPageTitleOverride);
  const { screenCode } = useScreenConfig('MPromocion');

  const [form] = Form.useForm();

  const [data, setData] = useState<PromocionDTO | null>(null);
  const [familiasCatalogo, setFamiliasCatalogo] = useState<PromocionCatalogoFamiliaDTO[]>([]);
  const [familiasSeleccionadas, setFamiliasSeleccionadas] = useState<string[]>([]);
  const [gruposCatalogo, setGruposCatalogo] = useState<PromocionCatalogoGrupoDTO[]>([]);
  const [gruposSeleccionados, setGruposSeleccionados] = useState<string[]>([]);
  const [tramos, setTramos] = useState<PromocionRangoDTO[]>([]);
  const [cupones, setCupones] = useState<PromocionCuponesDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [buscandoGrupos, setBuscandoGrupos] = useState(false);
  const [errorCarga, setErrorCarga] = useState(false);
  const [mensajeError, setMensajeError] = useState('');
  // Secciones plegables abiertas (solo en edición) y paso actual del asistente (solo en creación).
  const [secciones, setSecciones] = useState<string[]>([]);
  const [paso, setPaso] = useState(0);

  const guardandoRef = useRef(false);
  const tramoIdRef = useRef(0);
  const gruposSearchRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navigationConfirmedRef = useFormularioNavigation();

  const modo: 'crear' | 'editar' = codigo ? 'editar' : 'crear';

  // Valores reactivos del formulario para la tarjeta de Resumen.
  const activaWatch = Form.useWatch('activa', form);
  const descripcionWatch = Form.useWatch('descripcion', form);
  const rangoFechasWatch = Form.useWatch('rangoFechas', form);
  const rangoHorasWatch = Form.useWatch('rangoHoras', form);
  const formatoWatch = Form.useWatch('formato', form);
  const rangoCuponWatch = Form.useWatch('rangoFechasCupon', form);
  const cuponesWatch = Form.useWatch('cupones', form);
  const creditoWatch = Form.useWatch('credito', form);
  const [resumenFInicio, resumenFFin] = rangoFechasWatch || [];
  const [resumenHInicio, resumenHFin] = rangoHorasWatch || [];

  useEffect(() => {
    setActiveModule(screenCode);
    setPageTitleOverride(modo === 'crear' ? 'Nueva Promoción' : 'Editar Promoción');

    return () => {
      resetToolbar();
      setPageTitleOverride('');
    };
  }, [setActiveModule, setPageTitleOverride, resetToolbar, screenCode, modo]);

  const buscarGrupos = useCallback(
    async (busqueda: string) => {
      try {
        const resultados = await promocionApi.catalogoGrupos(sucursalActiva, {
          busqueda,
          cantidad: 50,
        });
        setGruposCatalogo((prev) => mergeCatalogoGrupos(prev, resultados || []));
      } catch (err: any) {
        message.error(mensajeErrorPromocion(err, 'Error al cargar el catálogo de grupos'));
      }
    },
    [sucursalActiva]
  );

  const nuevoTramo = useCallback((): PromocionRangoDTO => {
    tramoIdRef.current += 1;
    return {
      id: `t-${tramoIdRef.current}`,
      montoInicio: 0,
      montoFin: 0,
      cuponPct: 0,
      cuponMonto: 0,
      compraMinima: 0,
    };
  }, []);

  const cargar = useCallback(async () => {
    setLoading(true);
    setErrorCarga(false);
    setMensajeError('');

    // Catálogo de familias (fire-and-forget; no bloquea la carga). Se hace merge con lo ya
    // sembrado para no descartar las familias asociadas de FAMPROM ni duplicarlas por `id`.
    promocionApi
      .catalogoFamilias(sucursalActiva)
      .then((listado) =>
        setFamiliasCatalogo((prev) => mergeCatalogoFamilias(prev, listado || []))
      )
      .catch((err: any) => message.error(mensajeErrorPromocion(err, 'Error al cargar el catálogo de familias')));

    try {
      if (!codigo) {
        setData(null);
        setCupones(null);
        setFamiliasSeleccionadas([]);
        setGruposSeleccionados([]);
        setGruposCatalogo([]);
        setTramos([nuevoTramo()]);
        form.resetFields();
        form.setFieldsValue({
          rangoHoras: [dayjs(HORA_INICIO_DEFECTO, 'hh:mm A'), dayjs(HORA_FINAL_DEFECTO, 'hh:mm A')],
          activa: false,
        });
        // Precarga las primeras opciones del selector de grupos.
        buscarGrupos('');
        return;
      }

      const datos = await promocionApi.obtenerPorId(sucursalActiva, codigo);

      if (!datos) {
        setErrorCarga(true);
        setMensajeError('La promoción no existe en esta sucursal.');
        return;
      }

      setData(datos);
      setPageTitleOverride(modo === 'crear' ? 'Nueva Promoción' : 'Editar Promoción');

      form.setFieldsValue({
        descripcion: datos.descripcion || '',
        referencia: datos.referencia || '',
        rangoFechas: [
          datos.fechaInicio ? dayjs(datos.fechaInicio) : undefined,
          datos.fechaFinal ? dayjs(datos.fechaFinal) : undefined,
        ],
        rangoFechasCupon: [
          datos.fechaCuponInicio ? dayjs(datos.fechaCuponInicio) : undefined,
          datos.fechaCuponFinal ? dayjs(datos.fechaCuponFinal) : undefined,
        ],
        rangoHoras: [
          datos.horaInicio
            ? dayjs(datos.horaInicio, 'hh:mm A')
            : dayjs(HORA_INICIO_DEFECTO, 'hh:mm A'),
          datos.horaFinal
            ? dayjs(datos.horaFinal, 'hh:mm A')
            : dayjs(HORA_FINAL_DEFECTO, 'hh:mm A'),
        ],
        activa: datos.activa ?? false,
        credito: datos.credito,
        cupones: datos.cupones ?? undefined,
        formato: datos.formato || '',
      });

      setFamiliasSeleccionadas(
        (datos.familias || []).filter((f) => f.promocion === true).map((f) => f.familiaId)
      );
      // Siembra el catálogo de familias con las ya marcadas (FAMPROM con PROMOCION='T')
      // para que el selector y el payload tengan nombre aunque el catálogo completo aún no
      // termine de cargar. El catálogo (FAMILIA) es la fuente canónica, por eso se pasa en
      // la posición `nuevos` del merge: gana sobre lo sembrado sin descartar entradas ni
      // duplicar por `id`.
      setFamiliasCatalogo((actual) =>
        mergeCatalogoFamilias(
          (datos.familias || [])
            .filter((f) => f.promocion === true)
            .map((f) => ({ id: f.familiaId, nombre: f.nombre })),
          actual
        )
      );
      setGruposSeleccionados(
        (datos.grupos || []).filter((g) => g.promocion === true).map((g) => g.grupoId)
      );
      setGruposCatalogo(
        (datos.grupos || [])
          .filter((g) => g.promocion === true)
          .map((g) => ({
            codigo: g.grupoId,
            descripcion: g.descripcion,
            nivel: g.nivel,
            productos: g.productos,
          }))
      );
      setTramos(datos.tramos || []);

      // Precarga el selector de grupos conservando los ya asociados.
      buscarGrupos('');

      // Cupones emitidos (informativo; no bloquea).
      promocionApi
        .obtenerCupones(sucursalActiva, codigo)
        .then((c) => setCupones(c ?? null))
        .catch((err: any) => message.error(mensajeErrorPromocion(err, 'Error al consultar los cupones emitidos')));
    } catch (err: any) {
      setErrorCarga(true);
      setMensajeError(mensajeErrorPromocion(err, 'Error al cargar la promoción'));
    } finally {
      setLoading(false);
    }
  }, [codigo, sucursalActiva, form, setPageTitleOverride, buscarGrupos, nuevoTramo]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const handleBuscarGrupos = useCallback(
    (busqueda: string) => {
      // Firebird revienta con CAST largos en el catálogo de grupos; el backend trunca,
      // pero recortamos aquí para que el texto buscado y el enviado coincidan.
      const recortada = busqueda.slice(0, 40);
      if (gruposSearchRef.current) clearTimeout(gruposSearchRef.current);
      gruposSearchRef.current = setTimeout(() => {
        setBuscandoGrupos(true);
        buscarGrupos(recortada).finally(() => setBuscandoGrupos(false));
      }, 300);
    },
    [buscarGrupos]
  );

  useEffect(() => {
    return () => {
      if (gruposSearchRef.current) clearTimeout(gruposSearchRef.current);
    };
  }, []);

  const actualizarTramo = (id: string, campo: TramoCampo, valor: number) => {
    setTramos((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        return { ...t, [campo]: valor } as PromocionRangoDTO;
      })
    );
  };

  const eliminarTramo = (id: string) => {
    setTramos((prev) => prev.filter((t) => t.id !== id));
  };

  const agregarTramo = () => {
    setTramos((prev) => [...prev, nuevoTramo()]);
  };

  const igualarFechasCupon = () => {
    const rango = form.getFieldValue('rangoFechas');
    form.setFieldsValue({ rangoFechasCupon: rango ?? undefined });
  };

  type ErrorTramo = { mensaje: string; tramoId?: string; campo?: TramoCampo };

  const validarTramos = (): ErrorTramo | null => {
    if (tramos.length === 0) {
      return { mensaje: 'La promoción debe tener al menos un tramo.' };
    }

    for (let i = 0; i < tramos.length; i++) {
      const t = tramos[i];
      const numero = i + 1;
      if (t.montoFin < t.montoInicio) {
        return {
          mensaje: `En el tramo ${numero}, el monto final no puede ser menor que el monto inicial.`,
          tramoId: t.id,
          campo: 'montoFin',
        };
      }
      if (t.cuponPct <= 0 && t.cuponMonto <= 0) {
        return {
          mensaje: `En el tramo ${numero}, debe indicar un porcentaje de cupón o un monto de cupón mayor que cero.`,
          tramoId: t.id,
          campo: 'cuponPct',
        };
      }
    }

    const ordenados = [...tramos].sort((a, b) => a.montoInicio - b.montoInicio);
    for (let i = 1; i < ordenados.length; i++) {
      const anterior = ordenados[i - 1];
      const actual = ordenados[i];
      if (actual.montoInicio <= anterior.montoFin) {
        return {
          mensaje:
            `Los tramos se solapan: el tramo que inicia en ${actual.montoInicio.toFixed(2)} ` +
            `debe iniciar después de ${anterior.montoFin.toFixed(2)}. Debe haber separación entre tramos.`,
          tramoId: actual.id,
          campo: 'montoInicio',
        };
      }
    }

    return null;
  };

  const idTramo = (tramoId: string, campo: TramoCampo) => `tramo-${tramoId}-${campo}`;

  const enfocar = (elementoId?: string) => {
    if (!elementoId) return;
    const el = document.getElementById(elementoId);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    (el as HTMLElement).focus?.();
  };

  // Abre la sección (edición) o el paso (creación) que contiene el error y enfoca el campo.
  // `campo` es el nombre del Form.Item para campos del formulario, o el id del DOM para
  // los controles que viven fuera del Form (tramos, selector de familias).
  const irAlError = (seccion: 'general' | 'cupon' | 'tramos' | 'alcance', campo?: string) => {
    if (modo === 'crear') {
      const pasoDestino = seccion === 'alcance' ? 2 : seccion === 'general' ? 0 : 1;
      setPaso(pasoDestino);
    } else if (seccion !== 'general') {
      setSecciones((prev) => (prev.includes(seccion) ? prev : [...prev, seccion]));
    }

    window.setTimeout(() => {
      if (seccion === 'general' || seccion === 'cupon') {
        form.scrollToField(campo || (seccion === 'cupon' ? 'cupones' : 'rangoFechas'), {
          block: 'center',
          behavior: 'smooth',
        });
        const nombreCampo = campo || (seccion === 'cupon' ? 'cupones' : 'rangoFechas');
        const item = form.getFieldInstance(nombreCampo);
        (item as HTMLElement | undefined)?.focus?.();
        return;
      }
      enfocar(campo);
    }, 120);
  };

  const handleGuardar = async () => {
    if (guardandoRef.current) return;
    guardandoRef.current = true;
    setGuardando(true);
    try {
      try {
        await form.validateFields();
      } catch (err: any) {
        const nombre: string = err?.errorFields?.[0]?.name?.[0] ?? 'descripcion';
        const seccion =
          nombre === 'cupones' || nombre === 'formato' || nombre === 'credito' || nombre === 'rangoFechasCupon'
            ? 'cupon'
            : 'general';
        irAlError(seccion, nombre);
        return;
      }

      // getFieldsValue(true) incluye los campos de secciones plegadas (no montadas por
      // validateFields), para que el payload no borre formato/cupones/credito.
      const values = form.getFieldsValue(true);

      const errorTramos = validarTramos();
      if (errorTramos) {
        message.warning(errorTramos.mensaje);
        irAlError('tramos', errorTramos.tramoId && errorTramos.campo ? idTramo(errorTramos.tramoId, errorTramos.campo) : undefined);
        return;
      }

      if (familiasSeleccionadas.length === 0) {
        message.warning('Debe seleccionar al menos una familia; sin familias la promoción no emitiría cupones.');
        irAlError('alcance', 'alcance-familias');
        return;
      }

      const [fechaInicioD, fechaFinalD] = values.rangoFechas || [];
      const [horaInicioD, horaFinalD] = values.rangoHoras || [];
      const [fechaCuponInicioD, fechaCuponFinalD] = values.rangoFechasCupon || [];

      if (fechaInicioD && fechaFinalD && fechaFinalD.isBefore(fechaInicioD, 'day')) {
        message.warning('La fecha final no puede ser menor que la fecha de inicio.');
        irAlError('general', 'rangoFechas');
        return;
      }

      if (horaInicioD && horaFinalD && !horaFinalD.isAfter(horaInicioD)) {
        message.warning('La hora final debe ser mayor que la hora de inicio.');
        irAlError('general', 'rangoHoras');
        return;
      }

      // El backend usa DateTime estándar: se envía ISO 8601 en el body (mismo precedente
      // que AjusteAlmacenFormulario). Las fechas de cupón vacías se igualan a las de la promoción.
      const fechaInicio = fechaInicioD.format('YYYY-MM-DDTHH:mm:ss');
      const fechaFinal = fechaFinalD.format('YYYY-MM-DDTHH:mm:ss');
      const fechaCuponInicio = fechaCuponInicioD
        ? fechaCuponInicioD.format('YYYY-MM-DDTHH:mm:ss')
        : fechaInicio;
      const fechaCuponFinal = fechaCuponFinalD
        ? fechaCuponFinalD.format('YYYY-MM-DDTHH:mm:ss')
        : fechaFinal;

      const payload: PromocionDTO = {
        id: codigo ?? '',
        descripcion: (values.descripcion ?? '').trim(),
        referencia: (values.referencia ?? '').trim(),
        fechaInicio,
        fechaFinal,
        fechaCuponInicio,
        fechaCuponFinal,
        horaInicio: horaInicioD ? horaInicioD.format('hh:mm A') : HORA_INICIO_DEFECTO,
        horaFinal: horaFinalD ? horaFinalD.format('hh:mm A') : HORA_FINAL_DEFECTO,
        activa: values.activa ?? false,
        credito: values.credito ?? false,
        cupones: values.cupones == null ? 0 : values.cupones,
        cupComp: data?.cupComp ?? 1,
        formato: (values.formato ?? '').trim(),
        familias: familiasSeleccionadas.map((familiaId) => {
          const delCatalogo = familiasCatalogo.find((f) => f.id === familiaId);
          const asociada = (data?.familias || []).find((f) => f.familiaId === familiaId);
          return {
            familiaId,
            // Orden de prioridad: nombre del catálogo acumulado → nombre ya guardado en
            // FAMPROM (`datos.familias`) → cadena vacía.
            nombre: delCatalogo?.nombre || asociada?.nombre || '',
            promocion: true,
            consumo: false,
          };
        }),
        grupos: gruposSeleccionados.map((cod) => {
          const g = gruposCatalogo.find((x) => x.codigo === cod);
          return {
            grupoId: cod,
            descripcion: g?.descripcion || '',
            nivel: g?.nivel || 0,
            productos: g?.productos || 0,
            promocion: true,
          };
        }),
        tramos: [...tramos]
          .sort((a, b) => a.montoInicio - b.montoInicio)
          .map((t) => ({ ...t, id: '' })),
        advertencias: [],
      };

      const res =
        modo === 'crear'
          ? await promocionApi.crear(sucursalActiva, payload)
          : await promocionApi.actualizar(sucursalActiva, codigo!, payload);

      if (res.advertencias && res.advertencias.length > 0) {
        Modal.warning({
          title: 'Promoción guardada con advertencias',
          content: (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {res.advertencias.map((adv, idx) => (
                <li key={idx}>{adv}</li>
              ))}
            </ul>
          ),
          onOk: () => {
            navigationConfirmedRef.current = true;
            navigate('/MPromocion', { replace: true });
          },
        });
      } else {
        message.success(modo === 'crear' ? 'Promoción creada correctamente' : 'Promoción actualizada correctamente');
        navigationConfirmedRef.current = true;
        navigate('/MPromocion', { replace: true });
      }
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(mensajeErrorPromocion(err, 'Error al guardar la promoción'));
    } finally {
      setGuardando(false);
      guardandoRef.current = false;
    }
  };

  const handleVolver = () => {
    if (guardando) return;
    navigationConfirmedRef.current = true;
    navigate('/MPromocion', { replace: true });
  };

  // Valida cada tramo: rango coherente, premio definido y solape con el anterior.
  // Devuelve, por id, los mensajes por campo para mostrarlos junto al input.
  const erroresTramos = useMemo(() => {
    const ordenados = [...tramos].sort((a, b) => a.montoInicio - b.montoInicio);
    const porId = new Map<string, Partial<Record<TramoCampo, string>>>();
    const agregar = (id: string, campo: TramoCampo, mensaje: string) => {
      const actual: Partial<Record<TramoCampo, string>> = porId.get(id) ?? {};
      actual[campo] = mensaje;
      porId.set(id, actual);
    };

    ordenados.forEach((t) => {
      if (t.montoFin < t.montoInicio) {
        agregar(t.id, 'montoFin', 'Debe ser mayor o igual al monto desde.');
      }
      if (t.cuponPct <= 0 && t.cuponMonto <= 0) {
        agregar(t.id, 'cuponPct', 'Indica % o monto de cupón.');
      }
    });

    for (let i = 1; i < ordenados.length; i++) {
      const anterior = ordenados[i - 1];
      const actual = ordenados[i];
      if (actual.montoInicio <= anterior.montoFin) {
        agregar(actual.id, 'montoInicio', `Debe iniciar después de ${anterior.montoFin.toFixed(2)}.`);
      }
    }

    return porId;
  }, [tramos]);

  const hayErroresTramos = erroresTramos.size > 0;

  const renderTramoInput =
    (campo: TramoCampo, extra?: { suffix?: string }) =>
    (_: unknown, t: PromocionRangoDTO) => {
      const error = erroresTramos.get(t.id)?.[campo];
      const input = (
        <div>
          <InputNumber
            id={idTramo(t.id, campo)}
            size="small"
            min={0}
            precision={2}
            style={{ width: '100%', textAlign: 'right' }}
            status={error ? 'error' : undefined}
            suffix={extra?.suffix}
            formatter={(v) => (v == null ? '' : new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v)))}
            parser={(v) => (v == null ? 0 : Number(String(v).replace(/,/g, '')))}
            value={t[campo]}
            onChange={(v) => actualizarTramo(t.id, campo, v ?? 0)}
          />
          {error && (
            <div style={{ color: '#ff4d4f', fontSize: 11, marginTop: 2, lineHeight: 1.2 }}>{error}</div>
          )}
        </div>
      );
      return error ? <Tooltip title={error}>{input}</Tooltip> : input;
    };

  const tramoColumns: ColumnsType<PromocionRangoDTO> = [
    {
      title: 'Monto desde',
      dataIndex: 'montoInicio',
      width: 150,
      align: 'right',
      render: renderTramoInput('montoInicio'),
    },
    {
      title: 'Monto hasta',
      dataIndex: 'montoFin',
      width: 150,
      align: 'right',
      render: renderTramoInput('montoFin'),
    },
    {
      title: '% cupón',
      dataIndex: 'cuponPct',
      width: 120,
      align: 'right',
      render: renderTramoInput('cuponPct', { suffix: '%' }),
    },
    {
      title: 'Monto cupón',
      dataIndex: 'cuponMonto',
      width: 150,
      align: 'right',
      render: renderTramoInput('cuponMonto'),
    },
    {
      title: 'Compra mínima',
      dataIndex: 'compraMinima',
      width: 150,
      align: 'right',
      render: renderTramoInput('compraMinima'),
    },
    {
      title: 'Premio',
      key: 'premio',
      width: 140,
      align: 'right',
      render: (_: unknown, t: PromocionRangoDTO) => {
        if (t.cuponPct > 0) return `${t.cuponPct}% del total`;
        if (t.cuponMonto > 0) return `${t.cuponMonto.toFixed(2)} fijo`;
        return '—';
      },
    },
    {
      title: '',
      key: 'acciones',
      width: 48,
      align: 'center',
      onHeaderCell: () => ({ style: { background: 'transparent', borderBottom: 'none' } }),
      render: (_: unknown, t: PromocionRangoDTO) => (
        <Button
          danger
          type="text"
          size="small"
          icon={<DeleteOutlined />}
          onClick={() => eliminarTramo(t.id)}
        />
      ),
    },
  ];

  const cardGeneral = (
    <Card title="Datos generales y vigencia" className="paces-card" size="small" style={{ marginBottom: 16 }}>
      <Row gutter={[16, 0]}>
        <Col xs={24} lg={16}>
          <Form.Item
            name="descripcion"
            label="Descripción"
            rules={[
              { required: true, message: 'La descripción es obligatoria' },
              { max: 60, message: 'Máximo 60 caracteres' },
            ]}
          >
            <Input placeholder="Ej: Promoción de aniversario" maxLength={60} />
          </Form.Item>
        </Col>
        <Col xs={24} lg={8}>
          <Form.Item name="referencia" label="Referencia" rules={[{ max: 20, message: 'Máximo 20 caracteres' }]}>
            <Input maxLength={20} />
          </Form.Item>
        </Col>
      </Row>

      <Divider style={{ margin: '4px 0 12px' }} />

      <Row gutter={[16, 0]}>
        <Col xs={24} lg={12}>
          <Form.Item
            name="rangoFechas"
            label="Fechas de la promoción"
            rules={[{ required: true, message: 'La fecha de inicio y fin son obligatorias' }]}
          >
            <DatePicker.RangePicker
              format="DD/MM/YYYY"
              allowClear={false}
              placeholder={['Inicio', 'Fin']}
              style={{ width: '100%' }}
            />
          </Form.Item>
        </Col>
        <Col xs={24} lg={12}>
          <Form.Item
            name="rangoHoras"
            label="Horas"
            tooltip="Ventana horaria en la que la factura acumula."
          >
            <TimePicker.RangePicker format="hh:mm A" minuteStep={5} style={{ width: '100%' }} />
          </Form.Item>
        </Col>
      </Row>
    </Card>
  );

  const contenidoCupon = (
    <>
      <Row gutter={[16, 0]}>
        <Col xs={24} lg={12}>
          <Form.Item
            name="rangoFechasCupon"
            label={
              <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
                <span>Vigencia del cupón</span>
                <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} onClick={igualarFechasCupon}>
                  Igualar a la promoción
                </Button>
              </span>
            }
          >
            <DatePicker.RangePicker format="DD/MM/YYYY" placeholder={['Inicio', 'Fin']} style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Form.Item
            name="cupones"
            label="Límite de cupones"
            help="0 = sin tope"
            tooltip="Cantidad máxima de cupones que puede emitir la promoción. 0 significa sin límite."
          >
            <InputNumber min={0} precision={0} max={32767} style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Form.Item
            name="credito"
            label="Aplica a ventas a crédito"
            valuePropName="checked"
            tooltip="Si está apagado, solo acumula en ventas de contado."
          >
            <Switch />
          </Form.Item>
        </Col>
      </Row>

      {modo === 'editar' && cupones && (
        <div style={{ fontSize: 12, color: '#595959', marginTop: -4, marginBottom: 12 }}>
          Emitidos en esta vigencia: <strong>{cupones.vigentes}</strong>
          <span style={{ margin: '0 8px', color: '#bfbfbf' }}>·</span>
          <Tooltip title="Incluye cupones de ediciones anteriores que usaron el mismo código de promoción.">
            <span>
              Histórico del código: <strong>{cupones.historicos}</strong>
            </span>
          </Tooltip>
        </div>
      )}

      <Row gutter={[16, 0]}>
        <Col xs={24} lg={12}>
          <Form.Item
            name="formato"
            label="Formato"
            rules={[{ max: 40, message: 'Máximo 40 caracteres' }]}
          >
            <Input maxLength={40} placeholder="Nombre del formato de impresión" />
          </Form.Item>
        </Col>
        <Col xs={24} lg={12}>
          <Form.Item label="Diseño del boleto">
            <div style={{ lineHeight: 1.4 }}>
              <Tag>Fuera del maestro</Tag>
              <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
                El diseño se asigna en la aplicación anterior; aquí solo se guarda el nombre del formato.
              </div>
            </div>
          </Form.Item>
        </Col>
      </Row>
    </>
  );

  const cardCupon = (
    <Card title="Cupón" className="paces-card" size="small" style={{ marginBottom: 16 }}>
      {contenidoCupon}
    </Card>
  );

  const contenidoTramos = (
    <>
      {tramos.length === 0 ? (
        <Empty description="Sin tramos" style={{ padding: '24px 0' }}>
          <Button type="primary" icon={<PlusOutlined />} onClick={agregarTramo}>
            Agregar primer tramo
          </Button>
        </Empty>
      ) : (
        <>
          <Table<PromocionRangoDTO>
            columns={tramoColumns}
            dataSource={tramos}
            rowKey="id"
            size="small"
            pagination={false}
            scroll={{ x: 800 }}
            onRow={(record) => ({
              style: erroresTramos.has(record.id) ? { backgroundColor: '#fff1f0' } : undefined,
            })}
          />
          <Button type="dashed" icon={<PlusOutlined />} onClick={agregarTramo} style={{ marginTop: 12 }}>
            Agregar tramo
          </Button>
          <div style={{ color: '#8c8c8c', fontSize: 12, marginTop: 8 }}>
            Cada tramo debe iniciar después del monto final del anterior (no pueden ser contiguos).
          </div>
        </>
      )}
    </>
  );

  const cardTramos = (
    <Card title="Tramos" className="paces-card" size="small" style={{ marginBottom: 16 }}>
      {contenidoTramos}
    </Card>
  );

  const contenidoAlcance = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <Typography.Title level={5} style={{ margin: 0 }}>
          Familias
        </Typography.Title>
        <Tag color="blue">
          {familiasSeleccionadas.length}
          {familiasCatalogo.length > 0 ? ` de ${familiasCatalogo.length}` : ''}
        </Tag>
        <div style={{ flex: 1 }} />
        {familiasSeleccionadas.length > 0 && (
          <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} onClick={() => setFamiliasSeleccionadas([])}>
            Quitar todas
          </Button>
        )}
      </div>
      <div id="alcance-familias">
        <Form.Item required help="Solo estas familias acumulan para la promoción.">
          <Select
            mode="multiple"
            showSearch
            optionFilterProp="label"
            optionLabelProp="label"
            maxTagCount="responsive"
            maxTagPlaceholder={(omitidos) => `+${omitidos.length} más`}
            placeholder="Seleccione las familias"
            value={familiasSeleccionadas}
            onChange={(vals: string[]) => setFamiliasSeleccionadas(vals)}
            options={familiasCatalogo.map((f) => ({
              value: f.id,
              label: labelFamilia(f),
            }))}
          />
        </Form.Item>
      </div>

      <Divider style={{ margin: '8px 0 12px' }} />

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <Typography.Title level={5} style={{ margin: 0 }}>
          Categorías
        </Typography.Title>
        <Tag color="blue">{gruposSeleccionados.length}</Tag>
        <div style={{ flex: 1 }} />
        {gruposSeleccionados.length > 0 && (
          <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} onClick={() => setGruposSeleccionados([])}>
            Quitar todas
          </Button>
        )}
      </div>
      <div style={{ color: '#8c8c8c', fontSize: 12, marginBottom: 12 }}>
        El motor no hereda jerarquía: una categoría padre no incluye a sus hijos. Selecciona las categorías exactas.
      </div>
      <Form.Item>
        <Select
          mode="multiple"
          showSearch
          filterOption={false}
          optionLabelProp="label"
          maxTagCount="responsive"
          maxTagPlaceholder={(omitidos) => `+${omitidos.length} más`}
          placeholder="Buscar categorías..."
          value={gruposSeleccionados}
          onChange={(vals: string[]) => setGruposSeleccionados(vals)}
          onSearch={handleBuscarGrupos}
          loading={buscandoGrupos}
          notFoundContent={buscandoGrupos ? 'Buscando...' : 'Escriba para buscar categorías'}
          options={gruposCatalogo.map((g) => ({
            value: g.codigo,
            label: labelCategoria(g),
          }))}
        />
      </Form.Item>
      {gruposSeleccionados.length === 0 && (
        <div style={{ color: '#8c8c8c', fontSize: 12, marginTop: -12 }}>
          Sin categorías: la promoción acumulará solo por las familias.
        </div>
      )}
    </>
  );

  const cardAlcance = (
    <Card title="Alcance" className="paces-card" size="small" style={{ marginBottom: 16 }}>
      {contenidoAlcance}
    </Card>
  );

  const resumenCupon = useMemo(() => {
    const partes: string[] = [];
    if (Array.isArray(rangoCuponWatch) && rangoCuponWatch[0] && rangoCuponWatch[1]) {
      partes.push(`${rangoCuponWatch[0].format('DD/MM/YYYY')} → ${rangoCuponWatch[1].format('DD/MM/YYYY')}`);
    }
    partes.push(!cuponesWatch ? 'Sin tope' : `Límite ${Number(cuponesWatch).toLocaleString('en-US')}`);
    partes.push(creditoWatch ? 'Contado y crédito' : 'Solo contado');
    if (formatoWatch) partes.push(formatoWatch);
    if (cupones) partes.push(`${cupones.vigentes} emitidos`);
    return partes.join(' · ');
  }, [rangoCuponWatch, cuponesWatch, creditoWatch, formatoWatch, cupones]);

  const resumenTramos = useMemo(() => {
    if (tramos.length === 0) return 'Sin tramos';
    const ordenados = [...tramos].sort((a, b) => a.montoInicio - b.montoInicio);
    const primero = ordenados[0];
    const premio =
      primero.cuponPct > 0
        ? `${primero.cuponPct}%`
        : primero.cuponMonto > 0
          ? `${primero.cuponMonto.toFixed(2)} fijo`
          : 'sin premio';
    const desde = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(primero.montoInicio);
    return `${tramos.length} tramo(s) · desde ${desde} · ${premio}${hayErroresTramos ? ' · con errores' : ''}`;
  }, [tramos, hayErroresTramos]);

  const resumenAlcance = `${familiasSeleccionadas.length} familias · ${gruposSeleccionados.length} categorías`;

  const etiquetaSeccion = (titulo: string, resumen: string, conError = false) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingRight: 8 }}>
      <span style={{ fontWeight: 600 }}>{titulo}</span>
      <span style={{ color: conError ? '#ff4d4f' : '#8c8c8c', fontSize: 12 }}>{resumen}</span>
    </div>
  );

  const handleSiguiente = async () => {
    if (paso === 0) {
      try {
        await form.validateFields(['descripcion', 'rangoFechas', 'rangoHoras']);
      } catch {
        irAlError('general', 'descripcion');
        return;
      }
      const values = form.getFieldsValue(true);
      const [fi, ff] = values.rangoFechas || [];
      const [hi, hf] = values.rangoHoras || [];
      if (fi && ff && ff.isBefore(fi, 'day')) {
        message.warning('La fecha final no puede ser menor que la fecha de inicio.');
        irAlError('general', 'rangoFechas');
        return;
      }
      if (hi && hf && !hf.isAfter(hi)) {
        message.warning('La hora final debe ser mayor que la hora de inicio.');
        irAlError('general', 'rangoHoras');
        return;
      }
    }

    if (paso === 1) {
      const errorTramos = validarTramos();
      if (errorTramos) {
        message.warning(errorTramos.mensaje);
        irAlError('tramos', errorTramos.tramoId && errorTramos.campo ? idTramo(errorTramos.tramoId, errorTramos.campo) : undefined);
        return;
      }
    }

    setPaso((p) => Math.min(2, p + 1));
  };

  const handleCancelar = () => {
    navigate('/MPromocion');
  };

  return (
    <DetalleCatalogoLayout
      rutaVolver="/MPromocion"
      loading={loading}
      mensajeLoading={modo === 'crear' ? 'Preparando formulario...' : 'Cargando promoción...'}
      loadingError={errorCarga}
      mensajeError={mensajeError || 'Error al cargar formulario de promoción'}
      onRecargar={cargar}
      dataDisponible={modo === 'crear' || !!data}
      modo={modo}
      labelGuardar="Guardar cambios"
      onGuardar={handleGuardar}
      guardando={guardando}
      onCancelar={handleCancelar}
      onVolver={handleVolver}
    >
      <div style={{ maxWidth: 1200, margin: '0 auto', width: '100%' }}>
        <Form form={form} layout="vertical" size="small" style={{ marginBottom: 16 }} disabled={guardando}>
          <Card className="paces-card" size="small" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {modo === 'editar' && <Tag color="default">#{data?.id || codigo}</Tag>}
              <Typography.Text strong ellipsis style={{ fontSize: 15, maxWidth: 420 }}>
                {descripcionWatch || 'Sin descripción'}
              </Typography.Text>
              <Form.Item name="activa" noStyle valuePropName="checked">
                <Switch size="small" />
              </Form.Item>
              <span style={{ color: '#595959', fontSize: 13 }}>{activaWatch ? 'Activa' : 'Inactiva'}</span>
              <div style={{ flex: 1 }} />
              <span style={{ color: '#595959', fontSize: 13 }}>
                {resumenFInicio && resumenFFin
                  ? `Del ${resumenFInicio.format('DD/MM/YYYY')} al ${resumenFFin.format('DD/MM/YYYY')}` +
                    (resumenHInicio && resumenHFin
                      ? ` · ${resumenHInicio.format('hh:mm A')} a ${resumenHFin.format('hh:mm A')}`
                      : '')
                  : 'Sin vigencia definida'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <Tooltip title={tramos.length > 0 && !hayErroresTramos ? 'Tramos válidos' : 'Falta al menos un tramo válido'}>
                <Tag color={tramos.length > 0 && !hayErroresTramos ? 'success' : 'default'}>
                  {tramos.length > 0 && !hayErroresTramos ? <CheckCircleFilled /> : <CloseCircleFilled />} Tramos
                </Tag>
              </Tooltip>
              <Tooltip title={familiasSeleccionadas.length > 0 ? `${familiasSeleccionadas.length} familias` : 'Falta al menos una familia'}>
                <Tag color={familiasSeleccionadas.length > 0 ? 'success' : 'default'}>
                  {familiasSeleccionadas.length > 0 ? <CheckCircleFilled /> : <CloseCircleFilled />} Familias
                </Tag>
              </Tooltip>
              <Tooltip title={formatoWatch ? 'Formato definido' : 'Falta el formato de impresión'}>
                <Tag color={formatoWatch ? 'success' : 'default'}>
                  {formatoWatch ? <CheckCircleFilled /> : <CloseCircleFilled />} Formato
                </Tag>
              </Tooltip>
              <span style={{ color: '#8c8c8c', fontSize: 12 }}>
                {tramos.length} tramo(s) · {familiasSeleccionadas.length} familias · {gruposSeleccionados.length} categorías
              </span>
            </div>
          </Card>

          {modo === 'editar' && cupones && cupones.vigentes > 0 && (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              message={`Esta promoción ya tiene ${cupones.vigentes} cupón(es) emitido(s) en su vigencia actual. Los cambios aplican solo a los cupones nuevos.`}
            />
          )}

          {modo === 'editar' ? (
            <>
              {cardGeneral}
              <Collapse
                activeKey={secciones}
                onChange={(keys) => setSecciones(Array.isArray(keys) ? (keys as string[]) : [keys as string])}
                expandIconPlacement="end"
                style={{ background: '#fff', borderRadius: 8 }}
                items={[
                  {
                    key: 'cupon',
                    label: etiquetaSeccion('Cupón', resumenCupon),
                    forceRender: true,
                    children: contenidoCupon,
                  },
                  {
                    key: 'tramos',
                    label: etiquetaSeccion('Tramos', resumenTramos, hayErroresTramos),
                    forceRender: true,
                    children: contenidoTramos,
                  },
                  {
                    key: 'alcance',
                    label: etiquetaSeccion('Alcance', resumenAlcance),
                    forceRender: true,
                    children: contenidoAlcance,
                  },
                ]}
              />
            </>
          ) : (
            <>
              <Steps
                current={paso}
                size="small"
                style={{ marginBottom: 16 }}
                items={[{ title: 'Datos y vigencia' }, { title: 'Cupón y tramos' }, { title: 'Alcance' }]}
              />
              {paso === 0 && cardGeneral}
              {paso === 1 && (
                <>
                  {cardCupon}
                  {cardTramos}
                </>
              )}
              {paso === 2 && cardAlcance}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <Button disabled={paso === 0} onClick={() => setPaso((p) => Math.max(0, p - 1))}>
                  Atrás
                </Button>
                <Button type="primary" disabled={paso === 2} onClick={handleSiguiente}>
                  Siguiente
                </Button>
              </div>
            </>
          )}
        </Form>
      </div>
    </DetalleCatalogoLayout>
  );
};

export default PromocionFormulario;
