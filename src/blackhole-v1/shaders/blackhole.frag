// ---------------------------------------------------------
// Black Hole Fragment Shader
//   - Event horizon (Schwarzschild radius)
//   - Gravitational lensing (ray bending around the hole)
//   - Accretion disk with Doppler / temperature gradient
//   - Background star distortion
// ---------------------------------------------------------

uniform float uTime;
uniform vec2  uResolution;
uniform vec3  uCameraPos;
uniform float uBlackHoleMass;   // controls Schwarzschild radius

#define PI  3.14159265359
#define TAU 6.28318530718

// ---- Noise helpers ----
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 rot = mat2(cos(0.5), sin(0.5), -sin(0.5), cos(0.5));
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.0;
    a *= 0.5;
  }
  return v;
}

// ---- Stars ----
float stars(vec3 rd) {
  vec3 p = rd * 300.0;
  vec2 uv = vec2(atan(p.z, p.x), asin(clamp(p.y / length(p), -1.0, 1.0)));
  uv *= vec2(80.0, 80.0);
  float s = hash(floor(uv));
  float brightness = smoothstep(0.97, 1.0, s);
  // twinkle
  brightness *= 0.7 + 0.3 * sin(uTime * 3.0 + s * TAU);
  return brightness;
}

// ---- Accretion Disk ----
// Disk lives in the xz-plane, inner radius = rs*1.5, outer = rs*6
vec3 accretionDisk(vec3 p, float rs) {
  float r = length(p.xz);
  float innerR = rs * 1.5;
  float outerR = rs * 6.0;

  if (r < innerR || r > outerR) return vec3(0.0);

  // vertical thickness falloff
  float thickness = mix(0.15, 0.6, smoothstep(innerR, outerR, r));
  float vertFade = exp(-abs(p.y) / (thickness * rs));
  if (vertFade < 0.001) return vec3(0.0);

  float angle = atan(p.z, p.x);

  // swirl pattern
  float swirl = angle + 3.0 * log(r / innerR) - uTime * 0.4;
  float pattern = fbm(vec2(swirl * 3.0, r * 2.0 / rs));
  pattern = mix(pattern, 1.0, 0.3);

  // temperature: hotter near center
  float t = 1.0 - smoothstep(innerR, outerR, r);
  t = pow(t, 1.5);

  // Doppler shift (blue-shift on approaching side)
  float doppler = 0.6 + 0.4 * sin(angle - uTime * 0.8);

  // colour from temperature
  vec3 hotColor  = vec3(1.0, 0.95, 0.9);   // white-hot
  vec3 warmColor = vec3(1.0, 0.6, 0.15);   // orange
  vec3 coolColor = vec3(0.8, 0.15, 0.05);  // deep red

  vec3 col = mix(coolColor, warmColor, smoothstep(0.0, 0.5, t));
  col = mix(col, hotColor, smoothstep(0.5, 1.0, t));
  col *= doppler;
  col *= pattern;

  // intensity
  float intensity = vertFade * smoothstep(outerR, outerR * 0.7, r);
  intensity *= 1.5;

  return col * intensity;
}

// ---- Photon Sphere Glow ----
vec3 photonRingGlow(float closestDist, float rs) {
  float photonR = rs * 1.5;
  float glow = exp(-pow((closestDist - photonR) / (rs * 0.25), 2.0));
  return vec3(0.8, 0.6, 0.3) * glow * 0.8;
}

// ---- Main ----
void main() {
  // Normalised screen coords (centred)
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;

  // Camera setup
  vec3 ro = uCameraPos;
  vec3 lookAt = vec3(0.0, 0.0, 0.0);
  vec3 forward = normalize(lookAt - ro);
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, forward);
  vec3 rd = normalize(forward * 1.5 + right * uv.x + up * uv.y);

  // Schwarzschild radius
  float rs = uBlackHoleMass;

  // ---- Ray march with gravitational deflection ----
  vec3 pos = ro;
  vec3 vel = rd;
  float dt = 0.3;

  vec3 color = vec3(0.0);
  float closestDist = 1e10;
  bool swallowed = false;

  for (int i = 0; i < 300; i++) {
    vec3 toCenter = -pos;
    float dist = length(toCenter);

    closestDist = min(closestDist, dist);

    // Inside event horizon
    if (dist < rs * 0.5) {
      swallowed = true;
      break;
    }

    // Gravitational acceleration (Newtonian-ish with relativistic strength)
    float force = 1.5 * rs * rs / (dist * dist * dist);
    vel += normalize(toCenter) * force * dt;
    vel = normalize(vel);  // keep it light-speed

    // Adaptive step size
    float stepSize = max(dt * dist * 0.1, 0.05);
    pos += vel * stepSize;

    // Check accretion disk intersection
    vec3 diskCol = accretionDisk(pos, rs);
    if (length(diskCol) > 0.01) {
      // accumulate (volume rendering)
      color += diskCol * stepSize * 0.4;
    }

    // Far enough → sample background stars
    if (dist > 100.0) {
      color += vec3(stars(vel)) * 0.8;
      break;
    }
  }

  // Event horizon → pure black
  if (swallowed) {
    color = vec3(0.0);
  }

  // Photon ring glow
  color += photonRingGlow(closestDist, rs);

  // Tone mapping (ACES-ish)
  color = color / (color + vec3(1.0));
  color = pow(color, vec3(0.9));

  gl_FragColor = vec4(color, 1.0);
}
