// One tile per instant and direction, in the figure's own colours and axes.
// Instances run across sixteen times, then down eight views at four elevations.
struct Sample { place: vec4f, normal: vec4f }
@group(0) @binding(0) var<storage, read> cycle: array<Sample>;
@group(1) @binding(0) var cloth: texture_2d<f32>;
@group(1) @binding(4) var smooth_cloth: sampler;
struct Tile {
  @builtin(position) at: vec4f,
  @location(0) uv: vec2f, @location(1) paint: vec3f, @location(2) normal: vec3f,
}
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32,
             @location(2) uv: vec2f, @location(3) paint: vec4f) -> Tile {
  let s = cycle[(i % 16u) * (arrayLength(&cycle) / 16u) + v];
  let yaw = f32((i / 16u) % 8u) * 0.7853981634;
  let pitch = f32(i / 128u) * 0.5235987756;
  let right = vec3f(cos(yaw), 0.0, -sin(yaw));
  let eye = vec3f(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
  let up = cross(eye, right);
  let p = s.place.xyz / s.place.w;
  let tile = vec2f(f32(i % 16u), f32(i / 16u)) + 0.5;
  let at = (tile + vec2f(dot(s.place.xyz, right) / s.normal.w, -dot(p, up))) / vec2f(16.0, 32.0);
  return Tile(vec4f(at * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.5 - dot(p, eye), 1.0), uv, paint.rgb, s.normal.xyz);
}
struct Ink { @location(0) color: vec4f, @location(1) normal: vec4f }
@fragment fn fs(p: Tile) -> Ink {
  let n = length(p.normal);
  let unit = select(vec3f(0.0, 1.0, 0.0), p.normal / max(n, 0.0001), n > 0.0001);
  return Ink(vec4f(p.paint * textureSample(cloth, smooth_cloth, p.uv).rgb, 1.0),
             vec4f(unit * 0.5 + 0.5, 1.0));
}
