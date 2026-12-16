import type { LatLng } from '@/lib/geo';

export interface LocationFailure {
  code: 'unsupported' | 'denied' | 'unavailable' | 'timeout';
  message: string;
}

export function getCurrentPosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({
        code: 'unsupported',
        message: 'This device does not support location detection.',
      } satisfies LocationFailure);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        const failure: LocationFailure =
          err.code === err.PERMISSION_DENIED
            ? {
                code: 'denied',
                message: 'Location permission was denied. Allow location access, or try again.',
              }
            : err.code === err.TIMEOUT
              ? {
                  code: 'timeout',
                  message: 'Getting your location took too long. Try again.',
                }
              : {
                  code: 'unavailable',
                  message: 'Your location is unavailable right now. Try again.',
                };
        reject(failure);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  });
}
