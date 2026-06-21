// Final composite: scene + bloom → ACES tone map → dither → sRGB-ish gamma.
precision highp float;

uniform sampler2D uScene;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform sampler2D uBloom3;
uniform float uBloomStrength;
uniform float uExposure;
uniform vec2  uResolution;

varying vec2 vUv;

// ACES filmic tone mapping (Narkowicz fit)
vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

// static ordered-ish dither to kill banding (no temporal flicker)
float dither(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec3 scene  = texture2D(uScene,  vUv).rgb;
  vec3 bloom  = texture2D(uBloom1, vUv).rgb * 1.0;
  bloom      += texture2D(uBloom2, vUv).rgb * 0.7;
  bloom      += texture2D(uBloom3, vUv).rgb * 0.5;

  vec3 col = (scene + bloom * uBloomStrength) * uExposure;

  // subtle radial vignette
  vec2 v = vUv - 0.5;
  col *= 1.0 - dot(v, v) * 0.35;

  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));

  // ±1/255 dither
  float d = (dither(gl_FragCoord.xy) - 0.5) / 255.0;
  col += d;

  gl_FragColor = vec4(col, 1.0);
}
