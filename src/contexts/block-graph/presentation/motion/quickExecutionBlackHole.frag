#version 300 es
precision highp float;

uniform vec2 resolution;
uniform vec2 motion; // elapsed orbital time and capture intensity
out vec4 pixel;

const float PI = 3.14159265;
const float shadow = 2.598076; // critical impact parameter in Schwarzschild radii
const int arcSteps = 10;

// A ray stays in a plane through the camera and the hole. Integrate inverse
// radius u and du/dφ instead of marching through mostly empty space.
vec2 slope(vec2 ray) {
  return vec2(ray.y, ray.x * (1.5 * ray.x - 1.0));
}

vec2 traceArc(vec2 ray, float angle) {
  float h = angle / float(arcSteps);
  for (int i = 0; i < arcSteps; i++) {
    vec2 a = slope(ray);
    vec2 b = slope(ray + 0.5 * h * a);
    vec2 c = slope(ray + 0.5 * h * b);
    vec2 d = slope(ray + h * c);
    ray += (h / 6.0) * (a + 2.0 * (b + c) + d);
    if (ray.x >= 1.0 || ray.x <= 0.0) return vec2(0.0); // horizon or escape
  }
  return ray;
}

// Independent orbits keep the wisps coherent even after a long drag. Each
// band has an integer number of crests so wrapping the azimuth leaves no seam.
float stream(float band, float azimuth, float frequency) {
  float seed = fract(sin(band * 43.71) * 951.7);
  float radius = band / frequency;
  float phase = azimuth - motion.x * 8.5 * inversesqrt(radius * radius * radius);
  float wave = phase * floor(4.0 + 2.0 * frequency * seed) + seed * 31.0;
  float crest = 0.5 + 0.5 * cos(wave + 1.5 * sin(5.0 * phase + band));
  return 0.13 + seed * 0.42 + crest * crest * (1.05 + seed);
}

float flow(float radius, float azimuth, float frequency, float footprint) {
  float band = radius * frequency;
  float layer = floor(band);
  float wisps = mix(stream(layer, azimuth, frequency), stream(layer + 1.0, azimuth, frequency),
                    smoothstep(0.0, 1.0, fract(band)));
  // Filter fine detail where lensing compresses many orbits into one pixel.
  return mix(wisps, 1.0, smoothstep(0.65, 2.4, frequency * footprint));
}

// Return emissivity and coverage separately: the foreground can occult the far side.
vec2 disk(float inverseRadius, float azimuth, float side) {
  float radius = 1.0 / max(inverseRadius, 0.04);
  float footprint = fwidth(radius);
  if (radius < 1.85 || radius > 10.5) return vec2(0.0);

  float eddy = sin(azimuth * 7.0 - motion.x * 4.0 + radius * 2.0);
  float wakes = sin(azimuth * 19.0 - motion.x * 12.0 + eddy * 1.5 - radius * 3.0);
  float r = radius + 0.08 * eddy + 0.04 * wakes;
  float wisps = flow(r, azimuth, 2.15, footprint) * flow(r, azimuth, 9.0, footprint);
  float filaments = 1.0 + 0.56 * sin(27.0 * r + 1.5 * eddy + 0.3 * wakes);
  wisps *= mix(filaments, 1.0, smoothstep(0.05, 0.18, footprint));

  float blur = min(0.20, footprint * 0.5);
  float edge = smoothstep(2.05 - blur, 2.28 + blur, radius) * (1.0 - smoothstep(4.2, 10.5, radius));
  float heat = exp(-0.56 * (radius - 2.65));
  float beam = 1.0 - 0.38 * side;
  float energy = edge * heat * beam * beam * (0.19 + 2.15 * wisps);
  return vec2(energy, edge);
}

void main() {
  vec2 uv = 2.0 * gl_FragCoord.xy / resolution - 1.0;
  vec2 p = uv * resolution / (0.18 * resolution.y);
  p = mat2(0.978, -0.208, 0.208, 0.978) * p;
  float impact = max(length(p), 0.01);
  const float tilt = 0.135; // tangent of the viewing angle above the disk
  float crossing = atan(tilt, -p.y / impact);
  float azimuth = atan(p.y, p.x * tilt * inversesqrt(1.0 + tilt * tilt));
  // Keep the flow legible along the strongly foreshortened far rim.
  float angle = atan(p.y, p.x);
  float textureAngle = mix(azimuth, angle, 0.48 * smoothstep(1.3, shadow, impact));

  // The first intersection sees the near face. Half a turn later, rays
  // skimming the shadow show the underside of the same disk.
  vec2 ray = traceArc(vec2(0.0, 1.0 / impact), crossing);
  vec2 front = disk(ray.x, textureAngle, cos(azimuth));
  vec2 backRay = vec2(0.0);
  if (impact > 2.5 && impact < 5.4 && ray.x > 0.0) {
    backRay = traceArc(ray, PI);
  }
  vec2 back = disk(backRay.x, textureAngle + PI, -cos(azimuth));

  float rim = abs(impact - shadow);
  float ring = 2.6 * exp(-rim * 22.0) + 0.38 * exp(-rim * 5.0);
  float haze = exp(-abs(p.y) * 1.15 - impact * 0.16);
  float corona = exp(-max(impact - shadow, 0.0) * 0.94);
  float outside = smoothstep(shadow - 0.18, shadow + 0.18, impact);
  float behind = 1.0 - front.y;
  float light = front.x + behind * (0.45 * back.x + ring);
  light += outside * (0.98 * haze + 0.24 * corona);
  light *= 1.0 + 0.72 * motion.y;

  // A cooler approaching limb, copper fringes and white-hot ridges. Apply
  // exposure before premultiplication so the glow blends into either theme.
  float shift = clamp(0.5 - 0.13 * p.x, 0.0, 1.0);
  vec3 response = mix(vec3(1.85, 0.79, 0.36), vec3(0.65, 1.03, 1.8), shift);
  vec3 radiance = 1.0 - exp(-light * response);
  float veil = max(corona, 0.68 * haze);
  float opacity = max(veil, max(front.y, back.y) * 0.82);
  opacity = max(opacity, 1.0 - exp(-light * 2.3));
  opacity *= 1.0 - smoothstep(0.78, 1.0, max(abs(uv.x), abs(uv.y)));
  pixel = vec4(radiance * opacity, opacity);
}
