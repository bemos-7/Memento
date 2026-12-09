export const vertexShader = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uScale;
  uniform float uPixelRatio;
  uniform float uWilt;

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

    // colour drains towards a dusty, warm grey
    float luma = dot(aColor, vec3(0.299, 0.587, 0.114));
    vec3 dried = vec3(luma) * vec3(1.0, 0.70, 0.66);
    vec3 ash = vec3(0.26, 0.21, 0.23);
    vColor = mix(aColor, mix(dried, ash, 0.38), w * 0.90);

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
