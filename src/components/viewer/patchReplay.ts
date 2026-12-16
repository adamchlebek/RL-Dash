import * as THREE from 'three';
import type { PlayerPlugin, RawReplayFramesData } from '@rlrml/player';

/**
 * Fixes applied to subtr-actor's frame data before @rlrml/player sees it.
 */

/** Bodies the player has a model for, by car_body_id. */
const MODELED_BODIES: Record<number, string> = {
    22: 'Breakout',
    23: 'Octane',
    28: 'X-Devil',
    30: 'Merc',
    403: 'Dominus',
    1018: 'Dominus GT',
    1159: 'X-Devil Mk2',
    1416: 'Breakout Type-S',
    1568: 'Octane ZSR',
    1691: 'Mantis',
    4284: 'Fennec',
    4770: 'Dominus'
};

/** The modeled body that shares each hitbox family's shape. */
const FAMILY_MODEL: Record<string, string> = {
    Octane: 'Octane',
    Dominus: 'Dominus',
    Plank: 'Mantis',
    Breakout: 'Breakout',
    Hybrid: 'X-Devil',
    Merc: 'Merc'
};

type MetaPlayer = { car_body_id?: number | null; car_body_name?: string | null; car_hitbox_family?: string | null };
type PlayerFrame = 'Empty' | { Data: { rigid_body?: { sleeping?: boolean } | null } };
type Demo = { frame: number; victim: unknown; victim_location?: { x: number; y: number; z: number } };

/**
 * Car bodies: the player picks a model by body name and only falls back to the
 * hitbox family when the name is unknown, but a body id it has no name for
 * becomes "Octane" first. Name every car after the model it should use: its own
 * when we have it, otherwise the model with the same hitbox (a Hearse draws as
 * an X-Devil, never as a default Octane).
 *
 * Demolitions: after a demo the victim's car keeps replicating, asleep and
 * frozen where it died, until it respawns ~3s later. The player would leave it
 * parked there, so blank those frames and the car disappears until respawn.
 */
export function patchRawReplay(raw: RawReplayFramesData): RawReplayFramesData {
    const r = raw as unknown as {
        meta: { team_zero: MetaPlayer[]; team_one: MetaPlayer[] };
        frame_data: { players: [unknown, { frames: PlayerFrame[] }][] };
        demolish_infos?: Demo[];
    };

    for (const p of [...r.meta.team_zero, ...r.meta.team_one]) {
        const own = p.car_body_id != null ? MODELED_BODIES[p.car_body_id] : undefined;
        const family = p.car_hitbox_family ? FAMILY_MODEL[p.car_hitbox_family] : undefined;
        const name = own ?? family;
        if (name) p.car_body_name = name;
    }

    const byId = new Map(r.frame_data.players.map(([id, data]) => [JSON.stringify(id), data.frames]));
    for (const demo of r.demolish_infos ?? []) {
        const frames = byId.get(JSON.stringify(demo.victim));
        if (!frames) continue;
        // Up to ~6s of wreck; stop at the first frame the car is gone or moving again.
        for (let f = demo.frame; f < Math.min(frames.length, demo.frame + 180); f++) {
            const fr = frames[f];
            if (!fr || fr === 'Empty') break;
            const body = fr.Data.rigid_body;
            if (f > demo.frame + 2 && body && !body.sleeping) break;
            frames[f] = 'Empty';
        }
    }
    return raw;
}

type Burst = { group: THREE.Group; born: number; sparks: THREE.Points; velocities: Float32Array; light: THREE.PointLight };

const TEAM_HEX = [0x3b8cff, 0xff7a2e];
const BURST_LIFE = 1.1;

function makeBurst(at: THREE.Vector3, team: number): Burst {
    const color = new THREE.Color(TEAM_HEX[team === 1 ? 1 : 0]);
    const group = new THREE.Group();
    group.position.copy(at);

    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
    const core = new THREE.Mesh(
        new THREE.SphereGeometry(1, 24, 16),
        new THREE.MeshBasicMaterial({ color: color.clone().lerp(new THREE.Color(0xffffff), 0.55), ...additive })
    );
    core.name = 'core';
    const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.82, 1, 64),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...additive })
    );
    ring.name = 'ring';
    ring.rotation.x = -Math.PI / 2;

    const n = 90;
    const positions = new Float32Array(n * 3);
    const velocities = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        const theta = Math.random() * Math.PI * 2;
        const up = Math.random() * 0.9 + 0.1;
        const speed = 900 + Math.random() * 1400;
        velocities[i * 3] = Math.cos(theta) * Math.sqrt(1 - up * up) * speed;
        velocities[i * 3 + 1] = up * speed;
        velocities[i * 3 + 2] = Math.sin(theta) * Math.sqrt(1 - up * up) * speed;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const sparks = new THREE.Points(geo, new THREE.PointsMaterial({ color: color.clone().lerp(new THREE.Color(0xffffff), 0.3), size: 14, ...additive }));

    const light = new THREE.PointLight(color, 6, 2400, 1.4);
    group.add(core, ring, sparks, light);
    return { group, born: performance.now(), sparks, velocities, light };
}

function animateBurst(b: Burst, age: number): void {
    const k = age / BURST_LIFE;
    const core = b.group.getObjectByName('core') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const ring = b.group.getObjectByName('ring') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const ease = 1 - Math.pow(1 - Math.min(1, age / 0.35), 3);
    core.scale.setScalar(40 + 260 * ease);
    core.material.opacity = Math.max(0, 1 - age / 0.45);
    ring.scale.setScalar(80 + 1100 * (1 - Math.pow(1 - Math.min(1, age / 0.7), 2)));
    ring.material.opacity = Math.max(0, 0.9 * (1 - age / 0.7));
    const pos = b.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
        pos.setXYZ(i, b.velocities[i * 3]! * age, b.velocities[i * 3 + 1]! * age - 650 * age * age, b.velocities[i * 3 + 2]! * age);
    }
    pos.needsUpdate = true;
    (b.sparks.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - k);
    b.light.intensity = 6 * Math.max(0, 1 - age / 0.5);
}

function disposeBurst(b: Burst): void {
    b.group.removeFromParent();
    b.group.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose?.();
    });
}

/**
 * Demolition explosions. The player hides the wreck (see patchRawReplay) but has
 * no working demo effect of its own, so we draw one: a team-coloured flash,
 * a shockwave across the floor and a spray of sparks where the car died.
 * Fires only while playing forward, not when seeking past a demo.
 */
export function createDemoExplosionPlugin(demos: { time: number; victimId: string; team: number }[]): PlayerPlugin {
    let last: number | null = null;
    const lastSeen = new Map<string, THREE.Vector3>();
    const bursts: Burst[] = [];
    return {
        id: 'rldash-demo-explosions',
        beforeRender(ctx) {
            const now = ctx.currentTime;
            for (const car of ctx.cars) {
                if (car.visible && car.object3d) {
                    const v = lastSeen.get(car.id) ?? new THREE.Vector3();
                    car.object3d.getWorldPosition(v);
                    lastSeen.set(car.id, v);
                }
            }
            if (last != null && now > last && now - last < 0.5) {
                for (const d of demos) {
                    if (d.time > last && d.time <= now) {
                        const pos = lastSeen.get(d.victimId);
                        if (!pos) continue;
                        const b = makeBurst(pos, d.team);
                        ctx.scene.add(b.group);
                        bursts.push(b);
                    }
                }
            }
            last = now;

            const t = performance.now();
            for (let i = bursts.length - 1; i >= 0; i--) {
                const b = bursts[i]!;
                const age = (t - b.born) / 1000;
                if (age >= BURST_LIFE) {
                    disposeBurst(b);
                    bursts.splice(i, 1);
                } else animateBurst(b, age);
            }
        },
        teardown() {
            bursts.splice(0).forEach(disposeBurst);
        }
    };
}

/**
 * Work around a build-time bug that blanks the player's trail shaders.
 *
 * The player's TrailRenderer (a THREE.Object3D subclass) builds its GLSL from
 * getters on `static Shader = { get X() { return this.Y } }`. Next's SWC pass
 * lowers static class fields and rewrites that `this` to the class itself, so
 * the getters read `TrailRenderer.BaseVertexVars` etc., which don't exist: the
 * shaders compile without declarations and every trail throws a WebGL error.
 * Statics are inherited, so defining the pieces on THREE.Object3D makes the
 * rewritten lookups resolve to the right strings. Harmless if the bug is gone.
 */
export function patchTrailShaders(): void {
    const base = THREE.Object3D as unknown as Record<string, string | undefined>;
    if (base.VertexShaderCore) return;
    const vertexVars = [
        'attribute float nodeID;',
        'attribute float nodeVertexID;',
        'attribute vec3 nodeCenter;',
        'uniform float minID;',
        'uniform float maxID;',
        'uniform float trailLength;',
        'uniform float maxTrailLength;',
        'uniform float verticesPerNode;',
        'uniform vec2 textureTileFactor;',
        'uniform vec4 headColor;',
        'uniform vec4 tailColor;',
        'varying vec4 vColor;'
    ].join('\n');
    const fragmentVars = ['varying vec4 vColor;', 'uniform sampler2D trailTexture;'].join('\n');
    Object.assign(base, {
        BaseVertexVars: vertexVars,
        TexturedVertexVars: [vertexVars, 'varying vec2 vUV;', 'uniform float dragTexture;'].join('\n'),
        BaseFragmentVars: fragmentVars,
        TexturedFragmentVars: [fragmentVars, 'varying vec2 vUV;'].join('\n'),
        VertexShaderCore: [
            'float fraction = (maxID - nodeID) / (maxID - minID);',
            'vColor = (1.0 - fraction) * headColor + fraction * tailColor;',
            'vec4 realPosition = vec4((1.0 - fraction) * position.xyz + fraction * nodeCenter.xyz, 1.0); '
        ].join('\n')
    });
}
