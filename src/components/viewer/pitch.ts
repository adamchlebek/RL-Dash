import * as THREE from 'three';
import type { ArenaWallPoint, ArenaWallProfilePoint, ReplayArena } from '@rlrml/player';
import { BOOST_PADS } from '@/lib/field';
import type { Quality } from './look';

/**
 * Our own stadium, built from code: a striped grass pitch with painted lines,
 * glass walls and ceiling, neon goal frames with nets, and stands around it.
 *
 * Only the playing surface's dimensions come from the game, because replays
 * are recorded against them: an 8192 × 10240 floor, 1152 uu corner chamfers,
 * 2044 uu ceiling, a 256 uu floor ramp and a 512 uu ceiling ramp, and goals
 * 1785.5 wide, 642.775 tall and 880 deep. The wall outline and its cross-
 * section come from @rlrml/player's own arena description (arenaWallOutline /
 * arenaWallProfile), the same numbers its camera and physics overlays use,
 * so cars on walls and balls off the crossbar line up with the surfaces.
 *
 * World space is three.js: x across the pitch, y up, z along it (blue goal at
 * z = −5120). A replay's (x, y, z) is three's (x, z, y).
 */

export type ArenaLib = {
    STANDARD_SOCCAR_ARENA: ReplayArena;
    arenaWallOutline(arena: ReplayArena, segmentsPerJoint?: number): ArenaWallPoint[];
    arenaWallProfile(arena: ReplayArena, segmentsPerCurve?: number): ArenaWallProfilePoint[];
};

export const PITCH_TEAM = [0x2f7dff, 0xff8424] as const;

const HALF_L = 5120;
const GOAL_HW = 892.755;
const GOAL_H = 642.775;
const GOAL_D = 880;
const CEILING = 2044;
const FLOOR_RAMP = 256;
/** The floor texture runs past both back walls to cover the goal floors. */
const Z_EXT = HALF_L + GOAL_D + 120;
/** Painted boundary line, measured in from the foot of the wall. */
const BOUNDARY_INSET = 330;

type Edge = { x: number; z: number; nx: number; nz: number; s: number };

const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;

/** The wall's foot, as a closed loop of points every ≤ 300 uu, with posts as exact vertices. */
function perimeter(lib: ArenaLib): Edge[] {
    const raw = lib.arenaWallOutline(lib.STANDARD_SOCCAR_ARENA, 10);
    const out: Edge[] = [];
    let s = 0;
    for (let i = 0; i < raw.length; i++) {
        const a = raw[i]!;
        const b = raw[(i + 1) % raw.length]!;
        const [ax, az] = a.point;
        const [bx, bz] = b.point;
        const len = Math.hypot(bx - ax, bz - az);
        const cuts = new Set<number>();
        const steps = Math.max(1, Math.ceil(len / 300));
        for (let k = 0; k < steps; k++) cuts.add(k / steps);
        // On a back wall, split exactly at the goal posts so the mouth cut-out is clean.
        if (Math.abs(Math.abs(az) - HALF_L) < 1 && Math.abs(Math.abs(bz) - HALF_L) < 1) {
            for (const px of [-GOAL_HW, GOAL_HW]) {
                const t = (px - ax) / (bx - ax || 1e-9);
                if (t > 1e-4 && t < 1 - 1e-4) cuts.add(t);
            }
        }
        for (const t of [...cuts].sort((p, q) => p - q)) {
            const nx = lerp(a.normal[0], b.normal[0], t);
            const nz = lerp(a.normal[1], b.normal[1], t);
            const nl = Math.hypot(nx, nz) || 1;
            out.push({
                x: lerp(ax, bx, t),
                z: lerp(az, bz, t),
                nx: nx / nl,
                nz: nz / nl,
                s: s + len * t
            });
        }
        s += len;
    }
    // Close the loop with the first point repeated at the full length, for UVs.
    out.push({ ...out[0]!, s });
    return out;
}

/** Floor-to-ceiling cross-section, with extra rows at the crossbar height. */
function profile(lib: ArenaLib): ArenaWallProfilePoint[] {
    const p = lib.arenaWallProfile(lib.STANDARD_SOCCAR_ARENA, 8);
    const out: ArenaWallProfilePoint[] = [];
    for (let i = 0; i < p.length; i++) {
        out.push(p[i]!);
        const next = p[i + 1];
        if (next && next.z - p[i]!.z > 400) {
            for (const z of [GOAL_H, 1100]) if (z > p[i]!.z && z < next.z) out.push({ inset: 0, z });
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Floor
// ---------------------------------------------------------------------------

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')!];
}

/** A cloudy value-noise canvas: random cells, upscaled smoothly. */
function cloud(cells: [number, number], seed: number): HTMLCanvasElement {
    const [c, g] = makeCanvas(cells[0], cells[1]);
    const img = g.createImageData(cells[0], cells[1]);
    let r = seed;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.floor(rnd() * 255);
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
}

function hexCss(hex: number, a: number): string {
    return `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${a})`;
}

function drawFloor(w: number, edges: Edge[]): HTMLCanvasElement {
    const h = Math.round((w * (2 * Z_EXT)) / 8192);
    const [c, g] = makeCanvas(w, h);
    const k = w / 8192;
    const X = (x: number) => (x + 4096) * k;
    const Y = (z: number) => (z + Z_EXT) * k;

    // Grass with mowed bands across the pitch.
    g.fillStyle = '#2f6a22';
    g.fillRect(0, 0, w, h);
    const band = 640;
    for (let z = -HALF_L, i = 0; z < HALF_L; z += band, i++) {
        g.fillStyle = i % 2 ? '#2e6921' : '#3b7d2b';
        g.fillRect(0, Y(z), w, band * k + 1);
    }
    // Faint lengthwise passes of the mower, so the bands read as cut grass.
    g.globalAlpha = 0.05;
    for (let x = -4096, i = 0; x < 4096; x += 1024, i++) {
        g.fillStyle = i % 2 ? '#ffffff' : '#000000';
        g.fillRect(X(x), 0, 1024 * k, h);
    }
    // Wear and patchiness at two scales.
    g.imageSmoothingEnabled = true;
    g.globalCompositeOperation = 'overlay';
    g.globalAlpha = 0.1;
    g.drawImage(cloud([24, 32], 7), 0, 0, w, h);
    g.globalAlpha = 0.08;
    g.drawImage(cloud([160, 210], 3), 0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;

    // Each side's half washed in its team colour, strongest by its goal.
    for (const [team, sign] of [
        [0, -1],
        [1, 1]
    ] as const) {
        const grad = g.createLinearGradient(0, Y(sign * HALF_L), 0, Y(sign * 600));
        grad.addColorStop(0, hexCss(PITCH_TEAM[team], 0.34));
        grad.addColorStop(0.45, hexCss(PITCH_TEAM[team], 0.14));
        grad.addColorStop(1, hexCss(PITCH_TEAM[team], 0));
        g.fillStyle = grad;
        const [y0, y1] = [Y(sign * HALF_L), Y(sign * 600)].sort((a, b) => a - b);
        g.fillRect(0, y0!, w, y1! - y0!);
        // The goal floor: darker turf in the team colour.
        g.fillStyle = '#21471a';
        const gz0 = Y(sign > 0 ? HALF_L : -Z_EXT);
        g.fillRect(X(-GOAL_HW - 40), gz0, (2 * GOAL_HW + 80) * k, (Z_EXT - HALF_L) * k);
        g.fillStyle = hexCss(PITCH_TEAM[team], 0.38);
        g.fillRect(X(-GOAL_HW - 40), gz0, (2 * GOAL_HW + 80) * k, (Z_EXT - HALF_L) * k);
    }

    // Painted lines.
    const line = (width: number, alpha = 0.9) => {
        g.strokeStyle = `rgba(255,255,255,${alpha})`;
        g.lineWidth = Math.max(1.5, width * k);
        g.lineCap = 'butt';
        g.lineJoin = 'round';
    };
    // Boundary, following the wall's foot (chamfered corners included).
    line(26);
    g.beginPath();
    edges.forEach((e, i) => {
        const x = X(e.x - e.nx * BOUNDARY_INSET);
        const y = Y(e.z - e.nz * BOUNDARY_INSET);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
    });
    g.closePath();
    g.stroke();
    // Halfway line, centre circle and spot.
    const inner = 4096 - BOUNDARY_INSET;
    g.beginPath();
    g.moveTo(X(-inner), Y(0));
    g.lineTo(X(inner), Y(0));
    g.stroke();
    g.beginPath();
    g.arc(X(0), Y(0), 900 * k, 0, Math.PI * 2);
    g.stroke();
    line(14, 0.55);
    g.beginPath();
    g.arc(X(0), Y(0), 1300 * k, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath();
    g.arc(X(0), Y(0), 46 * k, 0, Math.PI * 2);
    g.fill();

    // Each end: an outer and inner box, a spot, and an arc facing midfield.
    for (const sign of [-1, 1]) {
        const back = sign * (HALF_L - BOUNDARY_INSET);
        const box = (hw: number, depth: number) => {
            const front = sign * (HALF_L - depth);
            g.beginPath();
            g.moveTo(X(-hw), Y(back));
            g.lineTo(X(-hw), Y(front));
            g.lineTo(X(hw), Y(front));
            g.lineTo(X(hw), Y(back));
            g.stroke();
        };
        line(24);
        box(2000, 1700);
        box(1150, 760);
        const spot = sign * (HALF_L - 1250);
        g.beginPath();
        g.arc(X(0), Y(spot), 36 * k, 0, Math.PI * 2);
        g.fill();
        const front = sign * (HALF_L - 1700);
        g.beginPath();
        if (sign < 0) g.arc(X(0), Y(front), 620 * k, 0.12 * Math.PI, 0.88 * Math.PI);
        else g.arc(X(0), Y(front), 620 * k, 1.12 * Math.PI, 1.88 * Math.PI);
        g.stroke();
        // The goal line between the posts.
        g.strokeStyle = 'rgba(255,255,255,0.95)';
        g.lineWidth = 34 * k;
        g.beginPath();
        g.moveTo(X(-GOAL_HW), Y(sign * HALF_L));
        g.lineTo(X(GOAL_HW), Y(sign * HALF_L));
        g.stroke();
    }

    // Boost pad rings: a ring round every small pad, a double ring round the big ones.
    for (const p of BOOST_PADS) {
        if (p.big) {
            line(18, 0.75);
            g.beginPath();
            g.arc(X(p.x), Y(p.y), 300 * k, 0, Math.PI * 2);
            g.stroke();
            line(9, 0.45);
            g.setLineDash([40 * k, 30 * k]);
            g.beginPath();
            g.arc(X(p.x), Y(p.y), 370 * k, 0, Math.PI * 2);
            g.stroke();
            g.setLineDash([]);
        } else {
            line(12, 0.6);
            g.beginPath();
            g.arc(X(p.x), Y(p.y), 190 * k, 0, Math.PI * 2);
            g.stroke();
        }
    }
    return c;
}

/** Fine grass grain, tiled at close range so the turf isn't smooth up close. */
function grainTexture(): THREE.CanvasTexture {
    const n = 256;
    const [c, g] = makeCanvas(n, n);
    const img = g.createImageData(n, n);
    let r = 11;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < img.data.length; i += 4) {
        // Blades: noise stretched a little along one axis.
        const v = 110 + rnd() * 145;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    g.globalAlpha = 0.5;
    g.drawImage(c, 0, 0, n, n * 3, 0, 0, n, n);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
}

function floorGeometry(edges: Edge[]): THREE.BufferGeometry {
    // Shapes are drawn in (x, −z) so rotating −90° about x lays them face-up.
    const pitch = new THREE.Shape(edges.slice(0, -1).map((e) => new THREE.Vector2(e.x, -e.z)));
    const goals = [-1, 1].map((sign) => {
        const z0 = sign * (HALF_L - 2);
        const z1 = sign * (HALF_L + GOAL_D);
        return new THREE.Shape([
            new THREE.Vector2(-GOAL_HW, -z0),
            new THREE.Vector2(GOAL_HW, -z0),
            new THREE.Vector2(GOAL_HW, -z1),
            new THREE.Vector2(-GOAL_HW, -z1)
        ]);
    });
    const geo = new THREE.ShapeGeometry([pitch, ...goals]);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
        uv[i * 2] = (pos.getX(i) + 4096) / 8192;
        uv[i * 2 + 1] = 1 - (pos.getZ(i) + Z_EXT) / (2 * Z_EXT);
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    // ShapeGeometry winds counter-clockwise in its plane; make sure normals face up.
    geo.computeVertexNormals();
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    return geo;
}

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------

const GRID_GLSL = /* glsl */ `
float gridLine(vec2 uv, float w) {
    vec2 g = abs(fract(uv - 0.5) - 0.5);
    vec2 fw = max(fwidth(uv), vec2(1e-4));
    vec2 l = 1.0 - smoothstep(vec2(w), vec2(w) + fw * 1.5, g);
    // Fade lines that would shimmer at a distance.
    float far = 1.0 - smoothstep(0.08, 0.35, max(fw.x, fw.y));
    return max(l.x, l.y) * far;
}`;

const SURFACE_VERT = /* glsl */ `
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vUv;
void main() {
    #ifdef USE_COLOR
    vColor = color;
    #else
    vColor = vec3(1.0);
    #endif
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** Arena glass: nearly clear head-on, brighter at grazing angles, with thin panel frames. */
function glassMaterial(opts: { ceiling?: boolean } = {}): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: {
            uBase: { value: 0.035 },
            uRim: { value: 0.22 },
            uLine: { value: 0.32 },
            uLineWidth: { value: 0.006 },
            uCeiling: { value: opts.ceiling ? 1 : 0 }
        },
        vertexShader: SURFACE_VERT,
        fragmentShader: /* glsl */ `
uniform float uBase;
uniform float uRim;
uniform float uLine;
uniform float uLineWidth;
uniform float uCeiling;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vUv;
${GRID_GLSL}
void main() {
    vec3 V = normalize(cameraPosition - vWorld);
    float ndv = abs(dot(normalize(vN), V));
    float fres = pow(1.0 - ndv, 3.0);
    float line = gridLine(vUv, uLineWidth);
    float a = uBase + uRim * fres + uLine * line;
    // Glass right in front of the lens (the broadcast camera sits outside a side wall) fades out.
    a *= smoothstep(500.0, 2600.0, distance(cameraPosition, vWorld));
    vec3 col = mix(vColor, vec3(1.0), 0.35 + 0.5 * line);
    // Looking down through the roof (top-down camera): keep it out of the way.
    if (uCeiling > 0.5 && cameraPosition.y > ${CEILING.toFixed(1)}) a *= 0.12;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
    #include <colorspace_fragment>
}`,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexColors: true
    });
}

/** Goal netting: a diamond mesh tinted in the team colour. */
function netMaterial(team: 0 | 1): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(PITCH_TEAM[team]) } },
        vertexShader: SURFACE_VERT,
        fragmentShader: /* glsl */ `
uniform vec3 uColor;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vUv;
${GRID_GLSL}
void main() {
    vec2 q = vec2(vUv.x + vUv.y, vUv.x - vUv.y);
    float line = gridLine(q, 0.07);
    vec3 col = mix(uColor, vec3(1.0), 0.55);
    float a = 0.07 + 0.6 * line;
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
}`,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
    });
}

/** Neon glow shell: bright where the surface faces the camera, fading to its edges. */
function glowMaterial(color: number, strength: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
        vertexShader: SURFACE_VERT,
        fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying vec3 vWorld;
varying vec3 vN;
void main() {
    vec3 V = normalize(cameraPosition - vWorld);
    float ndv = abs(dot(normalize(vN), V));
    gl_FragColor = vec4(uColor * uStrength * pow(ndv, 2.2), 1.0);
    #include <colorspace_fragment>
}`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });
}

// ---------------------------------------------------------------------------
// Walls, ramp, ceiling
// ---------------------------------------------------------------------------

type Grid = { geo: THREE.BufferGeometry };

/**
 * A strip of the wall between two profile rows, all the way round, with the
 * goal mouths cut out of the back walls.
 */
function wallStrip(
    edges: Edge[],
    prof: ArenaWallProfilePoint[],
    from: number,
    to: number,
    color: (x: number, y: number, z: number) => THREE.Color
): Grid {
    const rows = prof.slice(from, to + 1);
    // v runs along the cross-section in uu so panel lines are evenly spaced.
    const vDist: number[] = [0];
    for (let j = 1; j < rows.length; j++)
        vDist.push(
            vDist[j - 1]! +
                Math.hypot(rows[j]!.inset - rows[j - 1]!.inset, rows[j]!.z - rows[j - 1]!.z)
        );
    const base = prof
        .slice(0, from)
        .reduce(
            (acc, p, j, arr) =>
                j === 0 ? acc : acc + Math.hypot(p.inset - arr[j - 1]!.inset, p.z - arr[j - 1]!.z),
            0
        );
    const total = edges[edges.length - 1]!.s;
    const panelsAround = Math.round(total / 1024);
    const cols = edges.length;
    const pos = new Float32Array(cols * rows.length * 3);
    const uv = new Float32Array(cols * rows.length * 2);
    const col = new Float32Array(cols * rows.length * 3);
    for (let i = 0; i < cols; i++) {
        const e = edges[i]!;
        for (let j = 0; j < rows.length; j++) {
            const r = rows[j]!;
            const k = i * rows.length + j;
            const x = e.x - e.nx * r.inset;
            const z = e.z - e.nz * r.inset;
            pos.set([x, r.z, z], k * 3);
            uv.set([(e.s / total) * panelsAround, (base + vDist[j]!) / 512], k * 2);
            const c = color(x, r.z, z);
            col.set([c.r, c.g, c.b], k * 3);
        }
    }
    const idx: number[] = [];
    for (let i = 0; i < cols - 1; i++) {
        const a = edges[i]!;
        const b = edges[i + 1]!;
        const backWall = Math.abs(a.z) > HALF_L - 1 && Math.abs(b.z) > HALF_L - 1;
        const inMouth =
            backWall && Math.abs(a.x) <= GOAL_HW + 0.5 && Math.abs(b.x) <= GOAL_HW + 0.5;
        for (let j = 0; j < rows.length - 1; j++) {
            if (inMouth && rows[j + 1]!.z <= GOAL_H + 0.5) continue;
            const p = i * rows.length + j;
            const q = (i + 1) * rows.length + j;
            idx.push(p, q, p + 1, q, q + 1, p + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return { geo };
}

/** A thin glowing band running round the arena at one height. */
function ribbon(edges: Edge[], inset: number, y0: number, y1: number, tint: (z: number) => THREE.Color, skipMouth: boolean): THREE.BufferGeometry {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    edges.forEach((e, i) => {
        const x = e.x - e.nx * inset;
        const z = e.z - e.nz * inset;
        pos.push(x, y0, z, x, y1, z);
        const c = tint(z);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
        if (i < edges.length - 1) {
            const b = edges[i + 1]!;
            const mouth =
                skipMouth &&
                Math.abs(e.z) > HALF_L - 1 &&
                Math.abs(b.z) > HALF_L - 1 &&
                Math.abs(e.x) <= GOAL_HW + 0.5 &&
                Math.abs(b.x) <= GOAL_HW + 0.5;
            if (!mouth) {
                const p = i * 2;
                idx.push(p, p + 2, p + 1, p + 2, p + 3, p + 1);
            }
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    return geo;
}

function ceilingGeometry(edges: Edge[], inset: number): THREE.BufferGeometry {
    const shape = new THREE.Shape(
        edges.slice(0, -1).map((e) => new THREE.Vector2(e.x - e.nx * inset, -(e.z - e.nz * inset)))
    );
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, CEILING, 0);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = new Float32Array(pos.count * 2);
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
        uv[i * 2] = pos.getX(i) / 1024;
        uv[i * 2 + 1] = pos.getZ(i) / 1024;
        teamTint(pos.getZ(i), c);
        col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
}

const NEUTRAL = new THREE.Color(0.72, 0.8, 0.9);
const BLUE = new THREE.Color(PITCH_TEAM[0]);
const ORANGE = new THREE.Color(PITCH_TEAM[1]);

/** Glass tint: neutral along the sides, each team's colour toward its own end. */
function teamTint(z: number, out = new THREE.Color()): THREE.Color {
    const k = smooth(Math.abs(z), 1800, 5000) * 0.85;
    return out.copy(NEUTRAL).lerp(z < 0 ? BLUE : ORANGE, k);
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

function netGeometry(sign: number): THREE.BufferGeometry {
    const zm = sign * HALF_L;
    const zb = sign * (HALF_L + GOAL_D);
    const quads: [number, number, number][][] = [
        // back
        [
            [-GOAL_HW, 0, zb],
            [GOAL_HW, 0, zb],
            [GOAL_HW, GOAL_H, zb],
            [-GOAL_HW, GOAL_H, zb]
        ],
        // sides
        [
            [-GOAL_HW, 0, zm],
            [-GOAL_HW, 0, zb],
            [-GOAL_HW, GOAL_H, zb],
            [-GOAL_HW, GOAL_H, zm]
        ],
        [
            [GOAL_HW, 0, zm],
            [GOAL_HW, 0, zb],
            [GOAL_HW, GOAL_H, zb],
            [GOAL_HW, GOAL_H, zm]
        ],
        // roof
        [
            [-GOAL_HW, GOAL_H, zm],
            [GOAL_HW, GOAL_H, zm],
            [GOAL_HW, GOAL_H, zb],
            [-GOAL_HW, GOAL_H, zb]
        ]
    ];
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const cell = 64;
    quads.forEach((q, n) => {
        for (const [x, y, z] of q) {
            pos.push(x, y, z);
            // Project each face onto its own plane for the mesh pattern.
            if (n === 0) uv.push(x / cell, y / cell);
            else if (n === 3) uv.push(x / cell, z / cell);
            else uv.push(z / cell, y / cell);
        }
        const b = n * 4;
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
}

/** Cylinders between points, merged into one geometry. */
function tubes(segments: [THREE.Vector3, THREE.Vector3][], radius: number, sides: number): THREE.BufferGeometry {
    const parts = segments.map(([a, b]) => {
        const len = a.distanceTo(b);
        const g = new THREE.CylinderGeometry(radius, radius, len + radius * 2, sides, 1, false);
        const m = new THREE.Matrix4().compose(
            a.clone().add(b).multiplyScalar(0.5),
            new THREE.Quaternion().setFromUnitVectors(
                new THREE.Vector3(0, 1, 0),
                b.clone().sub(a).normalize()
            ),
            new THREE.Vector3(1, 1, 1)
        );
        g.applyMatrix4(m);
        return g;
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
}

function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const pos: number[] = [];
    const nrm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let base = 0;
    for (const g of parts) {
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        const n = g.getAttribute('normal') as THREE.BufferAttribute;
        const u = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
        for (let i = 0; i < p.count; i++) {
            pos.push(p.getX(i), p.getY(i), p.getZ(i));
            nrm.push(n.getX(i), n.getY(i), n.getZ(i));
            uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
        }
        const index = g.getIndex();
        if (index) for (let i = 0; i < index.count; i++) idx.push(index.getX(i) + base);
        else for (let i = 0; i < p.count; i++) idx.push(i + base);
        base += p.count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out.setIndex(idx);
    return out;
}

function buildGoal(sign: number, team: 0 | 1, quality: Quality): THREE.Group {
    const group = new THREE.Group();
    group.name = `rldash-goal-${team}`;
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const zm = sign * HALF_L;
    const zb = sign * (HALF_L + GOAL_D);
    const r = 22;
    // The frame sits just outside the mouth so the ball meets the wall edge, as in the replay.
    const mouth: [THREE.Vector3, THREE.Vector3][] = [
        [V(-GOAL_HW - r, 0, zm), V(-GOAL_HW - r, GOAL_H + r, zm)],
        [V(GOAL_HW + r, 0, zm), V(GOAL_HW + r, GOAL_H + r, zm)],
        [V(-GOAL_HW - r, GOAL_H + r, zm), V(GOAL_HW + r, GOAL_H + r, zm)]
    ];
    const box: [THREE.Vector3, THREE.Vector3][] = [
        [V(-GOAL_HW, GOAL_H, zm), V(-GOAL_HW, GOAL_H, zb)],
        [V(GOAL_HW, GOAL_H, zm), V(GOAL_HW, GOAL_H, zb)],
        [V(-GOAL_HW, GOAL_H, zb), V(GOAL_HW, GOAL_H, zb)],
        [V(-GOAL_HW, 0, zb), V(-GOAL_HW, GOAL_H, zb)],
        [V(GOAL_HW, 0, zb), V(GOAL_HW, GOAL_H, zb)],
        [V(-GOAL_HW, 4, zm), V(-GOAL_HW, 4, zb)],
        [V(GOAL_HW, 4, zm), V(GOAL_HW, 4, zb)],
        [V(-GOAL_HW, 4, zb), V(GOAL_HW, 4, zb)]
    ];
    const sides = quality === 'high' ? 14 : 8;
    const hot = new THREE.Color(PITCH_TEAM[team]).lerp(new THREE.Color(0xffffff), 0.45);
    const core = new THREE.Mesh(
        tubes(mouth, r, sides),
        new THREE.MeshBasicMaterial({ color: hot, toneMapped: false })
    );
    const halo = new THREE.Mesh(tubes(mouth, r * 3.2, sides), glowMaterial(PITCH_TEAM[team], 0.9));
    halo.renderOrder = 3;
    const edge = new THREE.Mesh(
        tubes(box, 9, 6),
        new THREE.MeshBasicMaterial({
            color: new THREE.Color(PITCH_TEAM[team]).multiplyScalar(1.4),
            toneMapped: false
        })
    );
    const net = new THREE.Mesh(netGeometry(sign), netMaterial(team));
    net.renderOrder = 2;
    // A soft wash of team light across the back of the net.
    const wash = new THREE.Mesh(
        new THREE.PlaneGeometry(2 * GOAL_HW, GOAL_H),
        new THREE.ShaderMaterial({
            uniforms: { uColor: { value: new THREE.Color(PITCH_TEAM[team]) } },
            vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
            fragmentShader: /* glsl */ `uniform vec3 uColor; varying vec2 vUv;
void main(){ float k = (1.0 - vUv.y) * (1.0 - pow(abs(vUv.x - 0.5) * 2.0, 3.0));
gl_FragColor = vec4(uColor * 0.55 * k, 1.0);
#include <colorspace_fragment>
}`,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide
        })
    );
    wash.position.set(0, GOAL_H / 2, zb - sign * 2);
    group.add(core, halo, edge, net, wash);
    return group;
}

// ---------------------------------------------------------------------------
// Stands
// ---------------------------------------------------------------------------

/**
 * Seat rows with a scattered crowd; tinted per end by vertex colour. Kept low
 * contrast and slightly blurred so it reads as a calm crowd at a distance
 * instead of shimmering confetti; mipmaps plus anisotropic filtering do the rest.
 */
function crowdTexture(quality: Quality, anisotropy: number): THREE.CanvasTexture {
    const w = quality === 'high' ? 512 : 256;
    const rows = 8;
    const [c, g] = makeCanvas(w, w / 2);
    const rowH = c.height / rows;
    let r = 5;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    const shirts = ['#8a8f99', '#4a4f5a', '#56688f', '#9a6a48', '#7d5656', '#8f8460', '#5f7058', '#6c6080', '#a0a3aa', '#4c5a78', '#946450'];
    for (let i = 0; i < rows; i++) {
        const y = i * rowH;
        g.fillStyle = '#2c3038';
        g.fillRect(0, y, w, rowH);
        g.fillStyle = '#353a44';
        g.fillRect(0, y + rowH * 0.55, w, rowH * 0.45);
        const seat = w / 48;
        for (let x = 0; x < w; x += seat) {
            if (rnd() < 0.22) continue;
            g.fillStyle = shirts[Math.floor(rnd() * shirts.length)]!;
            const jitter = (rnd() - 0.5) * seat * 0.3;
            g.fillRect(x + seat * 0.15 + jitter, y + rowH * 0.18, seat * 0.7, rowH * 0.55);
            g.fillStyle = rnd() < 0.5 ? '#9c8270' : '#6e5546';
            g.fillRect(x + seat * 0.3 + jitter, y + rowH * 0.02, seat * 0.4, rowH * 0.22);
        }
    }
    // Soften the seat-by-seat detail.
    const [soft, sg] = makeCanvas(c.width, c.height);
    sg.filter = 'blur(1px)';
    sg.drawImage(c, 0, 0);
    const tex = new THREE.CanvasTexture(soft);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = anisotropy;
    return tex;
}

/** Arena boards: dark panels with a lit stripe, no branding. */
function boardTexture(): THREE.CanvasTexture {
    const [c, g] = makeCanvas(256, 64);
    const grad = g.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, '#1a1e26');
    grad.addColorStop(1, '#0d1015');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(0, 40, 256, 4);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    for (let x = 0; x < 256; x += 32) {
        g.beginPath();
        g.moveTo(x, 12);
        g.lineTo(x + 14, 24);
        g.lineTo(x, 36);
        g.lineTo(x + 6, 36);
        g.lineTo(x + 20, 24);
        g.lineTo(x + 6, 12);
        g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

/**
 * A ring built by sweeping a 2D section (distance out from the wall, height)
 * round the arena. `v` per section point lets textures tile across it.
 */
function sweep(edges: Edge[], section: { d: number; y: number; v: number }[], uScale: number, tintAmt: number): THREE.BufferGeometry {
    // Coarser than the walls: stands don't need every 300 uu.
    const ring = edges.filter((_, i) => i % 2 === 0 || i === edges.length - 1);
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const total = ring[ring.length - 1]!.s;
    const c = new THREE.Color();
    for (const e of ring) {
        for (const p of section) {
            const x = e.x + e.nx * p.d;
            const z = e.z + e.nz * p.d;
            pos.push(x, p.y, z);
            uv.push((e.s / total) * Math.round(total / uScale), p.v);
            const k = smooth(Math.abs(z), 3000, 6500) * tintAmt;
            c.setRGB(1, 1, 1).lerp(z < 0 ? BLUE : ORANGE, k);
            col.push(c.r, c.g, c.b);
        }
    }
    const n = section.length;
    for (let i = 0; i < ring.length - 1; i++)
        for (let j = 0; j < n - 1; j++) {
            const a = i * n + j;
            const b = (i + 1) * n + j;
            idx.push(a, a + 1, b, b, a + 1, b + 1);
        }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    // Face every surface toward the pitch. Drawn single-sided, the stands then
    // vanish from behind, so a free camera parked outside them still sees the game.
    const a = new THREE.Vector3(pos[0], pos[1], pos[2]);
    const b = new THREE.Vector3(pos[3], pos[4], pos[5]);
    const c2 = new THREE.Vector3(pos[n * 3], pos[n * 3 + 1], pos[n * 3 + 2]);
    const face = b.clone().sub(a).cross(c2.clone().sub(a));
    const e0 = ring[0]!;
    const toward = new THREE.Vector3(-e0.nx, 0.6, -e0.nz);
    if (face.dot(toward) < 0)
        for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
}

function buildStands(edges: Edge[], quality: Quality, anisotropy: number): THREE.Group {
    const group = new THREE.Group();
    group.name = 'rldash-stands';
    const crowd = crowdTexture(quality, anisotropy);
    // Apron: the concourse floor between the glass and the boards.
    const apron = new THREE.Mesh(
        sweep(edges, [
            { d: -2, y: -1, v: 0 },
            { d: 1500, y: -1, v: 1 }
        ], 1024, 0),
        new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.85, metalness: 0.1 })
    );
    apron.receiveShadow = quality === 'high';
    const boardsTex = boardTexture();
    const boards = new THREE.Mesh(
        sweep(edges, [
            { d: 1500, y: 0, v: 0 },
            { d: 1500, y: 360, v: 1 }
        ], 900, 0.9),
        new THREE.MeshBasicMaterial({ map: boardsTex, vertexColors: true })
    );
    // Lower and upper tiers, each a slope of seat rows; v counts rows of 8.
    const tier = (d0: number, y0: number, d1: number, y1: number) =>
        [
            { d: d0, y: y0, v: 0 },
            { d: d1, y: y1, v: Math.round(Math.hypot(d1 - d0, y1 - y0) / 110 / 8) }
        ];
    const seats = new THREE.MeshLambertMaterial({ map: crowd, vertexColors: true });
    const lower = new THREE.Mesh(sweep(edges, tier(1650, 420, 4300, 2150), 420, 0.55), seats);
    const upper = new THREE.Mesh(sweep(edges, tier(4500, 2650, 6600, 3850), 420, 0.55), seats);
    const concrete = new THREE.MeshLambertMaterial({ color: 0x3a4049 });
    const piece = (pts: [number, number][]) =>
        new THREE.Mesh(
            sweep(edges, pts.map(([d, y]) => ({ d, y, v: 0 })), 1024, 0),
            concrete
        );
    const walls = new THREE.Group();
    walls.add(
        piece([
            [1500, 360],
            [1650, 420]
        ]),
        piece([
            [4300, 2150],
            [4300, 2450],
            [4500, 2650]
        ]),
        piece([
            [6600, 3850],
            [6600, 4350],
            [5400, 4700]
        ])
    );
    // A bright fascia between the tiers and lights along the roof edge.
    const fascia = new THREE.Mesh(
        sweep(edges, [
            { d: 4302, y: 2200, v: 0 },
            { d: 4302, y: 2400, v: 1 }
        ], 900, 1),
        new THREE.MeshBasicMaterial({ map: boardsTex, vertexColors: true })
    );
    const lights = new THREE.Mesh(
        sweep(edges, [
            { d: 5380, y: 4660, v: 0 },
            { d: 5420, y: 4690, v: 1 }
        ], 400, 0),
        new THREE.MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false })
    );
    group.add(apron, boards, lower, upper, walls, fascia, lights);
    group.userData.textures = [crowd, boardsTex];
    return group;
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

export type Pitch = {
    group: THREE.Group;
    setQuality(q: Quality): void;
    dispose(): void;
};

export function buildPitch(lib: ArenaLib, renderer: THREE.WebGLRenderer, quality: Quality): Pitch {
    const group = new THREE.Group();
    group.name = 'rldash-pitch';
    const edges = perimeter(lib);
    const prof = profile(lib);

    // Floor.
    const grain = grainTexture();
    const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 });
    floorMat.onBeforeCompile = (shader) => {
        shader.uniforms.uGrain = { value: grain };
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform sampler2D uGrain;')
            .replace(
                '#include <map_fragment>',
                `#include <map_fragment>
#ifdef USE_MAP
{
    // About one tile every 90 uu across, 120 along the pitch.
    float g1 = texture2D(uGrain, vMapUv * vec2(91.0, 100.0)).r;
    float g2 = texture2D(uGrain, vMapUv * vec2(13.0, 17.0)).r;
    diffuseColor.rgb *= mix(0.8, 1.14, g1) * mix(0.93, 1.05, g2);
}
#endif`
            );
    };
    const floor = new THREE.Mesh(floorGeometry(edges), floorMat);
    floor.name = 'rldash-floor';
    floor.receiveShadow = true;
    let floorTex: THREE.CanvasTexture | null = null;
    const paintFloor = (q: Quality) => {
        floorTex?.dispose();
        floorTex = new THREE.CanvasTexture(drawFloor(q === 'high' ? 2048 : 1024, edges));
        floorTex.colorSpace = THREE.SRGBColorSpace;
        floorTex.anisotropy = Math.min(q === 'high' ? 16 : 4, renderer.capabilities.getMaxAnisotropy());
        floorTex.generateMipmaps = true;
        floorTex.minFilter = THREE.LinearMipmapLinearFilter;
        floorMat.map = floorTex;
        floorMat.needsUpdate = true;
    };
    paintFloor(quality);

    // Floor ramp: an opaque dark band, team-tinted at the ends.
    const rampEnd = prof.findIndex((p) => p.z >= FLOOR_RAMP - 0.5);
    const rampColor = (_x: number, y: number, z: number) => {
        const c = new THREE.Color(0x283039);
        const t = smooth(Math.abs(z), 2500, 5100) * 0.55;
        c.lerp(z < 0 ? BLUE : ORANGE, t);
        return c.multiplyScalar(0.8 + (y / FLOOR_RAMP) * 0.4);
    };
    const ramp = new THREE.Mesh(
        wallStrip(edges, prof, 0, rampEnd, rampColor).geo,
        new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.55,
            metalness: 0.25,
            side: THREE.DoubleSide
        })
    );
    ramp.receiveShadow = true;
    ramp.name = 'rldash-ramp';

    // Glass from the top of the ramp up over the ceiling curve.
    const glass = new THREE.Mesh(
        wallStrip(edges, prof, rampEnd, prof.length - 1, (_x, _y, z) => teamTint(z)).geo,
        glassMaterial()
    );
    glass.renderOrder = 5;
    glass.name = 'rldash-glass';
    const ceiling = new THREE.Mesh(
        ceilingGeometry(edges, prof[prof.length - 1]!.inset),
        glassMaterial({ ceiling: true })
    );
    ceiling.renderOrder = 5;

    // Lit trims: along the top of the ramp, and where the walls turn into the roof.
    const trimTint = (z: number) => {
        const c = teamTint(z).clone();
        return c.lerp(new THREE.Color(0xffffff), 0.25);
    };
    const rampTop = prof[rampEnd]!;
    const trims = new THREE.Mesh(
        mergeColored([
            ribbon(edges, rampTop.inset + 2, rampTop.z - 6, rampTop.z + 10, trimTint, true),
            ribbon(edges, 2, 1500, 1516, (z) => teamTint(z).clone().multiplyScalar(0.7), false)
        ]),
        new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide })
    );

    const goals = [buildGoal(-1, 0, quality), buildGoal(1, 1, quality)];
    const stands = buildStands(
        edges,
        quality,
        Math.min(quality === 'high' ? 8 : 2, renderer.capabilities.getMaxAnisotropy())
    );
    group.add(floor, ramp, glass, ceiling, trims, ...goals, stands);

    return {
        group,
        setQuality(q) {
            paintFloor(q);
            const sh = q === 'high';
            floor.receiveShadow = true;
            ramp.receiveShadow = sh;
        },
        dispose() {
            group.removeFromParent();
            const tex = new Set<THREE.Texture>([grain]);
            if (floorTex) tex.add(floorTex);
            for (const t of stands.userData.textures as THREE.Texture[]) tex.add(t);
            group.traverse((o) => {
                const m = o as THREE.Mesh;
                if (!m.isMesh) return;
                m.geometry.dispose();
                (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
            });
            tex.forEach((t) => t.dispose());
        }
    };
}

function mergeColored(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    let base = 0;
    for (const g of parts) {
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        const c = g.getAttribute('color') as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) {
            pos.push(p.getX(i), p.getY(i), p.getZ(i));
            col.push(c.getX(i), c.getY(i), c.getZ(i));
        }
        const index = g.getIndex()!;
        for (let i = 0; i < index.count; i++) idx.push(index.getX(i) + base);
        base += p.count;
        g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    out.setIndex(idx);
    return out;
}
