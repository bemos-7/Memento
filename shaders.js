export const vertexShader = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uScale;
  uniform float uPixelRatio;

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
    gl_PointSize = size * uScale * uPixelRatio / max(-mv.z, 0.1);

    vColor = aColor;
    vGlyph = aGlyph;
    vAlpha = (0.10 + 0.38 * t) * (0.82 + 0.18 * sin(aSeed * 63.0 + uTime * 1.6));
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
