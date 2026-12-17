/**
 * Builds the 3D viewer's self-hosted assets (public/rlv/v<N>/) from
 * @rlrml/player's public/ folder. The stock models carry 2048–4096px PNG
 * textures (5–6 MB a car); here every texture is resized (1024px for cars and
 * the ball, 512px for the rest) and re-encoded as WebP (EXT_texture_webp, which
 * three's GLTFLoader reads natively). Meshes keep their encoding (Draco stays
 * Draco). The HDR skyboxes are left out: the viewer uses Poly Haven's.
 *
 * After bumping @rlrml/player, rebuild into a new version folder and point
 * VIEWER_ASSET_BASE (src/components/viewer/assets.ts) at it:
 *
 *   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 \
 *       @gltf-transform/extensions@4 draco3dgltf@1 sharp@0.33
 *   node scripts/viewer-assets.mjs node_modules/@rlrml/player/public public/rlv/v2
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, textureCompress } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const [SRC, OUT] = process.argv.slice(2);
const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'draco3d.encoder': await draco3d.createEncoderModule()
    });

/** Longest texture side per model: cars and the ball are seen close up; the rest is small or hidden. */
const SIZE = (f) => (/cars\/|ball\//.test(f) ? 1024 : 512);

async function walk(dir) {
    const out = [];
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...(await walk(p)));
        else out.push(p);
    }
    return out;
}

/**
 * The stock stadium models are never shown: look.ts draws our own pitch for
 * standard Soccar and the player hides its stadium for every other arena. The
 * player still loads stadium.glb before it reports ready, so ship an empty scene.
 */
const EMPTY = /models\/stadium\/(stadium|arene)\.glb$/;

for (const file of await walk(SRC)) {
    const rel = path.relative(SRC, file);
    const dest = path.join(OUT, rel);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    if (EMPTY.test(rel)) {
        const doc = new Document();
        doc.createBuffer();
        doc.getRoot().setDefaultScene(doc.createScene('Empty'));
        await fs.writeFile(dest, await io.writeBinary(doc));
        console.log(rel, 'empty');
    } else if (/\.(glb|gltf)$/.test(file)) {
        const doc = await io.read(file);
        const s = SIZE(rel);
        // Keep each model's mesh encoding: Draco stays Draco, plain stays plain.
        const wasDraco = doc
            .getRoot()
            .listExtensionsUsed()
            .some((e) => e.extensionName === 'KHR_draco_mesh_compression');
        await doc.transform(
            textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 82, resize: [s, s] }),
            ...(wasDraco ? [draco()] : [])
        );
        if (!wasDraco)
            for (const e of doc.getRoot().listExtensionsUsed())
                if (e.extensionName === 'KHR_draco_mesh_compression') e.dispose();
        if (file.endsWith('.gltf')) {
            // Write next to the source layout; drop the old texture/bin files (handled by skip below).
            await io.write(dest, doc);
        } else await fs.writeFile(dest, await io.writeBinary(doc));
        const a = (await fs.stat(file)).size,
            b = (await fs.stat(dest)).size;
        console.log(rel, (a / 1e6).toFixed(2), '->', (b / 1e6).toFixed(2), 'MB');
    } else if (
        /\/(ball)\//.test(file) ||
        /favicon/.test(file) ||
        /draco_decoder\.js$/.test(file) ||
        /\.hdr$/.test(file)
    ) {
        // Ball resources are rewritten with its .gltf; the rest isn't used by the viewer.
    } else {
        await fs.copyFile(file, dest);
        console.log(rel, 'copied');
    }
}
