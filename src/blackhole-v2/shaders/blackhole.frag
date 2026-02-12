// ============================================================
//  Black Hole V2 — Physically-motivated ray-traced black hole
//
//  • Geodesic ray bending (Schwarzschild metric)
//  • Accretion disk with gravitational lensing (back-side warped over top)
//  • Smooth blackbody temperature gradient (Novikov-Thorne)
//  • Relativistic Doppler beaming
//  • ISCO (innermost stable circular orbit)
//  • Photon ring at r ≈ 1.5 rs
//  • Star field distorted by lensing
// ============================================================

precision highp float;

uniform float uTime;
uniform vec2  uResolution;
uniform vec3  uCameraPos;
uniform vec3  uCameraTarget;
uniform float uFOV;
uniform float uDiskTemp;
uniform float uSpin;

#define PI  3.14159265359
#define TAU 6.28318530718
#define RS  1.0

// ─── Utility ───────────────────────────────────

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1, 0)), f.x),
    mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.0;
    a *= 0.5;
  }
  return v;
}

// ─── Blackbody colour (smooth continuous) ──────

vec3 blackbodyColor(float t) {
  t = clamp(t, 0.0, 4.0);
  vec3 col;
  if (t < 0.25) {
    col = mix(vec3(0.06, 0.0, 0.0), vec3(0.4, 0.02, 0.0), t / 0.25);
  } else if (t < 0.55) {
    float s = (t - 0.25) / 0.3;
    col = mix(vec3(0.4, 0.02, 0.0), vec3(0.95, 0.3, 0.02), s);
  } else if (t < 0.85) {
    float s = (t - 0.55) / 0.3;
    col = mix(vec3(0.95, 0.3, 0.02), vec3(1.0, 0.65, 0.2), s);
  } else if (t < 1.2) {
    float s = (t - 0.85) / 0.35;
    col = mix(vec3(1.0, 0.65, 0.2), vec3(1.0, 0.9, 0.6), s);
  } else if (t < 1.8) {
    float s = (t - 1.2) / 0.6;
    col = mix(vec3(1.0, 0.9, 0.6), vec3(1.0, 0.97, 0.92), s);
  } else if (t < 2.6) {
    float s = (t - 1.8) / 0.8;
    col = mix(vec3(1.0, 0.97, 0.92), vec3(0.82, 0.9, 1.0), s);
  } else {
    float s = clamp((t - 2.6) / 1.4, 0.0, 1.0);
    col = mix(vec3(0.82, 0.9, 1.0), vec3(0.6, 0.7, 1.0), s);
  }
  return col;
}

// ─── Star field ────────────────────────────────

vec3 starField(vec3 rd) {
  vec3 col = vec3(0.0);
  for (int layer = 0; layer < 3; layer++) {
    float scale = 200.0 + float(layer) * 150.0;
    vec2 uv = vec2(atan(rd.z, rd.x), asin(clamp(rd.y, -1.0, 1.0)));
    uv *= scale;
    vec2 id = floor(uv);
    vec2 f = fract(uv) - 0.5;
    float h = hash(id + float(layer) * 100.0);
    float brightness = smoothstep(0.96, 1.0, h);
    float star = smoothstep(0.06, 0.0, length(f));
    vec3 starCol = vec3(1.0);
    if (h < 0.12) starCol = vec3(0.65, 0.8, 1.0);
    else if (h < 0.2) starCol = vec3(1.0, 0.8, 0.55);
    float twinkle = 0.75 + 0.25 * sin(uTime * 2.0 + h * 80.0);
    col += starCol * star * brightness * twinkle * 0.8;
  }
  // faint nebula
  vec2 nuv = vec2(atan(rd.z, rd.x) * 2.0, rd.y * 4.0);
  float neb = fbm(nuv * 3.0 + uTime * 0.005);
  col += vec3(0.1, 0.05, 0.15) * pow(neb, 3.0) * 0.08;
  return col;
}

// ─── ISCO / Disk ───────────────────────────────

float iscoRadius() {
  return RS * mix(3.0, 0.8, uSpin);
}

// Novikov-Thorne temperature — correctly normalised
float diskTemperature(float r) {
  float rISCO = iscoRadius();
  float rOuter = RS * 18.0;

  if (r < rISCO * 0.85 || r > rOuter) return 0.0;

  float x = r / rISCO;
  // T^4 ∝ x^-3 * (1 - x^-0.5)
  float profile = (1.0 / (x * x * x)) * max(1.0 - 1.0 / sqrt(x), 0.0);
  // Peak at x ≈ 1.361 → peak ≈ 0.0567
  // Normalise peak → ~1.0
  profile *= 17.6;

  float iscoFade = smoothstep(rISCO * 0.85, rISCO * 1.05, r);
  float outerFade = smoothstep(rOuter, rOuter * 0.5, r);

  return profile * iscoFade * outerFade * uDiskTemp;
}

// Disk turbulence + spiral structure
float diskDetail(float r, float phi) {
  float rISCO = iscoRadius();
  float angVel = pow(rISCO / r, 1.5) * 2.0;

  // Stabilised rotation: fixed offset (mid-wound state) + slow oscillation
  // This prevents infinite winding while keeping gentle animation
  float rotTime =20.0 + 3.0 * sin(uTime * 0.15);
  float swirlPhi = phi + angVel * rotTime * 0.35;

  // Spiral arms (sin is naturally periodic — no seam)
  float spiral = sin(swirlPhi * 3.0 - log(r / rISCO) * 8.0) * 0.5 + 0.5;
  spiral = pow(spiral, 0.4);

  // Cyclic time for noise — oscillates instead of drifting
  float noiseTime1 = sin(uTime * 0.08) * 4.0;
  float noiseTime2 = sin(uTime * 0.05) * 3.0;

  // Turbulence — use polar→Cartesian mapping so noise wraps seamlessly
  float lr = log(r / rISCO) * 3.0 + 3.0;
  vec2 tp = vec2(cos(swirlPhi * 2.0) * lr, sin(swirlPhi * 2.0) * lr);
  float turb = fbm(tp + noiseTime1);

  // Secondary detail layer (also seamless)
  vec2 tp2 = vec2(cos(swirlPhi * 5.0) * lr * 0.7, sin(swirlPhi * 5.0) * lr * 0.7);
  float fine = fbm(tp2 * 1.5 + noiseTime2);

  float detail = mix(turb, spiral, 0.35);
  detail = mix(detail, fine, 0.15);

  return 0.55 + 0.45 * detail;
}

// Full disk colour with Doppler beaming
vec4 accretionDiskColor(float r, float phi, vec3 rayDir) {
  float temp = diskTemperature(r);
  if (temp < 0.001) return vec4(0.0);

  float detail = diskDetail(r, phi);
  temp *= detail;

  // Doppler shift
  float rISCO = iscoRadius();
  float orbSpeed = 0.35 * pow(rISCO / max(r, rISCO), 0.5);
  orbSpeed *= (0.5 + 0.5 * uSpin);
  vec3 diskVel = vec3(-sin(phi), 0.0, cos(phi)) * orbSpeed;
  float dRaw = dot(normalize(rayDir), diskVel);
  float doppler = 1.0 / max(1.0 - dRaw, 0.25);
  doppler = clamp(doppler, 0.4, 2.5);

  float shiftedTemp = temp * pow(doppler, 0.5);
  float beaming = pow(doppler, 2.5);

  vec3 col = blackbodyColor(shiftedTemp);
  col *= beaming;

  // Emission intensity from temperature
  float intensity = pow(clamp(temp, 0.0, 2.0), 1.0) * 2.0;

  float alpha = clamp(intensity * 0.85, 0.0, 1.0);

  return vec4(col * intensity, alpha);
}

// ─── Geodesic ray tracing ──────────────────────

void traceRay(vec3 ro, vec3 rd, out vec3 outColor, out bool absorbed, out float closestR) {
  vec3 pos = ro;
  vec3 vel = rd;

  outColor = vec3(0.0);
  float alpha = 0.0;
  closestR = 1e10;
  absorbed = false;
  float prevY = pos.y;

  for (int i = 0; i < 400; i++) {
    float r = length(pos);
    closestR = min(closestR, r);

    // Event horizon — pure black
    if (r < RS * 0.5) {
      absorbed = true;
      break;
    }

    // Escaped to infinity
    if (r > 80.0) break;

    // Gravitational acceleration
    vec3 rHat = -pos / r;

    // Newtonian gravity
    float aN = 0.5 * RS / (r * r);

    // GR correction: 1.5 * rs * L² / r⁴
    vec3 Lvec = cross(pos, vel);
    float L2 = dot(Lvec, Lvec);
    float aGR = 1.5 * RS * L2 / (r * r * r * r);

    vec3 accel = rHat * (aN + aGR);

    // Adaptive step — very small near photon sphere
    float dt;
    if (r < RS * 2.0) {
      dt = 0.015;
    } else if (r < RS * 4.0) {
      dt = 0.04;
    } else {
      dt = clamp(r * 0.06, 0.05, 0.6);
    }

    vel += accel * dt;
    vel = normalize(vel);

    vec3 newPos = pos + vel * dt;
    float newY = newPos.y;

    // Disk intersection — ray crosses y=0 plane
    if (prevY * newY < 0.0 && alpha < 0.95) {
      float t = abs(prevY) / max(abs(prevY - newY), 1e-8);
      t = clamp(t, 0.0, 1.0);
      vec3 hitPos = mix(pos, newPos, t);
      float hitR = length(hitPos.xz);
      float hitPhi = atan(hitPos.z, hitPos.x);

      vec4 diskCol = accretionDiskColor(hitR, hitPhi, vel);
      if (diskCol.a > 0.001) {
        outColor += diskCol.rgb * diskCol.a * (1.0 - alpha);
        alpha += diskCol.a * (1.0 - alpha);
      }
    }

    prevY = newY;
    pos = newPos;
  }

  // Background stars (if ray escaped and not fully opaque)
  if (!absorbed && alpha < 0.99) {
    outColor += starField(vel) * (1.0 - alpha);
  }

  // Photon ring — thin bright ring for rays grazing r ≈ 1.5 rs
  if (!absorbed) {
    float photonR = RS * 1.5;
    float ringDist = abs(closestR - photonR);
    float glow = exp(-ringDist * ringDist / (RS * RS * 0.012));
    vec3 ringCol = vec3(1.0, 0.82, 0.4) * glow * 1.8;
    outColor += ringCol * max(1.0 - alpha * 0.7, 0.0);
  }
}

// ─── Main ──────────────────────────────────────

void main() {
  vec2 fragCoord = gl_FragCoord.xy;
  vec2 uv = (fragCoord - 0.5 * uResolution) / uResolution.y;

  vec3 ro = uCameraPos;
  vec3 forward = normalize(uCameraTarget - ro);
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, forward);

  float fovScale = tan(uFOV * 0.5 * PI / 180.0);
  vec3 rd = normalize(forward + (uv.x * right + uv.y * up) * fovScale);

  vec3 col;
  bool absorbed;
  float closestR;
  traceRay(ro, rd, col, absorbed, closestR);

  // Absorbed rays keep any disk colour already accumulated.
  // Only rays that reached the horizon without hitting anything
  // remain vec3(0.0) naturally → pure black silhouette.

  // Post-processing
  col *= 0.85;

  // ACES tone mapping
  vec3 x = col;
  col = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  col = clamp(col, 0.0, 1.0);

  // Gamma
  col = pow(col, vec3(1.0 / 2.2));

  // Vignette
  vec2 vig = fragCoord / uResolution - 0.5;
  col *= 1.0 - dot(vig, vig) * 0.2;

  gl_FragColor = vec4(col, 1.0);
}
