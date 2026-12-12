# Rewind theme: build spec for the 1980s time tunnel

Restyle the existing tunnel (`index.html`, three.js r128, no build step) to the "Rewind" home-video look: the tunnel becomes video feedback (screens inside screens), the HUD becomes a VCR on-screen display, the category filter becomes a colour-bar strip, and the details panel becomes a handwritten tape label.

**Reference:** `rewind-reference.html` (next to this file) is a static export of the approved design. Open it in a browser and read its inline styles for exact values. Its tunnel is a flat SVG drawing; section 4 says how to build that scene for real.

**Written against:** the `index.html` snapshot of 12 Dec 2026 (v0.1, 463 lines). Function and selector names below are from that file. If the code has moved on, keep the intent and say what differed.

**Status (12 Dec 2026):** built and checked in the browser on branch `rewind-tuning` (tag `rewind-v1` is the first pass). The three.js code in section 4 now matches the running code; the earlier sketch did not run as written (`frames` was undeclared and 1px `LineLoop` edges hid the colour fringe).

## 1. Ground rules

- This is a restyle. Do not change `data/`, the layout engine (`table`, `placeAll`, `relayout`, `zOf`), travel and input handling (`bind`, `flyTo`, `step`, keyboard), hash deep links, `localStorage`, or the `window.claude.hot` hooks.
- `ORDER` keeps its current value because it drives where cards sit around the tunnel. Chips get their own order (section 3.4).
- Keep every existing `id`. New elements are listed where they are needed.
- All motion added here must stop or go static under `prefers-reduced-motion` (the `reduce` flag).

## 2. Tokens

### Colours

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0a0b1a` | video black: page, card bodies, scrubber fill |
| `--osd` | `#f4f4ec` | on-screen text, outlines, bars |
| `--blue` | `#1d2bd6` | VCR blue: buttons, search, year gate, loading screen |
| `--yellow` | `#ffe94a` | current year, counter, selection, focus ring |
| `--red` | `#ff4a3e` | scrubber playhead |
| `--cyan` / `--pink` | `#3fd4d4` / `#ff4a8a` | colour fringe on frame edges only |
| `--label` | `#f1eee4` | tape-label paper (details panel) |
| `--ink` | `#1a1a24` | text and keys on the label |
| `--ink-mute` | `#55556a` | field captions on the label |
| `--placeholder` | `#c5cbff` | search placeholder on blue |

Category colours replace `COL` and the `--w … --o` variables. They are colour-bar hues, ordered brightest to darkest so they differ in lightness as well as hue:

| Key | Category | Colour | Text on it |
|---|---|---|---|
| `w` | World & politics | `#e8e8e2` | `#0a0b1a` |
| `o` | Business & oddities | `#e6de3a` | `#0a0b1a` |
| `t` | Science & tech | `#3fd4d4` | `#0a0b1a` |
| `p` | Sports | `#46cf52` | `#0a0b1a` |
| `d` | Disasters | `#f09a30` | `#0a0b1a` |
| `m` | Music | `#dc50d6` | `#0a0b1a` |
| `c` | Crime | `#e04a3e` | `#0a0b1a` |
| `s` | Film & TV | `#4a63f0` | `#ffffff` |

### Fonts

Replace the Google Fonts link with:
`https://fonts.googleapis.com/css2?family=Courier+Prime:wght@400;700&family=Permanent+Marker&family=VT323&display=swap`

- **VT323**: everything on screen (HUD, buttons, bars, scrubber, cards, gates). Fallback `'Courier New', monospace`.
- **Permanent Marker**: handwriting on the tape label (title, date, category). Fallback `'Comic Sans MS', cursive`.
- **Courier Prime**: typed text on the tape label (captions, notes, source, Close). Fallback `'Courier New', monospace`.

Remove Audiowide, Bungee, Monoton, Mr Dafoe and Work Sans. In `start()`, change the `document.fonts.load` list to `"44px VT323"`, `"48px VT323"`, `"420px VT323"` so card and gate textures draw in the right face.

### Text rules

- On-screen text is uppercase (use `text-transform` in CSS; uppercase strings yourself when drawing to canvas).
- On-screen dates use VCR style: `JUL. 17 1984` for day precision, `JUL. 1984` for month, `1984` for year. Add a helper `osd(e)` beside `fmt(e)`. The tape label keeps `fmt(e)` as it is (`17 Jul 1984`).
- OSD text over the tunnel carries `text-shadow: 3px 3px 0 #000`.

### Design pixel (`--px`)

Every px value in this spec is a **design px**. The UI scales with the window above 1440 × 900 and is unchanged at or below it:

- `:root{--px: clamp(1px, min(100vw / 1440, 100vh / 900), 1.8px)}`
- Write every Rewind UI size (fonts, padding, gaps, borders, outline widths and offsets, text-shadow offsets, bar, chip and scrubber heights, panel width, the tracking band and its jitter) as `calc(N * var(--px))`, N being the design value. Inside `clamp()`/`min()`/`max()` scale only the px terms (for example `#when` is `clamp(calc(56*var(--px)), 7.4vw, calc(100*var(--px)))`).
- Not scaled: the `#crt` scanlines (a screen texture) and the 700px breakpoint.
- JavaScript uses the same factor, `pxScale() = clamp(1, min(innerWidth/1440, innerHeight/900), 1.8)`, for the tracking band's offset and the frame edges (section 4.3).

## 3. Screen furniture (HTML and CSS)

### 3.1 Page layers, back to front

1. `#gl` canvas (unchanged).
2. New `<div id="crt" aria-hidden="true">`: fixed, `inset:0`, `pointer-events:none`. Scanlines plus vignette:
   `background: repeating-linear-gradient(0deg, rgba(0,0,0,.22) 0 1px, transparent 1px 3px), radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,.55) 100%)`
3. New `<div id="track" aria-hidden="true">`: the tracking-noise band. Fixed, full width, 24px tall, `pointer-events:none`, sitting 18px above the footer. The footer's height varies (two rows of bars on phones, wrapping labels), so set `bottom` from JS: `foot.offsetHeight + 18 * pxScale()`, rerun by a `ResizeObserver` on `.foot`. Copy its three-row dashed `background` from the reference, but with `repeat-x` instead of `no-repeat` so the jitter never leaves a gap. Jitter the three rows' `background-position-x` by a few dozen pixels in a 6-step, 2.4s loop; no animation under reduced motion.
4. `.hud`, `.top`, `#tip`, `.foot`.
5. `.side` panel.

Global: `:focus-visible{outline:3px solid var(--yellow);outline-offset:2px}`. On the colour bars the ring sits inside the bar (`outline-offset:-6px`) with a 3px `#0a0b1a` inset ring at the edge, so it shows on the yellow bar too. Inside the tape label it is `--ink` with a 6px yellow halo.

**Panel open on wide screens (over 700px):** `.top` and `.foot` end at the panel's left edge instead of running under it. Toggle `body.po` in `open()`/`closeP()`; `--pw: min(calc(420*var(--px)), 100%)` is the panel width; `body.po .top{right: calc(var(--pw) + max(2.5vw, calc(16*var(--px))))}`, `body.po .foot{right: var(--pw)}`, with `transition: right .3s` (none under reduced motion) so they move with the panel.

### 3.2 HUD (top left)

Add `<div id="mode"></div>` as the first child of `.hud`.

| Element | Change |
|---|---|
| `#mode` | New status line, VT323 36px/1, with a glyph after the word drawn in CSS (18×20px, `--osd`, 3px black drop shadow). `syncPlay()` sets it: playing = `PLAY` + triangle; paused = `PAUSE` + two bars; at `END` = `STOP` + square. |
| `h1` | VT323 30px/1, `--osd`, uppercase, no rotation, no glow. |
| `.ver` | VT323 18px, `--osd` at 70% opacity. |
| `#when` | VT323 `clamp(56px,7.4vw,100px)`, line-height .86, `--osd`. Remove the gradient fill, skew and drop-shadow filter. `hud()` writes `JUL. 1984` (and `1980` before day 0, as now). |
| `#count` | VT323 30px/1, `--yellow`. `hud()` writes `203/475 EVENTS PASSED`. |

Stack gap 8px.

### 3.3 Controls (top right)

| Element | Change |
|---|---|
| `.btn` | Square corners, no border, min-height 46px, padding 0 16px, background `--blue`, colour `--osd`, VT323 28px/1, uppercase. Hover: background `--osd`, colour `--bg`. Remove the glow. |
| `#play` | Inverted: background `--osd`, colour `--bg`, no gradient or shadow. Text stays `Pause` / `Play`, with a matching glyph before it. |
| `#speed` | Text becomes `SPEED 1X` (`0.5X`, `2X`, `4X`). Keep the `title`. |
| `#q` | Square, no border, min-height 46px, background `--blue`, colour `--osd`, VT323 26px, uppercase, a 16px search glyph on the left, placeholder colour `--placeholder`. |
| `#res` | OSD menu: background `--blue`, square, no border. Rows VT323 24px uppercase, min-height 44px; hover and focus invert the row (`--osd` background, `--bg` text). The date line (`small`) is `--yellow`, 20px. `.dot` becomes a 10px square. |
| `#tip` | No pill. VT323 22px, uppercase, `--osd`, black offset shadow. |
| `#load` | Full-screen VCR blue: background `--blue`, VT323 36px, uppercase, `--osd`, black offset shadow. |

### 3.4 Category bars (`#chips`)

- Add `const BARS=["w","o","t","p","d","m","c","s"]` and build the chips from it in `chips()` instead of `ORDER`.
- `#chips`: `display:grid; grid-template-columns:repeat(8,minmax(0,1fr)); gap:0; border:3px solid var(--osd); padding:0; overflow:visible`. Below 700px: `repeat(4,minmax(0,1fr))`.
- `.chip`: min-height 60px, padding 6px 8px, no border, square, background `var(--k)`, text colour from the table in section 2, VT323 22px/.95, uppercase, left-aligned, label sitting at the bottom (`display:flex; align-items:flex-end`). Remove `.dot` from the chip markup.
- `.chip[aria-pressed=false]`: background `#1a1b2e`, colour `#9a9fc4`, `text-decoration:line-through`, `box-shadow: inset 0 6px 0 var(--k)` so the bar keeps a tab of its colour. Full opacity, no dashes.
- `.foot`: remove the gradient background; 10px between bars and scrubber.

### 3.5 Scrubber (`#scrub`)

| Element | Change |
|---|---|
| `#scrub` | Height 72px, gap 6px, padding 8px 8px 2px, `border:3px solid var(--osd)`, background `rgba(10,11,26,.88)`. Keep `role="slider"` and its handlers. |
| `.yr` | No bottom border; 2px gap between bars and label. |
| `.bars i` | Flat `--osd`, opacity 1, square tops, 2px gaps. |
| `.yr b` | VT323 `clamp(14px, .8vw + 10.9px, 22px)`/1, `--osd`. |
| `.yr.on b`, `.yr.on .bars i` | `--yellow`. |
| `#head` | 3px wide, `--red`, no glow, `bottom:24px`. Add a downward triangle (18×12px, `--red`) at its top via `::before`. |

### 3.6 Details panel (`.side`): the tape label

Panel shell: background `--label`, colour `--ink`, font Courier Prime, no left border, no pink shadow, padding 0. Width `var(--pw)` (420 design px). Keep the slide transition and the bottom-sheet behaviour under 700px.

New inner markup, top to bottom (keep `#close`, `#pic`, `#ttl`, `#prev`, `#next`; replace `#meta`, `.ph` and both `.cap` lines):

1. **Colour strip**: 12px tall, eight equal blocks in `BARS` order (a hard-stop gradient on `.side::before` is fine).
2. **Row**: `<span id="idx">` reading `TAPE 203 OF 475` (Courier Prime 700 13px, letter-spacing .12em) and `#close` on the right (min-height 44px, padding 0 16px, `border:2px solid var(--ink)`, radius 6px, transparent, Courier Prime 700 14px, letter-spacing .08em, uppercase). The numbers are the event's position among visible events and the visible total; refresh them when filters change (the build does it from `hud()`).
3. **`#pic`**: `width:100%; aspect-ratio:332/196; border-radius:14px`. Its image comes from `freezeFrame()` (section 4.5).
4. **Title field**: caption `TITLE`, then `<h2 id="ttl">` in Permanent Marker 30px/1.15. Underline the field: `border-bottom:2px solid rgba(26,26,36,.3)`, 8px padding below.
5. **Two fields side by side** (wrap when narrow), each underlined the same way with 6px padding: `DATE` with `fmt(e)` in Permanent Marker 20px/1.2 (keep the "(exact day unknown)" note, in Courier Prime 13px), and `CATEGORY` with a 14px square swatch (category colour, 2px `--ink` border) and the name in Permanent Marker 20px.
6. **`NOTES`**: `e.text` in Courier Prime 16px/1.55. Every event has text.
7. **`SOURCE`**: one link per entry in `e.sources`, text `SRC[s.src].name`, href `SRC[s.src].url`. Courier Prime 15px/1.5, colour `--blue`, hover `--ink`. Optional: when `s.ref` looks like `t=60`, append it to the URL so the video opens at that moment.
8. **`.nav`**: pinned to the bottom (`margin-top:auto`), 10px gap. Each button: flex 1, min-height 50px, radius 6px, no border, background `--ink`, colour `--osd`, VT323 26px, uppercase, a double-triangle glyph (rewind on Earlier, fast-forward on Later).

Field captions: Courier Prime 700 11px/1.4, letter-spacing .14em, uppercase, `--ink-mute`. Inner padding 14px 24px 24px, 14px between blocks.

`open(e)` fills the new fields with `textContent` (or `esc()`), as the current code does for the title.

## 4. The 3D scene

### 4.1 Remove

In `build()`, `sceneZ()` and `frame()`: the sun, the stars, the 32 rails, the month rings (`ringGeo`, `monthDays`), the year hoops, and the wall labels (`labels`, `labTex`, `labGeo`, and `textCanvas` if nothing else uses it). Delete their per-frame updates too.

### 4.2 Scene settings

- `scene.background = new THREE.Color("#3038b0")`. Walls cover everything else, so this only shows as the glow at the far end.
- `scene.fog = new THREE.Fog("#1b1f5a", 50, AHEAD-40)`: cards fade into indigo with distance, same range as now.

### 4.3 Feedback frames

The tunnel is a stack of dark walls, each with a rounded 4:3 window, seen through one another. Each deeper wall is 0.8× the size on screen and turned 2.2° further clockwise, which gives the video-feedback spiral.

The frames are **camera-relative**, not placed in the world. Their depths follow a geometric series, and a phase tied to distance travelled slides them toward the viewer and wraps, so the spiral flows as you fly and never ends.

Constants:

| Name | Value | Meaning |
|---|---|---|
| window | 80 × 60 units, corner radius 4.5 | cards sit within radius ~29, so they always pass through |
| wall | 320 × 240 units | outer size of each wall |
| `D0` | 39.5 | depth at which a window is ~1.08× the viewport height (fov 70) |
| `G` | 1.25 | depth ratio between neighbouring frames (0.8× on screen) |
| `FLOW` | 40 | units of travel for the spiral to advance one frame |
| `TILT`, `TWIST` | 8°, 2.2° | nearest visible frame leans 8° anticlockwise; each deeper one turns 2.2° clockwise |
| `n` | -4 … 12 | 17 frames; the negative ones cover very wide windows |

Two more constants: `STROKE` 2 and `FRINGE` 3, in design px. WebGL draws lines 1px wide whatever you ask, so the window edge is a thin ring **mesh**, rebuilt each frame so it stays `STROKE` design px wide on screen; the cyan and pink copies sit `±FRINGE` design px left and right, also constant on screen at every depth. World units per design px at depth `d`: `pxScale() * 2 * d * tan(fov/2) / innerHeight`.

Code (r128, non-module), as built:

```js
// top level
let frames=[],EDGE,frameW=new Float32Array(17);
const FR={D0:39.5,G:1.25,FLOW:40,TILT:8,TWIST:2.2,STROKE:2,FRINGE:3,GATE_MAX:235},NEAR=new THREE.Color("#0a0b1a"),FAR=new THREE.Color("#3038b0");
const spiralRoll=(d,d0)=>THREE.MathUtils.degToRad(FR.TILT-FR.TWIST*Math.log(d/d0)/Math.log(FR.G));

// build()
const rrPath=(p,w,h,r)=>{const x=-w/2,y=-h/2;p.moveTo(x+r,y);p.lineTo(x+w-r,y);p.quadraticCurveTo(x+w,y,x+w,y+r);p.lineTo(x+w,y+h-r);p.quadraticCurveTo(x+w,y+h,x+w-r,y+h);p.lineTo(x+r,y+h);p.quadraticCurveTo(x,y+h,x,y+h-r);p.lineTo(x,y+r);p.quadraticCurveTo(x,y,x+r,y)};
const wall=new THREE.Shape();wall.moveTo(-160,-120);wall.lineTo(160,-120);wall.lineTo(160,120);wall.lineTo(-160,120);wall.lineTo(-160,-120);
const win=new THREE.Path();rrPath(win,80,60,4.5);wall.holes.push(win);
const wallGeo=new THREE.ShapeGeometry(wall,10);
const edge=new THREE.Shape();rrPath(edge,80,60,4.5);
const P=edge.getPoints(10);if(P[0].distanceTo(P[P.length-1])<1e-6)P.pop();
const N=P.map((p,i)=>{const a=P[(i+P.length-1)%P.length],b=P[(i+1)%P.length],t=b.clone().sub(a).normalize();return new THREE.Vector2(t.y,-t.x)});
if(N[0].dot(P[0])<0)N.forEach(v=>v.negate());           // outward normals
const idx=[];for(let i=0;i<P.length;i++){const j=(i+1)%P.length;idx.push(2*i,2*i+1,2*j,2*j,2*i+1,2*j+1)}
EDGE={P,N};
for(let n=-4;n<=12;n++){
  const g=new THREE.Group();
  // polygonOffset keeps deep walls from fighting with their edges
  g.add(new THREE.Mesh(wallGeo,new THREE.MeshBasicMaterial({color:NEAR.clone(),fog:false,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})));
  const eg=new THREE.BufferGeometry();eg.setAttribute("position",new THREE.BufferAttribute(new Float32Array(P.length*6),3));eg.setIndex(idx);
  [["#3fd4d4",-1],["#ff4a8a",1],["#f4f4ec",0]].forEach(([c,dx],j)=>{
    const l=new THREE.Mesh(eg,new THREE.MeshBasicMaterial({color:c,transparent:true,fog:false,depthWrite:false,side:THREE.DoubleSide}));
    l.userData.dx=dx;l.position.z=.05+j*.01;l.frustumCulled=false;g.add(l)});
  scene.add(g);frames.push([g,n]);
}

// frame(), once cz is known
const phi=((-cz/FR.FLOW)%1+1)%1;
frames.forEach(([g,n])=>{
  const i=n-phi,d=FR.D0*Math.pow(FR.G,i);
  g.position.set(0,0,cz-d);
  g.rotation.z=THREE.MathUtils.degToRad(FR.TILT-FR.TWIST*i);
  g.children[0].material.color.copy(NEAR).lerp(FAR,Math.max(0,Math.min(1,(d-30)/220)));
  const op=Math.max(.3,Math.min(.75,.3+.06*i))*Math.max(0,Math.min(1,12-i)); // deepest frame fades in, so the wrap never pops
  for(let j=1;j<4;j++)g.children[j].material.opacity=op;
  const wpp=pxScale()*2*d*Math.tan(THREE.MathUtils.degToRad(cam.fov/2))/innerHeight; // world units per design px here
  for(let j=1;j<4;j++)g.children[j].position.x=g.children[j].userData.dx*FR.FRINGE*wpp;
  const w=wpp*FR.STROKE/2;
  if(Math.abs(w-frameW[n+4])>w*.01){frameW[n+4]=w;const a=g.children[1].geometry.attributes.position,A=a.array,{P,N}=EDGE;
    for(let k=0;k<P.length;k++){A[6*k]=P[k].x-N[k].x*w;A[6*k+1]=P[k].y-N[k].y*w;A[6*k+2]=0;A[6*k+3]=P[k].x+N[k].x*w;A[6*k+4]=P[k].y+N[k].y*w;A[6*k+5]=0}
    a.needsUpdate=true}
});
```

Why the wrap is seamless: when the phase wraps, every frame takes over the level of its neighbour. The level that drops out (-5) has a window far larger than any viewport, and the level that comes in (12) is at 575 units, where its wall is exactly the background colour and its edge starts at zero opacity.

What to look for: near walls are almost black, deep ones turn indigo then blue; the white edge has a cyan fringe on one side and a pink one on the other; as you travel the frames grow and rotate steadily with no jump when the phase wraps. Check at 16:9, at 21:9 and in portrait.

### 4.4 Year gates

Each gate becomes a VCR blue screen that sits in the spiral as the innermost screen.

- `gateCanvas(t)`: 1024 × 768 canvas, clipped to a rounded rect (radius 58). Fill `#1d2bd6`, then an 8px `#f4f4ec` outline just inside the edge. Draw the year centred in VT323, starting at 420px and shrinking to fit 78% of the width (as the current fit code does): first in black offset by (14, 14), then in `#f4f4ec`.
- Mesh: `PlaneGeometry(80,60)`, material `{map, transparent:true, fog:false, depthWrite:false}`.
- The real position is still `zOf(yd)-6`: `sceneZ()` stores it in `g.userData.z`. The distance-based opacity rule in `frame()` stays as it is and uses the **real** distance `d = cz - g.userData.z` (and the previous gate's real distance).
- Keep the next year's blue screen as the innermost screen: draw each gate at `dd = min(d, FR.GATE_MAX)` (235 units) from the camera, `g.position.z = cz - dd`. Cards deeper than that are hidden behind it, as in the reference.
- Roll it by the drawn distance: `if(dd>1) g.rotation.z=spiralRoll(dd,FR.D0)`.

### 4.5 Cards and pictures

`cardCanvas(e)` stays 400 × 300 on the 9 × 6.75 plane. New drawing, in order:

1. Clip to the rounded rect (radius 20). Fill `#0a0b1a`.
2. Picture area (top 186px): `placeholder(x,e,400,186)`, rewritten as a murky video still: the category colour at 30% alpha over the black, plus four to six faint "tape noise" dashes (`rgba(244,244,236,.3)`, 6px tall, 60 to 220px wide) at seeded random spots. Keep it seeded from `hash(e.id)`.
3. Category stripe: solid category colour, 28px tall, across the top.
4. Date: `osd(e)` in `44px VT323`, `#f4f4ec`, baseline at (22, 84), with a black copy offset by (3, 3) underneath.
5. Title: `e.title.toUpperCase()` in `48px VT323`, `#f4f4ec`, `wrap(x, …, 356, 2)`, baselines at y = 236 and 280, x = 22.
6. After `restore()`, a 6px `#f4f4ec` border just inside the card edge. Remove the old 6px colour rule at y = 186.

New `freezeFrame(x,e,W,H)` for the panel picture (`open()` calls it at 800 × 472 in place of `placeholder`): rounded clip; fill the category colour mixed toward `#0a0b1a` (about 45% colour); three nested rounded-rect outlines in `#f4f4ec` at 35% alpha, tilted -3°, 1° and 5°; scanlines (a 1.5px line every 4px, black at 35%); then OSD text in VT323 with a black offset copy: `PAUSE` and two bars top left, `VISUAL TO COME` centred, `osd(e)` bottom left. This replaces the "Visual to come" caption under the picture. When events gain real images, draw the image first and keep the scanlines and the date.

Card behaviour:

- Roll each live card with the spiral, every frame, after its `lookAt`: `const d=cz-m.position.z; if(d>1) m.rotateZ(THREE.MathUtils.degToRad(Math.max(-12,Math.min(8,FR.TILT-FR.TWIST*Math.log(d/22.2)/Math.log(FR.G)))))`. The selected card ends up about 3° off level at its resting distance, as in the reference. That means calling `lookAt` per frame for live cards; there are few enough.
- Dimming of unselected cards while one is open: darken, don't fade, so walls never show through a card. Opacity stays `e.alpha`; ease `e.dim` toward 0.55 and set `material.color.setScalar(e.dim)`.
- `selFrame` texture (560 × 440, same plane): no glow. A 8px `#ffe94a` rounded-rect stroke on the card outline (`rr(x,48,48,464,344,22)`), plus four white viewfinder corner brackets outside it: L shapes with 56px arms, 8px thick, `#f4f4ec`, on the corners of the rect (18, 18, 524, 404). Keep the gentle pulse. Draw it just **in front of** the card (`translateZ(+.02)`, renderOrder above the card) so the yellow stroke covers the card's white border.

## 5. Small screens and accessibility

- Under 700px: the panel stays a bottom sheet; bars go to two rows of four (48px tall, 19px text, so long names fit); the controls row wraps as it does now.
- Hit targets stay at 44px or more. Focus rings are yellow and visible on blue, black and the label.
- Colours in the tables above meet 4.5:1 for their text. Do not put white text on the red or magenta bars, or dark text on the blue one.
- Under reduced motion: no tracking-band jitter, no selection pulse. The spiral only moves when the user travels, so it stays.

## 6. Housekeeping

- Replace the `:root` variables with the tokens in section 2; set `body` font to VT323 20px.
- Update the `claude:search` meta description: the style sentence should describe a VHS home-video look (video-feedback tunnel, VCR on-screen display, colour-bar filters, tape-label details) instead of synthwave and Memphis.

## 7. Acceptance checklist

1. The page loads with no console errors, and the first cards draw in VT323, not a fallback face.
2. The tunnel reads as screens inside screens; it flows smoothly in both directions with no pop at the wrap, at 16:9, 21:9 and portrait.
3. No card is ever cut by a wall. Hover, click-to-open, selection brackets and fly-to all work.
4. Each year arrives as a blue screen with the year on it and fades as you pass, one gate visible at a time.
5. The eight colour bars toggle categories, the tunnel re-lays out as before, and an off bar is clearly off but still shows its colour.
6. The scrubber seeks by pointer and keys; the current year and its bars are yellow; the playhead is red.
7. The status line shows PLAY, PAUSE and STOP in the right states; Space still toggles.
8. Search opens as a blue OSD menu; Enter and click open the event.
9. The panel shows tape number, freeze-frame, title, date, category, notes and a working source link; Earlier and Later step; `#event-id` links still open the right event.
10. Phone width: bottom sheet, bars in two rows, nothing overflowing sideways.
11. Reduced motion: no jitter or pulse. Keyboard: every control reachable with a visible focus ring.
12. Frame rate is no worse than before.

## 8. Decisions baked into the design (flag any you disagree with)

- Category chips are reordered brightest to darkest; the tunnel's own category layout is unchanged.
- The panel now shows each event's text and source, which v0.1 held back as "Content to come".
- Month rings, wall labels, stars and the end-of-decade sun are gone. The date readout and scrubber carry the sense of time; the decade ends on the 1990 blue screen and a STOP status.
- On-screen text is uppercase and dates use VCR format; the tape label keeps normal case and the existing date format.
