// Share the scene's sun, lamp selection, shadows and mist. Keep the distant cloth matte.
fn crowd_light(p: MarchPoint) -> vec4f {
  let c = coat(p);
  if (!c.visible || (frame.wet.z > 1.5 && p.place.y < frame.wet.x + 0.004)) { return vec4f(-1.0); }
  var s: Surface;
  s.albedo = c.color;
  s.roughness = 0.78;
  if (p.turn.w >= 0.0) {
    s.albedo *= textureSampleLevel(color_picture, pictures, p.uv, 0.0).rgb;
    let surface = textureSampleLevel(surface_picture, pictures, p.uv, 0.0);
    s.roughness = mix(clamp(p.surface.x * surface.g, 0.045, 1.0), 0.78, p.turn.w);
    s.metallic = p.surface.y * surface.b * (1.0 - p.turn.w);
  }
  s.normal = c.normal;
  s.occlusion = textureSampleLevel(sky_seen, soft_, p.at.xy * frame.size.zw, 0.0).r;
  let eye = vec3f(0.0, select(0.0, 2.0 * frame.wet.x, frame.wet.z > 1.5), 0.0);
  var shade = 1.0;
  if (any(sun.sun_light.rgb > vec3f(0.0))) { shade = sun_shadow_by(p.place, c.normal, p.at.xy, sun_looks(s)); }
  shade *= cloud_shade(p.place);
  let light = light_on(s, vec4f(c.normal, 1.0), walk_unit(eye - p.place), p.place, shade, 1.0, c.normal, 0.0);
  return vec4f(min(in_haze(light, p.place), vec3f(20000.0)), 1.0);
}

// As in thing.wgsl, keep every lighting loop before the discard for Safari.
@fragment fn fs(p: MarchPoint) -> @location(0) vec4f {
  let light = crowd_light(p);
  if (light.a < 0.0) { discard; }
  return light;
}
