import * as THREE from 'three';
import type { PlayerPlugin, PlayerRenderContext } from '@rlrml/player';

/**
 * A per-frame snapshot of what's on the pitch, for the HUD.
 *
 * The player renders at display rate; React shouldn't. A plugin fills one
 * mutable LiveFrame every frame and pings listeners, which write straight to
 * the DOM (nameplates, speed readouts) or throttle into React state.
 */

export type LiveCar = {
    id: string;
    name: string;
    team: number;
    /** 0–100 */
    boost: number;
    boosting: boolean;
    /** uu/s */
    speed: number;
    visible: boolean;
    /** World position (three.js space, y up). */
    pos: THREE.Vector3;
};

export type LiveFrame = {
    /** Replay clock (player time). */
    time: number;
    frameIndex: number;
    playing: boolean;
    ball: { pos: THREE.Vector3; speed: number; visible: boolean };
    cars: LiveCar[];
    camera: THREE.PerspectiveCamera;
    /** Canvas size in CSS pixels. */
    width: number;
    height: number;
    /** Kickoff countdown digit (3, 2, 1) while one is running. */
    countdown: number | null;
};

export type LiveListener = (f: LiveFrame) => void;

export class LiveStore {
    frame: LiveFrame | null = null;
    private listeners = new Set<LiveListener>();

    subscribe(fn: LiveListener): () => void {
        this.listeners.add(fn);
        if (this.frame) fn(this.frame);
        return () => void this.listeners.delete(fn);
    }

    emit(f: LiveFrame): void {
        this.frame = f;
        for (const fn of this.listeners) fn(f);
    }
}

const size = new THREE.Vector2();
const len = (v: { x: number; y: number; z: number } | null | undefined) =>
    v ? Math.hypot(v.x, v.y, v.z) : 0;

export function createLivePlugin(store: LiveStore): PlayerPlugin {
    const cars = new Map<string, LiveCar>();
    const ballPos = new THREE.Vector3();
    return {
        id: 'rldash-live',
        beforeRender(ctx: PlayerRenderContext) {
            const list: LiveCar[] = [];
            for (const c of ctx.cars) {
                let car = cars.get(c.id);
                if (!car) {
                    car = {
                        id: c.id,
                        name: c.name,
                        team: c.team,
                        boost: 0,
                        boosting: false,
                        speed: 0,
                        visible: false,
                        pos: new THREE.Vector3()
                    };
                    cars.set(c.id, car);
                }
                car.boost = c.boost;
                car.boosting = c.isBoosting;
                car.speed = len(c.velocity);
                car.visible = c.visible && !!c.object3d;
                if (c.object3d) c.object3d.getWorldPosition(car.pos);
                else car.pos.set(c.position.x, c.position.y, c.position.z);
                list.push(car);
            }
            if (ctx.ball.object3d) ctx.ball.object3d.getWorldPosition(ballPos);
            else ballPos.set(ctx.ball.position.x, ctx.ball.position.y, ctx.ball.position.z);
            ctx.renderer.getSize(size);
            const meta = ctx.state.activeMetadata;
            store.emit({
                time: ctx.currentTime,
                frameIndex: ctx.frameIndex,
                playing: ctx.state.playing,
                ball: { pos: ballPos, speed: len(ctx.ball.velocity), visible: ctx.ball.visible },
                cars: list,
                camera: ctx.camera,
                width: size.x,
                height: size.y,
                countdown:
                    meta?.kind === 'kickoff-countdown' && meta.countdown > 0 ? meta.countdown : null
            });
        }
    };
}
