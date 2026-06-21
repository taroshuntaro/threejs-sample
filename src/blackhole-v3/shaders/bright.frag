// Bright-pass: extract HDR energy above a soft knee for bloom.
precision highp float;

uniform sampler2D uScene;
uniform float uThreshold;
uniform float uSoftKnee;

varying vec2 vUv;

void main() {
  vec3 c = texture2D(uScene, vUv).rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // soft-knee curve (UE-style)
  float knee = uThreshold * uSoftKnee + 1e-5;
  float soft = clamp(lum - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-5);
  float contrib = max(soft, lum - uThreshold) / max(lum, 1e-5);
  gl_FragColor = vec4(c * contrib, 1.0);
}
