export const vertexShader = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uScale;
  uniform float uPixelRatio;
  uniform float uWilt;

  uniform float uTintMix;
  uniform float uTintHue;
  uniform float uTintSat;
  uniform float uTintVal;
  uniform float uTintBaseHue;
  uniform float uTintSpread;

  attribute vec3 aScatter;
  attribute vec3 aColor;
  attribute float aGlyph;
  attribute float aSize;
  attribute float aDelay;
  attribute float aSeed;

  varying vec3 vColor;
  varying float vGlyph;
  varying float vAlpha;

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, -s, s, c);
  }

  vec3 rgb2hsv(vec3 c) {
    vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
    vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
    vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
    float d = q.x - min(q.w, q.y);
    float e = 1.0e-10;
    return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
  }

  vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
  }

  void main() {
    float d = aDelay * 0.55;
    float t = clamp((uProgress - d) / max(1.0 - d, 0.0001), 0.0, 1.0);
    t = t * t * (3.0 - 2.0 * t);

    // scattered state slowly swirls around the flower
    vec3 sc = aScatter;
    float ang = (1.0 - t) * (1.0 + aSeed * 3.0);
    sc.xz = rot2(ang) * sc.xz;
    sc.y += (1.0 - t) * sin(aSeed * 21.0 + uTime * 0.5) * 0.35;

    vec3 p = mix(sc, position, t);

    // ------------------------------------------------------------- wilting
    // uWilt stays at 0 for a fresh gift, so the original rose is untouched.
    // As the lifetime drains, petals sag, open a little and dry out.
    float w = clamp(uWilt, 0.0, 1.0);
    float gw = w * t;
    float height = smoothstep(-1.2, 1.1, p.y);
    float sag = gw * (0.10 + 0.40 * height) * (0.65 + 0.35 * aSeed);

    p.xz *= 1.0 + gw * (0.04 + 0.13 * aSeed + 0.16 * height);
    p.xz *= mix(1.0, 0.90, gw * height);
    p.y -= sag;
    p.y -= gw * 0.05;

    // a faint dry tremor, never present while the flower is fresh
    p += vec3(
      sin(uTime * 0.40 + aSeed * 57.0),
      0.0,
      cos(uTime * 0.33 + aSeed * 43.0)
    ) * (gw * 0.018);

    // barely-there breathing so the assembled rose feels alive
    float shimmer = 0.010 + (1.0 - t) * 0.025;
    p += vec3(
      sin(uTime * 0.70 + aSeed * 41.0),
      cos(uTime * 0.55 + aSeed * 27.0),
      sin(uTime * 0.62 + aSeed * 33.0)
    ) * shimmer;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float size = aSize * (0.5 + 0.5 * t) * (0.92 + 0.08 * sin(uTime * 1.3 + aSeed * 50.0));
    size *= 1.0 - 0.30 * w;
    gl_PointSize = size * uScale * uPixelRatio / max(-mv.z, 0.1);

    // ---------------------------------------------------------------- colour
    // The rose stores its original red in aColor. For other palette entries
    // the hue is remapped while the per-particle saturation/value variation is
    // preserved, so the flower keeps its depth. uTintMix is 0 for red, which
    // makes the default visually identical to the original shader.
    vec3 baseColor = aColor;
    if (uTintMix > 0.0001) {
      vec3 hsv = rgb2hsv(aColor);
      hsv.x = uTintHue + (hsv.x - uTintBaseHue) * uTintSpread;
      hsv.y = clamp(hsv.y * uTintSat, 0.0, 1.0);
      hsv.z = clamp(hsv.z * uTintVal, 0.0, 1.0);
      baseColor = mix(aColor, hsv2rgb(hsv), uTintMix);
    }

    // colour drains towards a dusty, warm grey
    float luma = dot(baseColor, vec3(0.299, 0.587, 0.114));
    vec3 dried = vec3(luma) * vec3(1.0, 0.70, 0.66);
    vec3 ash = vec3(0.26, 0.21, 0.23);
    vColor = mix(baseColor, mix(dried, ash, 0.38), w * 0.90);

    vGlyph = aGlyph;
    vAlpha = (0.10 + 0.38 * t) * (0.82 + 0.18 * sin(aSeed * 63.0 + uTime * 1.6));
    vAlpha *= 1.0 - 0.26 * w;
  }
`;

export const fragmentShader = /* glsl */ `
  uniform sampler2D uAtlas;

  varying vec3 vColor;
  varying float vGlyph;
  varying float vAlpha;

  void main() {
    vec2 uv = vec2((vGlyph + gl_PointCoord.x) / 6.0, gl_PointCoord.y);
    float a = texture2D(uAtlas, uv).a;
    if (a < 0.02) discard;

    vec3 col = vColor * (0.85 + 0.35 * a);
    gl_FragColor = vec4(col, a * vAlpha);
  }
`;
