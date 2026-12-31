// Shared by the depth, light and shadow passes. Body coordinates count in heights from the middle.
// The two w components hold the full height and width of a tile, including a clear rim.
struct Sample { place: vec4f, normal: vec4f }
@group(0) @binding(1) var<storage, read> cycle: array<Sample>;
@group(0) @binding(2) var cloth: texture_2d<f32>;
@group(0) @binding(3) var normals: texture_2d<f32>;
@group(0) @binding(4) var smooth_cloth: sampler;
struct Walker {
  @builtin(vertex_index) v: u32,
  @location(2) uv: vec2f, @location(3) paint: vec4f, @location(4) shine: vec4f,
  @location(5) body: vec4f, @location(6) turn: vec4f, @location(7) look: vec4f,
}
fn rotated(p: vec3f, way: vec2f) -> vec3f {
  return vec3f(p.x * way.y + p.z * way.x, p.y, p.z * way.y - p.x * way.x);
}
fn moment(w: Walker) -> Sample {
  let n = arrayLength(&cycle) / 16u;
  let t = u32(w.turn.z);
  let a = cycle[(t % 16u) * n + w.v];
  let b = cycle[((t + 1u) % 16u) * n + w.v];
  let f = fract(w.turn.z);
  let p = mix(a.place.xyz, b.place.xyz, f) * vec3f(w.look.w, 1.0, w.look.w);
  return Sample(vec4f(w.body.xyz + rotated(p, w.turn.xy) * w.body.w, 1.0),
                vec4f(rotated(mix(a.normal.xyz, b.normal.xyz, f), w.turn.xy), 0.0));
}
fn grain(pixel: vec2f) -> f32 {
  return fract(52.9829189 * fract(dot(floor(pixel), vec2f(0.06711056, 0.00583715))));
}
