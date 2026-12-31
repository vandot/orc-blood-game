// The game's own sky (painted.blood), in place of what heavens.wgsl works out. Behind air.wgsl; stands before heavens.wgsl in the two
// shaders that show it, with GROUP put in. After a change: node kit/plain/make-shader.mjs

@group(GROUP) @binding(0) var sky_picture: texture_2d<f32>;
@group(GROUP) @binding(1) var sky_look: sampler;

// `fine`: for the eye, and not for what a mirror sees.
fn painted_over(light: vec3f, way: vec3f, fine: bool) -> vec3f {
  let wide = vec2f(textureDimensions(sky_picture));
  // how many of its points go on one of the picture's, for its smaller sizes
  let points = select(1.0 / 362.0, length(frame.up.xyz) * 2.0 * frame.size.w / 6.2831853, fine) * wide.x;
  let level = min(log2(max(points, 1.0)), f32(textureNumLevels(sky_picture)) - 1.0);
  let edge = 0.5 * exp2(ceil(level)) / wide.y;
  let from_top = acos(clamp(way.y, -1.0, 1.0)) * frame.painted[0].w;
  let uv = vec2f(painted_round(way), clamp(from_top, min(edge, 0.5), 1.0 - min(edge, 0.5)));
  var seen = textureSampleLevel(sky_picture, sky_look, uv, level).rgb * frame.painted[0].z;
  // the land fades into the air's colour, so just above the horizon the sky has it too. Below there is nothing painted
  let hazy = frame.more.y > 0.0 || frame.ahead.w > 0.0;
  seen = mix(painted_air(way), seen, smoothstep(-0.002, select(0.002, 0.07, hazy), way.y));
  return mix(light, seen, frame.painted[0].x);
}
