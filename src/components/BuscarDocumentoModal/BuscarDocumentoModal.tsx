import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Modal, Table, Button, Space, message, Input, InputNumber, Tag } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useAuthStore } from '../../stores/authStore';
import { solicitudPagoApi } from '../../api/solicitudPagoApi';
import { apiClient } from '../../api/client';
import { formatDate, formatNumber } from '../../utils/formats';
import {
  aCentavos,
  calcularSaldoPendienteSeguro,
  desdeCentavos,
  distribuirMonto,
  limitarMonto,
  normalizarMonto,
  sumarMontos,
} from './distribucionMontos';
import { OrigenCuenta } from '../../types/contabilidad';

interface BuscarDocumentoModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (docs: any[]) => void;
  tipoEntidad: 'SUP' | 'CLI';
  codEntidad: string;
  origen?: number;  // 0=Debito, 1=Credito (viene del padre, como el escritorio)
  esDocumentoInventario?: boolean;
  montoTotal?: number;
  /** IDs de documentos ya asociados, se pre-seleccionan al abrir el modal */
  documentosIniciales?: number[];
  /** Texto del documento a excluir (ej: "RI-000123") */
  documentoEnviado?: string;
  /** Si false, el monto se asigna automaticamente y el InputNumber es readonly */
  puedeAsignar?: boolean;
  /** ID de la transaccion (SPA) que se esta creando/editando */
  transaccionId?: number;
  /** ID de la SPA propia a excluir del chequeo (modo editar) */
  excluirSpaId?: number;
  /** Sucursal para el endpoint de bloqueo */
  sucursalForBloqueo?: number;
  /**
   * Codigo de MONEDAS.CODIGO del documento principal. La moneda del documento principal y la de
   * los documentos relacionados debe ser igual: cuando se informa, el modal marca y bloquea la
   * seleccion de documentos cuya moneda no coincide.
   */
  codigoMonedaPrincipal?: string;
  /** Cuando false, no limita la asignacion por el monto a distribuir: cada documento toma su pendiente completo. */
  limitarPorMontoADistribuir?: boolean;
}

/** Normaliza origenCuenta (string o number) al enum numerico OrigenCuenta */
export const normalizarOrigen = (val: any): number => {
  if (val == null) return OrigenCuenta.Desconocido;
  if (typeof val === 'number') return val;
  const s = String(val).trim().toLowerCase();
  if (s === 'debito' || s === 'd' || s === '0') return OrigenCuenta.Debito;
  if (s === 'credito' || s === 'c' || s === '1') return OrigenCuenta.Credito;
  return OrigenCuenta.Desconocido;
};

/** Traduce el enum numerico OrigenCuenta a texto ('Debito' | 'Credito' | 'Desconocido'). */
const origenCuentaTexto = (origen: number): string => {
  if (origen === OrigenCuenta.Debito) return 'Debito';
  if (origen === OrigenCuenta.Credito) return 'Credito';
  return 'Desconocido';
};

const BuscarDocumentoModal: React.FC<BuscarDocumentoModalProps> = ({
  open, onClose, onSelect, tipoEntidad, codEntidad, origen,
  esDocumentoInventario, montoTotal,
  documentosIniciales, documentoEnviado, puedeAsignar = true,
  transaccionId, excluirSpaId, sucursalForBloqueo, codigoMonedaPrincipal,
  limitarPorMontoADistribuir = true,
}) => {
  const TIPO_DOC_CODES: string[] = [
    'AID','AIC','ABN','AJA','CBI','CDC','CHK','CHN','CIE','CIT',
    'CKO','CPF','CTT','DBA','DBI','DCA','DCN','DEC','DEP','DEV',
    'DGA','DPN','DPR','DVC','DVN','ED','EDI','EDN','EIN','ENP',
    'EPJ','EPN','ER','EXP','FAC','FAN','LAC','NBN','NC','NCB',
    'NCN','ND','NDB','NDD','NDN','NDV','NOM','ORC','ORT','PAG',
    'PRES','PV','PVC','PVN','PVS','PVT','RAC','RBN','RCM','RDE',
    'RDN','REA','REQ','RES','RETA','RI','RIN','RSV','RTB','RUA',
    'SAP','SCO','SDD','SPA','SPJ','SPN','SPT','TBN','TID','TRB',
    'TRP','TUR','UBD','VD','DBN','PVComponente','Existencia'
  ];

  const sucursalActiva = useAuthStore((s) => s.sucursalActiva);
  const [documentos, setDocumentos] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [searchText, setSearchText] = useState('');
  const searchRef = useRef<any>(null);
  const [montosPorFila, setMontosPorFila] = useState<Record<string, number>>({});
  const [montoADistribuir, setMontoADistribuir] = useState(0);
  // Evita warning duplicado cuando antd re-dispara onChange al re-sincronizar la selección controlada
  const warnAsociadoRef = useRef<Set<string>>(new Set());

  // Mapa: id del documento pendiente -> info de la SPA que lo bloquea (o bloqueo fail-closed).
  // Solo para SPA no anulada sin pago generado, o errores de verificacion del endpoint.
  interface BloqueoInfo { bloqueado: boolean; spaDocumento: string; spaId: number; }
  const [bloqueosMap, setBloqueosMap] = useState<Record<number, BloqueoInfo>>({});

  // Ref con la seleccion mas reciente, para purgar bloqueados sin agregar selectedRowKeys
  // como dependencia del barrido (evita re-barrer en cada cambio de seleccion).
  const selectedRowKeysRef = useRef<React.Key[]>([]);
  // Evita repetir el aviso de documentos quitados por bloqueo (una sola vez por documento).
  const warnBloqueoRef = useRef<Set<string>>(new Set());

  const sucursalBloqueo = sucursalForBloqueo ?? sucursalActiva;

  // Mantener sincronizada la ref de seleccion (sin disparar el barrido de bloqueos).
  useEffect(() => {
    selectedRowKeysRef.current = selectedRowKeys;
  }, [selectedRowKeys]);

  // Clave estable de documentosIniciales: los 7 consumidores pasan un array nuevo en cada
  // render, lo que dispararia el barrido completo. Comparar por contenido evita ese re-barrido.
  const documentosInicialesClave = useMemo(
    () => (documentosIniciales && documentosIniciales.length ? documentosIniciales.join(',') : ''),
    [documentosIniciales]
  );

  // Subconjunto del documento pendiente que necesita la regla de moneda. El endpoint devuelve el
  // objeto completo, pero para esta regla solo importan el codigo y la moneda.
  interface DocumentoPendienteLike {
    id?: number;
  tipoDocumento?: string;
  numeroDocumento?: string;
    codigoMoneda?: string;
    moneda?: { codigo?: string } | null;
  }

  // ===== Moneda: debe coincidir con la del documento principal =====
  const monedaPrincipal = (codigoMonedaPrincipal ?? '').trim() || null;

  /** Moneda de un documento pendiente, tal como la expone el endpoint de pendientes. */
  const monedaDocumento = useCallback((doc: DocumentoPendienteLike): string | null => {
    const codigo = doc?.codigoMoneda ?? doc?.moneda?.codigo;
    return typeof codigo === 'string' && codigo.trim() !== '' ? codigo.trim() : null;
  }, []);

  /** true solo cuando ambas monedas se conocen y son distintas. */
  const monedaDistinta = useCallback((doc: DocumentoPendienteLike): boolean => {
    if (!monedaPrincipal) return false;
    const delDocumento = monedaDocumento(doc);
    if (!delDocumento) return false;
    return delDocumento.toUpperCase() !== monedaPrincipal.toUpperCase();
  }, [monedaPrincipal, monedaDocumento]);

  // ===== Helper: detectar si la referencia (Doc. Asociado) es una SPA =====
  // `referencia` con prefijo SPA- es informativa (la ultima SPA asociada validada que el
  // backend usa solo para mostrarla en pantalla) y NO implica bloqueo: el bloqueo real lo
  // decide `bloqueosMap` via ServicioSolicitudPago.ObtenerSolicitudBloqueante.
  const esReferenciaSpa = useCallback((doc: any): boolean => {
    const ref = doc?.referencia;
    if (!ref) return false;
    return String(ref).trim().toUpperCase().startsWith('SPA-');
  }, []);

  // ===== Helper: construir codigo completo del documento =====
  const obtenerCodigoCompleto = useCallback((doc: any): string => {
    const codigoTipo = doc?.documento?.codigo
      || (typeof doc?.tipoDocumento === 'number' ? TIPO_DOC_CODES[doc.tipoDocumento] : doc?.tipoDocumento)
      || '';
    const num = doc?.noDocumento || '';
    return codigoTipo ? `${codigoTipo}-${num}` : num;
  }, []);

  // ===== Helper: obtener pendiente real (puede ser negativo en caso de sobrepago) =====
  // Contracto nuevo del backend: `pendiente` ya viene calculado y con signo
  // (negativo = sobrepago). Es la fuente de verdad.
  const _obtenerPendienteReal = useCallback((doc: any): number => {
    if (typeof doc?.pendiente === 'number') return doc.pendiente;

    // ===== FALLBACK TEMPORAL (solo si el backend desplegado aún no trae `pendiente`) =====
    // Inferir el pendiente desde los valores numéricos total/creditos/debitos.
    // Eliminar este bloque cuando el fix del backend esté desplegado en todos los ambientes.
    const total = doc?.total || 0;
    const creditos = doc?.creditos || 0;
    const debitos = doc?.debitos || 0;

    const diffCred = total - creditos;
    const diffDeb = total - debitos;

    // Sobrepago en crédito (doc débito donde pagaron de más)
    if (diffCred < 0) return diffCred;
    // Sobrepago en débito (doc crédito donde pagaron de más)
    if (diffDeb < 0) return diffDeb;
    // Pendiente normal por crédito
    if (diffCred > 0) return diffCred;
    // Pendiente normal por débito
    if (diffDeb > 0) return diffDeb;
    // Sin saldo
    return 0;
  }, []);

  // ===== Helper: montos financieros unificados de un documento =====
  // Fuente única de verdad para montoOriginal/pagado/saldoPendiente, compartida por
  // las columnas y por handleConfirm. Consume el contracto nuevo del backend
  // (`montoOriginal`/`pagado`/`pendiente` en decimal) con fallback temporal a los
  // valores numéricos cuando el backend desplegado aún no los expone.
  const _obtenerMontosFinancieros = useCallback((doc: any) => {
    const pendienteReal = _obtenerPendienteReal(doc);
    const esSobrepago = doc?.esSobrepago ?? (pendienteReal < 0);
    const montoOriginal = normalizarMonto(doc?.montoOriginal ?? (doc?.total || 0));
    // FALLBACK temporal: si el backend aún no trae `pagado`, inferirlo (normalizado).
    const pagado = normalizarMonto(doc?.pagado ?? ((doc?.total || 0) - pendienteReal));
    const saldoPendiente = normalizarMonto(esSobrepago ? Math.abs(pendienteReal) : pendienteReal);
    return { pendienteReal, esSobrepago, montoOriginal, pagado, saldoPendiente };
  }, [_obtenerPendienteReal]);

  // ===== Cálculo de pendiente para UI (nunca negativo) =====
  // Se calcula en centavos enteros desde montoOriginal/pagado, conservando la regla
  // del proyecto `max(0, montoOriginal - pagado, saldoPendiente)` para no perder
  // centavos por residuo flotante (ej: 1005.63 - 907.12 = 98.509999...).
  const calcularPendienteDocumento = useCallback((doc: any): number => {
    const { montoOriginal, pagado, saldoPendiente } = _obtenerMontosFinancieros(doc);
    return calcularSaldoPendienteSeguro(montoOriginal, pagado, saldoPendiente);
  }, [_obtenerMontosFinancieros]);

  // ===== Filtrado por texto de búsqueda (documento, NCF, doc. asociado) =====
  const documentosFiltrados = useMemo(() => {
    const q = (searchText || '').trim().toLowerCase();
    if (!q) return documentos;
    return documentos.filter((d: any) => {
      const documento = obtenerCodigoCompleto(d);
      const ncf = d?.ncf || d?.nCF || '';
      const referencia = d?.referencia || '';
      const numero = d?.noDocumento != null ? String(d.noDocumento) : '';
      return (
        documento.toLowerCase().includes(q) ||
        String(ncf).toLowerCase().includes(q) ||
        referencia.toLowerCase().includes(q) ||
        numero.toLowerCase().includes(q)
      );
    });
  }, [documentos, searchText, obtenerCodigoCompleto]);

  // ===== Cargar documentos pendientes =====
  const cargar = useCallback(async (): Promise<any[]> => {
    if (!codEntidad) { setDocumentos([]); return []; }
    setLoading(true);
    try {
      const endpoint = esDocumentoInventario
        ? `/Transaccion/${sucursalActiva}/pendienteInv/${codEntidad}`
        : `/Transaccion/${sucursalActiva}/pendiente/${codEntidad}`;

      const params: any = {};
      if (!esDocumentoInventario) params.tipoEntidad = tipoEntidad;

      const { data: respData } = await apiClient.get<any>(endpoint, { params });
      let docs = respData?.data || [];

      // ===== Filtrar documentos con pendiente real != 0 (tanto saldo como sobrepago) =====
      docs = docs.filter((d: any) => _obtenerPendienteReal(d) !== 0);

      // ===== Filtrar por origen (0=Debito, 1=Credito) si se proporciona =====
      // Logica replicada del desktop (VTransaccionesPendientes.cs):
      // - Mostrar docs del TIPO OPUESTO que tengan saldo (pendienteReal != 0, ya filtrado arriba)
      // - Mostrar docs del MISMO TIPO solo si tienen sobrepago (pendienteReal < 0)
      // - En documentos de inventario (DVC) el origen no aplica: se omiten ambos filtros.
      if (!esDocumentoInventario && origen !== undefined && origen !== null) {
        docs = docs.filter((d: any) => {
          const docOrigen = normalizarOrigen(d.documento?.origenCuenta);
          if (docOrigen === OrigenCuenta.Desconocido) return true;
          return docOrigen !== origen;
        });
      }

      // ===== Filtrar documentoEnviado =====
      if (documentoEnviado) {
        docs = docs.filter((d: any) => obtenerCodigoCompleto(d) !== documentoEnviado);
      }

      setDocumentos(docs);
      return docs;
    } catch {
      message.error('Error al cargar documentos pendientes');
      return [];
    } finally {
      setLoading(false);
    }
  }, [sucursalActiva, tipoEntidad, codEntidad, esDocumentoInventario, documentoEnviado, obtenerCodigoCompleto, _obtenerPendienteReal, origen]);

  // ===== Pre-seleccionar filas y precargar montos al abrir el modal =====
  useEffect(() => {
    if (open) {
      setSelectedRowKeys([]);
      setSearchText('');
      setMontoADistribuir(normalizarMonto(montoTotal || 0));
      setMontosPorFila({});
      setBloqueosMap({});
      warnAsociadoRef.current = new Set();
      warnBloqueoRef.current = new Set();

      cargar().then((docs) => {
        const montosIniciales: Record<string, number> = {};
        let restanteCentavos = aCentavos(montoTotal || 0);

        if (documentosIniciales && documentosIniciales.length > 0) {
          // Precargar selección y montos desde documentosIniciales.
          // Excluir documentos con saldo a favor (abonado > total): no seleccionables.
          const iniciales = documentosIniciales.filter((id) => {
            const doc = docs.find((d: any) => d.id === id);
            if (!doc) return false;
            const { montoOriginal, pagado } = _obtenerMontosFinancieros(doc);
            return pagado <= montoOriginal;
          });
          setSelectedRowKeys(iniciales);
          iniciales.forEach((id) => {
            const doc = docs.find((d: any) => d.id === id);
            if (!doc) return;
            const pendienteReal = _obtenerPendienteReal(doc);

            if (!limitarPorMontoADistribuir) {
              // Modo pendiente completo (FSPA): cada documento toma su pendiente completo,
              // sin recortar por el monto a distribuir.
              if (doc?.esSobrepago ?? (pendienteReal < 0)) {
                montosIniciales[String(id)] = normalizarMonto(Math.abs(pendienteReal));
                return;
              }
              const pendienteCompleto = calcularPendienteDocumento(doc);
              if (pendienteCompleto <= 0) {
                montosIniciales[String(id)] = 0;
                return;
              }
              montosIniciales[String(id)] = normalizarMonto(pendienteCompleto);
              return;
            }

            if (doc?.esSobrepago ?? (pendienteReal < 0)) {
              // Sobrepago: asignar valor absoluto
              const asignar = limitarMonto(Math.abs(pendienteReal), desdeCentavos(restanteCentavos));
              montosIniciales[String(id)] = asignar;
              restanteCentavos -= aCentavos(asignar);
              return;
            }
            const pendiente = calcularPendienteDocumento(doc);
            if (pendiente <= 0 || restanteCentavos <= 0) {
              montosIniciales[String(id)] = 0;
              return;
            }
            const asignar = limitarMonto(pendiente, desdeCentavos(restanteCentavos));
            montosIniciales[String(id)] = asignar;
            restanteCentavos -= aCentavos(asignar);
          });
        }

        setMontosPorFila(montosIniciales);
      });
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // ===== Focus del Input.Search al abrir (mismo delay 100ms de los demas modales de busqueda) =====
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => { searchRef.current?.focus?.(); }, 100);
    return () => clearTimeout(timer);
  }, [open]);

  // ===== Verificar SPA bloqueantes para documentos pendientes =====
  useEffect(() => {
    // Corre en TODOS los modulos que usan el modal (SPA, NC, ND, RI, Transaccion Bancaria,
    // Distribucion de Balance, Asientos Contables). No depende de transaccionId: el endpoint
    // recibe el id del documento pendiente como path param.
    //
    // Para no degradar la apertura del modal, solo se verifica el subconjunto de documentos
    // cuyo Doc. Asociado es una SPA: son exactamente los que el cambio anterior dejo de
    // bloquear por la regla de `referencia`. El resto conserva su bloqueo previo por
    // referencia no-SPA y no requiere la llamada HTTP.
    //
    // Nota: sucursalBloqueo puede ser 0 (Sucursal.OrensePlaza es valida), por eso se compara
    // con null/undefined y no con falsy.
    if (!open || !documentos.length || sucursalBloqueo == null) return;

    let cancelado = false;

    const chequearBloqueos = async () => {
      // Documentos con Doc. Asociado SPA que requieren verificacion de bloqueo.
      const aVerificar = documentos.filter((doc) =>
        esReferenciaSpa(doc) && !(documentosInicialesClave && documentosInicialesClave.split(',').map(Number).includes(doc.id))
      );

      const resultados = await Promise.allSettled(
        aVerificar.map((doc) =>
          solicitudPagoApi.obtenerBloqueoDocumento(sucursalBloqueo, doc.id, excluirSpaId)
        )
      );

      const nuevosBloqueos: Record<number, BloqueoInfo> = {};
      let huboError = false;
      let errorMensaje: string | null = null;

      aVerificar.forEach((doc, indice) => {
        const res = resultados[indice];
        if (res.status === 'fulfilled') {
          const bloqueo = res.value;
          if (bloqueo.bloqueado) {
            nuevosBloqueos[doc.id] = {
              bloqueado: true,
              spaDocumento: bloqueo.spaDocumento!,
              spaId: bloqueo.spaId!
            };
          }
          return;
        }
        // Fail-closed: si no se pudo verificar, el documento queda bloqueado porque en 6 de
        // los 7 modulos el backend no revalida el bloqueo.
        huboError = true;
        if (!errorMensaje) {
          errorMensaje = (res.reason as any)?.response?.data?.errorMessage ?? null;
        }
        nuevosBloqueos[doc.id] = {
          bloqueado: true,
          spaDocumento: 'No se pudo verificar el bloqueo de documentos asociados',
          spaId: 0
        };
      });

      if (cancelado) return;
      setBloqueosMap(nuevosBloqueos);

      if (huboError) {
        message.error(
          errorMensaje ||
            'No se pudo verificar el bloqueo de documentos asociados. Esos documentos quedan bloqueados.'
        );
      }

      // Purgar de la seleccion los documentos que quedaron bloqueados.
      const bloqueados = selectedRowKeysRef.current.filter((k) => nuevosBloqueos[Number(k)]?.bloqueado);
      if (bloqueados.length > 0) {
        const removidos: string[] = [];
        bloqueados.forEach((k) => {
          const doc = documentos.find((d) => d.id === k);
          const strKey = String(k);
          if (!warnBloqueoRef.current.has(strKey)) {
            warnBloqueoRef.current.add(strKey);
            const info = nuevosBloqueos[Number(k)];
            removidos.push(
              info.spaId
                ? `${obtenerCodigoCompleto(doc)} (solicitud ${info.spaDocumento})`
                : obtenerCodigoCompleto(doc)
            );
          }
        });
        if (removidos.length > 0) {
          message.warning(`Se quitaron documentos bloqueados: ${removidos.join(', ')}.`);
        }

        setSelectedRowKeys((prev) => prev.filter((k) => !nuevosBloqueos[Number(k)]?.bloqueado));
        setMontosPorFila((prev) => {
          const nuevos = { ...prev };
          bloqueados.forEach((k) => {
            nuevos[String(k)] = 0;
          });
          return nuevos;
        });
      }
    };

    chequearBloqueos();

    return () => {
      cancelado = true;
    };
  }, [open, documentos, excluirSpaId, sucursalBloqueo, documentosInicialesClave]); // eslint-disable-line react-hooks/exhaustive-deps

  // ===== Asignar montos automáticamente al seleccionar/deseleccionar filas =====
  const handleSelectionChange = (keys: React.Key[]) => {
    // Detectar filas agregadas y removidas
    const prevKeys = selectedRowKeys;
    const added = keys.filter((k) => !prevKeys.includes(k));
    const removed = prevKeys.filter((k) => !keys.includes(k));

    // Filas con doc asociado no editable (replicar desktop GridView_SelectionChanged).
    // Una referencia SPA no bloquea: el bloqueo real lo decide bloqueosMap.
    const clavesConAsociado = new Set(keys.filter((k) => {
      const doc = documentos.find((d) => d.id === k);
      return doc?.referencia && (!documentoEnviado || doc.referencia !== documentoEnviado) && !esReferenciaSpa(doc);
    }));

    // Filas bloqueadas por SPA sin pago generado → no permitir selección
    const clavesBloqueadas = new Set(keys.filter((k) => bloqueosMap[Number(k)]?.bloqueado));
    clavesBloqueadas.forEach((k) => {
      const doc = documentos.find((d) => d.id === k);
      if (!warnAsociadoRef.current.has(String(k))) {
        warnAsociadoRef.current.add(String(k));
        const info = bloqueosMap[Number(k)];
        message.warning(
          info?.spaId
            ? `El documento ${obtenerCodigoCompleto(doc)} ya está asociado a la solicitud ${info.spaDocumento} sin documento de pago generado. No se puede agregar.`
            : `No se pudo verificar el bloqueo del documento ${obtenerCodigoCompleto(doc)}. Vuelva a abrir el buscador o intente de nuevo.`
        );
      }
    });

    // La fila bloqueada por SPA ya emitió su aviso especifico: no repetir con el aviso generico
    const clavesConAsociadoSinAviso = new Set(
      keys.filter((k) => clavesConAsociado.has(k) && !clavesBloqueadas.has(k))
    );

    // Filas con saldo a favor (abonado > total) → no permitir selección
    const clavesSaldoAFavor = new Set(keys.filter((k) => {
      const doc = documentos.find((d) => d.id === k);
      if (!doc) return false;
      const { montoOriginal, pagado } = _obtenerMontosFinancieros(doc);
      return pagado > montoOriginal;
    }));

    const keysValidas = keys.filter((k) => !clavesConAsociadoSinAviso.has(k) && !clavesBloqueadas.has(k) && !clavesSaldoAFavor.has(k));

    setMontosPorFila((prev) => {
      const nuevos = { ...prev };
      // Filas removidas → monto 0 (el disponible se recalculará automáticamente con la suma)
      removed.forEach((key) => {
        nuevos[String(key)] = 0;
      });
      // Filas agregadas con doc asociado → deseleccionar (replicar desktop GridView_SelectionChanged)
      const addedValidos = added.filter((key) => {
        if (clavesConAsociadoSinAviso.has(key)) {
          const doc = documentos.find((d) => d.id === key);
          const strKey = String(key);
          if (!warnAsociadoRef.current.has(strKey)) {
            warnAsociadoRef.current.add(strKey);
            message.warning(`El documento ${obtenerCodigoCompleto(doc)} ya tiene ${doc?.referencia} asociado. No puede asignarse.`);
          }
          return false;
        }
        return true;
      });
      // Filas agregadas válidas → asignar pendiente limitado por el disponible restante
      addedValidos.forEach((key) => {
        const doc = documentos.find((d) => d.id === key);
        if (!doc) return;
        const pendienteReal = _obtenerPendienteReal(doc);
        const pendiente = calcularPendienteDocumento(doc);

        if (!limitarPorMontoADistribuir) {
          // Modo pendiente completo (FSPA): sin limitar por el disponible restante.
          if (doc?.esSobrepago ?? (pendienteReal < 0)) {
            nuevos[String(key)] = normalizarMonto(Math.abs(pendienteReal));
            return;
          }
          if (pendiente <= 0) {
            nuevos[String(key)] = 0;
            return;
          }
          nuevos[String(key)] = normalizarMonto(pendiente);
          return;
        }

        // Calcular cuánto está ya asignado en TODAS las filas (en centavos enteros)
        const yaAsignadoCentavos = aCentavos(sumarMontos(Object.values(nuevos)));
        const disponibleCentavos = montoADistribuir > 0
          ? Math.max(0, aCentavos(montoADistribuir) - yaAsignadoCentavos)
          : aCentavos(Math.abs(pendienteReal));

        if (doc?.esSobrepago ?? (pendienteReal < 0)) {
          // Sobrepago: asignar valor absoluto
          nuevos[String(key)] = limitarMonto(Math.abs(pendienteReal), desdeCentavos(disponibleCentavos));
          return;
        }
        if (pendiente <= 0 || (montoADistribuir > 0 && disponibleCentavos <= 0)) {
          nuevos[String(key)] = 0;
          return;
        }
        nuevos[String(key)] = limitarMonto(pendiente, desdeCentavos(disponibleCentavos));
      });
      return nuevos;
      });

    setSelectedRowKeys(keysValidas);
  };

  // ===== Asignar montos automáticamente =====
  const handleAsignar = () => {
    if (limitarPorMontoADistribuir && montoADistribuir <= 0) return;

    const filas = selectedRowKeys.length > 0 ? selectedRowKeys : documentos.map(d => d.id);

    // Límite por fila: doc con asociado y no reasignable → 0; sobrepago → valor absoluto;
    // el resto → pendiente calculado en centavos.
    const limites = filas.map((id) => {
      const doc = documentos.find(d => d.id === id);
      // Doc con asociado y no reasignable → no asignar monto (replicar desktop bAsignar_Click).
      // Una referencia SPA no bloquea: el bloqueo real lo decide bloqueosMap.
      if (doc?.referencia && !esDocumentoInventario && (!documentoEnviado || doc.referencia !== documentoEnviado) && !esReferenciaSpa(doc)) {
        return 0;
      }
      const pendienteReal = _obtenerPendienteReal(doc);
      if (doc?.esSobrepago ?? (pendienteReal < 0)) return Math.abs(pendienteReal);
      return calcularPendienteDocumento(doc);
    });

    const montos = limitarPorMontoADistribuir
      ? distribuirMonto(montoADistribuir, limites)
      : limites.map((l) => normalizarMonto(l));
    const nuevosMontos: Record<string, number> = {};
    filas.forEach((id, indice) => {
      nuevosMontos[String(id)] = montos[indice];
    });

    setMontosPorFila(nuevosMontos);
  };

  // ===== Columnas de la tabla =====
  const columnas = [
    {
      title: 'Fecha', dataIndex: 'fechaDocumento', key: 'fecha', width: 110,
      render: (v: string) => v ? formatDate(v) : '-',
    },
    {
      title: 'Documento', key: 'documento', width: 200,
      render: (_: any, r: any) => {
        const codigoTipo = r.documento?.codigo || (typeof r.tipoDocumento === 'number' ? TIPO_DOC_CODES[r.tipoDocumento] : r.tipoDocumento) || '';
        const num = r.noDocumento || '';
        return codigoTipo ? `${codigoTipo}-${num}` : num;
      },
    },
    { title: 'NCF', dataIndex: 'ncf', key: 'ncf', width: 140, render: (v: string) => v || '-' },
    {
      title: 'Moneda', key: 'moneda', width: 100,
      render: (_: unknown, r: DocumentoPendienteLike) => {
        const codigo = monedaDocumento(r);
        if (!codigo) return '-';
        const distinta = monedaDistinta(r);
        return (
          <Tag color={distinta ? 'red' : 'default'} style={{ margin: 0 }}>
            {codigo.toUpperCase()}
          </Tag>
        );
      },
    },
    {
      title: 'Total', dataIndex: 'total', key: 'total', width: 120, align: 'right' as const,
      render: (v: number) => formatNumber(v || 0),
    },
    {
      title: 'Abonado', key: 'abonado', width: 120, align: 'right' as const,
      render: (_: any, r: any) => formatNumber(_obtenerMontosFinancieros(r).pagado),
    },
    {
      title: 'Saldo Pendiente', key: 'saldo', width: 120, align: 'right' as const,
      render: (_: any, r: any) => {
        const { montoOriginal, pagado } = _obtenerMontosFinancieros(r);
        // Abonado mayor al total → saldo a favor: pendiente en negativo y no seleccionable
        const pendiente = pagado > montoOriginal
          ? normalizarMonto(montoOriginal - pagado)
          : calcularPendienteDocumento(r);
        return <strong>{formatNumber(pendiente)}</strong>;
      },
    },
    {
      title: 'Doc. Asociado',
      key: 'referencia',
      width: 150,
      render: (_: any, r: any) => r.referencia ? <strong>{r.referencia}</strong> : '-',
    },
    {
      title: 'Monto a Asignar',
      key: 'montoAsignar',
      width: 130,
      align: 'right' as const,
      render: (_: any, record: any) => {
        const pendienteReal = _obtenerPendienteReal(record);
        const pendiente = calcularPendienteDocumento(record);
        const estaSeleccionado = selectedRowKeys.includes(record.id);
        const maxMonto = (record?.esSobrepago ?? pendienteReal < 0) ? Math.abs(pendienteReal) : pendiente;
        return (
          <InputNumber
            size="small"
            style={{ width: '100%' }}
            min={0}
            max={maxMonto}
            step={0.01}
            precision={2}
            controls={false}
            disabled={!puedeAsignar || !estaSeleccionado}
            value={montosPorFila[String(record.id)] ?? (estaSeleccionado ? maxMonto : 0)}
            onChange={(val) => {
              const normalizado = limitarMonto(normalizarMonto(val ?? 0), maxMonto);
              setMontosPorFila(prev => ({ ...prev, [String(record.id)]: normalizado }));
            }}
          />
        );
      },
    },
  ];

  // ===== Confirmar selección =====
  const handleConfirm = () => {
    const docsSeleccionados = selectedRowKeys
      .filter((key) => !bloqueosMap[Number(key)]?.bloqueado)
      .map((key) => documentos.find((d) => d.id === key));

    // La moneda del documento principal y la de los relacionados debe ser igual.
    const incompatibles = docsSeleccionados.filter((d) => monedaDistinta(d));

    if (incompatibles.length > 0) {
      const detalle = incompatibles
        .map((d) => `${obtenerCodigoCompleto(d)} (${(monedaDocumento(d) ?? '').toUpperCase()})`)
        .join(', ');
      message.error(
        `La moneda del documento (${monedaPrincipal!.toUpperCase()}) debe ser igual a la de los documentos relacionados. ` +
        `Documentos con moneda distinta: ${detalle}.`
      );
      return;
    }

    const selected = docsSeleccionados.map((doc) => {
      const { pendienteReal, esSobrepago, montoOriginal, pagado, saldoPendiente } =
        _obtenerMontosFinancieros(doc);
      const pendiente = calcularPendienteDocumento(doc);
      const montoFila = montosPorFila[String(doc?.id)] ?? pendiente;
      const limiteMonto = esSobrepago ? Math.abs(pendienteReal) : pendiente;

      return {
        transaccionAsociadaID: doc?.id,
        id: doc?.id,
        documento: obtenerCodigoCompleto(doc),
        nCF: doc?.ncf,
        ncf: doc?.ncf,
        montoOriginal,
        pagado,
        saldoPendiente,
        monto: limitarMonto(montoFila, limiteMonto),
        fecha: doc?.fechaDocumento,
        tipoDocumento: doc?.tipoDocumento,
        codigoSucursal: doc?.codigoSucursal,
        sucursal: doc?.sucursal?.nombre,
        codigoMoneda: doc?.codigoMoneda ?? doc?.moneda?.codigo,
        moneda: doc?.moneda,
        tasa: doc?.tasa,
        retencion: doc?.retencion ?? 0,
        origenCuenta: origenCuentaTexto(normalizarOrigen(doc?.deb_cred ?? doc?.documento?.origenCuenta)),
      };
    });
    onSelect(selected);
    onClose();
  };

  // Calcular total distribuido de filas seleccionadas (en centavos enteros)
  const totalDistribuido = sumarMontos(selectedRowKeys.map((k) => montosPorFila[String(k)] ?? 0));

  return (
    <Modal
      title="Buscar Documentos Relacionados"
      open={open}
      onCancel={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <Space>
            {limitarPorMontoADistribuir ? (
              <>
                <span>Monto a distribuir:</span>
                <InputNumber
                  size="small"
                  style={{ width: 120 }}
                  min={0}
                  step={0.01}
                  precision={2}
                  value={montoADistribuir}
                  onChange={(val) => setMontoADistribuir(normalizarMonto(val ?? 0))}
                />
                <span style={{ marginLeft: 16, color: '#888' }}>
                  Distribuido: {formatNumber(totalDistribuido)} |{' '}
                  Disponible:{' '}
                  <span style={{ color: desdeCentavos(aCentavos(montoADistribuir) - aCentavos(totalDistribuido)) < 0 ? '#ff4d4f' : '#52c41a' }}>
                    {formatNumber(desdeCentavos(Math.max(0, aCentavos(montoADistribuir) - aCentavos(totalDistribuido))))}
                  </span>
                </span>
              </>
            ) : (
              <span style={{ color: '#888' }}>
                Distribuido: {formatNumber(totalDistribuido)}
              </span>
            )}
          </Space>
          <Space>
            <Button onClick={handleAsignar}>Asignar</Button>
            <Button onClick={onClose}>Cancelar</Button>
            <Button type="primary" onClick={handleConfirm} disabled={selectedRowKeys.length === 0}>
              Agregar ({selectedRowKeys.length})
            </Button>
          </Space>
        </div>
      }
      width={1280}
      destroyOnHidden
    >
      <Input.Search
        ref={searchRef}
        placeholder="Buscar por documento, NCF o doc. asociado..."
        allowClear
        onSearch={(value) => setSearchText(value || '')}
        onChange={(e) => { if (!e.target.value) setSearchText(''); }}
        style={{ width: '100%', maxWidth: 400, marginBottom: 16 }}
        prefix={<SearchOutlined className="paces-text-icon" />}
      />
      <Table
        dataSource={documentosFiltrados}
        columns={columnas}
        rowKey={(r) => r.id ?? `${r.tipoDocumento ?? ''}-${r.numeroDocumento ?? ''}`}
        loading={loading}
        size="small"
        pagination={{ pageSize: 10, showSizeChanger: false }}
        rowSelection={{
          selectedRowKeys,
          onChange: handleSelectionChange,
          getCheckboxProps: (record: any) => {
            const { montoOriginal, pagado } = _obtenerMontosFinancieros(record);
            return { disabled: pagado > montoOriginal };
          },
        }}
        scroll={{ x: 1200 }}
      />
    </Modal>
  );
};

export default BuscarDocumentoModal;
