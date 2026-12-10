// Koordinater: delas av byggskripten (node) och appen (export)

// WGS84/SWEREF99 lat/lon (grader) → SWEREF99 TM (E, N), Gauss–Krüger enligt Lantmäteriet
export function toSweref(lat, lon) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, lon0 = 15, FN = 0, FE = 500000;
  const e2 = f * (2 - f), n = f / (2 - f), ah = (a / (1 + n)) * (1 + n * n / 4 + n ** 4 / 64);
  const A = e2, B = (5 * e2 ** 2 - e2 ** 3) / 6, C = (104 * e2 ** 3 - 45 * e2 ** 4) / 120, D = (1237 * e2 ** 4) / 1260;
  const b1 = n / 2 - (2 * n * n) / 3 + (5 * n ** 3) / 16 + (41 * n ** 4) / 180;
  const b2 = (13 * n * n) / 48 - (3 * n ** 3) / 5 + (557 * n ** 4) / 1440;
  const b3 = (61 * n ** 3) / 240 - (103 * n ** 4) / 140;
  const b4 = (49561 * n ** 4) / 161280;
  const phi = (lat * Math.PI) / 180, dl = ((lon - lon0) * Math.PI) / 180;
  const s = Math.sin(phi);
  const phiS = phi - s * Math.cos(phi) * (A + B * s ** 2 + C * s ** 4 + D * s ** 6);
  const xi = Math.atan(Math.tan(phiS) / Math.cos(dl)), eta = Math.atanh(Math.cos(phiS) * Math.sin(dl));
  const N = FN + k0 * ah * (xi + b1 * Math.sin(2 * xi) * Math.cosh(2 * eta) + b2 * Math.sin(4 * xi) * Math.cosh(4 * eta) + b3 * Math.sin(6 * xi) * Math.cosh(6 * eta) + b4 * Math.sin(8 * xi) * Math.cosh(8 * eta));
  const E = FE + k0 * ah * (eta + b1 * Math.cos(2 * xi) * Math.sinh(2 * eta) + b2 * Math.cos(4 * xi) * Math.sinh(4 * eta) + b3 * Math.cos(6 * xi) * Math.sinh(6 * eta) + b4 * Math.cos(8 * xi) * Math.sinh(8 * eta));
  return [E, N];
}

// Stadsdatans lokala koordinater (meter; x = öster, z = söder) är en enkel
// ekvirektangulär projektion kring origin (samma som i scripts/fetch-osm.mjs).
const R = 6378137;
export function localToLatLon(origin, x, z) {
  const kx = (Math.PI / 180) * R * Math.cos((origin.lat * Math.PI) / 180), kz = (Math.PI / 180) * R;
  return [origin.lat - z / kz, origin.lon + x / kx];
}
export function latLonToLocal(origin, lat, lon) {
  const kx = (Math.PI / 180) * R * Math.cos((origin.lat * Math.PI) / 180), kz = (Math.PI / 180) * R;
  return [(lon - origin.lon) * kx, -(lat - origin.lat) * kz];
}
export const localToSweref = (origin, x, z) => toSweref(...localToLatLon(origin, x, z));
