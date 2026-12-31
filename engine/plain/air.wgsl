// The air between here and there, and the shadows of clouds in it: the haze, instead of the sun package's: squared, so that near things keep all their colour and only
// the distance fades. Behind frame.wgsl and the sun's functions. After a change: node kit/plain/make-shader.mjs

// Shadows of clouds. Their pattern lies flat above the land and comes down along the sun's way, so on a slope or a tree it lies where the
// sun puts it. It goes round after 256 clouds, as kit/clouds.blood counts it.
fn drift_chance(x: u32, y: u32) -> f32 {
  let h = ((x & 255u) | ((y & 255u) << 8u)) * 0x9e3779b1u;
  return f32(((h ^ (h >> 15u)) * 0x85ebca77u) >> 8u) / 16777216.0;
}
fn drift_even(q: vec2f) -> f32 {
  let c = vec2u(vec2i(floor(q)));
  let f = fract(q);
  let k = f * f * (3.0 - 2.0 * f);
  return mix(mix(drift_chance(c.x, c.y), drift_chance(c.x + 1u, c.y), k.x), mix(drift_chance(c.x, c.y + 1u), drift_chance(c.x + 1u, c.y + 1u), k.x), k.y);
}
// How much of the sun the clouds let through at the place that is being lit. The haze before it is darker too.
var<private> clouded: f32 = 1.0;
fn cloud_shade(place: vec3f) -> f32 {
  // part: cloud shade => return 1.0;
  if (frame.drift.w <= 0.0) { return 1.0; }
  // the lowest sun as in kit/clouds.blood
  let q = (place.xz - frame.sun.xz / max(frame.sun.y, 0.12) * place.y) * frame.drift.z + frame.drift.xy;
  // far away many clouds share a pixel, and only their mean is left, or the distance would flicker
  var here = clamp((0.71 - frame.horizon.w) * 2.174, 0.0, 1.0);
  let near = smoothstep(26.0, 9.0, length(place) * frame.drift.z);
  if (near > 0.0) {
    // two sizes of the pattern: every point that the sun lights pays for each of them
    let thick = drift_even(q) * 0.64 + drift_even(q * 3.0 + 17.0) * 0.36;
    here = mix(here, smoothstep(frame.horizon.w - 0.05, frame.horizon.w + 0.09, thick), near);
  }
  clouded = 1.0 - 0.35 * frame.drift.w * here;
  return 1.0 - frame.drift.w * here;
  // end: cloud shade
}

// How much of the low mist lies between the eye and there: it thins out evenly upwards, so its sum has a formula. It starts at
// the lower of the two ends, where it is thickest, or a high eye would see mist where there is none.
fn mist_to(place: vec3f) -> f32 {
  if (frame.ahead.w <= 0.0) { return 0.0; }
  let thins = frame.sun_color.w;
  let rise = abs(place.y) * thins;
  let low = exp(min((frame.sun.w - min(place.y, 0.0)) * thins, 3.0));
  let sum = select((1.0 - exp(-rise)) / rise, 1.0, rise < 0.001);
  return min(frame.ahead.w * low * sum * length(place), 20.0);
}
fn haze_at(place: vec3f) -> f32 {
  let far = length(place) * frame.more.y;
  return 1.0 - exp(-far * far - mist_to(place));
}
// Where a direction lies in the game's own sky, 0 to 1 from left to right.
fn painted_round(way: vec3f) -> f32 { return fract(atan2(way.x, -way.z) / 6.2831853 + 0.5 + frame.painted[0].y); }
// The colour of the air on that side, from the sixteen round its horizon.
fn painted_air(way: vec3f) -> vec3f {
  let x = painted_round(way) * 16.0 + 15.5;
  let i = u32(x);
  return mix(frame.painted[1u + (i & 15u)].rgb, frame.painted[1u + ((i + 1u) & 15u)].rgb, fract(x));
}
// What the distance fades into: the engine's own air, or that of the painted sky.
fn air_color(way: vec3f) -> vec3f {
  let own = haze_color(way);
  if (frame.painted[0].x <= 0.0) { return own; }
  return mix(own, painted_air(way), frame.painted[0].x);
}
fn in_haze(color: vec3f, place: vec3f) -> vec3f {
  // part: haze => return color;
  // nothing lies between the eye and itself
  if ((frame.more.y <= 0.0 && frame.ahead.w <= 0.0) || dot(place, place) < 1e-8) { return color; }
  return mix(color, air_color(normalize(place)) * clouded, haze_at(place));
  // end: haze
}
