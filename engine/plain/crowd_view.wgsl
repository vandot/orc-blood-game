// A negative fade marks the second half of a pair. It covers precisely the pixels the mesh lets go.
struct MarchPoint {
  @invariant @builtin(position) at: vec4f,
  @location(0) place: vec3f, @location(1) normal: vec3f, @location(2) paint: vec3f,
  @location(3) uv: vec2f, @location(4) @interpolate(flat) turn: vec4f,
  @location(5) surface: vec2f,
}
fn walk_unit(v: vec3f) -> vec3f {
  let n = length(v);
  if (n < 0.0001) { return vec3f(0.0, 1.0, 0.0); }
  return v / n;
}
@vertex fn vs(w: Walker) -> MarchPoint {
  var p: MarchPoint;
  p.turn = w.turn;
  if (w.turn.w >= 0.0) {
    let pose = moment(w);
    p.normal = pose.normal.xyz;
    p.place = pose.place.xyz;
    p.uv = w.uv;
    p.paint = w.paint.rgb * w.look.rgb;
    p.surface = vec2f(w.paint.a, w.shine.a);
  } else {
    let bearing = -w.body.xz;
    let eye = select(vec2f(0.0, 1.0), bearing / max(length(bearing), 0.0001), length(bearing) > 0.0001);
    let angle = atan2(eye.x * w.turn.y - eye.y * w.turn.x, dot(eye, w.turn.xy));
    // Stagger view changes across neighbours. The seed follows the list, even after culling.
    let id = u32(w.look.w);
    let dice = vec2f((vec2u(2654435761u, 1801439851u) * id) >> vec2u(16u)) / 65536.0;
    let side = floor(angle / 0.7853981634 + 8.0 + dice.x) % 8.0;
    let pitch = atan2(max(-w.body.y, 0.0), max(length(bearing), 0.0001));
    let row = side + 8.0 * min(3.0, floor(pitch / 0.5235987756 + dice.y));
    let right = vec3f(eye.y, 0.0, -eye.x);
    let up = cross(vec3f(eye.x * cos(pitch), sin(pitch), eye.y * cos(pitch)), right);
    let corner = array<vec2f,6>(vec2f(0,0),vec2f(1,0),vec2f(1,1),vec2f(0,0),vec2f(1,1),vec2f(0,1))[w.v];
    let span = cycle[0].place.w * w.body.w;
    let width = cycle[0].normal.w * w.body.w;
    p.place = w.body.xyz + width * right * (corner.x - 0.5) * (1.0 + fract(w.look.w)) + span * up * (0.5 - corner.y);
    p.paint = w.look.rgb;
    p.uv = vec2f(floor(w.turn.z), row) + corner;
  }
  p.at = frame.matrix * vec4f(p.place, 1.0);
  return p;
}
struct Coat { color: vec3f, normal: vec3f, visible: bool }
fn coat(p: MarchPoint) -> Coat {
  let d = grain(p.at.xy);
  if (p.turn.w >= 0.0) {
    return Coat(p.paint, walk_unit(p.normal), d >= p.turn.w);
  }
  let scale = vec2f(1.0 / 16.0, 1.0 / 32.0);
  let u = p.uv * scale;
  let v = u + vec2f(select(1.0, -15.0, p.turn.z >= 15.0) * scale.x, 0.0);
  let t = fract(p.turn.z);
  var c = textureSampleLevel(cloth, smooth_cloth, u, 0.0);
  var n = textureSampleLevel(normals, smooth_cloth, u, 0.0);
  if (t > 0.0) {
    c = mix(c, textureSampleLevel(cloth, smooth_cloth, v, 0.0), t);
    n = mix(n, textureSampleLevel(normals, smooth_cloth, v, 0.0), t);
  }
  let normal = rotated(n.xyz * 2.0 - n.w, p.turn.xy);
  return Coat(c.rgb * p.paint / max(c.a, 0.01), walk_unit(normal), d < -p.turn.w && c.a > 0.34);
}
