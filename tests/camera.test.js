/**
 * Pruebas de la selección de cámara por dispositivo.
 *
 * `chooseCamera()` es pura: recibe la lista de dispositivos, la plataforma y la
 * preferencia guardada. No toca el navegador, así que se prueba con listas
 * simuladas de PC, teléfono y tablet.
 */
import { describe, expect, it } from 'vitest';
import { cameraConstraintChain, chooseCamera, detectPlatform } from '../js/pwa/camera.js';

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
  it('en teléfono elige la frontal', () => {
    const result = chooseCamera(PHONE_DEVICES, 'phone', '');
    expect(result.deviceId).toBe('front-1');
    expect(result.reason).toBe('frontal');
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
  });

  it('detecta teléfono Android', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit Mobile';
    expect(detectPlatform({ userAgent: ua, screenWidth: 412 })).toBe('phone');
  });

  it('detecta tablet Android sin "Mobile" en el UA', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit';
    expect(detectPlatform({ userAgent: ua, screenWidth: 1280 })).toBe('tablet');
  });

  it('detecta iPad', () => {
    const ua = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)';
    expect(detectPlatform({ userAgent: ua, screenWidth: 1024 })).toBe('tablet');
  });
});

describe('cameraConstraintChain', () => {
  it('con preferencia empieza por deviceId exacto y termina en video: true', () => {
    const chain = cameraConstraintChain({ deviceId: 'abc', facingMode: 'user' });
    expect(chain[0]).toEqual({ deviceId: { exact: 'abc' } });
    expect(chain[chain.length - 1]).toEqual({ video: true });
  });

  it('sin preferencia empieza por facingMode', () => {
    const chain = cameraConstraintChain({ facingMode: 'environment' });
    expect(chain[0]).toEqual({ facingMode: 'environment' });
    expect(chain).toContainEqual({ video: true });
  });

  it('sin preferencias usa la frontal por defecto', () => {
    const chain = cameraConstraintChain();
    expect(chain[0]).toEqual({ facingMode: 'user' });
    expect(chain).toContainEqual({ video: true });
  });
});

