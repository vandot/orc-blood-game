// Leaves that live through the year, for a cutout whose material is called season_leaves. Behind frame.wgsl and wind.wgsl, where the pictures are bound.
// The same in the picture, in the depth before it and in the shadow. After a change: node kit/plain/make-shader.mjs
//
// Its pictures have the twig in summer in their upper half and the same twig in spring in the lower one. In the second picture blue says when the
// turn of each leaf comes, 0 for wood and buds, and alpha how far along the leaf a point is. Both are smooth, so that small sizes stay right.

// The year of a thing: 0 and 1 midwinter, 0.5 summer. It stands above the thing's kind and seed, and nothing there is summer (thing_bytes in plain.blood).
fn year_of(kind: f32) -> f32 { return fract(f32(u32(kind) >> 12u) / 4096.0 + 0.5); }

// A number from 0 to 1 for a point of one size of the picture, another one on each twig. In whole numbers, so that every card gets the same.
fn leaf_edge_in(uv: vec2f, size: f32, wide: f32, card: f32) -> f32 {
  let point = vec2u(vec2i(floor(uv * wide / exp2(size)))) + vec2u(u32(card * 4093.0), u32(size));
  var h = point.x * 374761393u + point.y * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return f32((h ^ (h >> 16u)) & 65535u) / 65535.0;
}
// Between two sizes it goes over from the one to the other, or a whole band of leaves would change at once while one walks. Two numbers mixed are more often
// near the middle than one alone; what follows makes them even again (Wyman and McGuire 2017, hashed alpha testing).
fn leaf_edge(uv: vec2f, size: f32, wide: f32, card: f32) -> f32 {
  let low = floor(max(size, 0.0));
  let share = max(size, 0.0) - low;
  let z = mix(leaf_edge_in(uv, low, wide, card), leaf_edge_in(uv, low + 1.0, wide, card), share);
  let m = min(share, 1.0 - share);
  let d = max(2.0 * m * (1.0 - m), 0.000001);
  if (z < m) { return z * z / d; }
  if (z > 1.0 - m) { return 1.0 - (1.0 - z) * (1.0 - z) / d; }
  return (z - 0.5 * m) / (1.0 - m);
}

// 0xRRGGBB as light.
fn unpacked(c: f32) -> vec3f { let n = u32(max(c, 0.0)); return pow(vec3f(f32((n >> 16u) & 255u), f32((n >> 8u) & 255u), f32(n & 255u)) / 255.0, vec3f(2.2)); }

// How light a point of a leaf is beside the rest of it: what is left of the green when its colour goes.
fn drawn_on(green: vec3f) -> f32 { return clamp(dot(green, vec3f(0.3, 0.6, 0.1)) / 0.115, 0.45, 1.9); }
// To yellow (0) or to red (1): each twig its own way, and its leaves a little apart.
fn hue_of(own: f32, card: f32) -> f32 { return 0.5 + 0.5 * sin(own * 5.0 + card * 61.0); }
const WITHERED = vec3f(0.42, 0.33, 0.36);
// A brown leaf of last year, as it is at the end of autumn.
fn withered(summer: vec3f, own: f32, leaf: vec3f, full: f32) -> vec4f {
  let any = hue_of(own, leaf.x);
  let base = unpacked(leaf.z) * drawn_on(summer);
  return vec4f(mix(base * mix(vec3f(1.10, 1.48, 0.85), vec3f(0.88, 0.52, 0.50), any), base * WITHERED, 0.85), full);
}

// What one sees of a twig at a place in its pictures. `leaf`: the card's own turn 0 to 1, the year, the colour of autumn. In w how much covers: below a half it is a hole.
fn leaf_look(uv: vec2f, leaf: vec3f) -> vec4f {
  let across = dpdx(uv); let down = dpdy(uv);
  // a long bare shoot has its place in the lower half of the picture. While there are leaves it is hidden among them
  let shoot = uv.y > 0.501;
  if (shoot && leaf.y >= 0.34 + 0.08 * leaf.x && leaf.y < 0.72 + 0.10 * leaf.x) { return vec4f(0.0); }
  let wide = f32(textureDimensions(color_picture).x);
  let size = 0.5 * log2(max(max(dot(across, across), dot(down, down)) * wide * wide, 1.0));
  // In a smaller size of the picture a point covers only a part. One edge for all would fill a spray or lose it, and a crown would be blocks: so far away
  // each point has an edge of its own, by chance but always the same, and as many are left as are covered. It is tied to the leaf, not to the screen.
  let edge_at = mix(0.5, 0.06 + 0.88 * leaf_edge(uv, size, wide, leaf.x), smoothstep(0.7, 2.2, size));
  let shift = 0.5 - edge_at;
  // a little sharper than the card would take it: a crown lives from the teeth at its edge
  let summer = textureSampleGrad(color_picture, pictures, uv, across * 0.7, down * 0.7);
  let full = summer.a + shift;
  let year = leaf.y;
  // most games stay here
  if (year >= 0.46 && year < 0.62) { return vec4f(summer.rgb, full); }

  let says = textureSampleGrad(surface_picture, pictures, uv, across, down);
  let below = vec2f(uv.x, select(uv.y + 0.5, uv.y, shoot));
  let spring = textureSampleGrad(color_picture, pictures, below, across * 0.6, down * 0.6);
  let spring_says = textureSampleGrad(surface_picture, pictures, below, across, down);
  let is_leaf = says.b > 0.04;
  // when its turn comes: first by the card, then by the leaf on it, on every other card the other way round
  var own = saturate(says.b * 1.0625);
  if (fract(leaf.x * 97.0) > 0.5) { own = 1.0 - own; }
  let turn = 0.62 * leaf.x + 0.38 * own;
  let any = hue_of(own, leaf.x);
  // the twig without leaves is the one of spring, and a leaf that is gone shows what was behind it
  // in winter's light a twig is greyer than in the hand
  let twig = mix(spring.rgb, vec3f(dot(spring.rgb, vec3f(0.3, 0.6, 0.1))), 0.75) * vec3f(0.66, 0.70, 1.15);
  // A twig is a line. By chance for each point it would fall into dots, so here the chance is for the whole card: far away fewer of them are there, and on each the
  // twigs are as wide as a point and hang together.
  let texels = exp2(size);
  let there = shoot || fract(leaf.x * 613.7) < clamp(1.4 / texels, 0.02, 1.0);
  let line_at = clamp(2.3 / texels, 0.04, 0.5);
  var bare = vec4f(twig, select(0.0, 0.5 + spring.a - line_at, there && spring_says.b <= 0.04));
  if (shoot) { return bare; }

  if (year >= 0.20 && year < 0.46) {
    let opens = 0.25 + 0.11 * turn;
    let grown = smoothstep(opens, opens + 0.055, year);
    // the last brown ones hang on until the buds push them off
    if (is_leaf && turn > 0.93 && year < opens - 0.02) { return select(bare, withered(summer.rgb, own, leaf, full), full >= 0.5); }
    // on each twig by itself the wood of spring gives way to that of summer
    if (!is_leaf && year > 0.40 + 0.06 * leaf.x) { return vec4f(summer.rgb, full); }
    if (spring_says.b > 0.04 && year > opens - 0.04 && grown < 0.7) { bare = vec4f(spring.rgb, spring.a + shift); }
    if (!is_leaf || grown <= 0.0 || says.a > grown * 1.02) { return bare; }
    let fresh = 1.0 - smoothstep(opens + 0.05, 0.46, year);
    let c = vec4f(summer.rgb * mix(vec3f(1.0), vec3f(1.75, 1.50, 0.80), fresh), full);
    return select(bare, c, c.a >= 0.5);
  }

  // autumn and winter. A few brown ones hang on until the buds push them off, as on real oaks
  let turns = 0.64 + 0.19 * turn;
  let stays = turn > 0.93;
  let falls = turns + 0.07 + 0.07 * any;
  let winter = year < 0.20;
  if (!is_leaf) { return select(bare, vec4f(summer.rgb, full), !winter && year < 0.72 + 0.10 * leaf.x && full >= 0.5); }
  if ((winter || year > falls) && !stays) { return bare; }
  if (winter) { return select(bare, withered(summer.rgb, own, leaf, full), full >= 0.5); }
  let edge = 0.018 * (1.0 - says.a);
  let gold = smoothstep(turns, turns + 0.065, year + edge);
  let brown = smoothstep(turns + 0.05, turns + 0.17, year);
  // its veins and spots stay, and each leaf leans to yellow or to red
  let detail = drawn_on(summer.rgb);
  let base = unpacked(leaf.z);
  let bright = base * mix(vec3f(1.10, 1.48, 0.85), vec3f(0.88, 0.52, 0.50), any);
  var c = mix(summer.rgb, bright * detail, gold);
  c = mix(c, base * WITHERED * detail, brown * 0.85);
  let a = full;
  return select(bare, vec4f(c, a), a >= 0.5);
}
