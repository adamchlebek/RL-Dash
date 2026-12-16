import * as THREE from 'three';
import type { PlayerPlugin, PlayerRenderContext, ReplayPlayer } from '@rlrml/player';

/**
 * Cameras the player doesn't have: a broadcast sideline camera that tracks the
 * ball like a TV feed, and a straight-down tactical view of the whole pitch.
 * Both blend in from wherever the camera was, so switching never jump-cuts.
 *
 * World space is three.js: x across the pitch (side walls at ±4096), y up,
 * z along it (blue goal at z = −5120, orange at +5120).
 */

export type DirectorMode = 'broadcast' | 'topdown';

export type Director = PlayerPlugin & {
    set(mode: DirectorMode | null): void;
    get(): DirectorMode | null;
};

const BLEND = 0.8;
const ease = (k: number) => 1 - Math.pow(1 - k, 3);
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export function createDirector(player: () => ReplayPlayer | null): Director {
    let mode: DirectorMode | null = null;
    let since = 0;
    let last = 0;
    const from = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 60 };
    const pos = new THREE.Vector3();
    const look = new THREE.Vector3();
    let primed = false;
    const rot = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const ball = new THREE.Vector3();

    const desired = (
        ctx: PlayerRenderContext,
        dt: number
    ): { pos: THREE.Vector3; look: THREE.Vector3; fov: number; up: THREE.Vector3 } => {
        if (ctx.ball.object3d) ctx.ball.object3d.getWorldPosition(ball);
        if (mode === 'topdown') {
            const aspect = ctx.camera.aspect || 16 / 9;
            const fov = 38;
            const halfV = Math.max(5500 / aspect, 4500);
            const h = halfV / Math.tan(THREE.MathUtils.degToRad(fov / 2));
            return {
                pos: new THREE.Vector3(0, h, 0.01),
                look: new THREE.Vector3(0, 0, 0),
                fov,
                up: new THREE.Vector3(1, 0, 0)
            };
        }
        // Broadcast: high on the near sideline, sliding along it with the play. It
        // stops short of the corners: past z ≈ ±3400 the side wall chamfers away
        // and the camera would end up outside the corner, looking through two
        // panes of glass across the empty concourse.
        const tz = THREE.MathUtils.clamp(ball.z * 0.7, -3200, 3200);
        const want = new THREE.Vector3(-4900, 1500 + ball.y * 0.3, tz);
        const target = new THREE.Vector3(ball.x * 0.7, 80 + ball.y * 0.75, ball.z);
        // A big jump (seek, kickoff reset) snaps; normal play glides.
        if (!primed || pos.distanceTo(want) > 3000) {
            pos.copy(want);
            look.copy(target);
            primed = true;
        } else {
            pos.lerp(want, damp(1.8, dt));
            look.lerp(target, damp(4, dt));
        }
        // Zoom out as play moves across to the far side.
        const fov = THREE.MathUtils.clamp(
            58 - ((ball.x + 4096) / 8192) * 14 + (ball.y / 2044) * 8,
            42,
            64
        );
        return { pos, look, fov, up: new THREE.Vector3(0, 1, 0) };
    };

    return {
        id: 'rldash-director',
        set(next) {
            const p = player();
            if (next === mode) return;
            if (p) {
                from.pos.copy(p.camera.position);
                from.quat.copy(p.camera.quaternion);
                from.fov = p.camera.fov;
                if (next) p.setAttachedPlayer(null);
                p.controls.enabled = !next;
                if (!next && mode) {
                    // Hand back to orbit controls looking where we were.
                    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(p.camera.quaternion);
                    p.camera.up.set(0, 1, 0);
                    p.controls.target.copy(p.camera.position).addScaledVector(dir, 3000);
                    if (p.controls.target.y < 0) p.controls.target.y = 0;
                    p.controls.update();
                }
            }
            mode = next;
            since = performance.now();
            primed = false;
        },
        get: () => mode,
        beforeRender(ctx) {
            if (!mode) return;
            const now = performance.now();
            const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
            last = now;
            ctx.player.controls.enabled = false;
            const d = desired(ctx, dt);
            // Matrix4.lookAt orients -Z at the target, the way a camera looks.
            quat.setFromRotationMatrix(rot.lookAt(d.pos, d.look, d.up));
            const cam = ctx.camera;
            const k = ease(Math.min(1, (now - since) / 1000 / BLEND));
            cam.position.lerpVectors(from.pos, d.pos, k);
            cam.quaternion.slerpQuaternions(from.quat, quat, k);
            cam.up.copy(d.up);
            const fov = THREE.MathUtils.lerp(from.fov, d.fov, k);
            if (Math.abs(cam.fov - fov) > 0.01) {
                cam.fov = fov;
                cam.updateProjectionMatrix();
            }
        }
    };
}
