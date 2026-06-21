// Separable 9-tap Gaussian blur. uDirection = (texelW,0) or (0,texelH).
precision highp float;

uniform sampler2D uTex;
uniform vec2 uDirection;

varying vec2 vUv;

void main() {
  // weights for a sigma~2 gaussian (normalised)
  float w0 = 0.227027;
  float w1 = 0.194595;
  float w2 = 0.121622;
  float w3 = 0.054054;
  float w4 = 0.016216;

  vec3 c = texture2D(uTex, vUv).rgb * w0;
  c += texture2D(uTex, vUv + uDirection * 1.0).rgb * w1;
  c += texture2D(uTex, vUv - uDirection * 1.0).rgb * w1;
  c += texture2D(uTex, vUv + uDirection * 2.0).rgb * w2;
  c += texture2D(uTex, vUv - uDirection * 2.0).rgb * w2;
  c += texture2D(uTex, vUv + uDirection * 3.0).rgb * w3;
  c += texture2D(uTex, vUv - uDirection * 3.0).rgb * w3;
  c += texture2D(uTex, vUv + uDirection * 4.0).rgb * w4;
  c += texture2D(uTex, vUv - uDirection * 4.0).rgb * w4;

  gl_FragColor = vec4(c, 1.0);
}
