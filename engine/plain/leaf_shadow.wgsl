// The shadow of leaves that live through the year: it sways with them and gets thin as they fall. Behind frame.wgsl, wind.wgsl, the sun's CAST_WGSL or
// lamp_cast.wgsl, and leaf.wgsl. After a change: node kit/plain/make-shader.mjs

struct LeafPoint {
  @builtin(position) at: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) leaf: vec3f,
}

@vertex fn vs(@location(0) corner: vec3f, @location(2) uv: vec2f, @location(4) shine: vec4f,
              @location(5) x: vec4f, @location(6) y: vec4f, @location(7) z: vec4f, @location(9) surface: vec4f) -> LeafPoint {
  let c = vec4f(corner, 1.0);
  let still = vec3f(dot(x, c), dot(y, c), dot(z, c));
  let foot = vec3f(x.w, y.w, z.w);
  let place = still + swayed(corner, foot, still.y - foot.y, shine.x, sway_of(surface.w)).xyz;
  return LeafPoint(shadow_place(place), uv, vec3f(shine.y, year_of(surface.z), shine.z));
}

@fragment fn fs(p: LeafPoint) {
  if (leaf_look(p.uv, p.leaf).a < 0.5) { discard; }
}
