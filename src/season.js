// Årstider: 0 vår (grönt/kalt), 1 sommar (grönt/grönt), 2 höst (grönt/gult), 3 vinter (vitt/vitt).
// uSeason delas av alla material som påverkas. Träden hanterar årstiden själva (trees.js);
// övriga material får ett snölager på vintern via withSnow().
export const seasonU = { value: 1 };
export const SEASONS = [
  { name: 'Vår', text: 'Vår – grönt gräs, kala träd' },
  { name: 'Sommar', text: 'Sommar – grönt och lummigt' },
  { name: 'Höst', text: 'Höst – björkarna gulnar' },
  { name: 'Vinter', text: 'Vinter – snö och rimfrost' },
];

// Snö på uppåtvända ytor (tak, mark, biltak). mode: 'up' (efter normalen), 'flat' (allt,
// t.ex. is på älven), amount: hur täckande (vägar plogas: lite snö).
export function withSnow(mat, amount = 1, mode = 'up') {
  if (mat.userData.snow) return;
  mat.userData.snow = true;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.call(mat);
  const snippet = mode === 'flat'
    ? `
      if (uSeason > 2.5) {
        float sl = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.70, 0.78, 0.84) * (0.8 + sl), ${amount.toFixed(2)});
      }`
    : `
      if (uSeason > 2.5) {
        vec3 sUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        float sUp = abs(dot(normalize(vNormal), sUpV));
        float sn = smoothstep(0.35, 0.75, sUp) * ${amount.toFixed(2)};
        vec3 snowC = vec3(0.80, 0.85, 0.90) * (0.78 + 0.25 * sUp);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, snowC, sn);
      }`;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uSeason = seasonU;
    sh.fragmentShader = 'uniform float uSeason;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>' + snippet);
  };
  mat.customProgramCacheKey = () => prevKey + `|snow${mode}${amount}`;
  mat.needsUpdate = true;
}

// Lägger snö på alla belysta material i en grupp. Material med userData.season (träden)
// hoppas över; userData.snowAmount/snowMode styr vägar och vatten.
export function snowAll(root) {
  root.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (m.userData.season || m.userData.snow) continue;
      if (!(m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshStandardMaterial)) continue;
      withSnow(m, m.userData.snowAmount ?? 0.92, m.userData.snowMode ?? 'up');
    }
  });
}
