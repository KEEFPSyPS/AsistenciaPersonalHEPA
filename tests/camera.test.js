/**
 * Pruebas de la selección de cámara por dispositivo.
 *
 * `chooseCamera()` es pura: recibe la lista de dispositivos, la plataforma y la
 * preferencia guardada. No toca el navegador, así que se prueba con listas
 * simuladas de PC, teléfono y tablet.
 *
 * `parseCameraError()` normaliza los fallos que `html5-qrcode` rechaza como
 * texto (`"Error getting userMedia, error = NotAllowedError: ..."`), donde
 * `error.name` llega `undefined` y todo acababa en el mensaje genérico.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  CAMERA_RELEASE_DELAY_MS,
  cameraConstraintChain,
  cameraErrorMessage,
  cameraErrorTitle,
  camerasWithoutLabels,
  chooseCamera,
  defaultFacingForPlatform,
  detectPlatform,
  isAuxiliaryCameraLabel,
  isBackCameraLabel,
  isFatalCameraError,
  isFrontCameraLabel,
  parseCameraError,
  pickCameraByFacing,
  stopVideoTracksIn,
  waitForCameraRelease,
} from '../js/pwa/camera.js';

/** PC típica con integrada + capturadora USB + cámara virtual (OBS). */
const DESKTOP_DEVICES = [
  { deviceId: 'usb-1', label: 'USB Video Device (Elgato Cam Link)' },
  { deviceId: 'obs-1', label: 'OBS Virtual Camera' },
  { deviceId: 'int-1', label: 'Integrated Webcam (04f2:b6dd)' },
];

/** Teléfono con frontal y trasera. */
const PHONE_DEVICES = [
  { deviceId: 'back-1', label: 'camera2 0, facing back', facingMode: 'environment' },
  { deviceId: 'front-1', label: 'camera2 1, facing front', facingMode: 'user' },
];

/** Teléfono usado como webcam por Iriun/DroidCam. */
const PHONE_AS_WEBCAM = [
  { deviceId: 'iriun-1', label: 'Iriun Webcam' },
  { deviceId: 'droid-1', label: 'DroidCam Source 3' },
  { deviceId: 'int-1', label: 'Integrated Camera' },
];

describe('chooseCamera — PC', () => {
  it('elige la cámara integrada y no la USB ni la virtual', () => {
    const result = chooseCamera(DESKTOP_DEVICES, 'desktop', '');
    expect(result.deviceId).toBe('int-1');
    expect(result.reason).toBe('integrada');
    expect(result.source).toBe('auto');
  });

  it('ignora una preferencia guardada que ya no existe', () => {
    const result = chooseCamera(DESKTOP_DEVICES, 'desktop', 'device-que-ya-no-esta');
    // No debe fallar: cae a la selección automática.
    expect(result.deviceId).toBe('int-1');
    expect(result.source).toBe('auto');
  });

  it('respeta la preferencia guardada si sigue presente', () => {
    const result = chooseCamera(DESKTOP_DEVICES, 'desktop', 'usb-1');
    expect(result.deviceId).toBe('usb-1');
    expect(result.source).toBe('saved');
  });

  it('con solo virtuales y externas usa la predeterminada del navegador', () => {
    const onlyVirtual = [
      { deviceId: 'obs-1', label: 'OBS Virtual Camera' },
      { deviceId: 'usb-1', label: 'USB Capture Device' },
    ];
    const result = chooseCamera(onlyVirtual, 'desktop', '');
    expect(result.deviceId).toBe('');
    expect(result.source).toBe('fallback');
    expect(result.reason).toBe('solo-virtuales-o-externas');
  });

  it('sin cámara integrada pero con una normal, usa esa', () => {
    const generic = [
      { deviceId: 'obs-1', label: 'OBS Virtual Camera' },
      { deviceId: 'cam-2', label: 'HD Camera 1080P' },
    ];
    const result = chooseCamera(generic, 'desktop', '');
    expect(result.deviceId).toBe('cam-2');
  });
});

describe('chooseCamera — teléfono y tablet', () => {
  it('en teléfono abre la TRASERA (facing back) sin pedir nada', () => {
    const result = chooseCamera(PHONE_DEVICES, 'phone', '');
    expect(result.deviceId).toBe('back-1');
    expect(result.reason).toBe('trasera');
  });

  it('en tablet elige la frontal', () => {
    const result = chooseCamera(PHONE_DEVICES, 'tablet', '');
    expect(result.deviceId).toBe('front-1');
    expect(result.reason).toBe('frontal');
  });

  it('evita el teléfono usado como webcam y usa la integrada', () => {
    const result = chooseCamera(PHONE_AS_WEBCAM, 'phone', '');
    expect(result.deviceId).toBe('int-1');
    expect(result.deviceId).not.toBe('iriun-1');
    expect(result.deviceId).not.toBe('droid-1');
  });

  it('con etiquetas vacías cae a la primera disponible sin inventar', () => {
    const noLabels = [
      { deviceId: 'cam-a', label: 'Cámara 1' },
      { deviceId: 'cam-b', label: 'Cámara 2' },
    ];
    const result = chooseCamera(noLabels, 'phone', '');
    expect(result.deviceId).toBe('cam-a');
    expect(result.source).toBe('auto');
  });
});

describe('camerasWithoutLabels — elección sin y con etiquetas', () => {
  it('sin permiso concedido (etiquetas vacías o «Cámara N») no se puede confiar en el deviceId', () => {
    expect(camerasWithoutLabels([
      { deviceId: 'cam-a', label: 'Cámara 1' },
      { deviceId: 'cam-b', label: 'Cámara 2' },
    ])).toBe(true);
    expect(camerasWithoutLabels([{ deviceId: 'x', label: '' }])).toBe(true);
  });

  it('con etiquetas reales (permiso concedido) se respeta la preferencia guardada', () => {
    const conEtiquetas = [
      { deviceId: 'back-1', label: 'camera2 0, facing back', facingMode: 'environment' },
      { deviceId: 'front-1', label: 'camera2 1, facing front', facingMode: 'user' },
    ];
    expect(camerasWithoutLabels(conEtiquetas)).toBe(false);
    expect(chooseCamera(conEtiquetas, 'phone', 'back-1')).toMatchObject({ deviceId: 'back-1', source: 'saved' });
  });

  it('una lista vacía no es «sin etiquetas»: es «sin cámaras»', () => {
    expect(camerasWithoutLabels([])).toBe(false);
    expect(camerasWithoutLabels(undefined)).toBe(false);
    // Sin cámaras, la elección no inventa un deviceId.
    expect(chooseCamera([], 'phone', '')).toMatchObject({ deviceId: '', reason: 'sin-camaras' });
  });

  it('la selección sin etiquetas deja la cadena empezando por facingMode', () => {
    const cameras = [{ deviceId: 'cam-a', label: 'Cámara 1' }];
    const selection = camerasWithoutLabels(cameras)
      ? { deviceId: '' }
      : chooseCamera(cameras, 'phone', '');
    const chain = cameraConstraintChain({ deviceId: selection.deviceId, facingMode: 'user' });
    expect(chain[0]).toEqual({ facingMode: 'user' });
    expect(chain.some((step) => step.deviceId)).toBe(false);
  });
});

describe('cámara automática por plataforma — teléfono', () => {
  /** Teléfono real: frontal, trasera principal y un sensor macro auxiliar. */
  const TELEFONO_TRIPLE = [
    { deviceId: 'front-1', label: 'camera2 1, facing front' },
    { deviceId: 'macro-1', label: 'camera2 3, facing back, macro' },
    { deviceId: 'back-0', label: 'camera2 0, facing back' },
  ];

  it('en teléfono abre la TRASERA principal sin tocar ningún botón', () => {
    const result = chooseCamera(TELEFONO_TRIPLE, 'phone', '');
    expect(result.deviceId).toBe('back-0');
    expect(result.reason).toBe('trasera');
  });

  it('nunca elige el sensor macro aunque venga antes que la trasera', () => {
    const result = chooseCamera(TELEFONO_TRIPLE, 'phone', '');
    expect(result.deviceId).not.toBe('macro-1');
  });

  it('si el teléfono no tiene trasera, cae en automático a la frontal', () => {
    const soloFrontal = [{ deviceId: 'front-1', label: 'Front Camera' }];
    const result = chooseCamera(soloFrontal, 'phone', '');
    expect(result.deviceId).toBe('front-1');
  });

  it('sin trasera ni frontal usa la primera válida (nunca deja la pantalla sin vídeo)', () => {
    const sinCaras = [
      { deviceId: 'depth-1', label: 'Depth Camera' },
      { deviceId: 'cam-2', label: 'Camera 0' },
    ];
    const result = chooseCamera(sinCaras, 'phone', '');
    expect(result.deviceId).toBe('cam-2');
  });

  it('la preferencia guardada sigue mandando sobre la elección automática', () => {
    const result = chooseCamera(TELEFONO_TRIPLE, 'phone', 'front-1');
    // El selector `#camera-select` permite fijar una cámara concreta.
    expect(result).toMatchObject({ deviceId: 'front-1', source: 'saved' });
  });

  it('una preferencia guardada que ya no existe se ignora sin error', () => {
    const result = chooseCamera(TELEFONO_TRIPLE, 'phone', 'camara-desconectada');
    expect(result).toMatchObject({ deviceId: 'back-0', source: 'auto' });
  });
});

describe('cámara automática por plataforma — tablet', () => {
  const TABLET_TRIPLE = [
    { deviceId: 'back-0', label: 'camera2 0, facing back' },
    { deviceId: 'front-1', label: 'camera2 1, facing front' },
    { deviceId: 'ir-2', label: 'camera2 2, IR Camera' },
  ];

  it('con frontal y trasera elige la frontal (kiosco de mostrador)', () => {
    const result = chooseCamera(TABLET_TRIPLE, 'tablet', '');
    expect(result.deviceId).toBe('front-1');
    expect(result.reason).toBe('frontal');
  });

  it('tablet con SOLO trasera: cae en automático a la trasera', () => {
    const soloTrasera = [{ deviceId: 'back-0', label: 'camera2 0, facing back' }];
    const result = chooseCamera(soloTrasera, 'tablet', '');
    expect(result.deviceId).toBe('back-0');
  });

  it('tablet con SOLO frontal: usa la frontal', () => {
    const soloFrontal = [{ deviceId: 'front-1', label: 'Front Camera' }];
    const result = chooseCamera(soloFrontal, 'tablet', '');
    expect(result.deviceId).toBe('front-1');
  });

  it('la tablet puede recordar otra lente desde el selector (instalada al revés)', () => {
    const result = chooseCamera(TABLET_TRIPLE, 'tablet', 'back-0');
    expect(result).toMatchObject({ deviceId: 'back-0', source: 'saved' });
  });
});

describe('etiquetas de cara y sensores auxiliares (español e inglés)', () => {
  it('reconoce las cámaras traseras en ambos idiomas', () => {
    ['Cámara trasera', 'Cámara posterior', 'camera2 0, facing back', 'environment']
      .forEach((label) => expect(isBackCameraLabel(label)).toBe(true));
  });

  it('reconoce las frontales en ambos idiomas', () => {
    ['Cámara frontal', 'Cámara delantera', 'FaceTime HD Camera', 'camera2 1, facing front', 'user']
      .forEach((label) => expect(isFrontCameraLabel(label)).toBe(true));
  });

  it('identifica los sensores auxiliares que no deben ganar', () => {
    ['camera2 3, macro', 'Depth Camera', 'IR Camera', 'TrueDepth', 'Monochrome sensor']
      .forEach((label) => expect(isAuxiliaryCameraLabel(label)).toBe(true));
    ['Cámara trasera', 'Front Camera', 'Integrated Webcam']
      .forEach((label) => expect(isAuxiliaryCameraLabel(label)).toBe(false));
  });

  it('pickCameraByFacing devuelve null cuando solo hay auxiliares', () => {
    const soloAuxiliares = [
      { deviceId: 'depth-1', label: 'Depth Camera' },
      { deviceId: 'macro-1', label: 'Macro Camera' },
    ];
    expect(pickCameraByFacing(soloAuxiliares, 'environment')).toBeNull();
  });

  it('pickCameraByFacing usa facingMode declarado si la etiqueta no dice la cara', () => {
    const porFacing = pickCameraByFacing([
      { deviceId: 'cam-1', label: 'camera 0', facingMode: 'environment' },
      { deviceId: 'cam-2', label: 'camera 1', facingMode: 'user' },
    ], 'environment');
    expect(porFacing).toMatchObject({ deviceId: 'cam-1', reason: 'trasera-por-facingMode' });
  });
});

describe('chooseCamera — casos límite', () => {
  it('lista vacía devuelve fallback sin cámara', () => {
    const result = chooseCamera([], 'desktop', '');
    expect(result.deviceId).toBe('');
    expect(result.reason).toBe('sin-camaras');
  });

  it('tolera entradas inválidas en la lista', () => {
    const messy = [null, { label: 'sin id' }, { deviceId: 'ok-1', label: 'Integrated Webcam' }];
    const result = chooseCamera(messy, 'desktop', '');
    expect(result.deviceId).toBe('ok-1');
  });

  it('la preferencia guardada gana incluso cuando es una virtual', () => {
    // Si el usuario eligió expresamente esa cámara, se respeta.
    const result = chooseCamera(DESKTOP_DEVICES, 'desktop', 'obs-1');
    expect(result.deviceId).toBe('obs-1');
    expect(result.source).toBe('saved');
  });
});

describe('detectPlatform', () => {
  it('detecta PC de escritorio', () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
    expect(detectPlatform({ userAgent: ua, screenWidth: 1920 })).toBe('desktop');
    const macOS = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
    // Un Mac SIN táctil sigue siendo escritorio.
    expect(detectPlatform({ userAgent: macOS, screenWidth: 1440, maxTouchPoints: 0 })).toBe('desktop');
  });

  it('detecta teléfono Android en vertical', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit Mobile';
    expect(detectPlatform({ userAgent: ua, screenWidth: 412 })).toBe('phone');
  });

  it('un teléfono Android en HORIZONTAL sigue siendo phone aunque supere 768 px', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Mobile Safari/537.36';
    expect(detectPlatform({ userAgent: ua, screenWidth: 915 })).toBe('phone');
    expect(detectPlatform({ userAgent: ua, screenWidth: 800 })).toBe('phone');
  });

  it('un iPhone en horizontal (915×412) sigue siendo phone', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
    expect(detectPlatform({ userAgent: ua, screenWidth: 915 })).toBe('phone');
    expect(detectPlatform({ userAgent: ua, screenWidth: 412 })).toBe('phone');
  });

  it('detecta tablet Android sin «Mobile» en el UA', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit';
    expect(detectPlatform({ userAgent: ua, screenWidth: 1280 })).toBe('tablet');
  });

  it('detecta iPad', () => {
    const ua = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)';
    expect(detectPlatform({ userAgent: ua, screenWidth: 1024 })).toBe('tablet');
  });

  it('detecta iPadOS MODERNO (UA de Mac + maxTouchPoints) como tablet, no PC', () => {
    const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';
    expect(detectPlatform({ userAgent: ua, screenWidth: 1024, maxTouchPoints: 5 })).toBe('tablet');
  });
});

describe('defaultFacingForPlatform', () => {
  it('teléfono abre la TRASERA por defecto', () => {
    expect(defaultFacingForPlatform('phone')).toBe('environment');
  });

  it('PC y tablet abren la FRONTAL por defecto', () => {
    expect(defaultFacingForPlatform('desktop')).toBe('user');
    expect(defaultFacingForPlatform('tablet')).toBe('user');
  });

  it('la cadena respalda la cara por defecto con la contraria (tablet sin frontal)', () => {
    // Comportamiento, no solo valor: por eso se comprueba aquí también.
    expect(cameraConstraintChain({ facingMode: defaultFacingForPlatform('tablet') })).toEqual([
      { facingMode: 'user' },
      { facingMode: 'environment' },
    ]);
    expect(cameraConstraintChain({ facingMode: defaultFacingForPlatform('phone') })).toEqual([
      { facingMode: 'environment' },
      { facingMode: 'user' },
    ]);
  });
});

describe('cameraConstraintChain', () => {
  it('CON deviceId: va PRIMERO (respeta selector y preferencia) y luego las caras', () => {
    const chain = cameraConstraintChain({ deviceId: 'abc', facingMode: 'user' });
    expect(chain).toEqual([
      { deviceId: { exact: 'abc' } },
      { facingMode: 'user' },
      { facingMode: 'environment' },
    ]);
  });

  it('CON deviceId y «Voltear»: deviceId primero y la trasera como respaldo', () => {
    const chain = cameraConstraintChain({ deviceId: 'abc', facingMode: 'environment' });
    expect(chain).toEqual([
      { deviceId: { exact: 'abc' } },
      { facingMode: 'environment' },
      { facingMode: 'user' },
    ]);
  });

  it('SIN deviceId (primer uso): empieza por la cara pedida y su alternativa', () => {
    expect(cameraConstraintChain({ deviceId: '', facingMode: 'environment' })).toEqual([
      { facingMode: 'environment' },
      { facingMode: 'user' },
    ]);
    expect(cameraConstraintChain({ facingMode: 'user' })).toEqual([
      { facingMode: 'user' },
      { facingMode: 'environment' },
    ]);
    expect(cameraConstraintChain()).toEqual([
      { facingMode: 'user' },
      { facingMode: 'environment' },
    ]);
  });

  it('sin preferencia empieza por facingMode', () => {
    const chain = cameraConstraintChain({ facingMode: 'environment' });
    expect(chain[0]).toEqual({ facingMode: 'environment' });
  });

  it('sin preferencias usa la frontal por defecto', () => {
    const chain = cameraConstraintChain();
    expect(chain[0]).toEqual({ facingMode: 'user' });
  });

  it('NUNCA incluye { video: true }: html5-qrcode lo rechaza de forma síncrona', () => {
    // `createVideoConstraints()` solo admite `deviceId` o `facingMode`.
    [cameraConstraintChain(), cameraConstraintChain({ facingMode: 'environment' }),
      cameraConstraintChain({ deviceId: 'x', facingMode: 'user' })].forEach((chain) => {
      expect(chain).not.toContainEqual({ video: true });
    });
  });

  it('cada eslabón tiene UNA sola clave, válida para html5-qrcode', () => {
    const chain = cameraConstraintChain({ deviceId: 'abc', facingMode: 'environment' });
    chain.forEach((step) => {
      const keys = Object.keys(step);
      expect(keys).toHaveLength(1);
      expect(['facingMode', 'deviceId']).toContain(keys[0]);
    });
  });

  it('no repite la misma cara dos veces', () => {
    ['user', 'environment'].forEach((facingMode) => {
      const chain = cameraConstraintChain({ facingMode });
      const caras = chain.filter((step) => step.facingMode).map((step) => step.facingMode);
      expect(new Set(caras).size).toBe(caras.length);
    });
  });

  it('«Voltear» (environment) empieza por la trasera y la respalda con la frontal', () => {
    const chain = cameraConstraintChain({ facingMode: 'environment' });
    expect(chain[0]).toEqual({ facingMode: 'environment' });
    expect(chain[1]).toEqual({ facingMode: 'user' });
  });
});

describe('stopVideoTracksIn / waitForCameraRelease', () => {
  /** Contenedor falso con un `<video>` que tiene un stream asignado. */
  function contenedorConVideos(cantidad) {
    const detenciones = [];
    const videos = Array.from({ length: cantidad }, () => {
      const pista = { kind: 'video', stop: () => detenciones.push('video') };
      return {
        srcObject: { getTracks: () => [pista] },
      };
    });
    return {
      detenciones,
      videos,
      contenedor: { querySelectorAll: (selector) => (selector === 'video' ? videos : []) },
    };
  }

  it('detiene el stream huérfano que html5-qrcode no cerró y suelta srcObject', () => {
    const { contenedor, videos, detenciones } = contenedorConVideos(1);
    expect(stopVideoTracksIn(contenedor)).toBe(1);
    expect(detenciones).toEqual(['video']);
    expect(videos[0].srcObject).toBeNull();
  });

  it('no lanza si no hay contenedor o no hay vídeos', () => {
    expect(stopVideoTracksIn(null)).toBe(0);
    expect(stopVideoTracksIn(undefined)).toBe(0);
    expect(stopVideoTracksIn({ querySelectorAll: () => [] })).toBe(0);
  });

  it('la pausa de liberación es corta pero no instantánea', async () => {
    const inicio = Date.now();
    await waitForCameraRelease(5);
    expect(Date.now() - inicio).toBeGreaterThanOrEqual(4);
    expect(CAMERA_RELEASE_DELAY_MS).toBeGreaterThan(0);
    expect(CAMERA_RELEASE_DELAY_MS).toBeLessThan(1000);
  });

  it('resuelve tras el retraso pedido aunque la pista ya esté cerrada', async () => {
    const cerrar = vi.fn();
    const { contenedor } = contenedorConVideos(1);
    stopVideoTracksIn(contenedor);
    await expect(waitForCameraRelease(1)).resolves.toBeUndefined();
    expect(cerrar).not.toHaveBeenCalled();
  });
});

describe('parseCameraError', () => {
  it('un DOMException real conserva su nombre', () => {
    const error = new DOMException('Permission denied', 'NotAllowedError');
    expect(parseCameraError(error)).toMatchObject({ name: 'NotAllowedError' });
    expect(parseCameraError(error).message).toBe('Permission denied');
  });

  it('un Error de getUserMedia conserva su nombre', () => {
    const error = Object.assign(new Error('Could not start video source'), { name: 'NotReadableError' });
    expect(parseCameraError(error).name).toBe('NotReadableError');
  });

  it('extrae el nombre estándar del texto de html5-qrcode', () => {
    // Texto REAL de `Html5QrcodeStrings.errorGettingUserMedia(error)`.
    const textos = {
      NotAllowedError: 'Error getting userMedia, error = NotAllowedError: Permission denied',
      NotReadableError: 'Error getting userMedia, error = NotReadableError: Could not start video source',
      NotFoundError: 'Error getting userMedia, error = NotFoundError: Requested device not found',
      OverconstrainedError: 'Error getting userMedia, error = OverconstrainedError: Constraint not satisfied',
      SecurityError: 'Error getting userMedia, error = SecurityError: Permission denied by system',
      AbortError: 'Error getting userMedia, error = AbortError: Starting video failed',
    };
    Object.entries(textos).forEach(([nombre, texto]) => {
      expect(parseCameraError(texto).name).toBe(nombre);
    });
  });

  it('reconoce los nombres heredados (TrackStart, DevicesNotFound, ConstraintNotSatisfied)', () => {
    expect(parseCameraError('Error getting userMedia, error = TrackStartError: x').name).toBe('TrackStartError');
    expect(parseCameraError('Error getting userMedia, error = DevicesNotFoundError: x').name).toBe('DevicesNotFoundError');
    expect(parseCameraError('Error getting userMedia, error = ConstraintNotSatisfiedError: x').name)
      .toBe('ConstraintNotSatisfiedError');
    expect(parseCameraError('Error getting userMedia, error = PermissionDeniedError: x').name).toBe('PermissionDeniedError');
  });

  it('los mensajes internos de la librería no se confunden con fallos del navegador', () => {
    const soloFacing = parseCameraError("Only 'facingMode' and 'deviceId' are supported for 'cameraIdOrConfig'");
    expect(soloFacing.name).toBe('InvalidVideoConstraints');
    const exactKey = parseCameraError("'cameraIdOrConfig' object should have exactly 1 key, if passed as an object, found 2 keys");
    expect(exactKey.name).toBe('InvalidVideoConstraints');
    expect(parseCameraError('Camera streaming not supported by the browser.').name)
      .toBe('CameraStreamingNotSupported');
  });

  it('un mensaje sin nombre conocido devuelve cadena vacía (nunca inventa)', () => {
    expect(parseCameraError('algo raro pasó').name).toBe('');
    expect(parseCameraError(undefined)).toEqual({ name: '', message: '' });
    expect(parseCameraError(null).name).toBe('');
  });
});

describe('cameraErrorMessage / cameraErrorTitle con los textos de html5-qrcode', () => {
  it('el permiso denegado explica qué hacer y no cae en el mensaje genérico', () => {
    const texto = 'Error getting userMedia, error = NotAllowedError: Permission denied';
    expect(cameraErrorMessage(texto)).toMatch(/Permiso de cámara denegado/);
    expect(cameraErrorTitle(parseCameraError(texto).name)).toBe('Falta el permiso de cámara');
  });

  it('la cámara ocupada se explica como ocupada', () => {
    const texto = 'Error getting userMedia, error = NotReadableError: Could not start video source';
    expect(cameraErrorMessage(texto)).toMatch(/El sistema cerró o liberó la cámara/);
    expect(cameraErrorTitle(parseCameraError(texto).name)).toBe('La cámara no está disponible');
  });

  it('sin cámara y constraint insatisfecho tienen su propio texto', () => {
    expect(cameraErrorMessage('Error getting userMedia, error = NotFoundError: x')).toMatch(/No se detectó ninguna cámara/);
    expect(cameraErrorMessage('Error getting userMedia, error = OverconstrainedError: x')).toMatch(/configuración/);
  });

  it('un DOMException sigue funcionando igual que antes', () => {
    expect(cameraErrorMessage(new DOMException('x', 'NotAllowedError'))).toMatch(/Permiso de cámara denegado/);
    expect(cameraErrorMessage(new DOMException('x', 'AbortError'))).toMatch(/tardó demasiado/);
  });
});

describe('isFatalCameraError', () => {
  it('permiso y hardware bloqueado cortan la cascada', () => {
    ['NotAllowedError', 'PermissionDeniedError', 'SecurityError', 'NotReadableError', 'TrackStartError']
      .forEach((nombre) => expect(isFatalCameraError(nombre)).toBe(true));
  });

  it('un constraint insatisfecho sigue probando la siguiente configuración', () => {
    ['OverconstrainedError', 'ConstraintNotSatisfiedError', 'NotFoundError', '', 'InvalidVideoConstraints']
      .forEach((nombre) => expect(isFatalCameraError(nombre)).toBe(false));
  });

  it('el texto de html5-qrcode se reconoce tras normalizar', () => {
    const nombre = parseCameraError('Error getting userMedia, error = NotAllowedError: Permission denied').name;
    expect(isFatalCameraError(nombre)).toBe(true);
  });
});

