import * as THREE from 'three';
import type { PlayerPlugin, PlayerPluginContext, PlayerRenderContext } from '@rlrml/player';
import type { Quality } from './look';
import { PITCH_TEAM } from './pitch';
import { burstStyle, type BurstStyle } from './cosmetics';

/**
 * Our own effects, drawn in place of the player's: boost flames and exhaust in
 * each player's colour, thin supersonic streaks, demolition explosions and a
 * goal burst, plus a short camera shake for the cameras close to the action.
 *
 * Effects run on the replay clock: they freeze when paused, speed up with the
 * playback rate, and clear when you seek.
 */

export type CarColors = { boost: number; trail: number };

export type EffectsOptions = {
    demos: { time: number; victimId: string; team: number }[];
    /** Keyed by the replay's player name. */
    colors: Map<string, CarColors>;
    quality: () => Quality;
    /** Whether the current camera is one that should shake (follow and broadcast cams). */
    shakes: () => boolean;
};

export type Effects = PlayerPlugin & {
    /** A goal at the ball's last position, in the scoring team's colour. */
    goal(team: number, explosion: string | null): void;
};

const SUPERSONIC = 2200;
/** Goal burst size relative to the first pass, and its widest ring at that size. */
const GOAL_K = 0.38;
const GOAL_MAX_R = GOAL_K * 3700;
const TEAM_FLAME = [0x48a4ff, 0xff8a2a] as const;
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Particles: one Points draw call per blend mode for every effect in the scene.
// ---------------------------------------------------------------------------

type Spawn = {
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    color: THREE.Color;
    life: number;
    size: [number, number];
    alpha: number;
    gravity?: number;
    drag?: number;
};

class Particles {
    readonly points: THREE.Points;
    private readonly max: number;
    private readonly pos: Float32Array;
    private readonly col: Float32Array;
    private readonly size: Float32Array;
    private readonly alpha: Float32Array;
    private readonly vel: Float32Array;
    private readonly life: Float32Array;
    private readonly maxLife: Float32Array;
    private readonly s0: Float32Array;
    private readonly s1: Float32Array;
    private readonly a0: Float32Array;
    private readonly grav: Float32Array;
    private readonly drag: Float32Array;
    private next = 0;
    private live = 0;

    constructor(max: number, smoke: boolean) {
        this.max = max;
        this.pos = new Float32Array(max * 3);
        this.col = new Float32Array(max * 3);
        this.size = new Float32Array(max);
        this.alpha = new Float32Array(max);
        this.vel = new Float32Array(max * 3);
        this.life = new Float32Array(max);
        this.maxLife = new Float32Array(max);
        this.s0 = new Float32Array(max);
        this.s1 = new Float32Array(max);
        this.a0 = new Float32Array(max);
        this.grav = new Float32Array(max);
        this.drag = new Float32Array(max);
        const geo = new THREE.BufferGeometry();
        const dyn = (a: Float32Array, n: number) =>
            new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', dyn(this.pos, 3));
        geo.setAttribute('aColor', dyn(this.col, 3));
        geo.setAttribute('aSize', dyn(this.size, 1));
        geo.setAttribute('aAlpha', dyn(this.alpha, 1));
        const mat = new THREE.ShaderMaterial({
            uniforms: { uScale: { value: 800 } },
            vertexShader: /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aAlpha <= 0.0 ? 0.0 : min(aSize * uScale / max(1.0, -mv.z), 512.0);
    gl_Position = projectionMatrix * mv;
}`,
            fragmentShader: smoke
                ? /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float a = pow(1.0 - d * d, 1.6) * vAlpha;
    gl_FragColor = vec4(vColor, a);
    #include <colorspace_fragment>
}`
                : /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float glow = pow(1.0 - d, 1.8);
    vec3 c = mix(vColor, vec3(1.0), pow(1.0 - d, 6.0) * 0.8);
    gl_FragColor = vec4(c * glow * vAlpha, 1.0);
    #include <colorspace_fragment>
}`,
            transparent: true,
            depthWrite: false,
            blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending
        });
        this.points = new THREE.Points(geo, mat);
        this.points.frustumCulled = false;
        this.points.renderOrder = smoke ? 7 : 8;
    }

    spawn(p: Spawn): void {
        const i = this.next;
        this.next = (this.next + 1) % this.max;
        if (this.life[i]! <= 0) this.live++;
        this.pos.set([p.pos.x, p.pos.y, p.pos.z], i * 3);
        this.vel.set([p.vel.x, p.vel.y, p.vel.z], i * 3);
        this.col.set([p.color.r, p.color.g, p.color.b], i * 3);
        this.maxLife[i] = p.life;
        this.life[i] = p.life;
        this.s0[i] = p.size[0];
        this.s1[i] = p.size[1];
        this.size[i] = p.size[0];
        this.a0[i] = p.alpha;
        this.alpha[i] = p.alpha;
        this.grav[i] = p.gravity ?? 0;
        this.drag[i] = p.drag ?? 0;
    }

    update(dt: number, scale: number): void {
        (this.points.material as THREE.ShaderMaterial).uniforms.uScale!.value = scale;
        if (this.live === 0 || dt <= 0) return;
        let live = 0;
        for (let i = 0; i < this.max; i++) {
            if (this.life[i]! <= 0) continue;
            const l = (this.life[i]! -= dt);
            if (l <= 0) {
                this.alpha[i] = 0;
                continue;
            }
            live++;
            const k = 1 - l / this.maxLife[i]!;
            const d = Math.exp(-this.drag[i]! * dt);
            const j = i * 3;
            this.vel[j]! *= d;
            this.vel[j + 2]! *= d;
            this.vel[j + 1] = this.vel[j + 1]! * d + this.grav[i]! * dt;
            this.pos[j] = this.pos[j]! + this.vel[j]! * dt;
            this.pos[j + 1] = this.pos[j + 1]! + this.vel[j + 1]! * dt;
            this.pos[j + 2] = this.pos[j + 2]! + this.vel[j + 2]! * dt;
            if (this.pos[j + 1]! < 4) {
                this.pos[j + 1] = 4;
                this.vel[j + 1] = Math.abs(this.vel[j + 1]!) * 0.3;
            }
            this.size[i] = this.s0[i]! + (this.s1[i]! - this.s0[i]!) * k;
            this.alpha[i] = this.a0[i]! * (1 - k) * Math.min(1, k * 12 + 0.25);
        }
        this.live = live;
        const g = this.points.geometry;
        for (const n of ['position', 'aColor', 'aSize', 'aAlpha']) g.getAttribute(n).needsUpdate = true;
    }

    clear(): void {
        this.life.fill(0);
        this.alpha.fill(0);
        this.live = 0;
        this.points.geometry.getAttribute('aAlpha').needsUpdate = true;
    }

    dispose(): void {
        this.points.removeFromParent();
        this.points.geometry.dispose();
        (this.points.material as THREE.Material).dispose();
    }
}

// ---------------------------------------------------------------------------
// Shared burst pieces
// ---------------------------------------------------------------------------

const VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vWorld;
varying vec2 vUv;
void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** Fireball: bright in the middle, soft at the edge. */
function ballMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } },
        vertexShader: VERT,
        fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec3 vN;
varying vec3 vWorld;
void main() {
    float ndv = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
    vec3 c = mix(uColor, vec3(1.0), pow(ndv, 6.0) * 0.4);
    gl_FragColor = vec4(c * uAlpha * pow(ndv, 1.5), 1.0);
    #include <colorspace_fragment>
}`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });
}

/** Expanding shell: only its rim shows. */
function shellMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } },
        vertexShader: VERT,
        fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec3 vN;
varying vec3 vWorld;
void main() {
    float ndv = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
    float rim = pow(1.0 - ndv, 2.2);
    gl_FragColor = vec4(uColor * uAlpha * (rim * 1.2 + 0.015), 1.0);
    #include <colorspace_fragment>
}`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
    });
}

/** A shockwave ring with a hot leading edge and a soft trailing fade. */
function ringMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } },
        vertexShader: /* glsl */ `
varying float vR;
void main() {
    vR = length(position.xy);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
        fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vR;
void main() {
    float edge = smoothstep(0.8, 0.965, vR) * (1.0 - smoothstep(0.965, 1.0, vR));
    vec3 c = mix(uColor, vec3(1.0), smoothstep(0.92, 0.97, vR) * 0.35);
    gl_FragColor = vec4(c * edge * uAlpha, 1.0);
    #include <colorspace_fragment>
}`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
    });
}

type Uniformed = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

const setU = (m: Uniformed, color: THREE.Color | null, alpha: number, cam?: THREE.Camera) => {
    if (color) m.material.uniforms.uColor!.value.copy(color);
    // A sphere that swallows the camera would wash out the whole frame: thin it as we get inside.
    if (cam) {
        const r = m.scale.x * m.parent!.scale.x;
        const d = cam.position.distanceTo(m.parent!.position);
        alpha *= THREE.MathUtils.clamp((d - r * 0.7) / (r * 0.8), 0.0, 1);
    }
    m.material.uniforms.uAlpha!.value = Math.max(0, alpha);
    m.visible = alpha > 0.001;
};

const easeOut = (k: number, p = 3) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), p);

/** One reusable explosion rig: a flash, a fireball, a shell and three rings. */
class Rig {
    readonly group = new THREE.Group();
    readonly flash: Uniformed;
    readonly fire: Uniformed;
    readonly shell: Uniformed;
    readonly ground: Uniformed;
    readonly face: Uniformed;
    readonly extra: Uniformed;
    busy = false;

    constructor(sphere: THREE.BufferGeometry, ring: THREE.BufferGeometry) {
        this.flash = new THREE.Mesh(sphere, ballMaterial());
        this.fire = new THREE.Mesh(sphere, ballMaterial());
        this.shell = new THREE.Mesh(sphere, shellMaterial());
        this.ground = new THREE.Mesh(ring, ringMaterial());
        this.ground.rotation.x = -Math.PI / 2;
        this.face = new THREE.Mesh(ring, ringMaterial());
        this.extra = new THREE.Mesh(ring, ringMaterial());
        for (const m of [this.flash, this.fire, this.shell, this.ground, this.face, this.extra]) {
            m.frustumCulled = false;
            m.renderOrder = 9;
            m.visible = false;
            this.group.add(m);
        }
        this.group.visible = false;
    }

    hide(): void {
        this.busy = false;
        this.group.visible = false;
    }

    dispose(): void {
        this.group.removeFromParent();
        this.group.traverse((o) => ((o as Uniformed).material as THREE.Material | undefined)?.dispose());
    }
}

type Burst = {
    kind: 'goal' | 'demo';
    rig: Rig;
    age: number;
    life: number;
    color: THREE.Color;
    accent: THREE.Color;
    style: BurstStyle;
    /** Direction out of the goal toward midfield (goals only). */
    out: number;
    light: THREE.PointLight | null;
    lightPeak: number;
    floorY: number;
};

type Debris = {
    mesh: THREE.InstancedMesh;
    pos: Float32Array;
    vel: Float32Array;
    rot: THREE.Euler[];
    spin: Float32Array;
    size: Float32Array;
    life: Float32Array;
    next: number;
};

// ---------------------------------------------------------------------------
// Boost flames and supersonic streaks
// ---------------------------------------------------------------------------

function flameMaterial(color: number, core: boolean): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: {
            uColor: { value: new THREE.Color(color) },
            uAlpha: { value: 0 },
            uTime: { value: 0 }
        },
        vertexShader: /* glsl */ `
varying float vT;
varying vec3 vN;
varying vec3 vWorld;
void main() {
    vT = -position.x; // 0 at the nozzle, 1 at the tip
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
}`,
        fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uTime;
varying float vT;
varying vec3 vN;
varying vec3 vWorld;
void main() {
    float ndv = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
    float flick = 0.82 + 0.18 * sin(uTime * 61.0 + vT * 14.0) * sin(uTime * 37.0 - vT * 9.0);
    float fall = pow(1.0 - clamp(vT, 0.0, 1.0), ${core ? '2.2' : '1.3'});
    vec3 c = mix(vec3(1.0), uColor, smoothstep(0.0, ${core ? '0.9' : '0.45'}, vT));
    gl_FragColor = vec4(c * fall * flick * uAlpha * pow(ndv, 0.6), 1.0);
    #include <colorspace_fragment>
}`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });
}

type CarFx = {
    flame: THREE.Group;
    outer: Uniformed;
    inner: Uniformed;
    boost: THREE.Color;
    trail: THREE.Color;
    emitAcc: number;
    /** Supersonic streak history, two per car (left / right). */
    streaks: { p: THREE.Vector3[]; age: number[] }[];
    on: number;
};

const STREAK_POINTS = 36;
const STREAK_LIFE = 0.42;
const STREAK_W = 9;

class Streaks {
    readonly mesh: THREE.Mesh;
    private readonly pos: Float32Array;
    private readonly col: Float32Array;
    private readonly geo: THREE.BufferGeometry;

    constructor(maxStrips: number) {
        const verts = maxStrips * STREAK_POINTS * 2;
        this.pos = new Float32Array(verts * 3);
        this.col = new Float32Array(verts * 3);
        const idx: number[] = [];
        for (let s = 0; s < maxStrips; s++)
            for (let i = 0; i < STREAK_POINTS - 1; i++) {
                const a = (s * STREAK_POINTS + i) * 2;
                idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            }
        this.geo = new THREE.BufferGeometry();
        this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
        this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
        this.geo.setIndex(idx);
        this.mesh = new THREE.Mesh(
            this.geo,
            new THREE.MeshBasicMaterial({
                vertexColors: true,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide,
                toneMapped: false
            })
        );
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 8;
    }

    /** Rebuild every strip as a camera-facing ribbon that thins and fades with age. */
    write(strips: { p: THREE.Vector3[]; age: number[]; color: THREE.Color }[], cam: THREE.Vector3): void {
        this.pos.fill(0);
        this.col.fill(0);
        const side = new THREE.Vector3();
        const dir = new THREE.Vector3();
        const view = new THREE.Vector3();
        strips.forEach((s, si) => {
            const n = s.p.length;
            if (n < 2) return;
            for (let i = 0; i < n; i++) {
                const p = s.p[i]!;
                const a = s.p[Math.max(0, i - 1)]!;
                const b = s.p[Math.min(n - 1, i + 1)]!;
                dir.subVectors(b, a);
                view.subVectors(cam, p);
                side.crossVectors(dir, view).normalize();
                const k = Math.min(1, s.age[i]! / STREAK_LIFE);
                const w = STREAK_W * (1 - k * 0.7);
                const fade = Math.pow(1 - k, 1.6) * (i === 0 ? 0 : 1);
                const v = (si * STREAK_POINTS + i) * 2;
                this.pos.set([p.x + side.x * w, p.y + side.y * w, p.z + side.z * w], v * 3);
                this.pos.set([p.x - side.x * w, p.y - side.y * w, p.z - side.z * w], v * 3 + 3);
                const hot = 1 - k;
                const r = (s.color.r + (1 - s.color.r) * hot * 0.5) * fade;
                const g = (s.color.g + (1 - s.color.g) * hot * 0.5) * fade;
                const bl = (s.color.b + (1 - s.color.b) * hot * 0.5) * fade;
                this.col.set([r, g, bl, r, g, bl], v * 3);
            }
        });
        this.geo.getAttribute('position').needsUpdate = true;
        this.geo.getAttribute('color').needsUpdate = true;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.geo.dispose();
        (this.mesh.material as THREE.Material).dispose();
    }
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

type StockEffects = {
    updateBoostTrail: (...a: unknown[]) => void;
    updateSupersonicTrail: (...a: unknown[]) => void;
    triggerGoalExplosion: (...a: unknown[]) => void;
    triggerDemoExplosion: (...a: unknown[]) => void;
    boostTrails: Map<unknown, { setActive(v: boolean): void }>;
    supersonicTrails: Map<unknown, { setActive(v: boolean): void }>;
};

export function createEffectsPlugin(opts: EffectsOptions): Effects {
    const root = new THREE.Group();
    root.name = 'rldash-effects';
    const sphere = new THREE.SphereGeometry(1, 32, 20);
    const ring = new THREE.RingGeometry(0.5, 1, 96, 1);
    const cone = new THREE.ConeGeometry(1, 1, 18, 1, true).translate(0, 0.5, 0).rotateZ(Math.PI / 2);
    // ConeGeometry's tip is at +y; after the turn the base sits at x = 0 and the tip at x = −1.
    const sparks = new Particles(1600, false);
    const smoke = new Particles(220, true);
    const streaks = new Streaks(16);
    const rigs: Rig[] = [];
    const bursts: Burst[] = [];
    const lights: THREE.PointLight[] = [];
    const cars = new Map<string, CarFx>();
    const lastSeen = new Map<string, { pos: THREE.Vector3; vel: THREE.Vector3 }>();
    const ball = new THREE.Vector3();
    let ballKnown = false;
    let lastReplayTime: number | null = null;
    let lastWall: number | null = null;
    let shake = { amp: 0, age: 0, seed: 0 };
    let restoreRender: (() => void) | null = null;
    let restoreStock: (() => void) | null = null;
    const drawSize = new THREE.Vector2();
    let scale = 800;
    let debris: Debris | null = null;
    let ctxRef: PlayerPluginContext | null = null;

    const rig = (): Rig => {
        let r = rigs.find((x) => !x.busy);
        if (!r) {
            r = new Rig(sphere, ring);
            rigs.push(r);
            root.add(r.group);
        }
        r.busy = true;
        r.group.visible = true;
        return r;
    };

    const light = (): THREE.PointLight | null => {
        const free = lights.find((l) => l.intensity === 0) ?? lights[0] ?? null;
        return free;
    };

    const high = () => opts.quality() === 'high';

    const clearAll = () => {
        sparks.clear();
        smoke.clear();
        for (const b of bursts.splice(0)) {
            b.rig.hide();
            if (b.light) b.light.intensity = 0;
        }
        for (const c of cars.values()) {
            c.streaks.forEach((s) => {
                s.p.length = 0;
                s.age.length = 0;
            });
            c.on = 0;
        }
        if (debris) {
            debris.life.fill(0);
            debris.mesh.count = 0;
        }
        shake.amp = 0;
    };

    const kick = (amp: number, at: THREE.Vector3, cam: THREE.Camera) => {
        const d = cam.position.distanceTo(at);
        const near = THREE.MathUtils.clamp(1 - (d - 1500) / 9000, 0.2, 1);
        if (amp * near > shake.amp * Math.exp(-shake.age * 5)) shake = { amp: amp * near, age: 0, seed: Math.random() * 100 };
    };

    // ----- demolition ------------------------------------------------------
    const demo = (at: THREE.Vector3, vel: THREE.Vector3, team: number, cam: THREE.Camera) => {
        const hi = high();
        const color = new THREE.Color(PITCH_TEAM[team === 1 ? 1 : 0]);
        const r = rig();
        r.group.position.copy(at);
        const l = light();
        if (l) {
            l.position.copy(at).setY(at.y + 150);
            l.color.copy(color);
        }
        bursts.push({
            kind: 'demo',
            rig: r,
            age: 0,
            life: 1.3,
            color,
            accent: new THREE.Color(0xffd9a0),
            style: burstStyle(null),
            out: 0,
            light: l,
            lightPeak: 9000,
            floorY: Math.max(0, at.y)
        });
        const hot = new THREE.Color();
        const n = hi ? 160 : 70;
        for (let i = 0; i < n; i++) {
            tmp.randomDirection();
            tmp.y = Math.abs(tmp.y) * 0.9 + 0.1;
            tmp.normalize();
            const sp = 900 + Math.random() * 2300;
            sparks.spawn({
                pos: at,
                vel: tmp2.copy(tmp).multiplyScalar(sp).addScaledVector(vel, 0.25),
                color: hot.copy(color).lerp(new THREE.Color(0xffe2b0), Math.random() * 0.7),
                life: 0.5 + Math.random() * 0.8,
                size: [34 + Math.random() * 30, 6],
                alpha: 1,
                gravity: -1400,
                drag: 1.4
            });
        }
        const puffs = hi ? 18 : 7;
        for (let i = 0; i < puffs; i++) {
            tmp.randomDirection();
            tmp.y = Math.abs(tmp.y) * 0.5;
            smoke.spawn({
                pos: tmp2.copy(at).addScaledVector(tmp, 60 + Math.random() * 120),
                vel: tmp.multiplyScalar(200 + Math.random() * 300).add(new THREE.Vector3(0, 140, 0)).addScaledVector(vel, 0.1),
                color: new THREE.Color().setScalar(0.16 + Math.random() * 0.12),
                life: 1.3 + Math.random() * 1.0,
                size: [160 + Math.random() * 80, 620 + Math.random() * 260],
                alpha: 0.55,
                gravity: 60,
                drag: 1.5
            });
        }
        if (debris) {
            const chunks = hi ? 16 : 6;
            for (let i = 0; i < chunks; i++) {
                const k = debris.next;
                debris.next = (debris.next + 1) % debris.life.length;
                tmp.randomDirection();
                tmp.y = Math.abs(tmp.y) * 0.8 + 0.3;
                tmp.normalize().multiplyScalar(500 + Math.random() * 1100).addScaledVector(vel, 0.35);
                debris.pos.set([at.x, at.y + 20, at.z], k * 3);
                debris.vel.set([tmp.x, tmp.y, tmp.z], k * 3);
                debris.rot[k]!.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
                debris.spin[k] = (Math.random() - 0.5) * 18;
                debris.size[k] = 14 + Math.random() * 26;
                debris.life[k] = 1.6 + Math.random() * 0.8;
            }
        }
        kick(12, at, cam);
    };

    // ----- goal ---------------------------------------------------------------
    const goal = (team: number, name: string | null) => {
        const cam = ctxRef?.camera;
        if (!ballKnown || !cam) return;
        const hi = high();
        const style = burstStyle(name);
        const color = new THREE.Color(PITCH_TEAM[team === 1 ? 1 : 0]);
        const accent = new THREE.Color(style.accent);
        const at = ball.clone();
        // Blue (team 0) scores in the orange goal at +z; the burst opens back toward midfield.
        const out = at.z >= 0 ? -1 : 1;
        const r = rig();
        r.group.position.copy(at);
        const l = light();
        if (l) {
            l.position.copy(at).setZ(at.z + out * 300);
            l.color.copy(color);
        }
        bursts.push({
            kind: 'goal',
            rig: r,
            age: 0,
            life: 2.4,
            color,
            accent,
            style,
            out,
            light: l,
            lightPeak: 26000,
            floorY: 0
        });
        const n = Math.round((hi ? 300 : 120) * style.sparkScale);
        const c = new THREE.Color();
        for (let i = 0; i < n; i++) {
            tmp.randomDirection();
            // Mostly out of the net and up.
            tmp.z = -Math.abs(tmp.z) * out * -1;
            if (Math.sign(tmp.z) !== out) tmp.z *= -0.4;
            tmp.y = Math.abs(tmp.y) * 1.1 + 0.15;
            tmp.normalize();
            const sp = 1600 + Math.random() * 2800;
            const useAccent = Math.random() < 0.35;
            sparks.spawn({
                pos: at,
                vel: tmp2.copy(tmp).multiplyScalar(sp),
                color: useAccent ? c.copy(accent) : c.copy(color).lerp(new THREE.Color(0xffffff), Math.random() * 0.45),
                life: 1.0 + Math.random() * 1.2,
                size: [55 + Math.random() * 50, 10],
                alpha: 1,
                gravity: -700 * (2 - style.rise),
                drag: 1.7
            });
        }
        const embers = hi ? 70 : 25;
        for (let i = 0; i < embers; i++) {
            tmp.randomDirection();
            sparks.spawn({
                pos: tmp2.copy(at).addScaledVector(tmp, Math.random() * 500),
                vel: tmp.multiplyScalar(200 + Math.random() * 600).add(new THREE.Vector3(0, 220 * style.rise, 0)),
                color: c.copy(color).lerp(accent, 0.5),
                life: 1.8 + Math.random() * 1.2,
                size: [36, 18],
                alpha: 0.9,
                gravity: 40 * style.rise,
                drag: 0.9
            });
        }
        kick(34, at, cam);
    };

    const animateBurst = (b: Burst, cam: THREE.Camera) => {
        const r = b.rig;
        const t = b.age;
        const white = new THREE.Color(0xffffff);
        if (b.kind === 'goal') {
            // Sized well under the action (about 38% of the first pass), then capped by
            // camera distance so the widest ring never spans more than about half the
            // frame's height (≈ a quarter of the viewport), even right behind the scorer.
            const persp = cam as THREE.PerspectiveCamera;
            const halfH = Math.tan(THREE.MathUtils.degToRad((persp.fov || 70) / 2));
            const d = cam.position.distanceTo(r.group.position);
            const fit = THREE.MathUtils.clamp((0.25 * d * halfH) / GOAL_MAX_R, 0.2, 1);
            r.group.scale.setScalar(fit);
            r.flash.scale.setScalar(GOAL_K * (100 + 520 * easeOut(t / 0.2)));
            setU(r.flash, white.clone().lerp(b.color, Math.min(1, t * 5)), 0.85 * (1 - t / 0.35), cam);
            r.fire.scale.setScalar(GOAL_K * (200 + 520 * easeOut(t / 0.5)));
            setU(r.fire, b.color.clone().lerp(b.accent, 0.2), 0.55 * Math.pow(Math.max(0, 1 - t / 0.7), 1.6), cam);
            r.shell.scale.setScalar(GOAL_K * (300 + 1500 * easeOut(t / 1.0)));
            setU(r.shell, b.color, 0.5 * Math.pow(Math.max(0, 1 - t / 1.2), 1.3), cam);
            // A ring facing out of the goal, one across the floor, and (styled) a second, later ring.
            r.face.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, b.out));
            r.face.scale.setScalar(GOAL_K * (120 + 2600 * easeOut(t / 0.85)));
            setU(r.face, b.color.clone().lerp(white, 0.15), 1.2 * (1 - t / 0.9));
            r.ground.position.y = (-r.group.position.y + 12) / fit;
            r.ground.scale.setScalar(GOAL_K * (100 + 3600 * easeOut(t / 1.25, 2)));
            setU(r.ground, b.color, 1.1 * (1 - t / 1.3));
            const t2 = t - 0.18;
            if (b.style.rings > 1 && t2 > 0) {
                r.extra.quaternion.copy(cam.quaternion);
                r.extra.scale.setScalar(GOAL_K * (80 + 2600 * easeOut(t2 / 0.8)));
                setU(r.extra, b.accent, 1.2 * (1 - t2 / 0.85));
            } else setU(r.extra, null, 0);
        } else {
            r.group.scale.setScalar(1);
            r.flash.scale.setScalar(50 + 260 * easeOut(t / 0.1));
            setU(r.flash, white.clone().lerp(b.color, Math.min(1, t * 8)), 1.0 * (1 - t / 0.25), cam);
            r.fire.scale.setScalar(80 + 260 * easeOut(t / 0.35));
            setU(r.fire, b.color.clone().lerp(b.accent, 0.25), 0.6 * Math.pow(Math.max(0, 1 - t / 0.55), 1.5), cam);
            r.shell.scale.setScalar(150 + 850 * easeOut(t / 0.5));
            setU(r.shell, b.color, 0.45 * (1 - t / 0.5), cam);
            r.ground.position.y = b.floorY - r.group.position.y + 10;
            r.ground.scale.setScalar(80 + 1900 * easeOut(t / 0.6, 2));
            setU(r.ground, b.color, 1.2 * (1 - t / 0.65));
            // Faces the camera so the shockwave reads from any angle, top-down included.
            r.face.quaternion.copy(cam.quaternion);
            r.face.scale.setScalar(60 + 1250 * easeOut(t / 0.45));
            setU(r.face, b.color.clone().lerp(white, 0.2), 1.1 * (1 - t / 0.5));
            setU(r.extra, null, 0);
        }
        if (b.light) {
            const k = b.kind === 'goal' ? t / 0.9 : t / 0.45;
            b.light.intensity = k < 1 ? b.lightPeak * Math.pow(1 - k, 2) * Math.min(1, t * 30 + 0.3) : 0;
        }
    };

    const updateDebris = (dt: number) => {
        if (!debris) return;
        const d = debris;
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const p = new THREE.Vector3();
        const s = new THREE.Vector3();
        let count = 0;
        for (let i = 0; i < d.life.length; i++) {
            if (d.life[i]! <= 0) continue;
            d.life[i]! -= dt;
            if (d.life[i]! <= 0) continue;
            const j = i * 3;
            d.vel[j + 1]! -= 1700 * dt;
            d.pos[j]! += d.vel[j]! * dt;
            d.pos[j + 1]! += d.vel[j + 1]! * dt;
            d.pos[j + 2]! += d.vel[j + 2]! * dt;
            const half = d.size[i]! / 2;
            if (d.pos[j + 1]! < half) {
                d.pos[j + 1] = half;
                d.vel[j + 1] = Math.abs(d.vel[j + 1]!) * 0.35;
                d.vel[j]! *= 0.6;
                d.vel[j + 2]! *= 0.6;
                d.spin[i]! *= 0.6;
            }
            const rot = d.rot[i]!;
            rot.x += d.spin[i]! * dt;
            rot.y += d.spin[i]! * 0.7 * dt;
            const fade = Math.min(1, d.life[i]! / 0.35);
            m.compose(p.set(d.pos[j]!, d.pos[j + 1]!, d.pos[j + 2]!), q.setFromEuler(rot), s.set(d.size[i]! * fade, d.size[i]! * 0.55 * fade, d.size[i]! * 0.8 * fade));
            d.mesh.setMatrixAt(count++, m);
        }
        d.mesh.count = count;
        d.mesh.instanceMatrix.needsUpdate = true;
    };

    const carFx = (name: string, team: number): CarFx => {
        let c = cars.get(name);
        if (c) return c;
        const col = opts.colors.get(name);
        const boost = new THREE.Color(col?.boost ?? TEAM_FLAME[team === 1 ? 1 : 0]);
        const trail = new THREE.Color(col?.trail ?? col?.boost ?? TEAM_FLAME[team === 1 ? 1 : 0]);
        const outer = new THREE.Mesh(cone, flameMaterial(boost.getHex(), false));
        const inner = new THREE.Mesh(cone, flameMaterial(boost.clone().lerp(new THREE.Color(0xffffff), 0.5).getHex(), true));
        outer.frustumCulled = inner.frustumCulled = false;
        outer.renderOrder = inner.renderOrder = 8;
        const flame = new THREE.Group();
        flame.add(outer, inner);
        flame.visible = false;
        root.add(flame);
        c = {
            flame,
            outer,
            inner,
            boost,
            trail,
            emitAcc: 0,
            streaks: [
                { p: [], age: [] },
                { p: [], age: [] }
            ],
            on: 0
        };
        cars.set(name, c);
        return c;
    };

    const quat = new THREE.Quaternion();
    const carPos = new THREE.Vector3();
    const back = new THREE.Vector3();
    const vel = new THREE.Vector3();

    return {
        id: 'rldash-effects',
        goal,
        setup(ctx) {
            ctxRef = ctx;
            ctx.scene.add(root);
            root.add(sparks.points, smoke.points, streaks.mesh);
            // Debris: small dark shards, lit like the cars.
            const dm = new THREE.InstancedMesh(
                new THREE.BoxGeometry(1, 1, 1),
                new THREE.MeshStandardMaterial({ color: 0x30343c, metalness: 0.7, roughness: 0.45 }),
                48
            );
            dm.frustumCulled = false;
            dm.count = 0;
            dm.castShadow = false;
            root.add(dm);
            debris = {
                mesh: dm,
                pos: new Float32Array(48 * 3),
                vel: new Float32Array(48 * 3),
                rot: Array.from({ length: 48 }, () => new THREE.Euler()),
                spin: new Float32Array(48),
                size: new Float32Array(48),
                life: new Float32Array(48),
                next: 0
            };
            // A fixed pool of lights: adding or removing lights later would recompile every material.
            for (let i = 0; i < 2; i++) {
                const l = new THREE.PointLight(0xffffff, 0, 5200, 1.15);
                lights.push(l);
                root.add(l);
            }
            // Silence the player's own trails and explosions; ours replace them.
            const fx = (ctx.player as unknown as { effectsManager?: StockEffects }).effectsManager;
            if (fx) {
                const saved = {
                    updateBoostTrail: fx.updateBoostTrail,
                    updateSupersonicTrail: fx.updateSupersonicTrail,
                    triggerGoalExplosion: fx.triggerGoalExplosion,
                    triggerDemoExplosion: fx.triggerDemoExplosion
                };
                const off = () => {};
                fx.updateBoostTrail = off;
                fx.updateSupersonicTrail = off;
                fx.triggerGoalExplosion = off;
                fx.triggerDemoExplosion = off;
                fx.boostTrails?.forEach((t) => t.setActive(false));
                fx.supersonicTrails?.forEach((t) => t.setActive(false));
                restoreStock = () => Object.assign(fx, saved);
            }
            // Camera shake: nudge the camera for the draw only, so the player's own
            // camera smoothing never sees the offset.
            const renderer = ctx.renderer;
            const render = renderer.render.bind(renderer);
            const off = new THREE.Vector3();
            renderer.render = (scene, camera) => {
                const a = shake.amp * Math.exp(-shake.age * 5.5);
                if (a < 0.3 || !opts.shakes() || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
                    render(scene, camera);
                    return;
                }
                const t = shake.age * 38 + shake.seed;
                off.set(Math.sin(t * 1.3) + Math.sin(t * 2.9) * 0.5, Math.cos(t * 1.7) + Math.sin(t * 3.7) * 0.4, 0)
                    .multiplyScalar(a)
                    .applyQuaternion(camera.quaternion);
                camera.position.add(off);
                camera.updateMatrixWorld();
                render(scene, camera);
                camera.position.sub(off);
                camera.updateMatrixWorld();
            };
            restoreRender = () => {
                renderer.render = render;
            };
            // Compile every effect shader now rather than on the first demo or goal.
            const warm = rig();
            for (const m of [warm.flash, warm.fire, warm.shell, warm.ground, warm.face, warm.extra]) m.visible = true;
            try {
                renderer.compile(ctx.scene, ctx.camera);
            } catch {
                /* best effort */
            }
            warm.hide();
        },
        beforeRender(ctx: PlayerRenderContext) {
            const now = ctx.currentTime;
            const wall = performance.now() / 1000;
            const wallDt = lastWall == null ? 0 : Math.min(0.1, wall - lastWall);
            lastWall = wall;
            const playing = ctx.state.playing;
            const dt = playing ? wallDt * ctx.state.speed : 0;
            // A jump in the replay clock is a seek: drop everything in flight.
            if (lastReplayTime != null && (now < lastReplayTime - 0.01 || now - lastReplayTime > 1)) clearAll();
            const stepped = lastReplayTime != null && now > lastReplayTime && now - lastReplayTime < 0.5;

            ctx.renderer.getDrawingBufferSize(drawSize);
            scale = drawSize.y / (2 * Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov / 2)));

            if (ctx.ball.visible && ctx.ball.object3d) {
                ctx.ball.object3d.getWorldPosition(ball);
                ballKnown = true;
            }

            // Demolitions crossed since last frame.
            for (const car of ctx.cars) {
                if (car.visible && car.object3d) {
                    let s = lastSeen.get(car.id);
                    if (!s) lastSeen.set(car.id, (s = { pos: new THREE.Vector3(), vel: new THREE.Vector3() }));
                    car.object3d.getWorldPosition(s.pos);
                    s.vel.set(car.velocity.x, car.velocity.y, car.velocity.z);
                }
            }
            if (stepped && playing)
                for (const d of opts.demos)
                    if (d.time > lastReplayTime! && d.time <= now) {
                        const s = lastSeen.get(d.victimId);
                        if (s) demo(s.pos, s.vel, d.team, ctx.camera);
                    }
            lastReplayTime = now;

            // Boost flames, exhaust and supersonic streaks.
            const strips: { p: THREE.Vector3[]; age: number[]; color: THREE.Color }[] = [];
            const hi = high();
            for (const car of ctx.cars) {
                const fx = carFx(car.name, car.team);
                const obj = car.object3d;
                const visible = !!obj && car.visible && obj.visible;
                const boosting = visible && car.isBoosting;
                const speed = Math.hypot(car.velocity.x, car.velocity.y, car.velocity.z);
                // Ease the flame in and out instead of popping.
                if (dt > 0) fx.on = THREE.MathUtils.clamp(fx.on + (boosting ? dt * 14 : -dt * 10), 0, 1);
                else if (!boosting && !playing) fx.on = Math.min(fx.on, boosting ? 1 : fx.on);
                if (!visible) fx.on = 0;
                if (obj && visible) {
                    obj.getWorldPosition(carPos);
                    obj.getWorldQuaternion(quat);
                }
                fx.flame.visible = fx.on > 0.01;
                if (fx.flame.visible) {
                    fx.flame.position.copy(back.set(-52, 12, 0).applyQuaternion(quat).add(carPos));
                    fx.flame.quaternion.copy(quat);
                    const flick = 0.85 + Math.random() * 0.3 * (playing ? 1 : 0);
                    fx.outer.scale.set(150 * fx.on * flick, 24, 24);
                    fx.inner.scale.set(78 * fx.on, 13, 13);
                    fx.outer.material.uniforms.uAlpha!.value = 1.15 * fx.on;
                    fx.inner.material.uniforms.uAlpha!.value = 1.5 * fx.on;
                    fx.outer.material.uniforms.uTime!.value = wall;
                    fx.inner.material.uniforms.uTime!.value = wall;
                }
                if (boosting && dt > 0) {
                    fx.emitAcc += dt * (hi ? 95 : 40);
                    vel.set(car.velocity.x, car.velocity.y, car.velocity.z);
                    const backDir = tmp2.set(-1, 0, 0).applyQuaternion(quat);
                    while (fx.emitAcc >= 1) {
                        fx.emitAcc -= 1;
                        const lag = Math.random() * dt;
                        sparks.spawn({
                            pos: tmp.copy(back).addScaledVector(backDir, 60).addScaledVector(vel, -lag).add(new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14)),
                            vel: backDir.clone().multiplyScalar(260 + Math.random() * 260).addScaledVector(vel, 0.12),
                            color: fx.boost.clone().lerp(new THREE.Color(0xffffff), Math.random() * 0.2),
                            life: 0.32 + Math.random() * 0.3,
                            size: [26 + Math.random() * 12, 62 + Math.random() * 30],
                            alpha: 0.38,
                            gravity: 60,
                            drag: 2.5
                        });
                    }
                }
                // Supersonic: two thin streaks off the rear corners.
                const sonic = visible && speed >= SUPERSONIC;
                for (let side = 0; side < 2; side++) {
                    const s = fx.streaks[side]!;
                    if (dt > 0) for (let i = 0; i < s.age.length; i++) s.age[i]! += dt;
                    while (s.age.length && s.age[s.age.length - 1]! > STREAK_LIFE) {
                        s.age.pop();
                        s.p.pop();
                    }
                    if (sonic && dt > 0) {
                        const p = new THREE.Vector3(-40, 14, side ? 34 : -34).applyQuaternion(quat).add(carPos);
                        if (!s.p.length || s.p[0]!.distanceToSquared(p) > 9) {
                            s.p.unshift(p);
                            s.age.unshift(0);
                            if (s.p.length > STREAK_POINTS) {
                                s.p.length = STREAK_POINTS;
                                s.age.length = STREAK_POINTS;
                            }
                        } else s.p[0]!.copy(p);
                    }
                    if (s.p.length > 1 && strips.length < 16) strips.push({ p: s.p, age: s.age, color: fx.trail });
                }
            }
            streaks.write(strips, ctx.camera.position);

            for (let i = bursts.length - 1; i >= 0; i--) {
                const b = bursts[i]!;
                b.age += dt;
                if (b.age >= b.life) {
                    b.rig.hide();
                    if (b.light) b.light.intensity = 0;
                    bursts.splice(i, 1);
                } else animateBurst(b, ctx.camera);
            }
            sparks.update(dt, scale);
            smoke.update(dt, scale);
            updateDebris(dt);
            if (dt > 0) shake.age += dt;
        },
        teardown() {
            restoreRender?.();
            restoreStock?.();
            clearAll();
            sparks.dispose();
            smoke.dispose();
            streaks.dispose();
            rigs.forEach((r) => r.dispose());
            for (const c of cars.values()) {
                c.outer.material.dispose();
                c.inner.material.dispose();
            }
            if (debris) {
                debris.mesh.geometry.dispose();
                (debris.mesh.material as THREE.Material).dispose();
            }
            sphere.dispose();
            ring.dispose();
            cone.dispose();
            root.removeFromParent();
        }
    };
}
