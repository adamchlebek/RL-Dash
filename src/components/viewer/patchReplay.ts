import * as THREE from 'three';
import type { RawReplayFramesData } from '@rlrml/player';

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
