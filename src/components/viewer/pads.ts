import * as THREE from 'three';
import type { PlayerPlugin, PlayerPluginContext, PlayerRenderContext } from '@rlrml/player';

/**
 * Boost pads, replacing the player's own (same plugin id, so it doesn't install
 * its default). Small pads are low glowing discs; big pads carry a floating
 * orb on a pedestal. Whether a pad is up comes from the replay itself (the
 * player compiles each pad's pickup / respawn timeline, which already has the
 * game's 4 s and 10 s respawns in it), so they empty and refill exactly as
 * they did in the match. Everything is instanced: eight draw calls in all.
 */

type Pad = { isBig: boolean; position: { x: number; y: number; z: number }; isAvailable: boolean };

const ON = new THREE.Color(0xffb22e);
const ORB = new THREE.Color(0xffa51f).multiplyScalar(1.15);
const OFF = new THREE.Color(0x2a2118);
const RIM_OFF = new THREE.Color(0x3b2c18);
const ORB_Y = 150;
const POP = 0.35;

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
function haloMaterial(tex: THREE.Texture): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { uMap: { value: tex }, uScale: { value: 800 } },
        vertexShader: /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
uniform float uScale;
varying vec3 vColor;
void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(1.0, -mv.z);
    gl_Position = projectionMatrix * mv;
}`,
        fragmentShader: /* glsl */ `
uniform sampler2D uMap;
varying vec3 vColor;
void main() {
    gl_FragColor = vec4(vColor * texture2D(uMap, gl_PointCoord).r, 1.0);
    #include <colorspace_fragment>
}`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });
}

export function createPadsPlugin(): PlayerPlugin {
    const group = new THREE.Group();
    group.name = 'rldash-pads';
    let pads: Pad[] = [];
    let small: number[] = [];
    let big: number[] = [];
    const state: { up: boolean; since: number }[] = [];
    const disposables: { dispose(): void }[] = [];
    let smallCore: THREE.InstancedMesh | null = null;
    let bigRim: THREE.InstancedMesh | null = null;
    let orbs: THREE.InstancedMesh | null = null;
    let columns: THREE.InstancedMesh | null = null;
    let decals: THREE.InstancedMesh | null = null;
    let halos: THREE.Points | null = null;
    let lastTime: number | null = null;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    const drawSize = new THREE.Vector2();

    const at = (p: Pad, y: number) => v.set(p.position.x, y, p.position.y);

    const build = (ctx: PlayerPluginContext) => {
        const map = (ctx.player.adapter as unknown as { boostPads?: Map<number, Pad> }).boostPads;
        if (!map || map.size === 0) return;
        pads = [...map.values()];
        small = pads.map((p, i) => (p.isBig ? -1 : i)).filter((i) => i >= 0);
        big = pads.map((p, i) => (p.isBig ? i : -1)).filter((i) => i >= 0);
        pads.forEach(() => state.push({ up: true, since: -1 }));

        const metal = new THREE.MeshStandardMaterial({ color: 0x2c323b, metalness: 0.65, roughness: 0.38 });
        const tex = glowTexture();
        disposables.push(metal, tex);
        const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
            const mesh = new THREE.InstancedMesh(geo, mat, n);
            mesh.frustumCulled = false;
            disposables.push(geo, mat);
            group.add(mesh);
            return mesh;
        };

        // Small pads: a low metal base with a glowing inset disc.
        const smallBase = inst(new THREE.CylinderGeometry(150, 168, 12, 32), metal, small.length);
        smallCore = inst(
            new THREE.CylinderGeometry(98, 98, 4, 32),
            new THREE.MeshBasicMaterial({ toneMapped: false }),
            small.length
        );
        small.forEach((i, k) => {
            smallBase.setMatrixAt(k, m.makeTranslation(at(pads[i]!, 6)));
            smallBase.receiveShadow = true;
            smallCore!.setMatrixAt(k, m.makeTranslation(at(pads[i]!, 13)));
            smallCore!.setColorAt(k, ON);
        });

        // Big pads: a wider pedestal, a lit rim, a light column and the orb.
        const bigBase = inst(new THREE.CylinderGeometry(225, 262, 30, 40), metal, big.length);
        bigRim = inst(
            new THREE.TorusGeometry(200, 11, 8, 48).rotateX(Math.PI / 2),
            new THREE.MeshBasicMaterial({ toneMapped: false }),
            big.length
        );
        const colGeo = new THREE.CylinderGeometry(95, 140, ORB_Y, 32, 1, true).translate(0, ORB_Y / 2 + 28, 0);
        columns = inst(
            colGeo,
            new THREE.ShaderMaterial({
                uniforms: { uColor: { value: ON.clone() } },
                vertexShader: /* glsl */ `varying float vY;
#include <common>
void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }`,
                fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vY;
void main(){ float k = 1.0 - clamp((vY - 28.0) / ${ORB_Y.toFixed(1)}, 0.0, 1.0);
gl_FragColor = vec4(uColor * 0.35 * k * k, 1.0);
#include <colorspace_fragment>
}`,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide
            }),
            big.length
        );
        orbs = inst(
            new THREE.SphereGeometry(80, 28, 18),
            new THREE.MeshBasicMaterial({ color: ORB, toneMapped: false }),
            big.length
        );
        big.forEach((i, k) => {
            bigBase.setMatrixAt(k, m.makeTranslation(at(pads[i]!, 15)));
            bigBase.receiveShadow = true;
            bigRim!.setMatrixAt(k, m.makeTranslation(at(pads[i]!, 31)));
            bigRim!.setColorAt(k, ON);
            columns!.setMatrixAt(k, m.makeTranslation(at(pads[i]!, 0)));
            orbs!.setMatrixAt(k, m.makeTranslation(at(pads[i]!, ORB_Y)));
        });

        // A pool of light on the floor round every live pad.
        decals = inst(
            new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({
                map: tex,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false
            }),
            pads.length
        );
        decals.renderOrder = 1;
        pads.forEach((p, i) => {
            const size = p.isBig ? 760 : 430;
            m.compose(at(p, 1.5), q.identity(), s.set(size, 1, size));
            decals!.setMatrixAt(i, m);
            decals!.setColorAt(i, c.copy(ON).multiplyScalar(p.isBig ? 0.5 : 0.42));
        });

        // Halos round the orbs.
        const hg = new THREE.BufferGeometry();
        hg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(big.length * 3), 3));
        hg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(big.length), 1));
        hg.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(big.length * 3), 3));
        const hm = haloMaterial(tex);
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
            if (!pads.length || !smallCore || !bigRim || !orbs || !columns || !decals || !halos) return;
            const now = ctx.currentTime;
            const forward = lastTime != null && now >= lastTime && now - lastTime < 0.5;
            lastTime = now;
            let dirty = false;
            pads.forEach((p, i) => {
                const st = state[i]!;
                if (st.up === p.isAvailable) return;
                st.up = p.isAvailable;
                // Pop back in only when we watched it respawn, not when seeking past it.
                st.since = st.up && forward ? now : -1;
                dirty = true;
            });
            if (dirty) {
                small.forEach((i, k) => smallCore!.setColorAt(k, state[i]!.up ? ON : OFF));
                big.forEach((i, k) => bigRim!.setColorAt(k, state[i]!.up ? ON : RIM_OFF));
                pads.forEach((p, i) =>
                    decals!.setColorAt(
                        i,
                        state[i]!.up ? c.copy(ON).multiplyScalar(p.isBig ? 0.5 : 0.42) : c.setRGB(0, 0, 0)
                    )
                );
                smallCore.instanceColor!.needsUpdate = true;
                bigRim.instanceColor!.needsUpdate = true;
                decals.instanceColor!.needsUpdate = true;
            }

            // Orbs bob and turn; a freshly respawned one pops up from the pedestal.
            const t = performance.now() / 1000;
            const hp = halos.geometry.getAttribute('position') as THREE.BufferAttribute;
            const hs = halos.geometry.getAttribute('aSize') as THREE.BufferAttribute;
            const hc = halos.geometry.getAttribute('aColor') as THREE.BufferAttribute;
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
                const y = ORB_Y + Math.sin(t * 2.1 + k * 1.7) * 10;
                m.compose(at(p, y), q.identity(), s.setScalar(Math.max(0.0001, scale)));
                orbs!.setMatrixAt(k, m);
                m.compose(at(p, 0), q.identity(), s.set(1, Math.max(0.0001, scale), 1));
                columns!.setMatrixAt(k, m);
                hp.setXYZ(k, p.position.x, y, p.position.y);
                hs.setX(k, 400 * scale * (1 + Math.sin(t * 4 + k) * 0.05));
                hc.setXYZ(k, 0.75, 0.38, 0.06);
            });
            orbs.instanceMatrix.needsUpdate = true;
            columns.instanceMatrix.needsUpdate = true;
            hp.needsUpdate = hs.needsUpdate = hc.needsUpdate = true;
            ctx.renderer.getDrawingBufferSize(drawSize);
            (halos.material as THREE.ShaderMaterial).uniforms.uScale!.value =
                drawSize.y / (2 * Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov / 2)));
        },
        teardown() {
            group.removeFromParent();
            disposables.forEach((d) => d.dispose());
            disposables.length = 0;
            pads = [];
        }
    };
}
