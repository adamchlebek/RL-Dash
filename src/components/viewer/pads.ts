import * as THREE from 'three';
import type { PlayerPlugin, PlayerPluginContext, PlayerRenderContext } from '@rlrml/player';

/**
 * Boost pads, replacing the player's own (same plugin id, so it doesn't install
 * its default). Whether a pad is up comes from the replay itself (the player
 * compiles each pad's pickup / respawn timeline, which already has the game's
 * 4 s and 10 s respawns in it), so they empty and refill exactly as they did in
 * the match. Everything is instanced: eight draw calls in all.
 *
 * Sizes follow the game, not the pickup hitboxes (big: a 208 uu radius
 * cylinder, small: 144 uu; RLBot's "Useful game values"), which are far wider
 * than what's drawn. In game a small pad is a low disc about as wide as a car
 * with a glowing core; a big pad is a ~1.3 m pedestal with an orb a bit
 * smaller than the ball floating around roof height. A taken pad goes dark and
 * a big pad's rim fills back in as it recharges.
 */

type PadEvent = { time: number; available: boolean };
type Pad = {
    isBig: boolean;
    position: { x: number; y: number; z: number };
    isAvailable: boolean;
    events?: PadEvent[];
};

const ON = new THREE.Color(0xffb22e);
const OFF = new THREE.Color(0x1c1814);
const ORB_Y = 96;
const ORB_R = 62;
const BIG_BASE = 134;
const SMALL_BASE = 66;
const SMALL_CORE = 42;
/** Floor glow diameters. */
const POOL = { big: 440, small: 190 } as const;
const POOL_GAIN = { big: 0.42, small: 0.32 } as const;
const RESPAWN = { big: 10, small: 4 } as const;
const POP = 0.35;
/**
 * A pad the camera is skimming low over (car cam on a kickoff, say) fills the
 * bottom of the frame as a big dark disc, so pads within this horizontal reach
 * of a low camera sink out of the way and come back as it moves on.
 */
const NEAR = { fade: 140, clear: 300, height: 420 } as const;

function glowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

/** Camera-facing soft sprites sized in world units; one draw call for every halo. */
function haloMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { uScale: { value: 800 } },
        vertexShader: /* glsl */ `
attribute float aSize;
uniform float uScale;
void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(1.0, -mv.z);
    gl_Position = projectionMatrix * mv;
}`,
        fragmentShader: /* glsl */ `
void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float k = pow(max(0.0, 1.0 - d), 2.5);
    gl_FragColor = vec4(vec3(0.5, 0.24, 0.04) * k, 1.0);
    #include <colorspace_fragment>
}`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });
}

/** The orb: a hot yellow-white core fading to amber at its rim, so it reads as a sphere. */
function orbMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
varying vec3 vN;
varying vec3 vWorld;
void main() {
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
}`,
        fragmentShader: /* glsl */ `
varying vec3 vN;
varying vec3 vWorld;
void main() {
    float ndv = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
    vec3 rim = vec3(1.0, 0.5, 0.08);
    vec3 core = vec3(1.0, 0.86, 0.5);
    gl_FragColor = vec4(mix(rim, core, pow(ndv, 2.5)) * (0.75 + 0.35 * ndv), 1.0);
    #include <colorspace_fragment>
}`
    });
}

/** Time of the pickup that emptied a pad, or null if it's up at `now`. */
function takenAt(events: PadEvent[] | undefined, now: number): number | null {
    if (!events?.length) return null;
    let lo = 0;
    let hi = events.length - 1;
    let idx = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (events[mid]!.time <= now) {
            idx = mid;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return idx >= 0 && !events[idx]!.available ? events[idx]!.time : null;
}

export function createPadsPlugin(): PlayerPlugin {
    const group = new THREE.Group();
    group.name = 'rldash-pads';
    let pads: Pad[] = [];
    let small: number[] = [];
    let big: number[] = [];
    const state: { up: boolean; since: number }[] = [];
    const disposables: { dispose(): void }[] = [];
    let smallBase: THREE.InstancedMesh | null = null;
    let bigBase: THREE.InstancedMesh | null = null;
    let smallCore: THREE.InstancedMesh | null = null;
    let bigRim: THREE.InstancedMesh | null = null;
    let orbs: THREE.InstancedMesh | null = null;
    let columns: THREE.InstancedMesh | null = null;
    let pools: THREE.InstancedMesh | null = null;
    let halos: THREE.Points | null = null;
    let lastTime: number | null = null;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    const drawSize = new THREE.Vector2();

    const at = (p: Pad, y: number) => v.set(p.position.x, y, p.position.y);
    const kind = (p: Pad) => (p.isBig ? 'big' : 'small');

    const build = (ctx: PlayerPluginContext) => {
        const map = (ctx.player.adapter as unknown as { boostPads?: Map<number, Pad> }).boostPads;
        if (!map || map.size === 0) return;
        pads = [...map.values()];
        small = pads.map((p, i) => (p.isBig ? -1 : i)).filter((i) => i >= 0);
        big = pads.map((p, i) => (p.isBig ? i : -1)).filter((i) => i >= 0);
        pads.forEach(() => state.push({ up: true, since: -1 }));

        const metal = new THREE.MeshStandardMaterial({ color: 0x2a3038, metalness: 0.6, roughness: 0.42 });
        const tex = glowTexture();
        disposables.push(metal, tex);
        const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
            const mesh = new THREE.InstancedMesh(geo, mat, n);
            mesh.frustumCulled = false;
            disposables.push(geo, mat);
            group.add(mesh);
            return mesh;
        };
        const lit = () => new THREE.MeshBasicMaterial({ toneMapped: false });

        // Small pads: a low bevelled disc with a glowing core set into it.
        smallBase = inst(new THREE.CylinderGeometry(SMALL_BASE - 6, SMALL_BASE, 8, 32), metal, small.length);
        smallBase.receiveShadow = true;
        smallCore = inst(new THREE.CylinderGeometry(SMALL_CORE, SMALL_CORE, 3, 32), lit(), small.length);
        small.forEach((i, k) => {
            smallBase!.setMatrixAt(k, m.makeTranslation(at(pads[i]!, 4)));
            smallCore!.setMatrixAt(k, m.makeTranslation(at(pads[i]!, 8.5)));
            smallCore!.setColorAt(k, ON);
        });

        // Big pads: a pedestal, a lit rim, a faint light column and the orb.
        bigBase = inst(new THREE.CylinderGeometry(BIG_BASE - 12, BIG_BASE, 14, 48), metal, big.length);
        bigBase.receiveShadow = true;
        bigRim = inst(
            new THREE.TorusGeometry(BIG_BASE - 16, 5, 8, 64).rotateX(Math.PI / 2),
            lit(),
            big.length
        );
        const colH = ORB_Y - 14;
        columns = inst(
            new THREE.CylinderGeometry(ORB_R * 0.8, BIG_BASE - 30, colH, 32, 1, true).translate(0, colH / 2 + 14, 0),
            new THREE.ShaderMaterial({
                uniforms: { uColor: { value: ON.clone() } },
                vertexShader: /* glsl */ `varying float vY;
void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }`,
                fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vY;
void main(){ float k = 1.0 - clamp((vY - 14.0) / ${colH.toFixed(1)}, 0.0, 1.0);
gl_FragColor = vec4(uColor * 0.1 * k * k, 1.0);
#include <colorspace_fragment>
}`,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide
            }),
            big.length
        );
        orbs = inst(new THREE.SphereGeometry(ORB_R, 32, 20), orbMaterial(), big.length);
        big.forEach((i, k) => {
            bigBase!.setMatrixAt(k, m.makeTranslation(at(pads[i]!, 7)));
            bigRim!.setMatrixAt(k, m.makeTranslation(at(pads[i]!, 14.5)));
            bigRim!.setColorAt(k, ON);
        });

        // A soft pool of light on the floor round every live pad. Polygon offset
        // keeps it from fighting the floor at a distance (the sky needs a far plane
        // of 160 000 uu, which leaves little depth precision down there).
        pools = inst(
            new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({
                map: tex,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false,
                polygonOffset: true,
                polygonOffsetFactor: -2,
                polygonOffsetUnits: -2
            }),
            pads.length
        );
        pools.renderOrder = 1;
        pads.forEach((p, i) => {
            const size = POOL[kind(p)];
            pools!.setMatrixAt(i, m.compose(at(p, 1), q.identity(), s.set(size, 1, size)));
            pools!.setColorAt(i, c.copy(ON).multiplyScalar(POOL_GAIN[kind(p)]));
        });

        // Halos round the orbs.
        const hg = new THREE.BufferGeometry();
        hg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(big.length * 3), 3));
        hg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(big.length), 1));
        const hm = haloMaterial();
        halos = new THREE.Points(hg, hm);
        halos.frustumCulled = false;
        halos.renderOrder = 6;
        disposables.push(hg, hm);
        group.add(halos);
        ctx.scene.add(group);
    };

    return {
        id: 'boost-pads',
        setup(ctx) {
            build(ctx);
        },
        beforeRender(ctx: PlayerRenderContext) {
            if (!pads.length || !smallBase || !bigBase || !smallCore || !bigRim || !orbs || !columns || !pools || !halos) return;
            const now = ctx.currentTime;
            const forward = lastTime != null && now >= lastTime && now - lastTime < 0.5;
            lastTime = now;
            pads.forEach((p, i) => {
                const st = state[i]!;
                if (st.up === p.isAvailable) return;
                st.up = p.isAvailable;
                // Pop back in only when we watched it respawn, not when seeking past it.
                st.since = st.up && forward ? now : -1;
            });

            // Pads right under a low camera sink away (1 = normal, 0 = gone).
            const cam = ctx.camera.position;
            const near = (p: Pad) => {
                if (cam.y > NEAR.height) return 1;
                const d = Math.hypot(p.position.x - cam.x, p.position.y - cam.z);
                return THREE.MathUtils.smoothstep(d, NEAR.fade, NEAR.clear);
            };
            const sink = pads.map(near);
            const place = (mesh: THREE.InstancedMesh, k: number, p: Pad, y: number, f: number, sy = f) =>
                mesh.setMatrixAt(k, m.compose(at(p, y * f), q.identity(), s.set(Math.max(1e-4, f), Math.max(1e-4, sy), Math.max(1e-4, f))));
            small.forEach((i, k) => {
                place(smallBase!, k, pads[i]!, 4, sink[i]!);
                place(smallCore!, k, pads[i]!, 8.5, sink[i]!);
            });
            big.forEach((i, k) => {
                place(bigBase!, k, pads[i]!, 7, sink[i]!);
                place(bigRim!, k, pads[i]!, 14.5, sink[i]!);
            });
            pads.forEach((p, i) => {
                const size = POOL[kind(p)] * sink[i]!;
                pools!.setMatrixAt(i, m.compose(at(p, 1), q.identity(), s.set(Math.max(1e-4, size), 1, Math.max(1e-4, size))));
            });
            smallBase.instanceMatrix.needsUpdate = smallCore.instanceMatrix.needsUpdate = true;
            bigBase.instanceMatrix.needsUpdate = bigRim.instanceMatrix.needsUpdate = pools.instanceMatrix.needsUpdate = true;

            // Small cores flash back in on respawn; empty ones stay dark.
            small.forEach((i, k) => {
                const st = state[i]!;
                if (!st.up) c.copy(OFF);
                else if (st.since >= 0) {
                    const a = Math.min(1, (now - st.since) / POP);
                    c.copy(ON).multiplyScalar(1 + 0.8 * (1 - a));
                    if (a >= 1) st.since = -1;
                } else c.copy(ON);
                smallCore!.setColorAt(k, c);
            });
            // A big pad's rim refills as it recharges, then lights fully when the orb returns.
            big.forEach((i, k) => {
                const st = state[i]!;
                if (st.up) c.copy(ON);
                else {
                    const t0 = takenAt(pads[i]!.events, now);
                    const f = t0 == null ? 0 : THREE.MathUtils.clamp((now - t0) / RESPAWN.big, 0, 1);
                    c.copy(OFF).lerp(ON, 0.12 + 0.38 * f * f);
                }
                bigRim!.setColorAt(k, c);
            });
            pads.forEach((p, i) =>
                pools!.setColorAt(i, state[i]!.up ? c.copy(ON).multiplyScalar(POOL_GAIN[kind(p)]) : c.setRGB(0, 0, 0))
            );
            smallCore.instanceColor!.needsUpdate = true;
            bigRim.instanceColor!.needsUpdate = true;
            pools.instanceColor!.needsUpdate = true;

            // Orbs bob gently; a freshly respawned one pops up from the pedestal.
            const t = performance.now() / 1000;
            const hp = halos.geometry.getAttribute('position') as THREE.BufferAttribute;
            const hs = halos.geometry.getAttribute('aSize') as THREE.BufferAttribute;
            big.forEach((i, k) => {
                const st = state[i]!;
                const p = pads[i]!;
                let scale = st.up ? 1 : 0;
                if (st.up && st.since >= 0) {
                    const a = Math.min(1, (now - st.since) / POP);
                    // Ease out with a little overshoot.
                    scale = 1 + 2.2 * Math.pow(a - 1, 3) + 1.2 * Math.pow(a - 1, 2);
                    if (a >= 1) st.since = -1;
                }
                const sc = Math.max(0.0001, scale * sink[i]!);
                const y = ORB_Y + Math.sin(t * 2.1 + k * 1.7) * 5;
                orbs!.setMatrixAt(k, m.compose(at(p, y), q.identity(), s.setScalar(sc)));
                columns!.setMatrixAt(k, m.compose(at(p, 0), q.identity(), s.set(1, sc, 1)));
                hp.setXYZ(k, p.position.x, y, p.position.y);
                hs.setX(k, 250 * scale * sink[i]! * (1 + Math.sin(t * 4 + k) * 0.05));
            });
            orbs.instanceMatrix.needsUpdate = true;
            columns.instanceMatrix.needsUpdate = true;
            hp.needsUpdate = hs.needsUpdate = true;
            ctx.renderer.getDrawingBufferSize(drawSize);
            (halos.material as THREE.ShaderMaterial).uniforms.uScale!.value =
                drawSize.y / (2 * Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov / 2)));
        },
        teardown() {
            group.removeFromParent();
            disposables.forEach((d) => d.dispose());
            disposables.length = 0;
            pads = [];
            state.length = 0;
        }
    };
}
