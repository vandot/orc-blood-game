@fragment fn fs(p: MarchPoint) -> @location(0) vec4f {
  let s = coat(p);
  if (!s.visible) { discard; }
  return vec4f(0.0, 0.0, pack_normal(s.normal));
}
