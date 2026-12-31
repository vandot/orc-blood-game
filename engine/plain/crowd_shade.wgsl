struct Shadow { @builtin(position) at: vec4f, @location(0) @interpolate(flat) fade: f32 }
@vertex fn vs(w: Walker) -> Shadow {
  return Shadow(shadow_place(moment(w).place.xyz), w.turn.w);
}
@fragment fn fs(s: Shadow) {
  if (grain(s.at.xy) < s.fade) { discard; }
}
