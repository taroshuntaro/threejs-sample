// ============================================================
//  Black Hole V3 — Physically-grounded ray-traced black hole
//  (HDR linear output; tone mapping happens in the composite pass)
//
//  Improvements over V2
//  • RK4 integration of the true null geodesic  a = -1.5 h² r⃗ / r⁵
//    (no spurious Newtonian term — only relativistic light bending)
//  • Volumetric, vertically-flared accretion disk via
//    emission–absorption ray marching (not an infinitely thin plane)
//  • Unified relativistic g-factor: gravitational redshift ×
//    Keplerian Doppler beaming → frequency shift + intensity boost
//  • Self-consistent secondary images (top + underside) from lensing
//  • Procedural Planck-ish blackbody ramp
//  • HDR output feeding a multi-stage bloom pipeline
// ============================================================

precision highp float;

uniform float uTime;
uniform vec2  uResolution;
uniform vec3  uCameraPos;
uniform vec3  uCameraTarget;
uniform float uFOV;
uniform float uDiskTemp;
uniform float uSpin;
uniform int   uSteps;

varying vec2 vUv;

#define PI  3.14159265359
#define TAU 6.28318530718
#define RS  1.0          // Schwarzschild radius (event horizon), normalised
#define DISK_INNER_K 1.0 // ISCO multiplier handled separately
#define DISK_OUTER  (RS * 19.0)

// ─── Hash / noise ──────────────────────────────────────────

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i + vec3(0,0,0));
  float n100 = hash13(i + vec3(1,0,0));
  float n010 = hash13(i + vec3(0,1,0));
  float n110 = hash13(i + vec3(1,1,0));
  float n001 = hash13(i + vec3(0,0,1));
  float n101 = hash13(i + vec3(1,0,1));
  float n011 = hash13(i + vec3(0,1,1));
  float n111 = hash13(i + vec3(1,1,1));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z);
}

float fbm3(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}

// ─── Blackbody-ish colour ramp (temperature in arbitrary units) ─

vec3 blackbodyColor(float t) {
  t = clamp(t, 0.0, 4.0);
  vec3 col;
  if (t < 0.25) {
    col = mix(vec3(0.05, 0.0, 0.0), vec3(0.45, 0.04, 0.0), t / 0.25);
  } else if (t < 0.55) {
    col = mix(vec3(0.45, 0.04, 0.0), vec3(0.95, 0.32, 0.04), (t - 0.25) / 0.30);
  } else if (t < 0.85) {
    col = mix(vec3(0.95, 0.32, 0.04), vec3(1.0, 0.66, 0.22), (t - 0.55) / 0.30);
  } else if (t < 1.2) {
    col = mix(vec3(1.0, 0.66, 0.22), vec3(1.0, 0.91, 0.62), (t - 0.85) / 0.35);
  } else if (t < 1.8) {
    col = mix(vec3(1.0, 0.91, 0.62), vec3(1.0, 0.98, 0.93), (t - 1.2) / 0.6);
  } else if (t < 2.6) {
    col = mix(vec3(1.0, 0.98, 0.93), vec3(0.83, 0.91, 1.0), (t - 1.8) / 0.8);
  } else {
    col = mix(vec3(0.83, 0.91, 1.0), vec3(0.62, 0.74, 1.0), clamp((t - 2.6) / 1.4, 0.0, 1.0));
  }
  return col;
}

// ─── Starfield + milky band (HDR) ──────────────────────────

vec3 starField(vec3 rd) {
  vec3 col = vec3(0.0);
  // spherical coords for a stable seam-free lookup
  float u = atan(rd.z, rd.x);
  float v = asin(clamp(rd.y, -1.0, 1.0));

  for (int layer = 0; layer < 3; layer++) {
    float scale = 110.0 + float(layer) * 90.0;
    vec2 uv = vec2(u, v) * scale;
    vec2 id = floor(uv);
    vec2 f = fract(uv) - 0.5;
    float h = hash21(id + float(layer) * 71.3);
    float present = step(0.982 - float(layer) * 0.004, h);
    float d = length(f);
    float star = present * smoothstep(0.10, 0.0, d);
    // colour by a second hash
    float ch = hash21(id + 13.7);
    vec3 sc = vec3(1.0);
    if (ch < 0.18)      sc = vec3(0.62, 0.74, 1.0);  // hot blue
    else if (ch < 0.34) sc = vec3(1.0, 0.82, 0.55);  // warm
    float twinkle = 0.7 + 0.3 * sin(uTime * 1.6 + h * 90.0);
    col += sc * star * twinkle * (1.4 + float(2 - layer));
  }

  // faint milky-way style band + nebula
  float band = exp(-pow(rd.y * 2.4, 2.0));
  float neb = fbm3(vec3(u * 1.6, v * 3.0, 0.0) * 1.5);
  col += mix(vec3(0.05, 0.06, 0.10), vec3(0.12, 0.07, 0.10), neb) * pow(neb, 2.5) * band * 0.5;
  col += vec3(0.012, 0.014, 0.022); // very dim ambient sky
  return col;
}

// ─── Disk geometry / physics ───────────────────────────────

float iscoRadius() {
  // crude Kerr-ish shrink of the ISCO with spin
  return RS * mix(3.0, 1.1, clamp(uSpin, 0.0, 0.998));
}

// Local disk half-thickness (flared outward)
float diskHalfThickness(float r) {
  return 0.06 * r + 0.05;
}

// Novikov–Thorne style radial emission profile, normalised ~1 at peak
float diskRadialProfile(float r) {
  float rin = iscoRadius();
  if (r < rin || r > DISK_OUTER) return 0.0;
  float x = r / rin;
  float profile = (1.0 / (x * x * x)) * max(1.0 - 1.0 / sqrt(x), 0.0);
  profile *= 17.6; // normalise peak → ~1
  float innerFade = smoothstep(rin, rin * 1.12, r);
  float outerFade = smoothstep(DISK_OUTER, DISK_OUTER * 0.55, r);
  return profile * innerFade * outerFade;
}

// Turbulent density modulation (spiral arms + flowing noise)
float diskDensity(vec3 p, float r, out float emiss) {
  float rin = iscoRadius();
  float phi = atan(p.z, p.x);

  // differential (Keplerian) rotation, bounded so it never winds to noise
  float angVel = pow(rin / max(r, rin), 1.5);
  float rotPhi = phi + angVel * (uTime * 0.6);

  // log-spiral arms
  float arms = sin(rotPhi * 2.0 - log(r / rin) * 6.0) * 0.5 + 0.5;
  arms = pow(arms, 1.5);

  // seamless turbulence via polar→cartesian sampling
  float lr = log(r / rin) * 2.2;
  vec3 q = vec3(cos(rotPhi), sin(rotPhi), 0.0) * lr;
  q.z = p.y * 1.5;                 // vertical structure
  float turb = fbm3(q * 1.4 + vec3(0.0, 0.0, uTime * 0.05));
  // single high-frequency octave for fine grain (cheaper than a full fbm)
  float fine = vnoise(q * 4.0 - vec3(uTime * 0.08, 0.0, 0.0));

  float clump = mix(turb, fine, 0.35);
  float pattern = mix(clump, arms, 0.35);

  // vertical falloff
  float ht = diskHalfThickness(r);
  float vert = exp(-(p.y * p.y) / (ht * ht));

  float radial = diskRadialProfile(r);
  float dens = radial * vert * (0.35 + 0.9 * pattern);

  emiss = radial * (0.5 + 0.8 * pattern); // emission temperature weight
  return max(dens, 0.0);
}

// Null geodesic acceleration for light: a = -1.5 h² r⃗ / r⁵  (rs=1)
vec3 geodesicAccel(vec3 pos, vec3 vel) {
  float r2 = dot(pos, pos);
  float r = sqrt(r2);
  vec3 h = cross(pos, vel);
  float h2 = dot(h, h);
  return -1.5 * h2 * pos / (r2 * r2 * r);
}

void rk4(inout vec3 pos, inout vec3 vel, float dt) {
  vec3 k1x = vel;
  vec3 k1v = geodesicAccel(pos, vel);
  vec3 k2x = vel + 0.5 * dt * k1v;
  vec3 k2v = geodesicAccel(pos + 0.5 * dt * k1x, vel + 0.5 * dt * k1v);
  vec3 k3x = vel + 0.5 * dt * k2v;
  vec3 k3v = geodesicAccel(pos + 0.5 * dt * k2x, vel + 0.5 * dt * k2v);
  vec3 k4x = vel + dt * k3v;
  vec3 k4v = geodesicAccel(pos + dt * k3x, vel + dt * k3v);
  pos += dt / 6.0 * (k1x + 2.0 * k2x + 2.0 * k3x + k4x);
  vel += dt / 6.0 * (k1v + 2.0 * k2v + 2.0 * k3v + k4v);
}

// Combined gravitational redshift + Keplerian Doppler g-factor
// Returns g = ν_observed / ν_emitted  (g>1 blueshift, g<1 redshift)
float relativisticG(vec3 pos, vec3 rayDir, float r) {
  // gravitational part
  float grav = sqrt(max(1.0 - RS / r, 0.04));
  // GR-corrected circular orbital speed (fraction of c)
  float denom = max(r - 1.5 * RS, 0.2 * RS);
  float beta = sqrt(0.5 * RS / denom);
  beta = clamp(beta, 0.0, 0.85);
  // orbital direction (prograde around +y)
  vec3 vdir = normalize(vec3(-pos.z, 0.0, pos.x));
  float gamma = 1.0 / sqrt(1.0 - beta * beta);
  float cosA = dot(normalize(rayDir), vdir);
  float doppler = 1.0 / (gamma * (1.0 - beta * cosA));
  return grav * doppler;
}

// ─── Ray integration ───────────────────────────────────────

struct Hit {
  vec3  color;       // accumulated HDR emission
  float transmit;    // remaining transmittance (1 = clear)
  bool  horizon;     // swallowed by the event horizon
  float minR;        // closest approach (for photon ring)
  vec3  dir;         // final (lensed) ray direction for the background
};

Hit traceRay(vec3 ro, vec3 rd) {
  Hit hit;
  hit.color = vec3(0.0);
  hit.transmit = 1.0;
  hit.horizon = false;
  hit.minR = 1e9;
  hit.dir = rd;

  vec3 pos = ro;
  vec3 vel = rd;
  float rin = iscoRadius();

  int steps = uSteps;
  for (int i = 0; i < 512; i++) {
    if (i >= steps) break;

    float r = length(pos);
    hit.minR = min(hit.minR, r);

    if (r < RS * 0.96) { hit.horizon = true; break; }   // event horizon
    if (r > 90.0) break;                                  // escaped
    if (hit.transmit < 0.01) break;                       // opaque

    // adaptive step: fine near the hole / disk plane, coarse far away
    float rCyl = length(pos.xz);
    bool nearDisk = (abs(pos.y) < diskHalfThickness(max(rCyl, rin)) * 2.5 &&
                     rCyl > rin * 0.7 && rCyl < DISK_OUTER * 1.1);
    float dt;
    if (nearDisk)        dt = 0.06;
    else if (r < 3.0)    dt = 0.05;
    else if (r < 8.0)    dt = 0.14;
    else                 dt = clamp(r * 0.07, 0.18, 0.9);

    // sample the volumetric disk before stepping (midpoint-ish)
    if (rCyl > rin && rCyl < DISK_OUTER && abs(pos.y) < diskHalfThickness(rCyl) * 3.0) {
      float emiss;
      float dens = diskDensity(pos, rCyl, emiss);
      if (dens > 0.001) {
        float g = relativisticG(pos, vel, rCyl);
        // observed temperature shifts with g; intensity beams as g^3
        float temp = emiss * uDiskTemp * mix(1.0, g, 0.85);
        vec3  em   = blackbodyColor(temp);
        float boost = pow(clamp(g, 0.2, 2.4), 3.0);
        float density = dens * dt * 2.2;
        vec3  contribution = em * em * 3.0 * boost * density; // em² ~ perceptual punch
        hit.color += hit.transmit * contribution;
        hit.transmit *= exp(-density * 1.6);
      }
    }

    rk4(pos, vel, dt);
    // keep |vel| ~ 1 for the null condition (RK4 drifts slightly)
    vel = normalize(vel);
    hit.dir = vel;
  }

  return hit;
}

// ─── Camera & main ─────────────────────────────────────────

void main() {
  vec2 fragCoord = vUv * uResolution;
  vec2 uv = (fragCoord - 0.5 * uResolution) / uResolution.y;

  vec3 ro = uCameraPos;
  vec3 forward = normalize(uCameraTarget - ro);
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, forward);

  float fovScale = tan(uFOV * 0.5 * PI / 180.0);
  vec3 rd = normalize(forward + (uv.x * right + uv.y * up) * fovScale);

  Hit hit = traceRay(ro, rd);

  vec3 col = hit.color;

  // Background only where the ray escaped and the disk didn't fully cover it
  if (!hit.horizon) {
    col += starField(hit.dir) * hit.transmit;
  }

  // Photon ring — light that grazed the photon sphere (r ≈ 1.5 rs)
  if (!hit.horizon) {
    float ringDist = abs(hit.minR - RS * 1.5);
    float glow = exp(-ringDist * ringDist / 0.010);
    col += vec3(1.0, 0.86, 0.55) * glow * 2.4 * hit.transmit;
  }

  gl_FragColor = vec4(col, 1.0); // HDR linear — exposure & tone map in composite
}
