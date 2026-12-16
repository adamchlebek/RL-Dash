import * as THREE from 'three';
import { GroundedSkybox } from 'three/examples/jsm/objects/GroundedSkybox.js';
import type { PlayerPlugin, ReplayPlayer } from '@rlrml/player';
import { DEFAULT_PRIMARY } from './palette';

/**
 * Makes the stock @rlrml/player scene read like a Rocket League match:
 * a stadium sky instead of outer space, the arena's team colours pulled
 * toward the game's blue and orange, a sun overhead that drops a shadow
 * straight under the ball and cars (the game's height cue), and each car
 * painted in its owner's team paint.
 */

export type Quality = 'high' | 'low';

/**
 * Poly Haven's "Stadium 01" HDRI (CC0, polyhaven.com/a/stadium_01): a sunlit
 * football stadium, close to Champions Field's setting. Served from Poly
 * Haven's CDN with CORS; if it fails to load the player keeps neutral lighting.
 */
const SKY_HEIGHT = 1200;
const SKY_RADIUS = 40000;
const SKY_ROTATION = 90;
const SKY_URL = (res: '1k' | '2k') =>
    `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/${res}/stadium_01_${res}.hdr`;

/** The arena's team colours, nudged to the game's goal-glow blue and orange. */
export const ARENA_BLUE = 0x1f72ff;
export const ARENA_ORANGE = 0xff7b14;

const TEAM_MATERIALS: [RegExp, 0 | 1][] = [
    [/_T0$/, 0],
    [/_T1$/, 1]
];

export function detectQuality(): Quality {
    if (typeof window === 'undefined') return 'high';
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    const small = Math.min(window.screen?.width ?? 1920, window.screen?.height ?? 1080) < 700;
    const lowMemory = ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
    return coarse || small || lowMemory ? 'low' : 'high';
}

type Stadium = { stadium: THREE.Object3D | null };

function tuneStadium(root: THREE.Object3D): void {
    const done = new Set<THREE.Material>();
    root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        // The arena never moves: let it receive the sun's shadow but not cast into the
        // shadow map, which keeps the shadow pass down to the cars and the ball.
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats as THREE.MeshStandardMaterial[]) {
            if (!m || done.has(m)) continue;
            done.add(m);
            const name = m.name ?? '';
            const team = TEAM_MATERIALS.find(([re]) => re.test(name))?.[1];
            if (team != null && m.color) {
                const c = new THREE.Color(team === 0 ? ARENA_BLUE : ARENA_ORANGE);
                m.color.copy(c);
                if (m.emissive && m.emissive.getHex() !== 0) {
                    m.emissive.copy(c);
                    // Goal frames ship at 5× and wash out to white under ACES.
                    m.emissiveIntensity = Math.min(
                        m.emissiveIntensity,
                        /^Cage_/.test(name) ? 2.2 : 0.9
                    );
                }
            }
            if (name === 'Sol_Hexagone') {
                // The library darkens the hex floor to 35%; the game's pitch is much brighter.
                m.color.setScalar(0.62);
            }
            if (name === 'Herbe') {
                m.color.setRGB(0.92, 1.05, 0.86);
                m.roughness = 0.9;
                m.metalness = 0.05;
            }
            m.needsUpdate = true;
        }
    });
}

function makeSun(quality: Quality): THREE.DirectionalLight {
    const sun = new THREE.DirectionalLight(0xfff4e2, 1.6);
    sun.name = 'rldash-sun';
    // Almost straight down, so shadows land right under the ball like the game's ball shadow.
    sun.position.set(600, 9000, 900);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = quality === 'high';
    const cam = sun.shadow.camera;
    cam.left = -4600;
    cam.right = 4600;
    cam.top = 5600;
    cam.bottom = -5600;
    cam.near = 1000;
    cam.far = 12000;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 2;
    sun.shadow.radius = 3;
    return sun;
}

/** Install the look. Returns a quality switch and a cleanup. */
export function applyLook(
    player: ReplayPlayer,
    quality: Quality
): { setQuality: (q: Quality) => void; dispose: () => void } {
    const scene = player.scene;
    // Room for the ground-projected sky (below) without clipping its dome.
    player.camera.far = 160000;
    player.camera.updateProjectionMatrix();
    const sun = makeSun(quality);
    scene.add(sun, sun.target);
    // The stock key light comes from the side and flattens the cars; keep it as a soft fill.
    scene.traverse((o) => {
        const l = o as THREE.Light;
        if (l.isLight && l !== sun && (l as THREE.DirectionalLight).isDirectionalLight)
            l.intensity = 0.5;
    });

    let tuned: THREE.Object3D | null = null;
    const tuneWhenLoaded = () => {
        const s = (player.arenaManager as Stadium).stadium;
        if (s && s !== tuned) {
            tuned = s;
            tuneStadium(s);
        }
    };
    tuneWhenLoaded();
    void player.ready.then(tuneWhenLoaded);

    const set = (q: Quality) => {
        const dpr = window.devicePixelRatio || 1;
        player.renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1.25));
        player.renderer.shadowMap.enabled = q === 'high';
        sun.castShadow = q === 'high';
        player.setEnvironment({
            id: `rldash-stadium-${q}`,
            skyboxUrl: SKY_URL(q === 'high' ? '2k' : '1k'),
            exposure: 1.05,
            rotation: { y: SKY_ROTATION }
        });
        player.sceneState.resize?.();
        // Materials compiled with/without shadow support need a recompile.
        scene.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
            if (Array.isArray(m)) m.forEach((x) => (x.needsUpdate = true));
            else if (m) m.needsUpdate = true;
        });
    };
    // Project the sky onto the ground so the stadium sits at its real size around the
    // arena (a football pitch is about as long as a Rocket League one) instead of
    // hanging at infinity with a giant lawn underneath.
    let sky: GroundedSkybox | null = null;
    let skyTex: THREE.Texture | null = null;
    const syncSky = () => {
        const bg = scene.background as THREE.Texture | null;
        const tex = bg && (bg as THREE.Texture).isTexture ? bg : skyTex;
        if (!tex || (tex === skyTex && sky)) return;
        skyTex = tex;
        sky?.removeFromParent();
        sky?.geometry.dispose();
        sky = new GroundedSkybox(tex, SKY_HEIGHT, SKY_RADIUS, 96);
        sky.name = 'rldash-sky';
        sky.position.y = SKY_HEIGHT - 18;
        // Matches the environment rotation so lighting and backdrop agree.
        sky.rotation.y = THREE.MathUtils.degToRad(SKY_ROTATION);
        scene.add(sky);
        scene.background = new THREE.Color(0x9fb4c8);
    };
    const skyTimer = window.setInterval(syncSky, 250);
    const wrapped = (q: Quality) => {
        sky?.removeFromParent();
        sky = null;
        skyTex = null;
        set(q);
    };
    set(quality);
    return { setQuality: wrapped, dispose: () => window.clearInterval(skyTimer) };
}

/**
 * Paints each car in its owner's team paint and lets the ball cast a shadow.
 * Car meshes are swapped when their model finishes loading, so this checks
 * every frame (cheaply: one id compare per car) and repaints new meshes.
 */
export function createPaintPlugin(paint: Map<string, number | null>): PlayerPlugin {
    const painted = new WeakSet<THREE.Object3D>();
    let ballDone: THREE.Object3D | null = null;
    return {
        id: 'rldash-paint',
        beforeRender(ctx) {
            for (const car of ctx.cars) {
                const obj = car.object3d;
                if (!obj || painted.has(obj)) continue;
                painted.add(obj);
                const hex = paint.get(car.name) ?? DEFAULT_PRIMARY[car.team === 1 ? 1 : 0];
                const color = new THREE.Color(hex);
                obj.traverse((o) => {
                    const mesh = o as THREE.Mesh;
                    if (!mesh.isMesh) return;
                    mesh.castShadow = true;
                    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                    for (const m of mats as THREE.MeshStandardMaterial[]) {
                        if (!m?.userData?.isBodyMaterial && !/body|paint/i.test(m?.name ?? ''))
                            continue;
                        m.color = color.clone();
                        // Rocket League's default paint finish is a glossy clear coat.
                        m.metalness = 0.45;
                        m.roughness = 0.32;
                        m.envMapIntensity = 1.2;
                        m.needsUpdate = true;
                    }
                });
            }
            const ball = ctx.ball.object3d;
            if (ball && ball !== ballDone) {
                ballDone = ball;
                ball.traverse((o) => {
                    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
                });
            }
        }
    };
}
