import { useCallback, useEffect, useRef, useState, startTransition } from 'react';
import { entradaAlmacenApi } from '../api/entradaAlmacenApi';
import { productoApi } from '../api/productoApi';
import type { AnalisisProductoItem, PreciosCompetencia } from '../types/analisisProducto';

export const SUCURSALES_ANALISIS = [
  { id: 0, nombre: 'OP' },
  { id: 1, nombre: 'HR' },
  { id: 2, nombre: 'VH' },
];

const MAX_CACHE = 300;

// Vida de los resultados persistidos en sessionStorage: sobreviven a navegar
// entre pantallas o recargar la pagina dentro de la misma sesion del navegador.
const TTL_ENTRADAS_MS = 10 * 60 * 1000;
const TTL_COMPETENCIA_MS = 15 * 60 * 1000;

// Tiempo maximo por sucursal: si una base tarda mas, esa tarjeta pasa a
// "No disponible" sin bloquear a las demas.
const TIMEOUT_SUCURSAL_MS = 15000;

const SS_PREFIX = 'solugen:analisisProducto:v1:';

const claveCache = (sucursal: number, codigo: string) => `${sucursal}:${codigo}`;

type TipoCache = 'entradas' | 'competencia';

const ssKey = (tipo: TipoCache, clave: string) => `${SS_PREFIX}${tipo}:${clave}`;

function leerPersistido<T>(tipo: TipoCache, clave: string): T | undefined {
  try {
    const raw = sessionStorage.getItem(ssKey(tipo, clave));
    if (!raw) return undefined;
    const entrada = JSON.parse(raw) as { expira?: number; data?: T };
    if (!entrada?.expira || entrada.expira < Date.now()) {
      sessionStorage.removeItem(ssKey(tipo, clave));
      return undefined;
    }
    return entrada.data;
  } catch {
    return undefined;
  }
}

function guardarPersistido<T>(tipo: TipoCache, clave: string, data: T, ttlMs: number) {
  try {
    sessionStorage.setItem(ssKey(tipo, clave), JSON.stringify({ expira: Date.now() + ttlMs, data }));
  } catch {
    // Sin espacio o modo privado: la cache en memoria sigue funcionando.
  }
}

function borrarPersistido(tipo: TipoCache, clave: string) {
  try {
    sessionStorage.removeItem(ssKey(tipo, clave));
  } catch {
    // ignorar
  }
}

const itemVacio = (sucursal: number, sucursalNombre: string, codigo: string): AnalisisProductoItem => ({
  sucursal,
  sucursalNombre,
  codigo,
  nombre: '',
  fecha: null,
  documento: '',
  cantidad: 0,
  disponible: true,
  cargando: true,
});

type MotivoCancelacion = 'timeout' | 'cancel';

interface PeticionEntrada {
  controller: AbortController;
  timeoutId: ReturnType<typeof setTimeout>;
  motivo?: MotivoCancelacion;
}

const esCancelacion = (e: unknown): boolean => {
  const err = e as { code?: string; name?: string };
  return err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError';
};

/**
 * Hook compartido del drawer "Analisis de Producto".
 *
 * - Cada sucursal se consulta y se pinta por separado (no hay estado global
 *   que espere a las tres).
 * - Timeout por sucursal: una base lenta queda "No disponible" y las demas siguen.
 * - Al cerrar el drawer / limpiar el analisis se cancelan las peticiones en
 *   vuelo (AbortController) y el backend recibe la cancelacion hasta Firebird.
 * - Cachea resultados exitosos por (sucursal, producto) en memoria y en
 *   sessionStorage con TTL: reabrir el drawer es instantaneo.
 * - Dedupe de peticiones en vuelo de PreciosRD: abrir/cerrar el drawer varias
 *   veces seguidas no dispara consultas duplicadas.
 */
export function useAnalisisProducto() {
  const [analisisData, setAnalisisData] = useState<AnalisisProductoItem[]>([]);
  const [analisisLoading, setAnalisisLoading] = useState(false);
  const [analisisError, setAnalisisError] = useState(false);
  const cache = useRef(new Map<string, AnalisisProductoItem>());
  // Descarta respuestas de una carga anterior si el usuario cambia de producto.
  const seqRef = useRef(0);

  // Precios de la competencia (PreciosRD via backend): independientes de las entradas.
  const [preciosCompetencia, setPreciosCompetencia] = useState<PreciosCompetencia | null>(null);
  const [preciosCompetenciaLoading, setPreciosCompetenciaLoading] = useState(false);
  const [preciosCompetenciaError, setPreciosCompetenciaError] = useState<string | null>(null);
  const competenciaCache = useRef(new Map<string, PreciosCompetencia>());
  // Una sola peticion por producto aunque el drawer se abra/cierre varias veces.
  const competenciaEnVuelo = useRef(new Map<string, Promise<PreciosCompetencia>>());
  const competenciaControllers = useRef(new Map<string, AbortController>());
  const entradasEnVuelo = useRef(new Map<string, PeticionEntrada>());

  const abortarEntradas = useCallback(() => {
    entradasEnVuelo.current.forEach((peticion) => {
      peticion.motivo = 'cancel';
      clearTimeout(peticion.timeoutId);
      peticion.controller.abort();
    });
    entradasEnVuelo.current.clear();
  }, []);

  const abortarCompetencia = useCallback(() => {
    competenciaControllers.current.forEach((controller) => controller.abort());
    competenciaControllers.current.clear();
    competenciaEnVuelo.current.clear();
  }, []);

  // Salir de la pantalla cancela cualquier busqueda en curso.
  useEffect(() => () => {
    seqRef.current++;
    abortarEntradas();
    abortarCompetencia();
  }, [abortarEntradas, abortarCompetencia]);

  const obtenerPreciosEnVuelo = useCallback((codigo: string, sucursalProducto: number) => {
    const existente = competenciaEnVuelo.current.get(codigo);
    if (existente) return existente;

    const controller = new AbortController();
    competenciaControllers.current.set(codigo, controller);

    const peticion = productoApi
      .obtenerPreciosCompetencia(sucursalProducto, codigo, undefined, controller.signal)
      .then((res) => {
        // Solo se cachean respuestas utiles: un fallo (p. ej. clave ausente)
        // debe reintentarse la proxima vez.
        if (res?.disponible !== false) {
          competenciaCache.current.set(codigo, res);
          guardarPersistido('competencia', codigo, res, TTL_COMPETENCIA_MS);
        }
        return res;
      })
      .finally(() => {
        competenciaEnVuelo.current.delete(codigo);
        if (competenciaControllers.current.get(codigo) === controller) {
          competenciaControllers.current.delete(codigo);
        }
      });

    competenciaEnVuelo.current.set(codigo, peticion);
    return peticion;
  }, []);

  const obtenerCompetenciaCacheada = useCallback((codigo: string) => {
    const enMemoria = competenciaCache.current.get(codigo);
    if (enMemoria) return enMemoria;
    const persistido = leerPersistido<PreciosCompetencia>('competencia', codigo);
    if (persistido) competenciaCache.current.set(codigo, persistido);
    return persistido;
  }, []);

  const cargarCompetencia = useCallback((codigo: string, sucursalProducto: number, force = false) => {
    if (!codigo) return;
    const seq = seqRef.current;

    const cached = force ? undefined : obtenerCompetenciaCacheada(codigo);
    if (cached) {
      setPreciosCompetencia(cached);
      setPreciosCompetenciaError(null);
      setPreciosCompetenciaLoading(false);
      return;
    }

    setPreciosCompetencia(null);
    setPreciosCompetenciaError(null);
    setPreciosCompetenciaLoading(true);
    obtenerPreciosEnVuelo(codigo, sucursalProducto)
      .then((res) => {
        if (seqRef.current !== seq) return;
        setPreciosCompetencia(res);
      })
      .catch((e) => {
        if (seqRef.current !== seq || esCancelacion(e)) return;
        const err = e as { code?: string; response?: { data?: { errorMessage?: string } } };
        const esTimeout = err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT';
        setPreciosCompetenciaError(
          esTimeout
            ? 'La consulta de competencia tardó demasiado (timeout).'
            : err?.response?.data?.errorMessage || 'No se pudieron obtener los precios de la competencia.'
        );
      })
      .finally(() => {
        if (seqRef.current === seq) setPreciosCompetenciaLoading(false);
      });
  }, [obtenerPreciosEnVuelo, obtenerCompetenciaCacheada]);

  /**
   * Calienta la cache de PreciosRD sin tocar el estado del drawer: se llama al
   * hacer hover sobre el producto, antes de que el usuario haga clic.
   */
  const prefetchCompetencia = useCallback((codigo: string, sucursalProducto: number) => {
    if (!codigo) return;
    if (obtenerCompetenciaCacheada(codigo)) return;
    void obtenerPreciosEnVuelo(codigo, sucursalProducto).catch(() => undefined);
  }, [obtenerPreciosEnVuelo, obtenerCompetenciaCacheada]);

  const cargarAnalisis = useCallback(async (codigo: string, sucursalProducto = 0, force = false) => {
    if (!codigo) return;
    // Una nueva carga (otro producto o reintento) cancela lo que seguia en vuelo.
    abortarEntradas();
    const seq = ++seqRef.current;
    const vigente = () => seqRef.current === seq;

    // Los precios de la competencia se consultan en paralelo y no bloquean las entradas.
    cargarCompetencia(codigo, sucursalProducto, force);

    if (force) {
      SUCURSALES_ANALISIS.forEach((s) => {
        const clave = claveCache(s.id, codigo);
        cache.current.delete(clave);
        borrarPersistido('entradas', clave);
      });
    } else {
      // Hidrata la cache en memoria con lo persistido en la sesion.
      SUCURSALES_ANALISIS.forEach((s) => {
        const clave = claveCache(s.id, codigo);
        if (cache.current.has(clave)) return;
        const persistido = leerPersistido<AnalisisProductoItem>('entradas', clave);
        if (persistido) cache.current.set(clave, persistido);
      });
    }

    const pendientes = SUCURSALES_ANALISIS.filter(
      (s) => force || !cache.current.has(claveCache(s.id, codigo))
    );

    // Primero pinta lo cacheado y deja en "cargando" solo lo pendiente.
    setAnalisisData(
      SUCURSALES_ANALISIS.map(
        (s) => cache.current.get(claveCache(s.id, codigo)) ?? itemVacio(s.id, s.nombre, codigo)
      )
    );
    setAnalisisError(false);

    if (pendientes.length === 0) {
      setAnalisisLoading(false);
      return;
    }

    setAnalisisLoading(true);
    let fallos = 0;

    await Promise.all(
      pendientes.map(async (s) => {
        const clave = claveCache(s.id, codigo);
        const controller = new AbortController();
        const registro: PeticionEntrada = {
          controller,
          timeoutId: setTimeout(() => {
            registro.motivo = 'timeout';
            controller.abort();
          }, TIMEOUT_SUCURSAL_MS),
        };
        entradasEnVuelo.current.set(clave, registro);

        try {
          const resp = await entradaAlmacenApi.obtenerAnalisisProducto(s.id, codigo, controller.signal);
          if (!vigente()) return;
          const ultima = resp?.ultimaEntrada;
          const item: AnalisisProductoItem = {
            sucursal: s.id,
            sucursalNombre: s.nombre,
            codigo: ultima?.codigo || codigo,
            nombre: ultima?.nombre || '',
            fecha: ultima?.fecha ?? null,
            documento: ultima?.documento || '',
            cantidad: ultima?.cantidad || 0,
            transacid: ultima?.transacid,
            penultimaEntrada: resp?.penultimaEntrada ?? null,
            totalEntradas: resp?.totalEntradas || 0,
            resumen: resp?.resumen ?? null,
            resumenEntreEntradas: resp?.resumenEntreEntradas ?? null,
            totalResumen: resp?.totalResumen ?? null,
            incluyeBorradores: resp?.incluyeBorradores ?? false,
            disponible: true,
            cargando: false,
          };
          cache.current.set(clave, item);
          guardarPersistido('entradas', clave, item, TTL_ENTRADAS_MS);
          if (cache.current.size > MAX_CACHE) {
            const primeraClave = cache.current.keys().next().value;
            if (primeraClave) cache.current.delete(primeraClave);
          }
          // Actualizacion no urgente: mantiene fluida la pagina aunque sea pesada.
          startTransition(() => {
            setAnalisisData((prev) => prev.map((p) => (p.sucursal === s.id ? item : p)));
          });
        } catch (e) {
          // Cancelacion por cerrar el drawer / cambiar de producto: no es un fallo.
          if (!vigente()) return;
          if (esCancelacion(e) && registro.motivo === 'cancel') return;

          fallos++;
          const err = e as {
            code?: string;
            response?: { data?: { errorMessage?: string } };
          };
          const esTimeout = registro.motivo === 'timeout'
            || err?.code === 'ECONNABORTED'
            || err?.code === 'ETIMEDOUT';
          const item: AnalisisProductoItem = {
            ...itemVacio(s.id, s.nombre, codigo),
            disponible: false,
            cargando: false,
            error: esTimeout
              ? 'La consulta tardó demasiado.'
              : err?.response?.data?.errorMessage || 'No disponible',
          };
          startTransition(() => {
            setAnalisisData((prev) => prev.map((p) => (p.sucursal === s.id ? item : p)));
          });
        } finally {
          clearTimeout(registro.timeoutId);
          if (entradasEnVuelo.current.get(clave) === registro) {
            entradasEnVuelo.current.delete(clave);
          }
        }
      })
    );

    // Solo se considera error global si TODAS las sucursales consultadas fallaron.
    if (!vigente()) return;
    setAnalisisError(fallos === pendientes.length);
    setAnalisisLoading(false);
  }, [abortarEntradas, cargarCompetencia]);

  const invalidarAnalisis = useCallback((codigo: string) => {
    SUCURSALES_ANALISIS.forEach((s) => {
      const clave = claveCache(s.id, codigo);
      cache.current.delete(clave);
      borrarPersistido('entradas', clave);
    });
    competenciaCache.current.delete(codigo);
    borrarPersistido('competencia', codigo);
  }, []);

  /**
   * Cancela las busquedas en curso y limpia el estado visible (al cerrar el
   * drawer o salir). La cache en memoria/sessionStorage se conserva, asi que
   * reabrir el mismo producto es instantaneo.
   */
  const limpiarAnalisis = useCallback(() => {
    seqRef.current++;
    abortarEntradas();
    abortarCompetencia();
    setAnalisisData([]);
    setAnalisisError(false);
    setAnalisisLoading(false);
    setPreciosCompetencia(null);
    setPreciosCompetenciaError(null);
    setPreciosCompetenciaLoading(false);
  }, [abortarEntradas, abortarCompetencia]);

  return {
    analisisData,
    analisisLoading,
    analisisError,
    analisisResumenLoading: false,
    preciosCompetencia,
    preciosCompetenciaLoading,
    preciosCompetenciaError,
    cargarAnalisis,
    prefetchCompetencia,
    invalidarAnalisis,
    limpiarAnalisis,
  };
}
