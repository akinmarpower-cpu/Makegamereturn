import JSZip from 'jszip';
import { Mp3Encoder } from '@breezystack/lamejs';
import type { ProjectData, Scene } from '../types';
import {
    generateDefaultWindowsIcons,
    generateElectronMainJs,
    generateElectronPackageJson,
    generateElectronPreloadJs,
    generateWindowsBatchScripts,
    type WindowsExportConfig,
} from './windowsBuilder';

export type { WindowsExportConfig };

export type ExportDimensionMode = 'all' | '2d' | '3d';

export interface ApkSigningConfig {
    buildType?: 'debug' | 'release';
    signingMode?: 'debug' | 'keystore' | 'files' | 'generate';
    packageName?: string;
    versionName?: string;
    versionCode?: number;
    appName?: string;
    keystoreBase64?: string;
    keystoreFileName?: string;
    storePassword?: string;
    alias?: string;
    keyPassword?: string;
    keystoreType?: 'pkcs12' | 'jks';
    generateKeystore?: boolean;
    certBase64?: string;
    certFileName?: string;
    privateKeyBase64?: string;
    privateKeyFileName?: string;
    privateKeyPassword?: string;
    distinguishedName?: {
        commonName?: string;
        organization?: string;
        country?: string;
    };
}

export type CompressionPreset = 'balanced' | 'ultra' | 'quality';

export interface MediaCompressionConfig {
    preset?: CompressionPreset;
    compressImages?: boolean;
    compressAudio?: boolean;
    compressVideo?: boolean;
    compressModels3D?: boolean;
}

export interface ProjectMediaStats {
    imageCount: number;
    imageBytes: number;
    audioCount: number;
    audioBytes: number;
    videoCount: number;
    videoBytes: number;
    model3DCount: number;
    model3DBytes: number;
    otherCount: number;
    otherBytes: number;
    totalMediaBytes: number;
    totalProjectBytes: number;
}

export interface CompressionRunStats {
    beforeBytes: number;
    afterBytes: number;
    imageBeforeBytes: number;
    imageAfterBytes: number;
    audioBeforeBytes: number;
    audioAfterBytes: number;
    videoBeforeBytes: number;
    videoAfterBytes: number;
    model3DBeforeBytes: number;
    model3DAfterBytes: number;
    savedPct: number;
    cacheHits: number;
    processedCount: number;
    durationMs: number;
}

export interface ExportOptions {
    dimensionMode?: ExportDimensionMode;
    signing?: ApkSigningConfig;
    windowsConfig?: WindowsExportConfig;
    skipStartScreen?: boolean;
    useLocalThreeVendor?: boolean;
    threeVendorScript?: string;
    wwwOnly?: boolean;
    alreadyOptimized?: boolean;
    compression?: MediaCompressionConfig;
    networkServerUrl?: string;
}

export const getSceneDimension = (scene?: Scene | null): '2d' | '3d' => {
    if (!scene) return '2d';
    if (scene.sceneMode === '3d') return '3d';
    if (scene.sceneMode === '2d') return '2d';
    const has3D = Boolean(
        scene.gameObjects?.some(o =>
            o.modelUrl ||
            o.shape3D ||
            o.behaviors?.some(b =>
                ['Player3D', 'Solid3D', 'Physics3D', 'FollowCamera3D', 'Patrol3D', 'Oscillate3D', 'Rotate3D', 'Boss3D'].includes(b.name)
            )
        ) ||
        scene.events?.some(e => e.dimension === '3D' || e.programmingMode === 'blocks') ||
        scene.retScriptEvents?.some(e => e.dimension === '3D')
    );
    return has3D ? '3d' : '2d';
};

const TRANSIENT_RUNTIME_OBJ_KEYS = [
    '_originalBehaviors',
    '_lastAttackTime',
    'vx',
    'vy',
    'vx3D',
    'vy3D',
    'vz3D',
    'grounded',
    'grounded3D',
    'rpgKnockbackVx',
    'rpgKnockbackVy',
    'pendingMovements',
    'tweens',
    '_pendingLoopImpulse3D',
    '_burstImpulse3D',
    '_effectiveVel3D',
    'initial3D',
    'initialX',
    'initialY',
    '_prevPoseOffY',
    '_knockbackFloorY3D',
    '_knockbackGravityUntil3D',
    '_standingPlatformId',
    '_standingPlatformId3D',
    '_moved3DThisFrame',
];

function stripTransientObjectProps(obj: any): any {
    if (!obj || typeof obj !== 'object') return obj;
    const copy: any = { ...obj };
    for (const k of TRANSIENT_RUNTIME_OBJ_KEYS) {
        if (k in copy) delete copy[k];
    }
    if (Array.isArray(copy._globalChildren)) {
        copy._globalChildren = copy._globalChildren.map(stripTransientObjectProps);
    }
    return copy;
}

export const applyExportDimensionFilter = (
    projectData: ProjectData,
    options?: ExportOptions
): ProjectData => {
    const cloned = JSON.parse(JSON.stringify(projectData)) as ProjectData;
    const mode = options?.dimensionMode || 'all';
    if (!Array.isArray(cloned.scenes) || cloned.scenes.length === 0) return cloned;

    if (mode === '2d' || mode === '3d') {
        const matching = cloned.scenes.filter(s => getSceneDimension(s) === mode);
        if (matching.length > 0) {
            cloned.scenes = matching.map(s => ({ ...s, sceneMode: mode }));
        } else {
            cloned.scenes = cloned.scenes.map(s => ({ ...s, sceneMode: mode }));
        }
        cloned.defaultDimension = mode;
        if (!cloned.scenes.some(s => s.id === cloned.activeSceneId)) {
            cloned.activeSceneId = cloned.scenes[0]?.id || null;
        }
    }

    const assetByUrl = new Map<string, string>();
    if (Array.isArray(cloned.assets)) {
        for (const a of cloned.assets) {
            if (a && a.id && typeof a.url === 'string' && a.url.length > 0) {
                assetByUrl.set(a.url, String(a.id));
            }
        }
    }

    if (Array.isArray(cloned.globalObjects)) {
        cloned.globalObjects = cloned.globalObjects.map(stripTransientObjectProps);
    }

    // Export optimization: merge separated RetScript precompiled rules into a single lean runtime array,
    // deduplicate scene backgroundMusicId data URIs already stored in assets[], and strip runtime bloat.
    cloned.scenes = cloned.scenes.map(sc => {
        const visualEvents = Array.isArray(sc.events) ? sc.events : [];
        const retEvents = Array.isArray(sc.retScriptEvents) ? sc.retScriptEvents : [];
        const combined = [...visualEvents, ...retEvents].map(ev => {
            const lean: any = {
                id: ev.id,
                conditions: ev.conditions,
                actions: ev.actions,
            };
            if (ev.dimension) lean.dimension = ev.dimension;
            return lean;
        });
        const nextScene: any = {
            ...sc,
            gameObjects: Array.isArray(sc.gameObjects) ? sc.gameObjects.map(stripTransientObjectProps) : [],
            events: combined,
        };
        if (typeof nextScene.backgroundMusicId === 'string' && nextScene.backgroundMusicId.startsWith('data:')) {
            const matchedAssetId = assetByUrl.get(nextScene.backgroundMusicId);
            if (matchedAssetId) {
                nextScene.backgroundMusicId = matchedAssetId;
            }
        }
        delete nextScene.retScript;
        delete nextScene.retScriptEvents;
        return nextScene as Scene;
    });

    return cloned;
};

const getExported3DRetryHelpersScript = (): string => [
    '        // --- 3D Runtime Helpers & Three.js WebGL Engine ---',
    '        let isCurrentScene3D = false;',
    '        let camera3DRuntime = {',
    '            mode: "thirdPerson",',
    '            offset: { x: 0, y: 5, z: 9 },',
    '            targetObjectName: "",',
    '            fogEnabled: false,',
    '            fogColor: "#111827",',
    '            fogDensity: 0.02,',
    '            ambientIntensity: 0.85,',
    '            sunIntensity: 1.55,',
    '            sunColor: "#fffbeb",',
    '            skyboxImageUrl: "",',
    '            movementEnabled: true,',
    '            rightStickEnabled: false,',
    '            rightStickSensitivity: 2.4,',
    '            yaw: 0,',
    '            pitch: 0.38,',
    '            fpPitch: 0,',
    '            distance: 9,',
    '            isOrbiting: false,',
    '            lastPointerX: 0,',
    '            lastPointerY: 0,',
    '            activePointers: new Map(),',
    '            pinchDist: null,',
    '            pinchBaseDistance: null',
    '        };',
    '        let gamepadRightStick = { x: 0, y: 0 };',
    '        let threeEngine = null;',
    '        let threeSkyboxTexture = null;',
    '        let threeSkyboxUrl = "";',
    '        let activeDrag3D = null;',
    '',
    '        function resolveCam3DMode() {',
    '            if (camera3DRuntime && camera3DRuntime.mode) return camera3DRuntime.mode;',
    '            var objs = typeof gameObjects !== "undefined" ? gameObjects : [];',
    '            var fObj = objs.find(function(o) { return !o.isUI && (o.behaviors || []).some(function(b) { return b.name === "FollowCamera3D"; }); });',
    '            var fBeh = fObj && (fObj.behaviors || []).find(function(b) { return b.name === "FollowCamera3D"; });',
    '            return (fBeh && fBeh.properties && fBeh.properties.mode) || (typeof currentScene !== "undefined" && currentScene && currentScene.camera3DMode) || "thirdPerson";',
    '        }',
    '',
    '        function resolveSceneIs3D(sc) {',
    '            if (!sc) return false;',
    '            if (sc.sceneMode === "3d") return true;',
    '            if (sc.sceneMode === "2d") return false;',
    '            return Boolean((sc.gameObjects || []).some(function(o) {',
    '                return o.modelUrl || o.shape3D || (o.behaviors || []).some(function(b) {',
    '                    return ["Player3D", "Solid3D", "Physics3D", "FollowCamera3D", "Patrol3D", "Oscillate3D", "Rotate3D", "Boss3D"].indexOf(b.name) !== -1;',
    '                });',
    '            }) || (sc.events || []).some(function(e) { return e.dimension === "3D" || e.programmingMode === "blocks"; }));',
    '        }',
    '',
    '        function inferShape3D(obj) {',
    '            if (obj.shape3D) return obj.shape3D;',
    '            var lower = (obj.name || "").toLowerCase();',
    '            if (lower.indexOf("luz") !== -1 || lower.indexOf("light") !== -1 || lower.indexOf("lamp") !== -1) return "light";',
    '            if (lower.indexOf("moneda") !== -1 || lower.indexOf("coin") !== -1) return "coin";',
    '            if (lower.indexOf("rampa") !== -1 || lower.indexOf("ramp") !== -1) return "ramp";',
    '            if (lower.indexOf("arbol") !== -1 || lower.indexOf("árbol") !== -1 || lower.indexOf("tree") !== -1) return "tree";',
    '            if (lower.indexOf("roca") !== -1 || lower.indexOf("rock") !== -1 || lower.indexOf("piedra") !== -1) return "rock";',
    '            if (lower.indexOf("esfera") !== -1 || lower.indexOf("sphere") !== -1 || lower.indexOf("ball") !== -1 || lower.indexOf("orb") !== -1) return "sphere";',
    '            if (lower.indexOf("cilindro") !== -1 || lower.indexOf("cylinder") !== -1 || lower.indexOf("pilar") !== -1) return "cylinder";',
    '            if (lower.indexOf("cono") !== -1 || lower.indexOf("cone") !== -1) return "cone";',
    '            if (lower.indexOf("plano") !== -1 || lower.indexOf("plane") !== -1) return "plane";',
    '            if (',
    '                lower.indexOf("jugador") !== -1 ||',
    '                lower.indexOf("player") !== -1 ||',
    '                lower.indexOf("enemigo") !== -1 ||',
    '                lower.indexOf("enemy") !== -1 ||',
    '                lower.indexOf("boss") !== -1 ||',
    '                lower.indexOf("jefe") !== -1 ||',
    '                (obj.behaviors || []).some(function(b) {',
    '                    return ["Player3D", "PlatformerCharacter", "TopDownRPGMovement", "Boss", "Boss3D"].indexOf(b.name) !== -1;',
    '                })',
    '            ) {',
    '                return "character";',
    '            }',
    '            return "box";',
    '        }',
    '',
    '        function getObject3DDimensions(obj) {',
    '            if (obj.scale3D) {',
    '                return {',
    '                    w: Math.max(0.05, Number(obj.scale3D.x) || 1),',
    '                    h: Math.max(0.05, Number(obj.scale3D.y) || 1),',
    '                    d: Math.max(0.05, Number(obj.scale3D.z) || 1)',
    '                };',
    '            }',
    '            var shape = inferShape3D(obj);',
    '            var sx = obj.scaleX !== undefined ? obj.scaleX : 1;',
    '            var sy = obj.scaleY !== undefined ? obj.scaleY : 1;',
    '            var w2d = Math.max(0.2, ((obj.width || 50) / 50) * Math.abs(sx));',
    '            var h2d = Math.max(0.2, ((obj.height || 50) / 50) * Math.abs(sy));',
    '            var lowerName = (obj.name || "").toLowerCase();',
    '            var isFlatGround = shape === "plane" ||',
    '                lowerName.indexOf("ground") !== -1 ||',
    '                lowerName.indexOf("suelo") !== -1 ||',
    '                lowerName.indexOf("piso") !== -1 ||',
    '                (w2d >= 3.5 && h2d <= 2);',
    '            if (isFlatGround) {',
    '                return {',
    '                    w: w2d,',
    '                    h: shape === "plane" ? 0.08 : 0.6,',
    '                    d: Math.max(2, h2d)',
    '                };',
    '            }',
    '            return { w: w2d, h: h2d, d: w2d };',
    '        }',
    '',
    '        function getObject3DPosition(obj) {',
    '            if (obj.position3D) return { x: Number(obj.position3D.x || 0), y: Number(obj.position3D.y || 0), z: Number(obj.position3D.z || 0) };',
    '            var cx = (obj.x !== undefined ? obj.x : 0) + (obj.width || 50) / 2;',
    '            var cy = (obj.y !== undefined ? obj.y : 0) + (obj.height || 50) / 2;',
    '            return { x: Number((cx / 50).toFixed(3)), y: 0, z: Number((cy / 50).toFixed(3)) };',
    '        }',
    '',
    '        function getObject3DRotation(obj) {',
    '            if (obj.rotation3D) return { x: Number(obj.rotation3D.x || 0), y: Number(obj.rotation3D.y || 0), z: Number(obj.rotation3D.z || 0) };',
    '            return { x: 0, y: -((obj.rotation || 0) * Math.PI) / 180, z: 0 };',
    '        }',
    '',
    '        function sync3DTo2D(obj) {',
    '            var pos = getObject3DPosition(obj);',
    '            var dims = getObject3DDimensions(obj);',
    '            var rot = getObject3DRotation(obj);',
    '            obj.x = Math.round(pos.x * 50 - (obj.width || dims.w * 50) / 2);',
    '            obj.y = Math.round(pos.z * 50 - (obj.height || dims.d * 50) / 2);',
    '            obj.rotation = Math.round((-rot.y * 180) / Math.PI);',
    '        }',
    '',
    '        function isSolidObject3D(obj) {',
    '            if (!obj || obj.isUI || obj.visible === false || obj.isTouchable === false) return false;',
    '            return obj.isSolid3D === true || (obj.behaviors || []).some(function(b) { return b.name === "Solid3D" || b.name === "Solid"; });',
    '        }',
    '',
    '        function samplePoseTimeline3D(frames, elapsedMs, loop) {',
    '            if (!frames || frames.length === 0) {',
    '                return { frameIndex: 0, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, visualFrame: null };',
    '            }',
    '            if (frames.length === 1) {',
    '                var fOnly = frames[0];',
    '                return {',
    '                    frameIndex: 0,',
    '                    position: fOnly.position || { x: 0, y: 0, z: 0 },',
    '                    rotation: fOnly.rotation || { x: 0, y: 0, z: 0 },',
    '                    scale: fOnly.scale || { x: 1, y: 1, z: 1 },',
    '                    visualFrame: fOnly',
    '                };',
    '            }',
    '            var durations = frames.map(function(f) { return Math.max(20, Number(f.duration) || 300); });',
    '            var totalMs = durations.reduce(function(acc, d) { return acc + d; }, 0);',
    '            var clampedMs = loop ? (((elapsedMs % totalMs) + totalMs) % totalMs) : Math.min(elapsedMs, totalMs);',
    '            var cursor = 0;',
    '            for (var i = 0; i < frames.length; i++) {',
    '                var dur = durations[i];',
    '                if (clampedMs <= cursor + dur || i === frames.length - 1) {',
    '                    var nextIdx = loop ? (i + 1) % frames.length : Math.min(i + 1, frames.length - 1);',
    '                    var t = dur > 0 ? Math.min(1, Math.max(0, (clampedMs - cursor) / dur)) : 0;',
    '                    var cur = frames[i], nxt = frames[nextIdx];',
    '                    var cp = cur.position || { x: 0, y: 0, z: 0 }, np = nxt.position || cp;',
    '                    var cr = cur.rotation || { x: 0, y: 0, z: 0 }, nr = nxt.rotation || cr;',
    '                    var cs = cur.scale || { x: 1, y: 1, z: 1 }, ns = nxt.scale || cs;',
    '                    return {',
    '                        frameIndex: i,',
    '                        position: { x: cp.x + (np.x - cp.x) * t, y: cp.y + (np.y - cp.y) * t, z: cp.z + (np.z - cp.z) * t },',
    '                        rotation: { x: cr.x + (nr.x - cr.x) * t, y: cr.y + (nr.y - cr.y) * t, z: cr.z + (nr.z - cr.z) * t },',
    '                        scale: { x: cs.x + (ns.x - cs.x) * t, y: cs.y + (ns.y - cs.y) * t, z: cs.z + (ns.z - cs.z) * t },',
    '                        visualFrame: cur',
    '                    };',
    '                }',
    '                cursor += dur;',
    '            }',
    '            var lastF = frames[frames.length - 1];',
    '            return {',
    '                frameIndex: frames.length - 1,',
    '                position: lastF.position || { x: 0, y: 0, z: 0 },',
    '                rotation: lastF.rotation || { x: 0, y: 0, z: 0 },',
    '                scale: lastF.scale || { x: 1, y: 1, z: 1 },',
    '                visualFrame: lastF',
    '            };',
    '        }',
    '',
    '        function traverseOwnObject3DExport(root, callback) {',
    '            if (!root) return;',
    '            callback(root);',
    '            if (!root.children) return;',
    '            for (var i = 0; i < root.children.length; i++) {',
    '                var child = root.children[i];',
    '                if (child && child.userData && child.userData.isGameObjectRoot) continue;',
    '                traverseOwnObject3DExport(child, callback);',
    '            }',
    '        }',
    '',
    '        function wouldCreateParentCycle3DExport(childId, newParentId, objectsById) {',
    '            if (newParentId === null || newParentId === undefined) return false;',
    '            if (newParentId === childId) return true;',
    '            var currId = newParentId;',
    '            var safety = 100;',
    '            while (currId && safety-- > 0) {',
    '                if (currId === childId) return true;',
    '                var pObj = objectsById.get(currId);',
    '                currId = pObj ? pObj.parentId : null;',
    '            }',
    '            return false;',
    '        }',
    '',
    '        function composeEulerXYZMat34Export(px, py, pz, rx, ry, rz) {',
    '            var cx = Math.cos(rx), sx = Math.sin(rx);',
    '            var cy = Math.cos(ry), sy = Math.sin(ry);',
    '            var cz = Math.cos(rz), sz = Math.sin(rz);',
    '            return [',
    '                cy * cz, -cy * sz, sy, px,',
    '                cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy, py,',
    '                sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy, pz',
    '            ];',
    '        }',
    '',
    '        function mulMat34Export(a, b) {',
    '            return [',
    '                a[0] * b[0] + a[1] * b[4] + a[2] * b[8],',
    '                a[0] * b[1] + a[1] * b[5] + a[2] * b[9],',
    '                a[0] * b[2] + a[1] * b[6] + a[2] * b[10],',
    '                a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],',
    '                a[4] * b[0] + a[5] * b[4] + a[6] * b[8],',
    '                a[4] * b[1] + a[5] * b[5] + a[6] * b[9],',
    '                a[4] * b[2] + a[5] * b[6] + a[6] * b[10],',
    '                a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],',
    '                a[8] * b[0] + a[9] * b[4] + a[10] * b[8],',
    '                a[8] * b[1] + a[9] * b[5] + a[10] * b[9],',
    '                a[8] * b[2] + a[9] * b[6] + a[10] * b[10],',
    '                a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11]',
    '            ];',
    '        }',
    '',
    '        function extractEulerXYZFromMat34Export(m) {',
    '            var m11 = m[0], m12 = m[1], m13 = m[2];',
    '            var m22 = m[5], m23 = m[6];',
    '            var m32 = m[9], m33 = m[10];',
    '            var ey = Math.asin(Math.max(-1, Math.min(1, m13)));',
    '            var ex = 0, ez = 0;',
    '            if (Math.abs(m13) < 0.9999999) {',
    '                ex = Math.atan2(-m23, m33);',
    '                ez = Math.atan2(-m12, m11);',
    '            } else {',
    '                ex = Math.atan2(m32, m22);',
    '                ez = 0;',
    '            }',
    '            return { x: ex, y: ey, z: ez };',
    '        }',
    '',
    '        function getWorldMatrix34Export(obj, objectsById) {',
    '            var chain = [];',
    '            var visited = new Set();',
    '            var curr = obj;',
    '            var safety = 64;',
    '            while (curr && safety-- > 0 && !visited.has(curr.id)) {',
    '                visited.add(curr.id);',
    '                chain.push(curr);',
    '                if (!curr.parentId || curr.isUI) break;',
    '                curr = objectsById.get(curr.parentId);',
    '            }',
    '            var acc = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];',
    '            for (var i = chain.length - 1; i >= 0; i--) {',
    '                var lp = getObject3DPosition(chain[i]);',
    '                var lr = getObject3DRotation(chain[i]);',
    '                acc = mulMat34Export(acc, composeEulerXYZMat34Export(lp.x, lp.y, lp.z, lr.x, lr.y, lr.z));',
    '            }',
    '            return acc;',
    '        }',
    '',
    '        function getWorldTransform3DExport(obj, objectsById) {',
    '            if (!obj) return { pos: { x: 0, y: 0, z: 0 }, rot: { x: 0, y: 0, z: 0 } };',
    '            if (!obj.parentId || obj.isUI || !objectsById) {',
    '                return { pos: getObject3DPosition(obj), rot: getObject3DRotation(obj) };',
    '            }',
    '            var m = getWorldMatrix34Export(obj, objectsById);',
    '            return {',
    '                pos: { x: m[3], y: m[7], z: m[11] },',
    '                rot: extractEulerXYZFromMat34Export(m)',
    '            };',
    '        }',
    '',
    '        function getEffectiveObject3DBoundsExport(obj, activePose, nowMs, options) {',
    '            var p = getObject3DPosition(obj);',
    '            var d = getObject3DDimensions(obj);',
    '            var r = getObject3DRotation(obj);',
    '            var animPosOffX = 0, animPosOffY = 0, animPosOffZ = 0;',
    '            var rotX = r.x, rotY = r.y, rotZ = r.z;',
    '            var sclX = 1, sclY = 1, sclZ = 1;',
    '            if (activePose && activePose.poseAnimation && activePose.poseAnimation.frames && activePose.poseAnimation.frames.length > 0) {',
    '                var pFrames = activePose.poseAnimation.frames;',
    '                var rawElapsedP = Math.max(0, (nowMs - (activePose.startTime || 0)) * (activePose.speed || 1));',
    '                var sampledP = samplePoseTimeline3D(pFrames, rawElapsedP, activePose.loop !== false);',
    '                animPosOffX = sampledP.position.x || 0;',
    '                animPosOffY = sampledP.position.y || 0;',
    '                animPosOffZ = sampledP.position.z || 0;',
    '                rotX = r.x + (((sampledP.rotation.x || 0) * Math.PI) / 180);',
    '                rotY = r.y + (((sampledP.rotation.y || 0) * Math.PI) / 180);',
    '                rotZ = r.z + (((sampledP.rotation.z || 0) * Math.PI) / 180);',
    '                sclX = Math.max(0.05, sampledP.scale.x || 1);',
    '                sclY = Math.max(0.05, sampledP.scale.y || 1);',
    '                sclZ = Math.max(0.05, sampledP.scale.z || 1);',
    '            }',
    '            var posX = p.x + animPosOffX;',
    '            var posY = p.y + animPosOffY;',
    '            var posZ = p.z + animPosOffZ;',
    '            var effW = d.w * sclX;',
    '            var effH = d.h * sclY;',
    '            var effD = d.d * sclZ;',
    '            var useStableYaw = Boolean(options && options.stableYawXZ && Math.abs(rotX) < 0.05 && Math.abs(rotZ) < 0.05);',
    '            var effRotY = useStableYaw ? 0 : rotY;',
    '            var mLocal = composeEulerXYZMat34Export(posX, posY, posZ, rotX, effRotY, rotZ);',
    '            var mWorld = mLocal;',
    '            var parentObj = (options && options.objectsById && obj.parentId && !obj.isUI) ? options.objectsById.get(obj.parentId) : null;',
    '            if (parentObj && !wouldCreateParentCycle3DExport(obj.id, obj.parentId, options.objectsById)) {',
    '                mWorld = mulMat34Export(getWorldMatrix34Export(parentObj, options.objectsById), mLocal);',
    '                posX = mWorld[3];',
    '                posY = mWorld[7];',
    '                posZ = mWorld[11];',
    '            }',
    '            var r00 = mWorld[0], r01 = mWorld[1], r02 = mWorld[2];',
    '            var r10 = mWorld[4], r11 = mWorld[5], r12 = mWorld[6];',
    '            var r20 = mWorld[8], r21 = mWorld[9], r22 = mWorld[10];',
    '            var localCenterY = effH / 2;',
    '            var centerX = posX + r01 * localCenterY;',
    '            var centerY = posY + r11 * localCenterY;',
    '            var centerZ = posZ + r21 * localCenterY;',
    '            var hx = effW / 2;',
    '            var hy = effH / 2;',
    '            var hz = effD / 2;',
    '            var halfX = Math.abs(r00) * hx + Math.abs(r01) * hy + Math.abs(r02) * hz;',
    '            var halfY = Math.abs(r10) * hx + Math.abs(r11) * hy + Math.abs(r12) * hz;',
    '            var halfZ = Math.abs(r20) * hx + Math.abs(r21) * hy + Math.abs(r22) * hz;',
    '            var worldRot = extractEulerXYZFromMat34Export(mWorld);',
    '            var isRotated = Math.abs(worldRot.x) > 1e-4 || Math.abs(worldRot.y) > 1e-4 || Math.abs(worldRot.z) > 1e-4;',
    '            return {',
    '                minX: centerX - halfX,',
    '                maxX: centerX + halfX,',
    '                minY: centerY - halfY,',
    '                maxY: centerY + halfY,',
    '                minZ: centerZ - halfZ,',
    '                maxZ: centerZ + halfZ,',
    '                centerX: centerX,',
    '                centerY: centerY,',
    '                centerZ: centerZ,',
    '                width: halfX * 2,',
    '                height: halfY * 2,',
    '                depth: halfZ * 2,',
    '                hx: hx,',
    '                hy: hy,',
    '                hz: hz,',
    '                ax: [r00, r10, r20],',
    '                ay: [r01, r11, r21],',
    '                az: [r02, r12, r22],',
    '                isRotated: isRotated,',
    '                shape3D: inferShape3D(obj)',
    '            };',
    '        }',
    '',
    '        function getRampWedgeVerticesExport(b) {',
    '            var cx = b.centerX, cy = b.centerY, cz = b.centerZ;',
    '            var ax = b.ax, ay = b.ay, az = b.az, hx = b.hx, hy = b.hy, hz = b.hz;',
    '            function pt(sx, sy, sz) {',
    '                return [',
    '                    cx + ax[0] * (sx * hx) + ay[0] * (sy * hy) + az[0] * (sz * hz),',
    '                    cy + ax[1] * (sx * hx) + ay[1] * (sy * hy) + az[1] * (sz * hz),',
    '                    cz + ax[2] * (sx * hx) + ay[2] * (sy * hy) + az[2] * (sz * hz)',
    '                ];',
    '            }',
    '            return [pt(-1, -1, -1), pt(1, -1, -1), pt(-1, -1, 1), pt(1, -1, 1), pt(-1, 1, 1), pt(1, 1, 1)];',
    '        }',
    '',
    '        function solveRampVsOBB3DExport(ramp, obb, eps) {',
    '            var wedgeVerts = getRampWedgeVerticesExport(ramp);',
    '            var axes = [];',
    '            function pushAxis(x, y, z) {',
    '                var lenSq = x * x + y * y + z * z;',
    '                if (lenSq < 1e-10) return;',
    '                var inv = 1 / Math.sqrt(lenSq);',
    '                axes.push([x * inv, y * inv, z * inv]);',
    '            }',
    '            pushAxis(obb.ax[0], obb.ax[1], obb.ax[2]);',
    '            pushAxis(obb.ay[0], obb.ay[1], obb.ay[2]);',
    '            pushAxis(obb.az[0], obb.az[1], obb.az[2]);',
    '            pushAxis(ramp.ax[0], ramp.ax[1], ramp.ax[2]);',
    '            pushAxis(ramp.ay[0], ramp.ay[1], ramp.ay[2]);',
    '            pushAxis(ramp.az[0], ramp.az[1], ramp.az[2]);',
    '            var snx = ramp.ay[0] * ramp.hz - ramp.az[0] * ramp.hy;',
    '            var sny = ramp.ay[1] * ramp.hz - ramp.az[1] * ramp.hy;',
    '            var snz = ramp.ay[2] * ramp.hz - ramp.az[2] * ramp.hy;',
    '            pushAxis(snx, sny, snz);',
    '            var sex = ramp.ay[0] * ramp.hy + ramp.az[0] * ramp.hz;',
    '            var sey = ramp.ay[1] * ramp.hy + ramp.az[1] * ramp.hz;',
    '            var sez = ramp.ay[2] * ramp.hy + ramp.az[2] * ramp.hz;',
    '            var rampEdges = [ramp.ax, ramp.ay, ramp.az, [sex, sey, sez]];',
    '            var obbAxes = [obb.ax, obb.ay, obb.az];',
    '            for (var re = 0; re < rampEdges.length; re++) {',
    '                var e = rampEdges[re];',
    '                for (var oa = 0; oa < obbAxes.length; oa++) {',
    '                    var a = obbAxes[oa];',
    '                    pushAxis(e[1] * a[2] - e[2] * a[1], e[2] * a[0] - e[0] * a[2], e[0] * a[1] - e[1] * a[0]);',
    '                }',
    '            }',
    '            var minOverlap = Infinity;',
    '            var bestAxis = [0, 1, 0];',
    '            for (var li = 0; li < axes.length; li++) {',
    '                var L = axes[li];',
    '                var minW = Infinity, maxW = -Infinity;',
    '                for (var wi = 0; wi < wedgeVerts.length; wi++) {',
    '                    var v = wedgeVerts[wi];',
    '                    var pv = v[0] * L[0] + v[1] * L[1] + v[2] * L[2];',
    '                    if (pv < minW) minW = pv;',
    '                    if (pv > maxW) maxW = pv;',
    '                }',
    '                var cObb = obb.centerX * L[0] + obb.centerY * L[1] + obb.centerZ * L[2];',
    '                var rObb = Math.abs(obb.ax[0] * L[0] + obb.ax[1] * L[1] + obb.ax[2] * L[2]) * obb.hx +',
    '                           Math.abs(obb.ay[0] * L[0] + obb.ay[1] * L[1] + obb.ay[2] * L[2]) * obb.hy +',
    '                           Math.abs(obb.az[0] * L[0] + obb.az[1] * L[1] + obb.az[2] * L[2]) * obb.hz;',
    '                var minO = cObb - rObb, maxO = cObb + rObb;',
    '                var overlap = Math.min(maxW, maxO) - Math.max(minW, minO) + eps;',
    '                if (overlap <= 0) return null;',
    '                if (overlap < minOverlap) {',
    '                    minOverlap = overlap;',
    '                    var midW = (minW + maxW) * 0.5;',
    '                    var sgn = cObb >= midW ? 1 : -1;',
    '                    bestAxis = [L[0] * sgn, L[1] * sgn, L[2] * sgn];',
    '                }',
    '            }',
    '            if (!isFinite(minOverlap)) return null;',
    '            return { x: bestAxis[0] * minOverlap, y: bestAxis[1] * minOverlap, z: bestAxis[2] * minOverlap, depth: minOverlap };',
    '        }',
    '',
    '        function solveOBBCollision3DExport(b1, b2, eps) {',
    '            if (eps === undefined) eps = 0;',
    '            if (b1.maxX <= b2.minX - eps || b1.minX >= b2.maxX + eps ||',
    '                b1.maxY <= b2.minY - eps || b1.minY >= b2.maxY + eps ||',
    '                b1.maxZ <= b2.minZ - eps || b1.minZ >= b2.maxZ + eps) {',
    '                return null;',
    '            }',
    '            if (b2.shape3D === "ramp" && b1.shape3D !== "ramp") return solveRampVsOBB3DExport(b2, b1, eps);',
    '            if (b1.shape3D === "ramp" && b2.shape3D !== "ramp") {',
    '                var mR = solveRampVsOBB3DExport(b1, b2, eps);',
    '                return mR ? { x: -mR.x, y: -mR.y, z: -mR.z, depth: mR.depth } : null;',
    '            }',
    '            if (!b1.isRotated && !b2.isRotated) {',
    '                var ox = Math.min(b1.maxX, b2.maxX) - Math.max(b1.minX, b2.minX) + eps;',
    '                var oy = Math.min(b1.maxY, b2.maxY) - Math.max(b1.minY, b2.minY) + eps;',
    '                var oz = Math.min(b1.maxZ, b2.maxZ) - Math.max(b1.minZ, b2.minZ) + eps;',
    '                if (ox <= 0 || oy <= 0 || oz <= 0) return null;',
    '                if (oy <= ox && oy <= oz) return { x: 0, y: oy * (b1.centerY >= b2.centerY ? 1 : -1), z: 0, depth: oy };',
    '                if (ox <= oz) return { x: ox * (b1.centerX >= b2.centerX ? 1 : -1), y: 0, z: 0, depth: ox };',
    '                return { x: 0, y: 0, z: oz * (b1.centerZ >= b2.centerZ ? 1 : -1), depth: oz };',
    '            }',
    '            var dx = b1.centerX - b2.centerX, dy = b1.centerY - b2.centerY, dz = b1.centerZ - b2.centerZ;',
    '            var A = [b1.ax, b1.ay, b1.az], B = [b2.ax, b2.ay, b2.az];',
    '            var hA = [b1.hx, b1.hy, b1.hz], hB = [b2.hx, b2.hy, b2.hz];',
    '            var minOverlap = Infinity, bestAxis = [0, 1, 0];',
    '            function testAxis(lx, ly, lz) {',
    '                var lenSq = lx * lx + ly * ly + lz * lz;',
    '                if (lenSq < 1e-10) return true;',
    '                var inv = 1 / Math.sqrt(lenSq);',
    '                var ux = lx * inv, uy = ly * inv, uz = lz * inv;',
    '                var r1 = Math.abs(A[0][0] * ux + A[0][1] * uy + A[0][2] * uz) * hA[0] +',
    '                         Math.abs(A[1][0] * ux + A[1][1] * uy + A[1][2] * uz) * hA[1] +',
    '                         Math.abs(A[2][0] * ux + A[2][1] * uy + A[2][2] * uz) * hA[2];',
    '                var r2 = Math.abs(B[0][0] * ux + B[0][1] * uy + B[0][2] * uz) * hB[0] +',
    '                         Math.abs(B[1][0] * ux + B[1][1] * uy + B[1][2] * uz) * hB[1] +',
    '                         Math.abs(B[2][0] * ux + B[2][1] * uy + B[2][2] * uz) * hB[2];',
    '                var centerDist = dx * ux + dy * uy + dz * uz;',
    '                var overlap = r1 + r2 - Math.abs(centerDist) + eps;',
    '                if (overlap <= 0) return false;',
    '                if (overlap < minOverlap) {',
    '                    minOverlap = overlap;',
    '                    var sgn = centerDist >= 0 ? 1 : -1;',
    '                    bestAxis = [ux * sgn, uy * sgn, uz * sgn];',
    '                }',
    '                return true;',
    '            }',
    '            for (var i = 0; i < 3; i++) { if (!testAxis(A[i][0], A[i][1], A[i][2])) return null; }',
    '            for (var j = 0; j < 3; j++) { if (!testAxis(B[j][0], B[j][1], B[j][2])) return null; }',
    '            for (var i2 = 0; i2 < 3; i2++) {',
    '                for (var j2 = 0; j2 < 3; j2++) {',
    '                    if (!testAxis(',
    '                        A[i2][1] * B[j2][2] - A[i2][2] * B[j2][1],',
    '                        A[i2][2] * B[j2][0] - A[i2][0] * B[j2][2],',
    '                        A[i2][0] * B[j2][1] - A[i2][1] * B[j2][0]',
    '                    )) return null;',
    '                }',
    '            }',
    '            if (!isFinite(minOverlap)) return null;',
    '            return { x: bestAxis[0] * minOverlap, y: bestAxis[1] * minOverlap, z: bestAxis[2] * minOverlap, depth: minOverlap };',
    '        }',
    '',
    '        function getWalkableSurface3DExport(footX, footZ, footHalfX, footHalfZ, bSolid) {',
    '            var rx = Math.max(0.05, footHalfX * 0.7);',
    '            var rz = Math.max(0.05, footHalfZ * 0.7);',
    '            var samples = [[footX, footZ], [footX - rx, footZ], [footX + rx, footZ], [footX, footZ - rz], [footX, footZ + rz]];',
    '            if (bSolid.shape3D === "ramp") {',
    '                var nx = bSolid.ay[0] * bSolid.hz - bSolid.az[0] * bSolid.hy;',
    '                var ny = bSolid.ay[1] * bSolid.hz - bSolid.az[1] * bSolid.hy;',
    '                var nz = bSolid.ay[2] * bSolid.hz - bSolid.az[2] * bSolid.hy;',
    '                var nLen = Math.hypot(nx, ny, nz);',
    '                if (nLen < 1e-6) return null;',
    '                var Nx = nx / nLen, Ny = ny / nLen, Nz = nz / nLen;',
    '                if (Ny < 0.25) return null;',
    '                var bestY = null;',
    '                for (var si = 0; si < samples.length; si++) {',
    '                    var px = samples[si][0], pz = samples[si][1];',
    '                    var ddx = px - bSolid.centerX, ddz = pz - bSolid.centerZ;',
    '                    var sy = bSolid.centerY - (ddx * Nx + ddz * Nz) / Ny;',
    '                    var ddy = sy - bSolid.centerY;',
    '                    var u = ddx * bSolid.ax[0] + ddy * bSolid.ax[1] + ddz * bSolid.ax[2];',
    '                    var w = ddx * bSolid.az[0] + ddy * bSolid.az[1] + ddz * bSolid.az[2];',
    '                    if (Math.abs(u) <= bSolid.hx + 0.04 && Math.abs(w) <= bSolid.hz + 0.04) {',
    '                        if (bestY === null || sy > bestY) bestY = sy;',
    '                    }',
    '                }',
    '                return bestY;',
    '            }',
    '            var faceCandidates = [',
    '                { axis: bSolid.ay, hF: bSolid.hy, t1: bSolid.ax, h1: bSolid.hx, t2: bSolid.az, h2: bSolid.hz },',
    '                { axis: [-bSolid.ay[0], -bSolid.ay[1], -bSolid.ay[2]], hF: bSolid.hy, t1: bSolid.ax, h1: bSolid.hx, t2: bSolid.az, h2: bSolid.hz },',
    '                { axis: bSolid.ax, hF: bSolid.hx, t1: bSolid.ay, h1: bSolid.hy, t2: bSolid.az, h2: bSolid.hz },',
    '                { axis: [-bSolid.ax[0], -bSolid.ax[1], -bSolid.ax[2]], hF: bSolid.hx, t1: bSolid.ay, h1: bSolid.hy, t2: bSolid.az, h2: bSolid.hz },',
    '                { axis: bSolid.az, hF: bSolid.hz, t1: bSolid.ax, h1: bSolid.hx, t2: bSolid.ay, h2: bSolid.hy },',
    '                { axis: [-bSolid.az[0], -bSolid.az[1], -bSolid.az[2]], hF: bSolid.hz, t1: bSolid.ax, h1: bSolid.hx, t2: bSolid.ay, h2: bSolid.hy }',
    '            ];',
    '            var topFace = faceCandidates[0];',
    '            for (var fi = 1; fi < faceCandidates.length; fi++) {',
    '                if (faceCandidates[fi].axis[1] > topFace.axis[1]) topFace = faceCandidates[fi];',
    '            }',
    '            var Fy = topFace.axis[1];',
    '            if (Fy < 0.45) return null;',
    '            var fcX = bSolid.centerX + topFace.axis[0] * topFace.hF;',
    '            var fcY = bSolid.centerY + topFace.axis[1] * topFace.hF;',
    '            var fcZ = bSolid.centerZ + topFace.axis[2] * topFace.hF;',
    '            var Fx = topFace.axis[0], Fz = topFace.axis[2];',
    '            var bestFaceY = null;',
    '            for (var sj = 0; sj < samples.length; sj++) {',
    '                var ppx = samples[sj][0], ppz = samples[sj][1];',
    '                var fdx = ppx - fcX, fdz = ppz - fcZ;',
    '                var fsy = fcY - (fdx * Fx + fdz * Fz) / Fy;',
    '                var fdy = fsy - fcY;',
    '                var c1 = fdx * topFace.t1[0] + fdy * topFace.t1[1] + fdz * topFace.t1[2];',
    '                var c2 = fdx * topFace.t2[0] + fdy * topFace.t2[1] + fdz * topFace.t2[2];',
    '                if (Math.abs(c1) <= topFace.h1 + 0.03 && Math.abs(c2) <= topFace.h2 + 0.03) {',
    '                    if (bestFaceY === null || fsy > bestFaceY) bestFaceY = fsy;',
    '                }',
    '            }',
    '            return bestFaceY;',
    '        }',
    '',
    '        function checkCollision3D(o1, o2) {',
    '            var active1 = typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(o1.id) : null;',
    '            var active2 = typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(o2.id) : null;',
    '            var nowMs = performance.now();',
    '            var colMap3D = new Map();',
    '            for (var ci = 0; ci < gameObjects.length; ci++) colMap3D.set(gameObjects[ci].id, gameObjects[ci]);',
    '            var b1 = getEffectiveObject3DBoundsExport(o1, active1, nowMs, { objectsById: colMap3D });',
    '            var b2 = getEffectiveObject3DBoundsExport(o2, active2, nowMs, { objectsById: colMap3D });',
    '            return solveOBBCollision3DExport(b1, b2, 0.04) !== null;',
    '        }',
    '',
    '        var exportedGltfPromiseCache = new Map();',
    '        var exportedResolvedGltfCache = new Map();',
    '',
    '        function cloneExportedGLTFScene(sceneObj) {',
    '            var lib = window.__R2D_THREE__;',
    '            try {',
    '                if (lib && lib.SkeletonUtils && typeof lib.SkeletonUtils.clone === "function") {',
    '                    return lib.SkeletonUtils.clone(sceneObj) || sceneObj.clone(true);',
    '                }',
    '            } catch (e) {}',
    '            return sceneObj.clone(true);',
    '        }',
    '',
    '        function getExportedGLTFSync(url) {',
    '            if (!url) return null;',
    '            var entry = exportedResolvedGltfCache.get(url);',
    '            if (!entry) return null;',
    '            return { scene: cloneExportedGLTFScene(entry.scene), animations: entry.animations };',
    '        }',
    '',
    '        function loadExportedGLTF(url, GLTFLoaderCtor) {',
    '            var cached = exportedResolvedGltfCache.get(url);',
    '            if (cached) {',
    '                return Promise.resolve({ scene: cloneExportedGLTFScene(cached.scene), animations: cached.animations });',
    '            }',
    '            var promise = exportedGltfPromiseCache.get(url);',
    '            if (!promise) {',
    '                var LoaderCtor = GLTFLoaderCtor || (window.__R2D_THREE__ && window.__R2D_THREE__.GLTFLoader);',
    '                if (!LoaderCtor) return Promise.reject(new Error("GLTFLoader missing"));',
    '                var loader = new LoaderCtor();',
    '                promise = new Promise(function(resolve, reject) {',
    '                    loader.load(url, function(gltf) {',
    '                        var entry = { scene: gltf.scene, animations: gltf.animations || [] };',
    '                        exportedResolvedGltfCache.set(url, entry);',
    '                        resolve(entry);',
    '                    }, undefined, function(err) {',
    '                        exportedGltfPromiseCache.delete(url);',
    '                        reject(err);',
    '                    });',
    '                });',
    '                exportedGltfPromiseCache.set(url, promise);',
    '            }',
    '            return promise.then(function(entry) {',
    '                return { scene: cloneExportedGLTFScene(entry.scene), animations: entry.animations };',
    '            });',
    '        }',
    '',
    '        function preloadExportedGLTFs(urls) {',
    '            var lib = window.__R2D_THREE__;',
    '            if (!lib || !lib.GLTFLoader || !urls || !urls.length) return Promise.resolve();',
    '            var seen = {};',
    '            var unique = [];',
    '            for (var i = 0; i < urls.length; i++) {',
    '                var u = urls[i];',
    '                if (typeof u === "string" && u.length > 0 && !seen[u]) { seen[u] = true; unique.push(u); }',
    '            }',
    '            if (!unique.length) return Promise.resolve();',
    '            return Promise.allSettled(unique.map(function(u) { return loadExportedGLTF(u, lib.GLTFLoader); }));',
    '        }',
    '',
    '        function applyMaterialTintToGroup3D(root, obj, THREE) {',
    '            if (!root || !THREE) return;',
    '            var opacity = obj.opacity !== undefined ? Number(obj.opacity) : 1;',
    '            var transparent = opacity < 1;',
    '            var hasModel = Boolean(root.userData && root.userData.modelGroup);',
    '            var hasEmiss = Boolean(obj.emissive3D && obj.emissive3D !== "#000000" && Number(obj.emissiveIntensity3D || 0) > 0);',
    '            var emissCol = hasEmiss ? new THREE.Color(obj.emissive3D) : null;',
    '            var emissInt = hasEmiss ? (obj.emissiveIntensity3D !== undefined ? Number(obj.emissiveIntensity3D) : 0.6) : 0;',
    '            traverseOwnObject3DExport(root, function(child) {',
    '                if (!child.isMesh || !child.material) return;',
    '                var mats = Array.isArray(child.material) ? child.material : [child.material];',
    '                mats.forEach(function(mat) {',
    '                    if (!mat) return;',
    '                    if (!mat.userData) mat.userData = {};',
    '                    if (mat.userData._origSaved !== true) {',
    '                        mat.userData._origSaved = true;',
    '                        mat.userData._origEmissHex = mat.emissive ? mat.emissive.getHex() : 0x000000;',
    '                        mat.userData._origEmissInt = mat.emissiveIntensity !== undefined ? mat.emissiveIntensity : 0;',
    '                        mat.userData._origOpacity = mat.opacity !== undefined ? mat.opacity : 1;',
    '                        mat.userData._origTransparent = Boolean(mat.transparent);',
    '                    }',
    '                    if (!hasModel && !mat.map && mat.color && obj.color && obj.color !== "transparent") {',
    '                        try { mat.color.set(obj.color); } catch(e) {}',
    '                    }',
    '                    if (mat.emissive) {',
    '                        if (emissCol) { mat.emissive.copy(emissCol); mat.emissiveIntensity = emissInt; }',
    '                        else { mat.emissive.setHex(mat.userData._origEmissHex || 0x000000); mat.emissiveIntensity = mat.userData._origEmissInt || 0; }',
    '                    }',
    '                    mat.opacity = Math.min(1, opacity * (hasModel ? (mat.userData._origOpacity || 1) : 1));',
    '                    mat.transparent = transparent || Boolean(mat.userData._origTransparent && hasModel);',
    '                    mat.needsUpdate = true;',
    '                });',
    '            });',
    '        }',
    '',
    '        function attachExportedGLTFToGroup(group, obj, model, animations, dims, castShadow, receiveShadow, THREE) {',
    '            var box = new THREE.Box3().setFromObject(model);',
    '            var sz = new THREE.Vector3(); box.getSize(sz);',
    '            var center = new THREE.Vector3(); box.getCenter(center);',
    '            var maxAxis = Math.max(sz.x || 1, sz.y || 1, sz.z || 1);',
    '            var targetScale = Math.max(dims.w, dims.h, dims.d) / maxAxis;',
    '            model.scale.setScalar(targetScale);',
    '            model.position.set(-center.x * targetScale, -box.min.y * targetScale, -center.z * targetScale);',
    '            model.traverse(function(c) {',
    '                c.userData.gameObjectId = obj.id;',
    '                if (c.isMesh) { c.castShadow = castShadow; c.receiveShadow = receiveShadow; }',
    '            });',
    '            group.userData.animations = animations || [];',
    '            group.userData.modelGroup = model;',
    '            group.userData.loadedModelUrl = obj.modelUrl;',
    '            if (animations && animations.length > 0) {',
    '                var mixer = new THREE.AnimationMixer(model);',
    '                group.userData.mixer = mixer;',
    '                var clipMap = new Map();',
    '                animations.forEach(function(c) {',
    '                    if (c.name) clipMap.set(c.name.toLowerCase(), c);',
    '                });',
    '                var playAction = function(animName, loop, speed) {',
    '                    var isLoop = loop !== false;',
    '                    var spd = Number(speed || 1) || 1;',
    '                    var clip = null;',
    '                    if (animName) {',
    '                        var low = String(animName).toLowerCase();',
    '                        clip = clipMap.get(low) || animations.find(function(c) { return c.name && c.name.toLowerCase().indexOf(low) !== -1; });',
    '                    } else if (animations.length > 0) {',
    '                        clip = animations[0];',
    '                    }',
    '                    if (!clip) return;',
    '                    mixer.stopAllAction();',
    '                    var act = mixer.clipAction(clip);',
    '                    act.reset();',
    '                    act.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);',
    '                    act.clampWhenFinished = !isLoop;',
    '                    act.timeScale = spd;',
    '                    act.play();',
    '                    group.userData.currentActionName = clip.name;',
    '                };',
    '                group.userData.playAnimation3D = playAction;',
    '                group.userData.stopAnimation3D = function() {',
    '                    mixer.stopAllAction();',
    '                    group.userData.currentActionName = undefined;',
    '                };',
    '                var pendA = group.userData.pendingAnimation3D;',
    '                var rtA = obj._runtimeAnim3D;',
    '                var animBeh = (obj.behaviors || []).find(function(b) { return b.name === "Animation3D"; });',
    '                var targetA = (pendA && pendA.name) || (rtA && rtA.name) || obj.animation3D || (animBeh && animBeh.properties && animBeh.properties.animationName);',
    '                var autoP = !(animBeh && animBeh.properties && animBeh.properties.autoPlay === false);',
    '                var loopA = pendA && pendA.loop !== undefined ? pendA.loop : (rtA && rtA.loop !== undefined ? rtA.loop : (!(animBeh && animBeh.properties && animBeh.properties.loop === false) && obj.animation3DLoop !== false));',
    '                var spdA = Number((pendA && pendA.speed) || (rtA && rtA.speed) || (animBeh && animBeh.properties && animBeh.properties.speed) || obj.animation3DSpeed || 1);',
    '                delete group.userData.pendingAnimation3D;',
    '                if (targetA) {',
    '                    playAction(targetA, loopA, spdA);',
    '                } else if (pendA || rtA) {',
    '                    playAction(undefined, loopA, spdA);',
    '                } else if (autoP) {',
    '                    var defClip = animations.find(function(c) { return /idle|reposo|quieto|stand/i.test(c.name || ""); }) || animations[0];',
    '                    if (defClip) playAction(defClip.name, true, 1);',
    '                }',
    '            }',
    '            group.add(model);',
    '            applyMaterialTintToGroup3D(group, obj, THREE);',
    '        }',
    '',
    '        function disposeThreeResources(root) {',
    '            if (!root) return;',
    '            if (root.userData) root.userData._disposed = true;',
    '            traverseOwnObject3DExport(root, function(child) {',
    '                if (child.geometry) child.geometry.dispose();',
    '                if (child.material) {',
    '                    var mats = Array.isArray(child.material) ? child.material : [child.material];',
    '                    mats.forEach(function(m) {',
    '                        if (m.map) m.map.dispose();',
    '                        m.dispose();',
    '                    });',
    '                }',
    '            });',
    '        }',
    '',
    '        function createExportedMesh3D(obj, THREE, GLTFLoader) {',
    '            var group = new THREE.Group();',
    '            group.userData.isGameObjectRoot = true;',
    '            var dims = getObject3DDimensions(obj);',
    '            var shape = inferShape3D(obj);',
    '            var color = obj.color && obj.color !== "transparent" ? obj.color : (shape === "coin" ? "#facc15" : (shape === "rock" ? "#64748b" : "#6366f1"));',
    '            var roughness = obj.roughness3D !== undefined ? Number(obj.roughness3D) : (shape === "coin" ? 0.22 : (shape === "rock" ? 0.9 : 0.55));',
    '            var metalness = obj.metalness3D !== undefined ? Number(obj.metalness3D) : (shape === "coin" ? 0.85 : 0.1);',
    '            var transparent = (obj.opacity !== undefined && obj.opacity < 1);',
    '            var opacity = obj.opacity !== undefined ? Number(obj.opacity) : 1;',
    '            var castShadow = obj.castShadow3D !== false && shape !== "plane" && shape !== "light";',
    '            var receiveShadow = obj.receiveShadow3D !== false;',
    '',
    '            function makeMat(col, extra) {',
    '                var matParams = {',
    '                    color: new THREE.Color(col !== undefined ? col : color),',
    '                    roughness: roughness,',
    '                    metalness: metalness,',
    '                    transparent: transparent,',
    '                    opacity: opacity',
    '                };',
    '                if (obj.emissive3D) {',
    '                    matParams.emissive = new THREE.Color(obj.emissive3D);',
    '                    matParams.emissiveIntensity = obj.emissiveIntensity3D !== undefined ? Number(obj.emissiveIntensity3D) : 0.6;',
    '                }',
    '                if (extra) {',
    '                    for (var k in extra) { matParams[k] = extra[k]; }',
    '                }',
    '                var resolvedTexUrl = obj.imageUrl || "";',
    '                if (!resolvedTexUrl && obj.assetId && typeof assets !== "undefined") {',
    '                    var foundTexAsset = assets.find(function(a) { return String(a.id) === String(obj.assetId); });',
    '                    if (foundTexAsset) resolvedTexUrl = foundTexAsset.url;',
    '                }',
    '                if (resolvedTexUrl && resolvedTexUrl.indexOf("data:") !== 0 && resolvedTexUrl.indexOf("http://") !== 0 && resolvedTexUrl.indexOf("https://") !== 0 && resolvedTexUrl.indexOf("/") !== 0 && resolvedTexUrl.indexOf("assets/") !== 0 && typeof assets !== "undefined") {',
    '                    var foundTexByName = assets.find(function(a) { return String(a.id) === String(resolvedTexUrl) || a.name === resolvedTexUrl; });',
    '                    if (foundTexByName) resolvedTexUrl = foundTexByName.url;',
    '                }',
    '                if (resolvedTexUrl && col === undefined) {',
    '                    try {',
    '                        var tex = new THREE.TextureLoader().load(resolvedTexUrl);',
    '                        tex.colorSpace = THREE.SRGBColorSpace;',
    '                        matParams.map = tex;',
    '                        matParams.color = new THREE.Color(0xffffff);',
    '                    } catch(e) {}',
    '                }',
    '                return new THREE.MeshStandardMaterial(matParams);',
    '            }',
    '',
    '            if (obj.modelUrl && GLTFLoader) {',
    '                group.userData.loadedModelUrl = obj.modelUrl;',
    '                var syncModel = getExportedGLTFSync(obj.modelUrl);',
    '                if (syncModel) {',
    '                    attachExportedGLTFToGroup(group, obj, syncModel.scene, syncModel.animations, dims, castShadow, receiveShadow, THREE);',
    '                    return group;',
    '                }',
    '                loadExportedGLTF(obj.modelUrl, GLTFLoader).then(function(data) {',
    '                    if (group.userData._disposed) return;',
    '                    attachExportedGLTFToGroup(group, obj, data.scene, data.animations, dims, castShadow, receiveShadow, THREE);',
    '                }).catch(function() {',
    '                    if (group.userData._disposed || group.userData.modelGroup) return;',
    '                    var fallbackBox = new THREE.Mesh(new THREE.BoxGeometry(dims.w, dims.h, dims.d), makeMat(color));',
    '                    fallbackBox.position.y = dims.h / 2;',
    '                    group.add(fallbackBox);',
    '                });',
    '                return group;',
    '            }',
    '',
    '            if (shape === "character") {',
    '                var bodyH = dims.h * 0.52;',
    '                var headR = Math.min(dims.w, dims.d) * 0.34;',
    '                var legH = dims.h * 0.28;',
    '                var legW = dims.w * 0.26;',
    '                var baseColor = new THREE.Color(color);',
    '                var bodyMat = makeMat(color);',
    '                var headColor = (baseColor && typeof baseColor.clone === \'function\') ? baseColor.clone().lerp(new THREE.Color("#ffffff"), 0.22) : new THREE.Color("#ffffff");',
    '                var headMat = makeMat(headColor);',
    '                var visorMat = new THREE.MeshStandardMaterial({',
    '                    color: new THREE.Color("#0f172a"),',
    '                    emissive: new THREE.Color("#38bdf8"),',
    '                    emissiveIntensity: 0.45,',
    '                    roughness: 0.2,',
    '                    metalness: 0.4,',
    '                    transparent: transparent,',
    '                    opacity: opacity',
    '                });',
    '                var legL = new THREE.Mesh(new THREE.BoxGeometry(legW, legH, legW), bodyMat);',
    '                legL.position.set(-dims.w * 0.2, legH / 2, 0);',
    '                var legR = new THREE.Mesh(new THREE.BoxGeometry(legW, legH, legW), bodyMat);',
    '                legR.position.set(dims.w * 0.2, legH / 2, 0);',
    '                var torso = new THREE.Mesh(new THREE.BoxGeometry(dims.w * 0.8, bodyH, dims.d * 0.6), bodyMat);',
    '                torso.position.y = legH + bodyH / 2;',
    '                var armW = dims.w * 0.22;',
    '                var armL = new THREE.Mesh(new THREE.BoxGeometry(armW, bodyH * 0.9, armW), bodyMat);',
    '                armL.position.set(-dims.w * 0.54, legH + bodyH * 0.5, 0);',
    '                var armR = new THREE.Mesh(new THREE.BoxGeometry(armW, bodyH * 0.9, armW), bodyMat);',
    '                armR.position.set(dims.w * 0.54, legH + bodyH * 0.5, 0);',
    '                var head = new THREE.Mesh(new THREE.SphereGeometry(headR, 18, 14), headMat);',
    '                head.position.y = legH + bodyH + headR * 0.85;',
    '                var visor = new THREE.Mesh(new THREE.BoxGeometry(headR * 1.25, headR * 0.48, headR * 0.55), visorMat);',
    '                visor.position.set(0, legH + bodyH + headR * 0.9, headR * 0.72);',
    '                [legL, legR, torso, armL, armR, head, visor].forEach(function(m) {',
    '                    m.castShadow = castShadow;',
    '                    m.receiveShadow = receiveShadow;',
    '                    group.add(m);',
    '                });',
    '            } else if (shape === "coin") {',
    '                var rCoin = Math.min(dims.w, dims.h, dims.d) * 0.48;',
    '                var thickCoin = Math.max(0.12, rCoin * 0.28);',
    '                var cMat = makeMat("#facc15", { metalness: 0.85, roughness: 0.22, emissive: new THREE.Color("#ca8a04"), emissiveIntensity: 0.2 });',
    '                var disc = new THREE.Mesh(new THREE.CylinderGeometry(rCoin, rCoin, thickCoin, 24), cMat);',
    '                disc.rotation.x = Math.PI / 2;',
    '                disc.position.y = rCoin + 0.12;',
    '                disc.castShadow = castShadow;',
    '                disc.receiveShadow = receiveShadow;',
    '                var rimMat = new THREE.MeshStandardMaterial({ color: new THREE.Color("#fef08a"), metalness: 0.9, roughness: 0.15, transparent: transparent, opacity: opacity });',
    '                var rim = new THREE.Mesh(new THREE.TorusGeometry(rCoin * 0.88, thickCoin * 0.25, 10, 24), rimMat);',
    '                rim.position.y = rCoin + 0.12;',
    '                group.add(disc, rim);',
    '            } else if (shape === "tree") {',
    '                var trunkH = dims.h * 0.42;',
    '                var trunkR = Math.min(dims.w, dims.d) * 0.16;',
    '                var trunkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color("#78350f"), roughness: 0.85, transparent: transparent, opacity: opacity });',
    '                var trunk = new THREE.Mesh(new THREE.CylinderGeometry(trunkR * 0.8, trunkR, trunkH, 10), trunkMat);',
    '                trunk.position.y = trunkH / 2;',
    '                var folColor = obj.color && obj.color !== "transparent" ? obj.color : "#15803d";',
    '                var folMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(folColor), roughness: 0.72, flatShading: true, transparent: transparent, opacity: opacity });',
    '                var cone1 = new THREE.Mesh(new THREE.ConeGeometry(dims.w * 0.52, dims.h * 0.45, 7), folMat);',
    '                cone1.position.y = trunkH + dims.h * 0.18;',
    '                var cone2 = new THREE.Mesh(new THREE.ConeGeometry(dims.w * 0.38, dims.h * 0.38, 7), folMat);',
    '                cone2.position.y = trunkH + dims.h * 0.42;',
    '                [trunk, cone1, cone2].forEach(function(m) {',
    '                    m.castShadow = castShadow;',
    '                    m.receiveShadow = receiveShadow;',
    '                    group.add(m);',
    '                });',
    '            } else if (shape === "rock") {',
    '                var rRock = Math.max(dims.w, dims.h, dims.d) * 0.45;',
    '                var rockMat = makeMat(obj.color && obj.color !== "transparent" ? obj.color : "#64748b", { roughness: 0.9, metalness: 0.05, flatShading: true });',
    '                var rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rRock, 0), rockMat);',
    '                rock.scale.set(dims.w / (rRock * 2), dims.h / (rRock * 2), dims.d / (rRock * 2));',
    '                rock.position.y = dims.h * 0.42;',
    '                rock.castShadow = castShadow;',
    '                rock.receiveShadow = receiveShadow;',
    '                group.add(rock);',
    '            } else if (shape === "ramp") {',
    '                var hw = dims.w / 2, hd = dims.d / 2, rh = dims.h;',
    '                var verts = new Float32Array([',
    '                    -hw, 0, -hd,  hw, 0, -hd,  hw, 0, hd,',
    '                    -hw, 0, -hd,  hw, 0, hd,  -hw, 0, hd,',
    '                    -hw, 0, hd,   hw, 0, hd,   hw, rh, hd,',
    '                    -hw, 0, hd,   hw, rh, hd,  -hw, rh, hd,',
    '                    -hw, 0, -hd,  hw, rh, hd,   hw, 0, -hd,',
    '                    -hw, 0, -hd, -hw, rh, hd,   hw, rh, hd,',
    '                    -hw, 0, -hd, -hw, 0, hd,  -hw, rh, hd,',
    '                     hw, 0, -hd,  hw, rh, hd,   hw, 0, hd',
    '                ]);',
    '                var rampGeo = new THREE.BufferGeometry();',
    '                rampGeo.setAttribute("position", new THREE.BufferAttribute(verts, 3));',
    '                rampGeo.computeVertexNormals();',
    '                var rampMesh = new THREE.Mesh(rampGeo, makeMat());',
    '                rampMesh.castShadow = castShadow;',
    '                rampMesh.receiveShadow = receiveShadow;',
    '                group.add(rampMesh);',
    '            } else if (shape === "sphere") {',
    '                var sRadius = Math.max(dims.w, dims.h, dims.d) / 2;',
    '                var sMesh = new THREE.Mesh(new THREE.SphereGeometry(sRadius, 24, 18), makeMat());',
    '                sMesh.scale.set(dims.w / (sRadius * 2), dims.h / (sRadius * 2), dims.d / (sRadius * 2));',
    '                sMesh.position.y = dims.h / 2;',
    '                sMesh.castShadow = castShadow;',
    '                sMesh.receiveShadow = receiveShadow;',
    '                group.add(sMesh);',
    '            } else if (shape === "cylinder") {',
    '                var cylR = Math.min(dims.w, dims.d) / 2;',
    '                var cylMesh = new THREE.Mesh(new THREE.CylinderGeometry(cylR, cylR, dims.h, 24), makeMat());',
    '                cylMesh.position.y = dims.h / 2;',
    '                cylMesh.castShadow = castShadow;',
    '                cylMesh.receiveShadow = receiveShadow;',
    '                group.add(cylMesh);',
    '            } else if (shape === "cone") {',
    '                var coneR = Math.min(dims.w, dims.d) / 2;',
    '                var coneMesh = new THREE.Mesh(new THREE.ConeGeometry(coneR, dims.h, 20), makeMat());',
    '                coneMesh.position.y = dims.h / 2;',
    '                coneMesh.castShadow = castShadow;',
    '                coneMesh.receiveShadow = receiveShadow;',
    '                group.add(coneMesh);',
    '            } else if (shape === "capsule") {',
    '                var capR = Math.min(dims.w, dims.d) / 2;',
    '                var capLen = Math.max(0.1, dims.h - capR * 2);',
    '                var capMesh = new THREE.Mesh(new THREE.CapsuleGeometry(capR, capLen, 8, 16), makeMat());',
    '                capMesh.position.y = dims.h / 2;',
    '                capMesh.castShadow = castShadow;',
    '                capMesh.receiveShadow = receiveShadow;',
    '                group.add(capMesh);',
    '            } else if (shape === "torus") {',
    '                var tMaj = Math.min(dims.w, dims.d) * 0.38;',
    '                var tTub = Math.max(0.08, tMaj * 0.35);',
    '                var torMesh = new THREE.Mesh(new THREE.TorusGeometry(tMaj, tTub, 14, 28), makeMat());',
    '                torMesh.position.y = tMaj + tTub;',
    '                torMesh.castShadow = castShadow;',
    '                torMesh.receiveShadow = receiveShadow;',
    '                group.add(torMesh);',
    '            } else if (shape === "plane") {',
    '                var plGeo = new THREE.PlaneGeometry(dims.w, dims.d);',
    '                var plMesh = new THREE.Mesh(plGeo, makeMat());',
    '                plMesh.rotation.x = -Math.PI / 2;',
    '                plMesh.position.y = 0.001;',
    '                plMesh.receiveShadow = true;',
    '                group.add(plMesh);',
    '            } else if (shape === "light") {',
    '                var pLgt = new THREE.PointLight(color, obj.lightIntensity3D !== undefined ? Number(obj.lightIntensity3D) : 2.4, obj.lightDistance3D !== undefined ? Number(obj.lightDistance3D) : 22, 1.5);',
    '                pLgt.position.set(0, 0.5, 0);',
    '                group.add(pLgt);',
    '            } else {',
    '                var boxMesh = new THREE.Mesh(new THREE.BoxGeometry(dims.w, dims.h, dims.d), makeMat());',
    '                boxMesh.position.y = dims.h / 2;',
    '                boxMesh.castShadow = castShadow;',
    '                boxMesh.receiveShadow = receiveShadow;',
    '                group.add(boxMesh);',
    '            }',
    '            return group;',
    '        }',
    '',
    '        function build3DSignature(obj) {',
    '            var d = getObject3DDimensions(obj);',
    '            var shape = inferShape3D(obj);',
    '            return [shape, obj.color || "", obj.imageUrl || "", obj.modelUrl || "", d.w.toFixed(2), d.h.toFixed(2), d.d.toFixed(2), obj.roughness3D, obj.metalness3D, obj.emissive3D, obj.emissiveIntensity3D, obj.lightIntensity3D, obj.lightDistance3D, obj.opacity].join("|");',
    '        }',
    '',
    '        function ensureThreeEngine() {',
    '            var lib = window.__R2D_THREE__;',
    '            if (!lib || !lib.THREE) return null;',
    '            var THREE = lib.THREE;',
    '            var container = document.getElementById("game3d-container");',
    '            if (!container) return null;',
    '            if (threeEngine) return threeEngine;',
    '            var glTest = document.createElement("canvas");',
    '            var gl = glTest.getContext("webgl2") || glTest.getContext("webgl");',
    '            var dbg = gl ? gl.getExtension("WEBGL_debug_renderer_info") : null;',
    '            var rendererStr = dbg && gl ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "") : "";',
    '            var isSw = /swiftshader|llvmpipe|software|mesa/i.test(rendererStr);',
    '            var renderer = null;',
    '            try {',
    '                renderer = new THREE.WebGLRenderer({ antialias: !isSw, powerPreference: "high-performance" });',
    '            } catch (eGl1) {',
    '                try {',
    '                    renderer = new THREE.WebGLRenderer({ antialias: false });',
    '                } catch (eGl2) {',
    '                    return null;',
    '                }',
    '            }',
    '            var maxDpr = (window.projectData && window.projectData.fourKRendering) ? 2.5 : (window.projectData && window.projectData.hdRendering ? 2 : 1.5);',
    '            renderer.setPixelRatio(isSw ? 1 : Math.min(window.devicePixelRatio || 1, maxDpr));',
    '            var initW = Math.max(1, container.clientWidth || window.innerWidth || 1024);',
    '            var initH = Math.max(1, container.clientHeight || window.innerHeight || 768);',
    '            renderer.setSize(initW, initH);',
    '            renderer.outputColorSpace = THREE.SRGBColorSpace;',
    '            renderer.toneMapping = THREE.ACESFilmicToneMapping;',
    '            renderer.toneMappingExposure = 1.05;',
    '            renderer.shadowMap.enabled = !isSw;',
    '            renderer.shadowMap.type = isSw ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;',
    '            renderer.domElement.style.touchAction = "none";',
    '            container.innerHTML = "";',
    '            container.appendChild(renderer.domElement);',
    '            var tScene = new THREE.Scene();',
    '            tScene.background = new THREE.Color(runtimeBackgroundColor || "#111827");',
    '            if (lib.RoomEnvironment) {',
    '                try {',
    '                    var pmrem = new THREE.PMREMGenerator(renderer);',
    '                    var envTarget = pmrem.fromScene(new lib.RoomEnvironment(), 0.04);',
    '                    tScene.environment = envTarget.texture;',
    '                } catch (eEnv) {}',
    '            }',
    '            var tCam = new THREE.PerspectiveCamera(55, initW / Math.max(1, initH), 0.1, 400);',
    '            tCam.position.set(0, 7, 12);',
    '            tCam.lookAt(0, 0, 0);',
    '            var controls = lib.OrbitControls ? new lib.OrbitControls(tCam, renderer.domElement) : null;',
    '            if (controls) { controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enabled = false; }',
    '            var ambient = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, camera3DRuntime.ambientIntensity !== undefined ? camera3DRuntime.ambientIntensity : 0.85);',
    '            var sun = new THREE.DirectionalLight(camera3DRuntime.sunColor || 0xfffbeb, camera3DRuntime.sunIntensity !== undefined ? camera3DRuntime.sunIntensity : 1.55);',
    '            sun.position.set(14, 22, 12);',
    '            sun.castShadow = !isSw;',
    '            if (sun.shadow) {',
    '                sun.shadow.mapSize.width = isSw ? 512 : 1024;',
    '                sun.shadow.mapSize.height = isSw ? 512 : 1024;',
    '                sun.shadow.camera.near = 1;',
    '                sun.shadow.camera.far = 80;',
    '                var dCam = 24;',
    '                sun.shadow.camera.left = -dCam;',
    '                sun.shadow.camera.right = dCam;',
    '                sun.shadow.camera.top = dCam;',
    '                sun.shadow.camera.bottom = -dCam;',
    '                sun.shadow.bias = -0.0005;',
    '            }',
    '            tScene.add(ambient);',
    '            tScene.add(sun);',
    '            var grid = new THREE.GridHelper(60, 60, 0x4f46e5, 0x262b3d);',
    '            grid.position.y = 0.002;',
    '            tScene.add(grid);',
    '            var floorGeo = new THREE.PlaneGeometry(160, 160);',
    '            floorGeo.rotateX(-Math.PI / 2);',
    '            var floorMat = new THREE.ShadowMaterial({ opacity: 0.25 });',
    '            var floorReceiver = new THREE.Mesh(floorGeo, floorMat);',
    '            floorReceiver.receiveShadow = true;',
    '            floorReceiver.position.y = 0;',
    '            tScene.add(floorReceiver);',
    '            var raycaster = new THREE.Raycaster();',
    '            var pointerNdc = new THREE.Vector2();',
    '            var dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);',
    '            var hitPoint = new THREE.Vector3();',
    '',
    '            var activeDrag3D = null;',
    '            var activeDrag3DSlot = 0;',
    '            renderer.domElement.addEventListener("pointerdown", function(e) {',
    '                if (!window.audioContext) {',
    '                    try { window.audioContext = new (window.AudioContext || window.webkitAudioContext)(); } catch(errAudio) {}',
    '                }',
    '                if (window.audioContext && window.audioContext.state === "suspended") window.audioContext.resume().catch(function(){});',
    '                if (dialogueElement) {',
    '                    var dCb = dialogueElement._onComplete;',
    '                    dialogueElement.remove();',
    '                    dialogueElement = null;',
    '                    frameDialogueEnd = true;',
    '                    if (typeof dCb === "function") dCb();',
    '                    return;',
    '                }',
    '                var winHit3D = (typeof playerWindowsEnabled !== "undefined" && playerWindowsEnabled && typeof resolve3DViewportAtClientPoint === "function") ? resolve3DViewportAtClientPoint(e.clientX, e.clientY) : null;',
    '                if (winHit3D && winHit3D.slot) {',
    '                    if (typeof setFocusedPlayerSlot === "function") setFocusedPlayerSlot(winHit3D.slot);',
    '                    pointerNdc.x = winHit3D.ndcX;',
    '                    pointerNdc.y = winHit3D.ndcY;',
    '                    tCam.aspect = winHit3D.vp.bodyW / Math.max(1, winHit3D.vp.bodyH);',
    '                    tCam.updateProjectionMatrix();',
    '                    if (winHit3D.obj && typeof positionThreeCamForTarget === "function") {',
    '                        positionThreeCamForTarget(winHit3D.obj, true, winHit3D.slot);',
    '                    }',
    '                    tCam.updateMatrixWorld();',
    '                } else {',
    '                    var rect = renderer.domElement.getBoundingClientRect();',
    '                    pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;',
    '                    pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;',
    '                }',
    '                raycaster.setFromCamera(pointerNdc, tCam);',
    '                var groups = [];',
    '                threeEngine.meshMap.forEach(function(entry) { if (entry.group.visible) groups.push(entry.group); });',
    '                var hits = raycaster.intersectObjects(groups, true);',
    '                var clickedObj = null;',
    '                if (hits.length > 0) {',
    '                    var curr = hits[0].object;',
    '                    while (curr && !curr.userData.gameObjectId) curr = curr.parent;',
    '                    if (curr && curr.userData.gameObjectId) {',
    '                        clickedObj = gameObjects.find(function(o) { return o.id === curr.userData.gameObjectId; });',
    '                        if (clickedObj && winHit3D && winHit3D.slot && typeof getObjectPlayerNumber === "function") {',
    '                            var clickedSlot3 = getObjectPlayerNumber(clickedObj);',
    '                            if (clickedSlot3 > 0 && clickedSlot3 !== winHit3D.slot) {',
    '                                clickedObj = null;',
    '                            }',
    '                        }',
    '                        if (clickedObj) {',
    '                            var objsById = new Map(gameObjects.map(function(o) { return [o.id, o]; }));',
    '                            var chain = [];',
    '                            var curNode = clickedObj;',
    '                            var safetyCnt = 100;',
    '                            while (curNode && safetyCnt-- > 0) {',
    '                                chain.push(curNode);',
    '                                if (!curNode.parentId) break;',
    '                                curNode = objsById.get(curNode.parentId);',
    '                            }',
    '                            chain.forEach(function(chainObj) {',
    '                                frameClicks.push({ name: chainObj.name, id: chainObj.id });',
    '                                (chainObj.scripts || []).forEach(function(s) {',
    '                                    if (s.trigger === "OnClick") {',
    '                                        var sIdClick = s.id || s.trigger;',
    '                                        executeActionsSequential(s.actions, chainObj, false, 0, false, undefined, "obj-" + chainObj.id + "-script-" + sIdClick);',
    '                                    }',
    '                                });',
    '                            });',
    '                            pointerDownObject = { id: clickedObj.id, name: clickedObj.name };',
    '                            if (clickedObj.isDraggable) {',
    '                                var p3 = getObject3DPosition(clickedObj);',
    '                                dragPlane.set(new THREE.Vector3(0, 1, 0), -p3.y);',
    '                                if (raycaster.ray.intersectPlane(dragPlane, hitPoint)) {',
    '                                    if (controls) controls.enabled = false;',
    '                                    activeDrag3DSlot = (winHit3D && winHit3D.slot) ? winHit3D.slot : 0;',
    '                                    activeDrag3D = { id: clickedObj.id, offsetX: p3.x - hitPoint.x, offsetZ: p3.z - hitPoint.z, planeY: p3.y, initialX: clickedObj.x, initialY: clickedObj.y, initialPos3D: { x: p3.x, y: p3.y, z: p3.z } };',
    '                                }',
    '                            }',
    '                        }',
    '                    }',
    '                }',
    '                if (!activeDrag3D && camera3DRuntime.movementEnabled !== false && resolveCam3DMode() !== "freeOrbit") {',
    '                    camera3DRuntime.isOrbiting = true;',
    '                    activeCamera3DOrbitSlot = (winHit3D && winHit3D.slot) ? winHit3D.slot : null;',
    '                    camera3DRuntime.lastPointerX = e.clientX;',
    '                    camera3DRuntime.lastPointerY = e.clientY;',
    '                    camera3DRuntime.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });',
    '                    try { renderer.domElement.setPointerCapture(e.pointerId); } catch(errCap) {}',
    '                    if (camera3DRuntime.activePointers.size === 2) {',
    '                        var pts = Array.from(camera3DRuntime.activePointers.values());',
    '                        camera3DRuntime.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);',
    '                        var slotCamP = (activeCamera3DOrbitSlot && typeof get3DCamStateForSlot === "function") ? get3DCamStateForSlot(activeCamera3DOrbitSlot) : camera3DRuntime;',
    '                        camera3DRuntime.pinchBaseDistance = slotCamP.distance || 9;',
    '                    }',
    '                }',
    '            });',
    '',
    '            renderer.domElement.addEventListener("pointermove", function(e) {',
    '                if (activeDrag3D) {',
    '                    var dObj = gameObjects.find(function(o) { return o.id === activeDrag3D.id; });',
    '                    if (dObj) {',
    '                        if (activeDrag3DSlot && typeof resolve3DViewportAtClientPoint === "function") {',
    '                            var dragWin3D = resolve3DViewportAtClientPoint(e.clientX, e.clientY, activeDrag3DSlot);',
    '                            if (dragWin3D) {',
    '                                pointerNdc.x = dragWin3D.ndcX;',
    '                                pointerNdc.y = dragWin3D.ndcY;',
    '                                tCam.aspect = dragWin3D.vp.bodyW / Math.max(1, dragWin3D.vp.bodyH);',
    '                                tCam.updateProjectionMatrix();',
    '                                if (dragWin3D.obj && typeof positionThreeCamForTarget === "function") {',
    '                                    positionThreeCamForTarget(dragWin3D.obj, true, activeDrag3DSlot);',
    '                                }',
    '                                tCam.updateMatrixWorld();',
    '                            }',
    '                        } else {',
    '                            var rectD = renderer.domElement.getBoundingClientRect();',
    '                            pointerNdc.x = ((e.clientX - rectD.left) / Math.max(1, rectD.width)) * 2 - 1;',
    '                            pointerNdc.y = -((e.clientY - rectD.top) / Math.max(1, rectD.height)) * 2 + 1;',
    '                        }',
    '                        raycaster.setFromCamera(pointerNdc, tCam);',
    '                        dragPlane.set(new THREE.Vector3(0, 1, 0), -activeDrag3D.planeY);',
    '                        if (raycaster.ray.intersectPlane(dragPlane, hitPoint)) {',
    '                            var pCur = getObject3DPosition(dObj);',
    '                            if (!dObj.dragXLocked) pCur.x = hitPoint.x + activeDrag3D.offsetX;',
    '                            if (!dObj.dragYLocked) pCur.z = hitPoint.z + activeDrag3D.offsetZ;',
    '                            dObj.position3D = pCur;',
    '                            dObj.vx3D = 0; dObj.vz3D = 0;',
    '                            sync3DTo2D(dObj);',
    '                        }',
    '                    }',
    '                    return;',
    '                }',
    '                var activeCamModeMove = resolveCam3DMode();',
    '                if (camera3DRuntime.isOrbiting && camera3DRuntime.movementEnabled !== false && activeCamModeMove !== "freeOrbit") {',
    '                    var targetCamState = (typeof playerWindowsEnabled !== "undefined" && playerWindowsEnabled && activeCamera3DOrbitSlot && typeof get3DCamStateForSlot === "function") ? get3DCamStateForSlot(activeCamera3DOrbitSlot) : camera3DRuntime;',
    '                    camera3DRuntime.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });',
    '                    if (camera3DRuntime.activePointers.size >= 2 && camera3DRuntime.pinchDist && camera3DRuntime.pinchBaseDistance) {',
    '                        var pts2 = Array.from(camera3DRuntime.activePointers.values());',
    '                        var curPinch = Math.hypot(pts2[0].x - pts2[1].x, pts2[0].y - pts2[1].y);',
    '                        if (curPinch > 10) {',
    '                            var ratio = curPinch / camera3DRuntime.pinchDist;',
    '                            targetCamState.distance = Math.max(2.5, Math.min(35, camera3DRuntime.pinchBaseDistance / ratio));',
    '                        }',
    '                    } else {',
    '                        var dx = e.clientX - camera3DRuntime.lastPointerX;',
    '                        var dy = e.clientY - camera3DRuntime.lastPointerY;',
    '                        camera3DRuntime.lastPointerX = e.clientX;',
    '                        camera3DRuntime.lastPointerY = e.clientY;',
    '                        targetCamState.yaw = (targetCamState.yaw || 0) - dx * 0.006;',
    '                        if (activeCamModeMove === "firstPerson") {',
    '                            var curFp = targetCamState.fpPitch !== undefined ? targetCamState.fpPitch : 0;',
    '                            targetCamState.fpPitch = Math.max(-1.35, Math.min(1.35, curFp - dy * 0.005));',
    '                        } else {',
    '                            var curP = targetCamState.pitch !== undefined ? targetCamState.pitch : 0.38;',
    '                            targetCamState.pitch = Math.max(-0.35, Math.min(1.45, curP + dy * 0.005));',
    '                        }',
    '                    }',
    '                }',
    '            });',
    '',
    '            var endPointer = function(e) {',
    '                if (!isCurrentScene3D) return;',
    '                try { if (e && e.pointerId !== undefined) renderer.domElement.releasePointerCapture(e.pointerId); } catch(errRel) {}',
    '                if (e && e.pointerId !== undefined) camera3DRuntime.activePointers.delete(e.pointerId);',
    '                if (camera3DRuntime.activePointers.size < 2) {',
    '                    camera3DRuntime.pinchDist = null; camera3DRuntime.pinchBaseDistance = null;',
    '                    if (camera3DRuntime.activePointers.size === 1) {',
    '                        var remPt = Array.from(camera3DRuntime.activePointers.values())[0];',
    '                        camera3DRuntime.lastPointerX = remPt.x;',
    '                        camera3DRuntime.lastPointerY = remPt.y;',
    '                    }',
    '                }',
    '                if (camera3DRuntime.activePointers.size === 0) camera3DRuntime.isOrbiting = false;',
    '                var relObjsById = new Map(gameObjects.map(function(o) { return [o.id, o]; }));',
    '                var releasedSeeds = [];',
    '                if (activeDrag3D) {',
    '                    var draggedObj = relObjsById.get(activeDrag3D.id);',
    '                    if (draggedObj) {',
    '                        releasedSeeds.push(draggedObj);',
    '                        draggedObj.vx = 0; draggedObj.vy = 0; draggedObj.vx3D = 0; draggedObj.vz3D = 0;',
    '                        if (draggedObj.dragDropBehavior === "return") {',
    '                            if (activeDrag3D.initialPos3D) {',
    '                                draggedObj.position3D = { x: activeDrag3D.initialPos3D.x, y: activeDrag3D.initialPos3D.y, z: activeDrag3D.initialPos3D.z };',
    '                                sync3DTo2D(draggedObj);',
    '                            } else if (activeDrag3D.initialX !== undefined) {',
    '                                draggedObj.x = activeDrag3D.initialX; draggedObj.y = activeDrag3D.initialY;',
    '                                var retPos = getObject3DPosition(draggedObj);',
    '                                retPos.x = draggedObj.x / 50; retPos.z = draggedObj.y / 50;',
    '                                draggedObj.position3D = retPos;',
    '                            }',
    '                        }',
    '                    }',
    '                }',
    '                if (pointerDownObject) {',
    '                    var downObj = relObjsById.get(pointerDownObject.id);',
    '                    if (downObj && !releasedSeeds.some(function(r) { return r.id === downObj.id; })) {',
    '                        releasedSeeds.push(downObj);',
    '                    }',
    '                }',
    '                if (pointerDownUiId !== null) {',
    '                    var uiRelObj = relObjsById.get(pointerDownUiId);',
    '                    if (uiRelObj && !releasedSeeds.some(function(r) { return r.id === uiRelObj.id; })) {',
    '                        releasedSeeds.push(uiRelObj);',
    '                    }',
    '                }',
    '                if (releasedSeeds.length === 0 && e && e.clientX !== undefined && e.clientY !== undefined) {',
    '                    var rectUp = renderer.domElement.getBoundingClientRect();',
    '                    if (rectUp.width > 0 && rectUp.height > 0 && e.clientX >= rectUp.left && e.clientX <= rectUp.right && e.clientY >= rectUp.top && e.clientY <= rectUp.bottom) {',
    '                        pointerNdc.x = ((e.clientX - rectUp.left) / rectUp.width) * 2 - 1;',
    '                        pointerNdc.y = -((e.clientY - rectUp.top) / rectUp.height) * 2 + 1;',
    '                        raycaster.setFromCamera(pointerNdc, tCam);',
    '                        var upGroups = [];',
    '                        threeEngine.meshMap.forEach(function(entry) { if (entry.group.visible) upGroups.push(entry.group); });',
    '                        var upHits = raycaster.intersectObjects(upGroups, true);',
    '                        if (upHits.length > 0) {',
    '                            var upCurr = upHits[0].object;',
    '                            while (upCurr && !upCurr.userData.gameObjectId) upCurr = upCurr.parent;',
    '                            if (upCurr && upCurr.userData.gameObjectId) {',
    '                                var hitUpObj = relObjsById.get(upCurr.userData.gameObjectId);',
    '                                if (hitUpObj) releasedSeeds.push(hitUpObj);',
    '                            }',
    '                        }',
    '                    }',
    '                }',
    '                var releasedChain = new Map();',
    '                releasedSeeds.forEach(function(seedObj) {',
    '                    var cNode = seedObj;',
    '                    var sCnt = 100;',
    '                    while (cNode && sCnt-- > 0) {',
    '                        if (!releasedChain.has(cNode.id)) releasedChain.set(cNode.id, cNode);',
    '                        if (!cNode.parentId) break;',
    '                        cNode = relObjsById.get(cNode.parentId);',
    '                    }',
    '                });',
    '                releasedChain.forEach(function(relObj) {',
    '                    if (!frameObjectReleases.some(function(r) { return r.id === relObj.id; })) {',
    '                        frameObjectReleases.push({ id: relObj.id, name: relObj.name });',
    '                    }',
    '                    if (relObj.scripts) {',
    '                        relObj.scripts.forEach(function(s) {',
    '                            if (s.trigger === "OnObjectReleased") {',
    '                                var sIdRel = s.id || s.trigger;',
    '                                executeActionsSequential(s.actions, relObj, false, 0, false, undefined, "obj-" + relObj.id + "-script-" + sIdRel);',
    '                            }',
    '                        });',
    '                    }',
    '                });',
    '                activeDrag3D = null;',
    '                activeDrag3DSlot = 0;',
    '                activeCamera3DOrbitSlot = null;',
    '                pointerDownObject = null;',
    '                pointerDownUiId = null;',
    '                if (controls) controls.enabled = (resolveCam3DMode() === "freeOrbit") && (camera3DRuntime.movementEnabled !== false);',
    '            };',
    '            renderer.domElement.addEventListener("pointerup", endPointer);',
    '            renderer.domElement.addEventListener("pointercancel", endPointer);',
    '            window.addEventListener("pointerup", function(e) {',
    '                if (isCurrentScene3D && e.target !== renderer.domElement && (activeDrag3D || pointerDownObject || pointerDownUiId !== null || camera3DRuntime.isOrbiting)) {',
    '                    endPointer(e);',
    '                }',
    '            });',
    '            window.addEventListener("pointercancel", function(e) {',
    '                if (isCurrentScene3D && e.target !== renderer.domElement && (activeDrag3D || pointerDownObject || pointerDownUiId !== null || camera3DRuntime.isOrbiting)) {',
    '                    endPointer(e);',
    '                }',
    '            });',
    '            renderer.domElement.addEventListener("wheel", function(e) {',
    '                if (resolveCam3DMode() !== "freeOrbit") {',
    '                    e.preventDefault();',
    '                    if (camera3DRuntime.movementEnabled !== false) {',
    '                        var wheelWin3D = (typeof playerWindowsEnabled !== "undefined" && playerWindowsEnabled && typeof resolve3DViewportAtClientPoint === "function") ? resolve3DViewportAtClientPoint(e.clientX, e.clientY) : null;',
    '                        if (wheelWin3D && wheelWin3D.slot && typeof setFocusedPlayerSlot === "function") {',
    '                            setFocusedPlayerSlot(wheelWin3D.slot);',
    '                        }',
    '                        var targetCamWheel = (wheelWin3D && wheelWin3D.slot && typeof get3DCamStateForSlot === "function") ? get3DCamStateForSlot(wheelWin3D.slot) : camera3DRuntime;',
    '                        var curDist = targetCamWheel.distance || 9;',
    '                        targetCamWheel.distance = Math.max(2.5, Math.min(35, curDist + e.deltaY * 0.008));',
    '                    }',
    '                }',
    '            }, { passive: false });',
    '',
    '            window.addEventListener("resize", function() {',
    '                if (!threeEngine || !isCurrentScene3D) return;',
    '                var w = container.clientWidth || window.innerWidth;',
    '                var h = Math.max(1, container.clientHeight || window.innerHeight);',
    '                tCam.aspect = w / h; tCam.updateProjectionMatrix();',
    '                renderer.setSize(w, h);',
    '            });',
    '            threeEngine = { renderer: renderer, scene: tScene, camera: tCam, controls: controls, ambient: ambient, sun: sun, meshMap: new Map(), GLTFLoader: lib.GLTFLoader, THREE: THREE };',
    '            return threeEngine;',
    '        }',
    '',
    '        function clearThreeMeshes() {',
    '            if (typeof activePoseAnimations !== "undefined") activePoseAnimations.clear();',
    '            threeSkyboxUrl = "";',
    '            if (threeSkyboxTexture) {',
    '                try { threeSkyboxTexture.dispose(); } catch (eTex) {}',
    '                threeSkyboxTexture = null;',
    '            }',
    '            if (!threeEngine) return;',
    '            threeEngine.meshMap.forEach(function(entry) {',
    '                threeEngine.scene.remove(entry.group);',
    '                disposeThreeResources(entry.group);',
    '            });',
    '            threeEngine.meshMap.clear();',
    '        }',
    '',
    '        function stepAndRender3D(deltaTime, activeActions) {',
    '            var startGen3D = sceneGeneration;',
    '            var controllablePlayers3D = gameObjects.filter(function(o) {',
    '                return !o.isUI && (typeof isObjectActiveInScene !== "function" || isObjectActiveInScene(o)) && (o.behaviors || []).some(function(b) {',
    '                    return b.name === "Player3D" || b.name === "PlatformerCharacter" || b.name === "TopDownRPGMovement";',
    '                });',
    '            });',
    '            var localNetPreferred3D = (typeof isOnlineNetActive === "function" && isOnlineNetActive() && !playerWindowsEnabled && typeof netMpState !== "undefined")',
    '                ? controllablePlayers3D.find(function(p) { return typeof getObjectPlayerNumber === "function" && getObjectPlayerNumber(p) === netMpState.localSlot; })',
    '                : null;',
    '            var currentControlledId3D = localNetPreferred3D ? localNetPreferred3D.id : ((typeof selectedPlayerId !== "undefined" && selectedPlayerId !== null && controllablePlayers3D.some(function(p) { return p.id === selectedPlayerId; }))',
    '                ? selectedPlayerId',
    '                : (controllablePlayers3D[0] ? controllablePlayers3D[0].id : undefined));',
    '            var nowMs = typeof sceneElapsedMs !== "undefined" ? sceneElapsedMs : performance.now();',
    '',
    '            function resolve3DSolidsForObject(obj, dt, moveVelX, moveVelY, moveVelZ, isPlayerControlled, hasGravity3D) {',
    '                if (!obj.position3D) obj.position3D = getObject3DPosition(obj);',
    '                var worldMap3D = new Map();',
    '                for (var wi = 0; wi < gameObjects.length; wi++) worldMap3D.set(gameObjects[wi].id, gameObjects[wi]);',
    '                var solids3D = gameObjects.filter(function(s) { return s.id !== obj.id && isSolidObject3D(s); });',
    '                var nowPhys = nowMs;',
    '                var activePoseSelf = typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(obj.id) : null;',
    '                var boss3DBeh = (obj.behaviors || []).find(function(b) { return b.name === "Boss3D" || b.name === "Boss"; });',
    '                var useStableYaw3 = isPlayerControlled || !!boss3DBeh || inferShape3D(obj) === "character";',
    '                var bObj = getEffectiveObject3DBoundsExport(obj, activePoseSelf, nowPhys, { stableYawXZ: useStableYaw3, objectsById: worldMap3D });',
    '                var poseOffX = bObj.centerX - obj.position3D.x;',
    '                var poseOffY = bObj.minY - obj.position3D.y;',
    '                var poseOffZ = bObj.centerZ - obj.position3D.z;',
    '                var prevPoseOffY = typeof obj._prevPoseOffY === "number" ? obj._prevPoseOffY : poseOffY;',
    '                var poseShiftY = Math.abs(poseOffY - prevPoseOffY);',
    '                var wasGrounded3D = Boolean(obj.grounded3D);',
    '                var horizSpeed = Math.hypot(moveVelX, moveVelZ);',
    '',
    '                if (obj._standingPlatformId3D && moveVelY <= 0.15) {',
    '                    var plat3D = solids3D.find(function(s) { return s.id === obj._standingPlatformId3D; });',
    '                    if (plat3D) {',
    '                        var isStickyP3 = !(plat3D.behaviors || []).some(function(b) { return (b.name === "Oscillate3D" || b.name === "Oscillate" || b.name === "Patrol3D" || b.name === "Patrol") && b.properties && b.properties.sticky === false; });',
    '                        if (isStickyP3) {',
    '                            obj.position3D.x += plat3D._platformDx3D || 0;',
    '                            obj.position3D.z += plat3D._platformDz3D || 0;',
    '                            obj.position3D.y += plat3D._platformDy3D || 0;',
    '                        }',
    '                    }',
    '                }',
    '                if (moveVelY <= 0.15) {',
    '                    var bNowCarry = getEffectiveObject3DBoundsExport(obj, activePoseSelf, nowPhys, { stableYawXZ: useStableYaw3, objectsById: worldMap3D });',
    '                    for (var sr = 0; sr < solids3D.length; sr++) {',
    '                        var sR = solids3D[sr], pDyR = sR._platformDy3D || 0;',
    '                        if (pDyR > 0.0001) {',
    '                            var bSolidR = getEffectiveObject3DBoundsExport(sR, typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(sR.id) : null, nowPhys, { objectsById: worldMap3D });',
    '                            var walkYR = getWalkableSurface3DExport(bNowCarry.centerX, bNowCarry.centerZ, bNowCarry.hx, bNowCarry.hz, bSolidR);',
    '                            if (walkYR !== null) {',
    '                                var prevTopR = walkYR - pDyR;',
    '                                var colMinYR = bNowCarry.minY;',
    '                                if (colMinYR >= prevTopR - 0.18 && colMinYR < walkYR) {',
    '                                    obj.position3D.y = walkYR - poseOffY;',
    '                                    obj.vy3D = 0; obj.grounded3D = true; obj.grounded = true;',
    '                                    obj._standingPlatformId3D = sR.id;',
    '                                }',
    '                            }',
    '                        }',
    '                    }',
    '                }',
    '',
    '                obj.position3D.x += moveVelX * dt;',
    '                obj.position3D.z += moveVelZ * dt;',
    '                for (var sx = 0; sx < solids3D.length; sx++) {',
    '                    var sX = solids3D[sx];',
    '                    var bSolidX = getEffectiveObject3DBoundsExport(sX, typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(sX.id) : null, nowPhys, { objectsById: worldMap3D });',
    '                    var bCurrX = getEffectiveObject3DBoundsExport(obj, activePoseSelf, nowPhys, { stableYawXZ: useStableYaw3, objectsById: worldMap3D });',
    '                    var walkYX = getWalkableSurface3DExport(bCurrX.centerX, bCurrX.centerZ, bCurrX.hx, bCurrX.hz, bSolidX);',
    '                    if (walkYX !== null && moveVelY <= 0.15) {',
    '                        var stepUpTol = (bSolidX.shape3D === "ramp" ? Math.max(0.45, horizSpeed * dt + 0.25) : Math.max(0.18, Math.max(0, sX._platformDy3D || 0) + 0.14)) + (wasGrounded3D ? poseShiftY : 0);',
    '                        var snapDownTol = wasGrounded3D ? Math.max(0.32, horizSpeed * dt * 1.8 + 0.12) + poseShiftY : 0.14;',
    '                        if (bCurrX.minY >= walkYX - stepUpTol && bCurrX.minY <= walkYX + snapDownTol) {',
    '                            obj.position3D.y = walkYX - poseOffY;',
    '                            obj.vy3D = Math.min(0, obj.vy3D || 0);',
    '                            obj.grounded3D = true; obj.grounded = true;',
    '                            obj._standingPlatformId3D = sX.id;',
    '                            continue;',
    '                        }',
    '                    }',
    '                    var mtv = solveOBBCollision3DExport(bCurrX, bSolidX, 0);',
    '                    if (!mtv || mtv.depth <= 1e-4) continue;',
    '                    if (mtv.y > 0.55 * mtv.depth && moveVelY <= 0.15 && walkYX !== null && bCurrX.minY >= walkYX - 0.25) {',
    '                        obj.position3D.y = walkYX - poseOffY;',
    '                        obj.vy3D = Math.min(0, obj.vy3D || 0);',
    '                        obj.grounded3D = true; obj.grounded = true;',
    '                        obj._standingPlatformId3D = sX.id;',
    '                        continue;',
    '                    }',
    '                    var horizMag = Math.hypot(mtv.x, mtv.z);',
    '                    if (horizMag > 1e-4 && Math.abs(mtv.y) <= 0.72 * mtv.depth) {',
    '                        obj.position3D.x += mtv.x;',
    '                        obj.position3D.z += mtv.z;',
    '                        if (horizMag >= Math.abs(mtv.y) && bCurrX.minY < bSolidX.maxY - 0.12) {',
    '                            pushCollisionEvent({ obj1Id: obj.id, obj2Id: sX.id, obj1Name: obj.name, obj2Name: sX.name, type: "OnHorizontalCollision", dirX: bCurrX.centerX <= bSolidX.centerX ? -1 : 1, dirY: 0 });',
    '                        }',
    '                        var nxH = mtv.x / horizMag, nzH = mtv.z / horizMag;',
    '                        if (!isPlayerControlled) {',
    '                            var vx = obj.vx3D || 0, vz = obj.vz3D || 0;',
    '                            var vn = vx * nxH + vz * nzH;',
    '                            if (vn < 0) {',
    '                                obj.vx3D = Math.abs(nxH) > 0.9 ? 0 : vx - vn * nxH;',
    '                                obj.vz3D = Math.abs(nzH) > 0.9 ? 0 : vz - vn * nzH;',
    '                            }',
    '                        }',
    '                        var burstH = obj._burstImpulse3D;',
    '                        if (burstH) {',
    '                            var bn = (burstH.x || 0) * nxH + (burstH.z || 0) * nzH;',
    '                            if (bn < 0) {',
    '                                burstH.x -= bn * nxH;',
    '                                burstH.z -= bn * nzH;',
    '                                if (Math.abs(burstH.x) < 1e-3) burstH.x = 0;',
    '                                if (Math.abs(burstH.z) < 1e-3) burstH.z = 0;',
    '                            }',
    '                        }',
    '                    } else {',
    '                        if (mtv.y > 0 && moveVelY > 0.15) {',
    '                            obj.position3D.y += mtv.y;',
    '                        } else {',
    '                            obj.position3D.y += mtv.y;',
    '                            pushCollisionEvent({ obj1Id: obj.id, obj2Id: sX.id, obj1Name: obj.name, obj2Name: sX.name, type: "OnVerticalCollision", dirX: 0, dirY: mtv.y >= 0 ? -1 : 1 });',
    '                            if (mtv.y > 0) {',
    '                                obj.vy3D = Math.min(0, obj.vy3D || 0); obj.grounded3D = true; obj.grounded = true; obj._standingPlatformId3D = sX.id;',
    '                            } else if (mtv.y < 0 && (obj.vy3D || 0) > 0) {',
    '                                obj.vy3D = 0;',
    '                                if (obj._burstImpulse3D) obj._burstImpulse3D.y = 0;',
    '                            }',
    '                        }',
    '                    }',
    '                }',
    '',
    '                if (hasGravity3D || moveVelY !== 0) {',
    '                    obj.grounded3D = false; obj.grounded = false; obj._standingPlatformId3D = null;',
    '                    obj.position3D.y += moveVelY * dt;',
    '                    for (var sy = 0; sy < solids3D.length; sy++) {',
    '                        var sY = solids3D[sy];',
    '                        var bSolidY = getEffectiveObject3DBoundsExport(sY, typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(sY.id) : null, nowPhys, { objectsById: worldMap3D });',
    '                        var bCurrY = getEffectiveObject3DBoundsExport(obj, activePoseSelf, nowPhys, { stableYawXZ: useStableYaw3, objectsById: worldMap3D });',
    '                        var walkYY = getWalkableSurface3DExport(bCurrY.centerX, bCurrY.centerZ, bCurrY.hx, bCurrY.hz, bSolidY);',
    '                        var downSnap = wasGrounded3D ? Math.max(0.32, horizSpeed * dt * 1.8 + 0.14) + poseShiftY : Math.max(0.16, Math.abs(moveVelY) * dt + 0.08);',
    '                        var upTol = Math.max(0.4, Math.abs(moveVelY) * dt + 0.2) + (wasGrounded3D ? poseShiftY : 0);',
    '                        if (walkYY !== null && moveVelY <= 0.15 && bCurrY.minY <= walkYY + downSnap && bCurrY.minY >= walkYY - upTol) {',
    '                            pushCollisionEvent({ obj1Id: obj.id, obj2Id: sY.id, obj1Name: obj.name, obj2Name: sY.name, type: "OnVerticalCollision", dirX: 0, dirY: -1 });',
    '                            obj.position3D.y = walkYY - poseOffY;',
    '                            obj.vy3D = 0;',
    '                            if (obj._burstImpulse3D) obj._burstImpulse3D.y = 0;',
    '                            obj.grounded3D = true; obj.grounded = true; obj.doubleJumped = false;',
    '                            obj._standingPlatformId3D = sY.id;',
    '                            continue;',
    '                        }',
    '                        var mtvY = solveOBBCollision3DExport(bCurrY, bSolidY, 0);',
    '                        if (mtvY && mtvY.depth > 1e-4) {',
    '                            if (mtvY.y > 0.35 * mtvY.depth && moveVelY <= 0.15) {',
    '                                pushCollisionEvent({ obj1Id: obj.id, obj2Id: sY.id, obj1Name: obj.name, obj2Name: sY.name, type: "OnVerticalCollision", dirX: 0, dirY: -1 });',
    '                                obj.position3D.y += mtvY.y;',
    '                                obj.vy3D = 0;',
    '                                if (obj._burstImpulse3D) obj._burstImpulse3D.y = 0;',
    '                                obj.grounded3D = true; obj.grounded = true; obj.doubleJumped = false;',
    '                                obj._standingPlatformId3D = sY.id;',
    '                            } else if (mtvY.y < -0.35 * mtvY.depth && moveVelY > 0) {',
    '                                pushCollisionEvent({ obj1Id: obj.id, obj2Id: sY.id, obj1Name: obj.name, obj2Name: sY.name, type: "OnVerticalCollision", dirX: 0, dirY: 1 });',
    '                                obj.position3D.y += mtvY.y;',
    '                                obj.vy3D = 0;',
    '                                if (obj._burstImpulse3D) obj._burstImpulse3D.y = 0;',
    '                            } else if (Math.hypot(mtvY.x, mtvY.z) > 1e-4) {',
    '                                obj.position3D.x += mtvY.x;',
    '                                obj.position3D.z += mtvY.z;',
    '                                pushCollisionEvent({ obj1Id: obj.id, obj2Id: sY.id, obj1Name: obj.name, obj2Name: sY.name, type: "OnHorizontalCollision", dirX: bCurrY.centerX <= bSolidY.centerX ? -1 : 1, dirY: 0 });',
    '                            }',
    '                        }',
    '                    }',
    '                    if ((hasGravity3D || moveVelY < 0) && moveVelY <= 0.15 && (obj.position3D.y + poseOffY) <= 0) {',
    '                        obj.position3D.y = -poseOffY; obj.vy3D = 0;',
    '                        if (obj._burstImpulse3D) obj._burstImpulse3D.y = 0;',
    '                        obj.grounded3D = true; obj.grounded = true; obj.doubleJumped = false;',
    '                    }',
    '                }',
    '                obj._prevPoseOffY = poseOffY;',
    '                if (obj._effectiveVel3D && obj.grounded3D) {',
    '                    obj._effectiveVel3D.y = obj.vy3D || 0;',
    '                }',
    '            }',
    '',
    '            // Snapshot previous-frame 3D bounds before movement/physics for accurate collision axis classification',
    '            var snapMap3D = new Map();',
    '            for (var si3 = 0; si3 < gameObjects.length; si3++) snapMap3D.set(gameObjects[si3].id, gameObjects[si3]);',
    '            gameObjects.forEach(function(oSnap) {',
    '                if (oSnap.isUI) return;',
    '                try {',
    '                    oSnap._prevBounds3D = getEffectiveObject3DBoundsExport(oSnap, typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(oSnap.id) : null, nowMs, { objectsById: snapMap3D });',
    '                } catch (eSnap3) {}',
    '            });',
    '',
    '            // Pre-update 3D solid platforms before dynamic physics so moving solids never lag or eject players sideways',
    '            gameObjects.forEach(function(s) {',
    '                if (s.isUI || !isSolidObject3D(s)) return;',
    '                if (!s.position3D) s.position3D = getObject3DPosition(s);',
    '                if (!s.scale3D) { var dInitS = getObject3DDimensions(s); s.scale3D = { x: dInitS.w, y: dInitS.h, z: dInitS.d }; }',
    '                if (!s.rotation3D) s.rotation3D = getObject3DRotation(s);',
    '                var prevS = s._lastSolidPos3D || { x: s.position3D.x, y: s.position3D.y, z: s.position3D.z };',
    '                if (s.tweens && s.tweens.length > 0) {',
    '                    s.tweens = s.tweens.filter(function(tween) {',
    '                        var elapsed = nowMs - tween.startTime;',
    '                        var progress = tween.duration > 0 ? Math.min(1, elapsed / tween.duration) : 1;',
    '                        if (tween.type === "position") {',
    '                            var cur2DX = tween.startX + (tween.endX - tween.startX) * progress;',
    '                            var cur2DY = tween.startY + (tween.endY - tween.startY) * progress;',
    '                            s.x = cur2DX; s.y = cur2DY;',
    '                            s.position3D.x = (cur2DX + (s.width || 50) / 2) / 50;',
    '                            s.position3D.z = (cur2DY + (s.height || 50) / 2) / 50;',
    '                        } else if (tween.type === "rotation") {',
    '                            var rotDeg = tween.startRotation + (tween.endRotation - tween.startRotation) * progress;',
    '                            s.rotation = rotDeg; s.rotation3D.y = -(rotDeg * Math.PI) / 180;',
    '                        } else if (tween.type === "scale") {',
    '                            var sxTw = tween.startScaleX + (tween.endScaleX - tween.startScaleX) * progress;',
    '                            var syTw = tween.startScaleY + (tween.endScaleY - tween.startScaleY) * progress;',
    '                            s.scaleX = sxTw; s.scaleY = syTw;',
    '                            s.scale3D.x = Math.max(0.05, sxTw); s.scale3D.y = Math.max(0.05, syTw); s.scale3D.z = Math.max(0.05, sxTw);',
    '                        }',
    '                        return progress < 1;',
    '                    });',
    '                }',
    '                if (s.followTarget) {',
    '                    var fTgtS = gameObjects.find(function(o) { return o.name === s.followTarget; });',
    '                    if (fTgtS) {',
    '                        var fPosS = getObject3DPosition(fTgtS);',
    '                        var fDxS = fPosS.x - s.position3D.x, fDzS = fPosS.z - s.position3D.z;',
    '                        var fDistS = Math.hypot(fDxS, fDzS);',
    '                        if (fDistS > 0.2) {',
    '                            var fSpdS = Number(s.followSpeed || 100) / 36;',
    '                            s.position3D.x += (fDxS / fDistS) * fSpdS * deltaTime;',
    '                            s.position3D.z += (fDzS / fDistS) * fSpdS * deltaTime;',
    '                            s.rotation3D.y = Math.atan2(fDxS, fDzS);',
    '                        }',
    '                    }',
    '                }',
    '                if (s.oscillation) {',
    '                    if (!s.initial3D) s.initial3D = { x: s.position3D.x, y: s.position3D.y, z: s.position3D.z };',
    '                    var oscTimeS = (nowMs - s.oscillation.startTime) / 1000;',
    '                    var oscOffS = Math.sin(oscTimeS * s.oscillation.speed) * (s.oscillation.distance / 50);',
    '                    if (s.oscillation.axis === "x") s.position3D.x = s.initial3D.x + oscOffS;',
    '                    else if (s.oscillation.axis === "y") s.position3D.y = s.initial3D.y + oscOffS;',
    '                    else s.position3D.z = s.initial3D.z + oscOffS;',
    '                }',
    '                if (s.pendingMovements && s.pendingMovements.length > 0) {',
    '                    s.pendingMovements.forEach(function(mv) {',
    '                        var mvSpd = Number(mv.speed || 0) / 50;',
    '                        var mvDir = String(mv.direction || "").toLowerCase();',
    '                        if (mvDir === "right") s.position3D.x += mvSpd * deltaTime;',
    '                        else if (mvDir === "left") s.position3D.x -= mvSpd * deltaTime;',
    '                        else if (mvDir === "up" || mvDir === "forward") s.position3D.z -= mvSpd * deltaTime;',
    '                        else if (mvDir === "down" || mvDir === "backward") s.position3D.z += mvSpd * deltaTime;',
    '                    });',
    '                    s.pendingMovements = [];',
    '                }',
    '                var osc3S = (s.behaviors || []).find(function(b) { return b.name === "Oscillate3D" || b.name === "Oscillate"; });',
    '                if (osc3S) {',
    '                    if (!s.initial3D) s.initial3D = { x: s.position3D.x, y: s.position3D.y, z: s.position3D.z };',
    '                    var opS = osc3S.properties || {};',
    '                    var is3DOscS = osc3S.name === "Oscillate3D";',
    '                    var oscDistS = Number(opS.distance !== undefined ? opS.distance : (is3DOscS ? 1.5 : 100)) / (is3DOscS ? 1 : 50);',
    '                    var offS = Math.sin((nowMs / 1000) * Number(opS.speed || 2)) * oscDistS;',
    '                    if (opS.axis === "x") s.position3D.x = s.initial3D.x + offS;',
    '                    else if (opS.axis === "z") s.position3D.z = s.initial3D.z + offS;',
    '                    else s.position3D.y = s.initial3D.y + offS;',
    '                }',
    '                var pat3S = (s.behaviors || []).find(function(b) { return b.name === "Patrol3D" || b.name === "Patrol"; });',
    '                if (pat3S) {',
    '                    if (!s.initial3D) s.initial3D = { x: s.position3D.x, y: s.position3D.y, z: s.position3D.z };',
    '                    var ppS = pat3S.properties || {};',
    '                    var is3DPatS = pat3S.name === "Patrol3D";',
    '                    var patSpdS = Number(ppS.speed !== undefined ? ppS.speed : (is3DPatS ? 2.5 : 50)) / (is3DPatS ? 1 : 50);',
    '                    var rngS = Math.max(0.2, Number(ppS.range !== undefined ? ppS.range : (is3DPatS ? 4 : 100)) / (is3DPatS ? 1 : 50));',
    '                    var cycS = (((nowMs / 1000) * patSpdS / rngS) + 0.5) % 2;',
    '                    var posOffS = (cycS < 1 ? cycS * rngS : (2 - cycS) * rngS) - rngS / 2;',
    '                    if (ppS.axis === "z") s.position3D.z = s.initial3D.z + posOffS;',
    '                    else if (ppS.axis === "y") s.position3D.y = s.initial3D.y + posOffS;',
    '                    else s.position3D.x = s.initial3D.x + posOffS;',
    '                }',
    '                s._platformDx3D = s.position3D.x - prevS.x;',
    '                s._platformDy3D = s.position3D.y - prevS.y;',
    '                s._platformDz3D = s.position3D.z - prevS.z;',
    '                s._solidUpdatedInPrepass3D = true;',
    '                sync3DTo2D(s);',
    '            });',
    '',
    '            gameObjects.forEach(function(obj) {',
    '                if (obj.isUI) {',
    '                    if (obj.tweens && obj.tweens.length > 0) {',
    '                        obj.tweens = obj.tweens.filter(function(tween) {',
    '                            var elapsedUI = nowMs - tween.startTime;',
    '                            var progressUI = tween.duration > 0 ? Math.min(1, elapsedUI / tween.duration) : 1;',
    '                            if (tween.type === "position") {',
    '                                obj.x = tween.startX + (tween.endX - tween.startX) * progressUI;',
    '                                obj.y = tween.startY + (tween.endY - tween.startY) * progressUI;',
    '                            } else if (tween.type === "rotation") {',
    '                                obj.rotation = tween.startRotation + (tween.endRotation - tween.startRotation) * progressUI;',
    '                            } else if (tween.type === "scale") {',
    '                                obj.scaleX = tween.startScaleX + (tween.endScaleX - tween.startScaleX) * progressUI;',
    '                                obj.scaleY = tween.startScaleY + (tween.endScaleY - tween.startScaleY) * progressUI;',
    '                            }',
    '                            return progressUI < 1;',
    '                        });',
    '                    }',
    '                    if (obj.followTarget) {',
    '                        var uiFTgt = gameObjects.find(function(o) { return o.name === obj.followTarget; });',
    '                        if (uiFTgt) {',
    '                            var uiFdx = uiFTgt.x - obj.x, uiFdy = uiFTgt.y - obj.y, uiFdist = Math.hypot(uiFdx, uiFdy);',
    '                            if (uiFdist > 5) {',
    '                                var uiFspd = Number(obj.followSpeed || 100);',
    '                                obj.x += (uiFdx / uiFdist) * uiFspd * deltaTime;',
    '                                obj.y += (uiFdy / uiFdist) * uiFspd * deltaTime;',
    '                            }',
    '                        }',
    '                    }',
    '                    if (obj.oscillation) {',
    '                        var uiOscT = (nowMs - obj.oscillation.startTime) / 1000;',
    '                        var uiOscOff = Math.sin(uiOscT * obj.oscillation.speed) * obj.oscillation.distance;',
    '                        if (obj.oscillation.axis === "x") obj.x = obj.oscillation.initialX + uiOscOff;',
    '                        else obj.y = obj.oscillation.initialY + uiOscOff;',
    '                    }',
    '                    var patUIBeh = (obj.behaviors || []).find(function(b) { return b.name === "Patrol"; });',
    '                    if (patUIBeh) {',
    '                        var patP = patUIBeh.properties || {};',
    '                        var pSpd = Number(patP.speed !== undefined ? patP.speed : 50);',
    '                        var pRng = Math.max(1, Number(patP.range !== undefined ? patP.range : 100));',
    '                        if (obj.initialX === undefined) obj.initialX = obj.x;',
    '                        var pCyc = ((((nowMs / 1000) * pSpd) / pRng) + 0.5) % 2;',
    '                        var pOff = pCyc < 1 ? pCyc * pRng : (2 - pCyc) * pRng;',
    '                        obj.x = obj.initialX + pOff - pRng / 2;',
    '                        obj.direction = pCyc < 1 ? "right" : "left";',
    '                    }',
    '                    var oscUIBeh = (obj.behaviors || []).find(function(b) { return b.name === "Oscillate"; });',
    '                    if (oscUIBeh) {',
    '                        var oscP = oscUIBeh.properties || {};',
    '                        if (obj.initialX === undefined) obj.initialX = obj.x;',
    '                        if (obj.initialY === undefined) obj.initialY = obj.y;',
    '                        var oOff = Math.sin((nowMs / 1000) * Number(oscP.speed !== undefined ? oscP.speed : 2)) * Number(oscP.distance !== undefined ? oscP.distance : 100);',
    '                        if ((oscP.axis || "x") === "x") obj.x = obj.initialX + oOff;',
    '                        else obj.y = obj.initialY + oOff;',
    '                    }',
    '                    var rotUIBeh = (obj.behaviors || []).find(function(b) { return b.name === "Rotate"; });',
    '                    if (rotUIBeh) {',
    '                        var rSpdU = Number((rotUIBeh.properties && rotUIBeh.properties.rotationSpeed !== undefined) ? rotUIBeh.properties.rotationSpeed : 90);',
    '                        obj.rotation = ((obj.rotation || 0) + rSpdU * deltaTime) % 360;',
    '                        if (obj.rotation < 0) obj.rotation += 360;',
    '                    }',
    '                    var pulseUIBeh = (obj.behaviors || []).find(function(b) { return b.name === "Pulse"; });',
    '                    if (pulseUIBeh) {',
    '                        var plPU = pulseUIBeh.properties || {};',
    '                        if (obj.initialScaleX === undefined) obj.initialScaleX = obj.scaleX !== undefined ? obj.scaleX : 1;',
    '                        if (obj.initialScaleY === undefined) obj.initialScaleY = obj.scaleY !== undefined ? obj.scaleY : 1;',
    '                        var plOffU = Math.sin((nowMs / 1000) * Number(plPU.speed !== undefined ? plPU.speed : 2)) * Number(plPU.distance !== undefined ? plPU.distance : 0.2);',
    '                        obj.scaleX = Math.max(0.01, obj.initialScaleX + plOffU);',
    '                        obj.scaleY = Math.max(0.01, obj.initialScaleY + plOffU);',
    '                    }',
    '                    var scBeh = (obj.behaviors || []).find(function(b) { return b.name === "ScoreCounter"; });',
    '                    if (scBeh) {',
    '                        var vn = (scBeh.properties && scBeh.properties.variableName) || "score";',
    '                        var fmt = (scBeh.properties && scBeh.properties.format) || "Score: {value}";',
    '                        obj.text = String(fmt).replace("{value}", String(gameVariables[vn] !== undefined ? gameVariables[vn] : 0));',
    '                    }',
    '                    var tvBeh = (obj.behaviors || []).find(function(b) { return b.name === "TextVariable"; });',
    '                    if (tvBeh) {',
    '                        var vn2 = (tvBeh.properties && tvBeh.properties.variableName) || "";',
    '                        var pref = (tvBeh.properties && tvBeh.properties.prefix) || "";',
    '                        var suff = (tvBeh.properties && tvBeh.properties.suffix) || "";',
    '                        var val2 = vn2 ? (gameVariables[vn2] !== undefined ? gameVariables[vn2] : 0) : "";',
    '                        obj.text = String(pref) + String(val2) + String(suff);',
    '                    }',
    '                    var tpUIBeh = (obj.behaviors || []).find(function(b) { return b.name === "TweenPath"; });',
    '                    if (tpUIBeh) {',
    '                        var tpP = tpUIBeh.properties || {};',
    '                        var tpSpd = Number(tpP.speed !== undefined ? tpP.speed : 100);',
    '                        var tpLoop = tpP.loop !== false;',
    '                        var tpPts = String(tpP.points || "0,0;100,100").split(";").map(function(pt) { var ps = pt.split(","); return { x: Number(ps[0] || 0), y: Number(ps[1] || 0) }; });',
    '                        if (obj.tweenPathIndex === undefined) obj.tweenPathIndex = 0;',
    '                        if (obj.tweenPathProgress === undefined) obj.tweenPathProgress = 0;',
    '                        var tp1 = tpPts[obj.tweenPathIndex], tp2 = tpPts[(obj.tweenPathIndex + 1) % tpPts.length];',
    '                        if (tp1 && tp2) {',
    '                            var tpDist = Math.hypot(tp2.x - tp1.x, tp2.y - tp1.y);',
    '                            if (tpDist === 0) obj.tweenPathIndex = (obj.tweenPathIndex + 1) % tpPts.length;',
    '                            else {',
    '                                obj.tweenPathProgress += (tpSpd * deltaTime) / tpDist;',
    '                                if (obj.tweenPathProgress >= 1) {',
    '                                    obj.tweenPathProgress = 0;',
    '                                    obj.tweenPathIndex = obj.tweenPathIndex + 1;',
    '                                    if (!tpLoop && obj.tweenPathIndex >= tpPts.length - 1) {',
    '                                        obj.tweenPathIndex = Math.max(0, tpPts.length - 2);',
    '                                        obj.tweenPathProgress = 1;',
    '                                    } else {',
    '                                        obj.tweenPathIndex = obj.tweenPathIndex % tpPts.length;',
    '                                    }',
    '                                }',
    '                                obj.x = tp1.x + (tp2.x - tp1.x) * obj.tweenPathProgress;',
    '                                obj.y = tp1.y + (tp2.y - tp1.y) * obj.tweenPathProgress;',
    '                            }',
    '                        }',
    '                    }',
    '                    if (obj.rotationSpeed) {',
    '                        obj.rotation = ((obj.rotation || 0) + obj.rotationSpeed * deltaTime) % 360;',
    '                        if (obj.rotation < 0) obj.rotation += 360;',
    '                    }',
    '                    if (obj.scaleOscillation) {',
    '                        var uiScT = (nowMs - obj.scaleOscillation.startTime) / 1000;',
    '                        var uiScOff = Math.sin(uiScT * obj.scaleOscillation.speed) * obj.scaleOscillation.distance;',
    '                        obj.scaleX = Math.max(0.01, obj.scaleOscillation.initialScaleX + uiScOff);',
    '                        obj.scaleY = Math.max(0.01, obj.scaleOscillation.initialScaleY + uiScOff);',
    '                    } else {',
    '                        if (obj.scaleSpeedX) obj.scaleX = Math.max(0.01, (obj.scaleX !== undefined ? obj.scaleX : 1) + obj.scaleSpeedX * deltaTime);',
    '                        if (obj.scaleSpeedY) obj.scaleY = Math.max(0.01, (obj.scaleY !== undefined ? obj.scaleY : 1) + obj.scaleSpeedY * deltaTime);',
    '                    }',
    '                    if (isGameStarted && obj.scripts) {',
    '                        obj.scripts.forEach(function(sc) {',
    '                            var sIdU = sc.id || sc.trigger;',
    '                            if (sc.trigger === "OnUpdate" || sc.trigger === "Always") {',
    '                                executeActionsSequential(sc.actions, obj, true, deltaTime, false, undefined, "obj-" + obj.id + "-script-" + sIdU);',
    '                            } else if (["OnStart", "OnClick", "OnCollisionWith", "OnVerticalCollision", "OnHorizontalCollision", "OnTimerElapsed", "OnObjectReleased"].indexOf(sc.trigger) === -1) {',
    '                                var mockCondU = { trigger: sc.trigger, object: obj.name, params: sc.params, target: sc.params && sc.params.targetObjectName };',
    '                                if (checkCondition(mockCondU, obj)) {',
    '                                    var isOneShotU = typeof ONE_SHOT_TRIGGERS !== "undefined" && ONE_SHOT_TRIGGERS.has(sc.trigger);',
    '                                    if (sc.trigger === "OnPlayerJoined" && !Number((sc.params && sc.params.playerSlot) || 0) && frameJoinedSlots.length > 0) {',
    '                                        frameJoinedSlots.forEach(function(jSlotU) {',
    '                                            executeActionsSequential(sc.actions, obj, false, deltaTime, false, undefined, "obj-" + obj.id + "-script-" + sIdU + "-join-" + jSlotU);',
    '                                        });',
    '                                    } else if (sc.trigger === "OnPlayerLeft" && !Number((sc.params && sc.params.playerSlot) || 0) && frameLeftSlots.length > 0) {',
    '                                        frameLeftSlots.forEach(function(lSlotU) {',
    '                                            executeActionsSequential(sc.actions, obj, false, deltaTime, false, undefined, "obj-" + obj.id + "-script-" + sIdU + "-left-" + lSlotU);',
    '                                        });',
    '                                    } else {',
    '                                        executeActionsSequential(sc.actions, obj, !isOneShotU, deltaTime, false, undefined, "obj-" + obj.id + "-script-" + sIdU);',
    '                                    }',
    '                                }',
    '                            }',
    '                        });',
    '                    }',
    '                    if (obj.pendingMovements && obj.pendingMovements.length > 0) {',
    '                        obj.pendingMovements.forEach(function(mvU) {',
    '                            var spdU = Number(mvU.speed || 0), dirU = String(mvU.direction || "").toLowerCase();',
    '                            if (dirU === "right") obj.x += spdU * deltaTime;',
    '                            else if (dirU === "left") obj.x -= spdU * deltaTime;',
    '                            else if (dirU === "up") obj.y -= spdU * deltaTime;',
    '                            else if (dirU === "down") obj.y += spdU * deltaTime;',
    '                        });',
    '                        obj.pendingMovements = [];',
    '                    }',
    '                    obj.x += (obj.vx || 0) * deltaTime;',
    '                    obj.y += (obj.vy || 0) * deltaTime;',
    '                    return;',
    '                }',
    '                if (typeof isObjectActiveInScene === "function" && !isObjectActiveInScene(obj)) { return; }',
    '                if (!obj.position3D) obj.position3D = getObject3DPosition(obj);',
    '                if (!obj.scale3D) { var dInit = getObject3DDimensions(obj); obj.scale3D = { x: dInit.w, y: dInit.h, z: dInit.d }; }',
    '                if (!obj.rotation3D) obj.rotation3D = getObject3DRotation(obj);',
    '                var prevPos3X = obj.position3D.x;',
    '                var prevPos3Y = obj.position3D.y;',
    '                var prevPos3Z = obj.position3D.z;',
    '                var movedByFollowOrPending = false;',
    '                var solidPre3D = Boolean(obj._solidUpdatedInPrepass3D);',
    '',
    '                if (!solidPre3D && obj.tweens && obj.tweens.length > 0) {',
    '                    obj.tweens = obj.tweens.filter(function(tween) {',
    '                        var elapsed = nowMs - tween.startTime;',
    '                        var progress = tween.duration > 0 ? Math.min(1, elapsed / tween.duration) : 1;',
    '                        if (tween.type === "position") {',
    '                            var cur2DX = tween.startX + (tween.endX - tween.startX) * progress;',
    '                            var cur2DY = tween.startY + (tween.endY - tween.startY) * progress;',
    '                            obj.x = cur2DX; obj.y = cur2DY;',
    '                            obj.position3D.x = (cur2DX + (obj.width || 50) / 2) / 50;',
    '                            obj.position3D.z = (cur2DY + (obj.height || 50) / 2) / 50;',
    '                            movedByFollowOrPending = true;',
    '                        } else if (tween.type === "rotation") {',
    '                            var rotDeg = tween.startRotation + (tween.endRotation - tween.startRotation) * progress;',
    '                            obj.rotation = rotDeg;',
    '                            obj.rotation3D.y = -(rotDeg * Math.PI) / 180;',
    '                        } else if (tween.type === "scale") {',
    '                            var sxTw = tween.startScaleX + (tween.endScaleX - tween.startScaleX) * progress;',
    '                            var syTw = tween.startScaleY + (tween.endScaleY - tween.startScaleY) * progress;',
    '                            obj.scaleX = sxTw; obj.scaleY = syTw;',
    '                            obj.scale3D.x = Math.max(0.05, sxTw);',
    '                            obj.scale3D.y = Math.max(0.05, syTw);',
    '                            obj.scale3D.z = Math.max(0.05, sxTw);',
    '                        }',
    '                        return progress < 1;',
    '                    });',
    '                }',
    '',
    '                if (!solidPre3D && obj.followTarget) {',
    '                    var fTarget = gameObjects.find(function(o) { return o.name === obj.followTarget; });',
    '                    if (fTarget) {',
    '                        var fPos = getObject3DPosition(fTarget);',
    '                        var fDx = fPos.x - obj.position3D.x;',
    '                        var fDz = fPos.z - obj.position3D.z;',
    '                        var fDist = Math.hypot(fDx, fDz);',
    '                        if (fDist > 0.2) {',
    '                            var fSpd = Number(obj.followSpeed || 100) / 36;',
    '                            obj.position3D.x += (fDx / fDist) * fSpd * deltaTime;',
    '                            obj.position3D.z += (fDz / fDist) * fSpd * deltaTime;',
    '                            obj.rotation3D.y = Math.atan2(fDx, fDz);',
    '                            movedByFollowOrPending = true;',
    '                        }',
    '                    }',
    '                }',
    '',
    '                if (!solidPre3D && obj.oscillation) {',
    '                    if (!obj.initial3D) obj.initial3D = { x: obj.position3D.x, y: obj.position3D.y, z: obj.position3D.z };',
    '                    var oscTime3 = (nowMs - obj.oscillation.startTime) / 1000;',
    '                    var oscOff3 = Math.sin(oscTime3 * obj.oscillation.speed) * (obj.oscillation.distance / 50);',
    '                    if (obj.oscillation.axis === "x") obj.position3D.x = obj.initial3D.x + oscOff3;',
    '                    else if (obj.oscillation.axis === "y") obj.position3D.y = obj.initial3D.y + oscOff3;',
    '                    else obj.position3D.z = obj.initial3D.z + oscOff3;',
    '                    movedByFollowOrPending = true;',
    '                }',
    '                if (obj.scaleOscillation) {',
    '                    if (!obj.initialScaleX) obj.initialScaleX = obj.scale3D.x;',
    '                    if (!obj.initialScaleY) obj.initialScaleY = obj.scale3D.y;',
    '                    if (!obj.initialScaleZ) obj.initialScaleZ = obj.scale3D.z;',
    '                    var scTime3 = (nowMs - obj.scaleOscillation.startTime) / 1000;',
    '                    var scOff3 = Math.sin(scTime3 * obj.scaleOscillation.speed) * obj.scaleOscillation.distance;',
    '                    obj.scale3D.x = Math.max(0.05, obj.initialScaleX * Math.max(0.05, 1 + scOff3));',
    '                    obj.scale3D.y = Math.max(0.05, obj.initialScaleY * Math.max(0.05, 1 + scOff3));',
    '                    obj.scale3D.z = Math.max(0.05, obj.initialScaleZ * Math.max(0.05, 1 + scOff3));',
    '                } else {',
    '                    if (obj.scaleSpeedX) {',
    '                        obj.scale3D.x = Math.max(0.05, obj.scale3D.x + obj.scaleSpeedX * deltaTime);',
    '                        obj.scale3D.z = Math.max(0.05, obj.scale3D.z + obj.scaleSpeedX * deltaTime);',
    '                    }',
    '                    if (obj.scaleSpeedY) {',
    '                        obj.scale3D.y = Math.max(0.05, obj.scale3D.y + obj.scaleSpeedY * deltaTime);',
    '                    }',
    '                }',
    '                if (obj.scripts) {',
    '                    obj.scripts.forEach(function(sc) {',
    '                        var sId = sc.id || sc.trigger;',
    '                        if (sc.trigger === "OnUpdate" || sc.trigger === "Always") {',
    '                            executeActionsSequential(sc.actions, obj, true, deltaTime, false, undefined, "obj-" + obj.id + "-script-" + sId);',
    '                        }',
    '                    });',
    '                }',
    '',
    '                if (!solidPre3D && obj.pendingMovements && obj.pendingMovements.length > 0) {',
    '                    obj.pendingMovements.forEach(function(mv) {',
    '                        var mvSpd = Number(mv.speed || 0) / 50;',
    '                        var mvDir = String(mv.direction || "").toLowerCase();',
    '                        if (mvDir === "right") obj.position3D.x += mvSpd * deltaTime;',
    '                        else if (mvDir === "left") obj.position3D.x -= mvSpd * deltaTime;',
    '                        else if (mvDir === "up" || mvDir === "forward") obj.position3D.z -= mvSpd * deltaTime;',
    '                        else if (mvDir === "down" || mvDir === "backward") obj.position3D.z += mvSpd * deltaTime;',
    '                        movedByFollowOrPending = true;',
    '                    });',
    '                    obj.pendingMovements = [];',
    '                }',
    '',
    '                if (obj.isProjectile) {',
    '                    if (obj.vx3D === undefined && obj.vx !== undefined) obj.vx3D = obj.vx / 50;',
    '                    if (obj.vz3D === undefined && obj.vy !== undefined) obj.vz3D = obj.vy / 50;',
    '                    obj.position3D.x += (obj.vx3D || 0) * deltaTime;',
    '                    obj.position3D.y += (obj.vy3D || 0) * deltaTime;',
    '                    obj.position3D.z += (obj.vz3D || 0) * deltaTime;',
    '                    obj.projectileLifetime = (obj.projectileLifetime !== undefined ? obj.projectileLifetime : 2) - deltaTime;',
    '                    if (obj.projectileLifetime <= 0) { gameObjects = gameObjects.filter(function(o) { return o.id !== obj.id; }); }',
    '                    var isFriendlyP = obj.name === "Bullet" || obj.name === "AttackBox";',
    '                    var hitSolidP = false;',
    '                    for (var pi = 0; pi < gameObjects.length; pi++) {',
    '                        var otherP = gameObjects[pi];',
    '                        if (otherP.id !== obj.id && !otherP.isProjectile && otherP.visible !== false && !otherP.isUI && otherP.isTouchable !== false) {',
    '                            if (!checkCollision3D(obj, otherP)) continue;',
    '                            pushCollisionEvent({ obj1Id: obj.id, obj2Id: otherP.id, obj1Name: obj.name, obj2Name: otherP.name, type: "OnCollisionWith" });',
    '                            var otherIsPl = (otherP.behaviors || []).some(function(b) { return ["Player3D", "PlatformerCharacter", "TopDownRPGMovement"].indexOf(b.name) !== -1; });',
    '                            var otherIsEn = (otherP.behaviors || []).some(function(b) { return b.name === "Boss" || b.name === "Boss3D"; }) || (otherP.name || "").toLowerCase().indexOf("enemy") !== -1 || (otherP.name || "").toLowerCase().indexOf("enemigo") !== -1 || (!otherIsPl && otherP.stats !== undefined);',
    '                            var canHitP = (isFriendlyP && otherIsEn) || (!isFriendlyP && otherIsPl && obj.name !== "AttackBox" && obj.name !== "Bullet");',
    '                            if (canHitP) {',
    '                                if (otherP.stats && (typeof isObjectInvincible !== "function" || !isObjectInvincible(otherP))) {',
    '                                    var dmgP = (obj.stats && obj.stats.attack !== undefined) ? obj.stats.attack : 15;',
    '                                    otherP.stats.hp = Math.max(0, (otherP.stats.hp || 100) - dmgP);',
    '                                }',
    '                                if (obj.name !== "AttackBox") { gameObjects = gameObjects.filter(function(o) { return o.id !== obj.id; }); break; }',
    '                            } else if (isSolidObject3D(otherP) && obj.name !== "AttackBox") {',
    '                                hitSolidP = true;',
    '                                break;',
    '                            }',
    '                        }',
    '                    }',
    '                    if (hitSolidP) { gameObjects = gameObjects.filter(function(o) { return o.id !== obj.id; }); }',
    '                    sync3DTo2D(obj);',
    '                    return;',
    '                }',
    '',
    '                if (obj.rotationSpeed) {',
    '                    obj.rotation3D.y += ((Number(obj.rotationSpeed) || 0) * Math.PI / 180) * deltaTime;',
    '                }',
    '                if (obj.rotationSpeed3D) {',
    '                    obj.rotation3D.x += (obj.rotationSpeed3D.x || 0) * deltaTime;',
    '                    obj.rotation3D.y += (obj.rotationSpeed3D.y || 0) * deltaTime;',
    '                    obj.rotation3D.z += (obj.rotationSpeed3D.z || 0) * deltaTime;',
    '                }',
    '                var rot3DBeh = (obj.behaviors || []).find(function(b) { return b.name === "Rotate3D" || b.name === "Rotate"; });',
    '                if (rot3DBeh) {',
    '                    var rp = rot3DBeh.properties || {};',
    '                    if (rp.speedX !== undefined || rp.speedY !== undefined || rp.speedZ !== undefined) {',
    '                        obj.rotation3D.x += ((Number(rp.speedX || 0) * Math.PI) / 180) * deltaTime;',
    '                        obj.rotation3D.y += ((Number(rp.speedY || 0) * Math.PI) / 180) * deltaTime;',
    '                        obj.rotation3D.z += ((Number(rp.speedZ || 0) * Math.PI) / 180) * deltaTime;',
    '                    } else {',
    '                        var rotSpd = Number(rp.speed !== undefined ? rp.speed : (rp.rotationSpeed !== undefined ? rp.rotationSpeed : 90));',
    '                        var rotRadDelta = (rotSpd * Math.PI / 180) * deltaTime;',
    '                        if (rp.axis === "x") obj.rotation3D.x += rotRadDelta;',
    '                        else if (rp.axis === "z") obj.rotation3D.z += rotRadDelta;',
    '                        else obj.rotation3D.y += rotRadDelta;',
    '                    }',
    '                }',
    '                var osc3DBeh = !solidPre3D ? (obj.behaviors || []).find(function(b) { return b.name === "Oscillate3D" || b.name === "Oscillate"; }) : null;',
    '                if (osc3DBeh) {',
    '                    if (!obj.initial3D) obj.initial3D = { x: obj.position3D.x, y: obj.position3D.y, z: obj.position3D.z };',
    '                    var op = osc3DBeh.properties || {};',
    '                    var is3DOsc = osc3DBeh.name === "Oscillate3D";',
    '                    var oscDist = Number(op.distance !== undefined ? op.distance : (is3DOsc ? 1.5 : 100)) / (is3DOsc ? 1 : 50);',
    '                    var off = Math.sin((nowMs / 1000) * Number(op.speed || 2)) * oscDist;',
    '                    if (op.axis === "x") obj.position3D.x = obj.initial3D.x + off;',
    '                    else if (op.axis === "z") obj.position3D.z = obj.initial3D.z + off;',
    '                    else obj.position3D.y = obj.initial3D.y + off;',
    '                }',
    '                var pat3DBeh = !solidPre3D ? (obj.behaviors || []).find(function(b) { return b.name === "Patrol3D" || b.name === "Patrol"; }) : null;',
    '                if (pat3DBeh) {',
    '                    if (!obj.initial3D) obj.initial3D = { x: obj.position3D.x, y: obj.position3D.y, z: obj.position3D.z };',
    '                    var pp = pat3DBeh.properties || {};',
    '                    var is3DPat = pat3DBeh.name === "Patrol3D";',
    '                    var patSpd = Number(pp.speed !== undefined ? pp.speed : (is3DPat ? 2.5 : 50)) / (is3DPat ? 1 : 50);',
    '                    var rng = Math.max(0.2, Number(pp.range !== undefined ? pp.range : (is3DPat ? 4 : 100)) / (is3DPat ? 1 : 50));',
    '                    var cyc = (((nowMs / 1000) * patSpd / rng) + 0.5) % 2;',
    '                    var posOff = (cyc < 1 ? cyc * rng : (2 - cyc) * rng) - rng / 2;',
    '                    if (pp.axis === "z") obj.position3D.z = obj.initial3D.z + posOff;',
    '                    else if (pp.axis === "y") obj.position3D.y = obj.initial3D.y + posOff;',
    '                    else obj.position3D.x = obj.initial3D.x + posOff;',
    '                }',
    '                var pulse3DBeh = (obj.behaviors || []).find(function(b) { return b.name === "Pulse"; });',
    '                if (pulse3DBeh) {',
    '                    var plP = pulse3DBeh.properties || {};',
    '                    if (!obj.initialScaleX) obj.initialScaleX = obj.scale3D.x;',
    '                    if (!obj.initialScaleY) obj.initialScaleY = obj.scale3D.y;',
    '                    var plOff = Math.sin((nowMs / 1000) * Number(plP.speed || 2)) * Number(plP.distance || 0.2);',
    '                    obj.scale3D.x = Math.max(0.05, obj.initialScaleX * Math.max(0.05, 1 + plOff));',
    '                    obj.scale3D.y = Math.max(0.05, obj.initialScaleY * Math.max(0.05, 1 + plOff));',
    '                    obj.scale3D.z = Math.max(0.05, obj.initialScaleX * Math.max(0.05, 1 + plOff));',
    '                }',
    '',
    '                var objPlayerSlot3D = (typeof getObjectPlayerNumber === "function") ? getObjectPlayerNumber(obj) : 0;',
    '                var isRemoteNetControlled3D = Boolean(typeof isOnlineNetActive === "function" && isOnlineNetActive() && (typeof playerWindowsEnabled === "undefined" || !playerWindowsEnabled) && objPlayerSlot3D > 0 && typeof netMpState !== "undefined" && objPlayerSlot3D !== netMpState.localSlot);',
    '                var hasRemoteNetState3D = false;',
    '                if (isRemoteNetControlled3D && typeof applyRemoteNetState3D === "function") {',
    '                    hasRemoteNetState3D = Boolean(applyRemoteNetState3D(obj, objPlayerSlot3D, deltaTime));',
    '                }',
    '                var isCurrentControlled = isRemoteNetControlled3D ? false : (objPlayerSlot3D > 0 ? true : (currentControlledId3D === undefined || obj.id === currentControlledId3D));',
    '                var slotActions3D = (!isRemoteNetControlled3D && objPlayerSlot3D > 0 && typeof getPlayerActions === "function") ? getPlayerActions(objPlayerSlot3D, obj) : (isRemoteNetControlled3D ? { moveLeft: false, moveRight: false, moveUp: false, moveDown: false, jump: false, jumpAction: false, attack: false, attackAction: false, run: false, moveHorizontalIntensity: 0, moveVerticalIntensity: 0 } : activeActions);',
    '                var p3d = (obj.behaviors || []).find(function(b) { return b.name === "Player3D"; });',
    '                var platformer = (obj.behaviors || []).find(function(b) { return b.name === "PlatformerCharacter"; });',
    '                var rpgMovement = (obj.behaviors || []).find(function(b) { return b.name === "TopDownRPGMovement"; });',
    '                var phys3d = (obj.behaviors || []).find(function(b) { return b.name === "Physics3D" || b.name === "Physics"; });',
    '                var boss3d = (obj.behaviors || []).find(function(b) { return b.name === "Boss3D" || b.name === "Boss"; });',
    '                var isPlayer = Boolean(p3d || platformer || rpgMovement);',
    '                var hasGravity3D = hasRemoteNetState3D ? false : Boolean(p3d || platformer || phys3d || boss3d);',
    '                var moveVelX = obj.vx3D || 0;',
    '                var moveVelZ = obj.vz3D || 0;',
    '                if (hasRemoteNetState3D) {',
    '                    moveVelX = obj.vx3D || 0; moveVelZ = obj.vz3D || 0;',
    '                }',
    '',
    '                if (isPlayer && isCurrentControlled) {',
    '                    var pProps = (p3d && p3d.properties) || (platformer && platformer.properties) || (rpgMovement && rpgMovement.properties) || {};',
    '                    var baseSpd = p3d ? Number(pProps.speed || 6) : Number(pProps.speed || 200) / 36;',
    '                    var sprintMult = p3d ? Number(pProps.sprintMultiplier || 1.6) : 1.7;',
    '                    var spd = baseSpd;',
    '                    if (obj._customRunActive && Number(obj._customRunSpeed) > 0) {',
    '                        spd = Number(obj._customRunSpeed);',
    '                    } else if (slotActions3D.run) {',
    '                        spd = Number(obj._configuredSprintSpeed) > 0 ? Number(obj._configuredSprintSpeed) : baseSpd * sprintMult;',
    '                    }',
    '                    var jf = p3d ? Number(pProps.jumpForce || 8) : Number(pProps.jumpForce || 380) / 50;',
    '                    var inpX = (slotActions3D.moveHorizontalIntensity !== undefined && slotActions3D.moveHorizontalIntensity !== 0)',
    '                        ? slotActions3D.moveHorizontalIntensity',
    '                        : ((slotActions3D.moveRight ? 1 : 0) - (slotActions3D.moveLeft ? 1 : 0));',
    '                    var inpZ = (slotActions3D.moveVerticalIntensity !== undefined && slotActions3D.moveVerticalIntensity !== 0)',
    '                        ? slotActions3D.moveVerticalIntensity',
    '                        : ((slotActions3D.moveDown ? 1 : 0) - (slotActions3D.moveUp ? 1 : 0));',
    '                    var inpLen = Math.hypot(inpX, inpZ);',
    '                    var autoRunSpd3 = Number(obj._autoRunSpeed || 0);',
    '                    var worldMoveX = 0;',
    '                    var worldMoveZ = 0;',
    '                    var mag = 0;',
    '                    if (inpLen > 0.01) {',
    '                        if (inpLen > 1) { inpX /= inpLen; inpZ /= inpLen; }',
    '                        var forwardInput = -inpZ;',
    '                        var rightInput = inpX;',
    '                        var yaw = (typeof playerWindowsEnabled !== "undefined" && playerWindowsEnabled && objPlayerSlot3D > 0 && typeof get3DCamStateForSlot === "function") ? (get3DCamStateForSlot(objPlayerSlot3D).yaw || 0) : (camera3DRuntime.yaw || 0);',
    '                        var camFwdX = -Math.sin(yaw);',
    '                        var camFwdZ = -Math.cos(yaw);',
    '                        var camRightX = Math.cos(yaw);',
    '                        var camRightZ = -Math.sin(yaw);',
    '                        worldMoveX = camRightX * rightInput + camFwdX * forwardInput;',
    '                        worldMoveZ = camRightZ * rightInput + camFwdZ * forwardInput;',
    '                        mag = Math.hypot(worldMoveX, worldMoveZ);',
    '                        if (mag > 1) { worldMoveX /= mag; worldMoveZ /= mag; }',
    '                    } else if (autoRunSpd3 > 0) {',
    '                        var facingYaw3 = (obj.rotation3D && obj.rotation3D.y) || 0;',
    '                        worldMoveX = Math.sin(facingYaw3);',
    '                        worldMoveZ = Math.cos(facingYaw3);',
    '                        mag = 1;',
    '                        spd = autoRunSpd3;',
    '                    }',
    '                    moveVelX = worldMoveX * spd;',
    '                    moveVelZ = worldMoveZ * spd;',
    '                    obj.vx3D = moveVelX;',
    '                    obj.vz3D = moveVelZ;',
    '                    if (mag > 0.05 && inpLen > 0.01) {',
    '                        obj.rotation3D.y = Math.atan2(worldMoveX, worldMoveZ);',
    '                        obj.direction = worldMoveX < 0 ? "left" : "right";',
    '                    }',
    '                    if (slotActions3D.jumpAction || (slotActions3D.jump && obj.grounded3D)) {',
    '                        var canDouble = pProps.doubleJumpEnabled;',
    '                        if (obj.grounded3D) {',
    '                            obj.vy3D = jf; obj.grounded3D = false; obj.grounded = false; obj.doubleJumped = false;',
    '                        } else if (slotActions3D.jumpAction && !obj.doubleJumped && canDouble) {',
    '                            obj.vy3D = jf; obj.doubleJumped = true;',
    '                        }',
    '                    }',
    '                    if (slotActions3D.attackAction) {',
    '                        frameAttacks.push({ name: obj.name, id: obj.id });',
    '                    }',
    '                } else if (Number(obj._autoRunSpeed || 0) > 0) {',
    '                    var autoNonP3 = Number(obj._autoRunSpeed);',
    '                    var nonPYaw = (obj.rotation3D && obj.rotation3D.y) || 0;',
    '                    moveVelX = Math.sin(nonPYaw) * autoNonP3;',
    '                    moveVelZ = Math.cos(nonPYaw) * autoNonP3;',
    '                    obj.vx3D = moveVelX;',
    '                    obj.vz3D = moveVelZ;',
    '                }',
    '',
    '                if (boss3d) {',
    '                    var bp = boss3d.properties || {};',
    '                    var bSpd = bp.speed !== undefined ? Number(bp.speed) / (boss3d.name === "Boss3D" ? 1 : 30) : 2.5;',
    '                    var bJump = bp.jumpForce !== undefined ? Number(bp.jumpForce) / (boss3d.name === "Boss3D" ? 1 : 50) : 7;',
    '                    var bInt = Number(bp.attackInterval || 2.0);',
    '                    var bAtkSpd = bp.attackSpeed !== undefined ? Number(bp.attackSpeed) / (boss3d.name === "Boss3D" ? 1 : 40) : 9;',
    '                    var bProjCol = bp.projectileColor || "#ef4444";',
    '                    var bTarget = gameObjects.find(function(p) { return p.id !== obj.id && (p.behaviors || []).some(function(b) { return ["Player3D", "PlatformerCharacter", "TopDownRPGMovement"].indexOf(b.name) !== -1; }); });',
    '                    if (bTarget) {',
    '                        var btp = getObject3DPosition(bTarget);',
    '                        var bDx = btp.x - obj.position3D.x, bDz = btp.z - obj.position3D.z;',
    '                        var bDist = Math.hypot(bDx, bDz);',
    '                        if (bDist > 1.2) {',
    '                            moveVelX = (bDx / bDist) * bSpd;',
    '                            moveVelZ = (bDz / bDist) * bSpd;',
    '                            obj.rotation3D.y = Math.atan2(bDx, bDz);',
    '                        } else {',
    '                            moveVelX = 0; moveVelZ = 0;',
    '                        }',
    '                        if (obj.grounded3D && Math.random() < 0.015) { obj.vy3D = bJump; obj.grounded3D = false; }',
    '                        if (!obj._lastAttackTime) obj._lastAttackTime = Date.now();',
    '                        var tNowB = Date.now();',
    '                        if (tNowB - obj._lastAttackTime > bInt * 1000) {',
    '                            obj._lastAttackTime = tNowB;',
    '                            var bAng = Math.atan2(bDx, bDz);',
    '                            gameObjects.push({',
    '                                id: Date.now() + Math.floor(Math.random() * 10000),',
    '                                name: obj.name + "_Proyectil3D",',
    '                                shape3D: "sphere", color: bProjCol, emissive3D: bProjCol, emissiveIntensity3D: 0.7,',
    '                                x: obj.x, y: obj.y, width: 16, height: 16, zIndex: 20, isUI: false, isProjectile: true, projectileLifetime: 3.0,',
    '                                position3D: { x: obj.position3D.x, y: obj.position3D.y + 0.6, z: obj.position3D.z },',
    '                                scale3D: { x: 0.4, y: 0.4, z: 0.4 },',
    '                                vx3D: Math.sin(bAng) * bAtkSpd, vz3D: Math.cos(bAng) * bAtkSpd, vy3D: 0,',
    '                                stats: { hp: 1, maxHp: 1, attack: 10 }',
    '                            });',
    '                        }',
    '                    }',
    '                }',
    '',
    '                var nowPhys3D = nowMs;',
    '                var hasTempKbGrav3D = !hasGravity3D && Number(obj._knockbackGravityUntil3D || 0) > nowPhys3D;',
    '                var loopImp3D = obj._pendingLoopImpulse3D;',
    '                var burstImp3D = obj._burstImpulse3D;',
    '                var impVelX = (loopImp3D ? (loopImp3D.x || 0) : 0) + (burstImp3D ? (burstImp3D.x || 0) : 0);',
    '                var impVelZ = (loopImp3D ? (loopImp3D.z || 0) : 0) + (burstImp3D ? (burstImp3D.z || 0) : 0);',
    '                moveVelX += impVelX;',
    '                moveVelZ += impVelZ;',
    '',
    '                if (hasGravity3D || hasTempKbGrav3D) {',
    '                    var gravVal = p3d ? Number((p3d.properties && p3d.properties.gravity) || 18)',
    '                        : (phys3d && phys3d.name === "Physics3D") ? Number((phys3d.properties && phys3d.properties.gravity) || 18)',
    '                        : Number((phys3d && phys3d.properties && phys3d.properties.gravity) || (platformer && platformer.properties && platformer.properties.gravity) || 600) / 36;',
    '                    if (loopImp3D && loopImp3D.y !== 0) {',
    '                        obj.vy3D = loopImp3D.y;',
    '                        if (loopImp3D.y > 0) {',
    '                            obj.grounded3D = false;',
    '                            obj.grounded = false;',
    '                        }',
    '                    } else {',
    '                        obj.vy3D = (obj.vy3D || 0) - (hasTempKbGrav3D ? 18 : gravVal) * deltaTime;',
    '                    }',
    '                }',
    '                var moveVelY = (hasGravity3D || hasTempKbGrav3D)',
    '                    ? (obj.vy3D || 0)',
    '                    : ((obj.vy3D || 0) + (loopImp3D ? (loopImp3D.y || 0) : 0) + (burstImp3D ? (burstImp3D.y || 0) : 0));',
    '                obj._effectiveVel3D = { x: moveVelX, y: moveVelY, z: moveVelZ };',
    '',
    '                var isSolidSelf = isSolidObject3D(obj);',
    '                var movedByAction3D = Boolean(obj._moved3DThisFrame) || movedByFollowOrPending || obj.position3D.x !== prevPos3X || obj.position3D.y !== prevPos3Y || obj.position3D.z !== prevPos3Z;',
    '                obj._moved3DThisFrame = false;',
    '                var needsPhysics3D = !hasRemoteNetState3D && !isSolidSelf && (isPlayer || hasGravity3D || hasTempKbGrav3D || moveVelX !== 0 || moveVelZ !== 0 || moveVelY !== 0 || movedByAction3D);',
    '                if (needsPhysics3D) {',
    '                    resolve3DSolidsForObject(obj, deltaTime, moveVelX, moveVelY, moveVelZ, isPlayer, hasGravity3D || hasTempKbGrav3D);',
    '                    if (hasTempKbGrav3D) {',
    '                        var floorY3D = Number(obj._knockbackFloorY3D || 0);',
    '                        if (obj.position3D.y <= floorY3D && (obj.vy3D || 0) <= 0) {',
    '                            obj.position3D.y = floorY3D;',
    '                            obj.vy3D = 0;',
    '                            delete obj._knockbackGravityUntil3D;',
    '                            delete obj._knockbackFloorY3D;',
    '                        }',
    '                    }',
    '                } else if (isSolidSelf && (impVelX !== 0 || (loopImp3D && loopImp3D.y !== 0) || (burstImp3D && burstImp3D.y !== 0) || impVelZ !== 0)) {',
    '                    obj.position3D.x += moveVelX * deltaTime;',
    '                    obj.position3D.y += moveVelY * deltaTime;',
    '                    obj.position3D.z += moveVelZ * deltaTime;',
    '                }',
    '                if (obj._pendingLoopImpulse3D) {',
    '                    obj._pendingLoopImpulse3D.x = 0; obj._pendingLoopImpulse3D.y = 0; obj._pendingLoopImpulse3D.z = 0;',
    '                }',
    '                if (obj._burstImpulse3D) {',
    '                    var damp3D = Math.exp(-5.5 * deltaTime);',
    '                    obj._burstImpulse3D.x *= damp3D; obj._burstImpulse3D.y *= damp3D; obj._burstImpulse3D.z *= damp3D;',
    '                    if (Math.abs(obj._burstImpulse3D.x) < 0.02) obj._burstImpulse3D.x = 0;',
    '                    if (Math.abs(obj._burstImpulse3D.y) < 0.02) obj._burstImpulse3D.y = 0;',
    '                    if (Math.abs(obj._burstImpulse3D.z) < 0.02) obj._burstImpulse3D.z = 0;',
    '                }',
    '                if (currentScene && currentScene.cameraBounds && currentScene.cameraBounds.enabled) {',
    '                    var bX = currentScene.cameraBounds.x || 0;',
    '                    var bY = currentScene.cameraBounds.y || 0;',
    '                    var bW = Math.max(10, currentScene.cameraBounds.width || 100);',
    '                    var bH = Math.max(10, currentScene.cameraBounds.height || 100);',
    '                    var bMinX = bX / 50;',
    '                    var bMaxX = (bX + bW) / 50;',
    '                    var bMinZ = bY / 50;',
    '                    var bMaxZ = (bY + bH) / 50;',
    '                    obj.position3D.x = Math.max(bMinX, Math.min(bMaxX, obj.position3D.x));',
    '                    obj.position3D.z = Math.max(bMinZ, Math.min(bMaxZ, obj.position3D.z));',
    '                }',
    '                if (isGameStarted && obj.scripts) {',
    '                    obj.scripts.forEach(function(sc3) {',
    '                        if (sceneGeneration !== startGen3D) return;',
    '                        var sId = sc3.id || sc3.trigger;',
    '                        if (["OnStart", "OnClick", "OnCollisionWith", "OnVerticalCollision", "OnHorizontalCollision", "OnTimerElapsed", "OnObjectReleased", "OnUpdate", "Always"].indexOf(sc3.trigger) === -1) {',
    '                            var mockCond = { trigger: sc3.trigger, object: obj.name, params: sc3.params, target: sc3.params && sc3.params.targetObjectName };',
    '                            if (checkCondition(mockCond, obj)) {',
    '                                var isOneShot3 = typeof ONE_SHOT_TRIGGERS !== "undefined" && ONE_SHOT_TRIGGERS.has(sc3.trigger);',
    '                                if (sc3.trigger === "OnPlayerJoined" && !Number((sc3.params && sc3.params.playerSlot) || 0) && frameJoinedSlots.length > 0) {',
    '                                    frameJoinedSlots.forEach(function(jSlot3) {',
    '                                        executeActionsSequential(sc3.actions, obj, false, deltaTime, false, undefined, "obj-" + obj.id + "-script-" + sId + "-join-" + jSlot3);',
    '                                    });',
    '                                } else if (sc3.trigger === "OnPlayerLeft" && !Number((sc3.params && sc3.params.playerSlot) || 0) && frameLeftSlots.length > 0) {',
    '                                    frameLeftSlots.forEach(function(lSlot3) {',
    '                                        executeActionsSequential(sc3.actions, obj, false, deltaTime, false, undefined, "obj-" + obj.id + "-script-" + sId + "-left-" + lSlot3);',
    '                                    });',
    '                                } else {',
    '                                    executeActionsSequential(sc3.actions, obj, !isOneShot3, deltaTime, false, undefined, "obj-" + obj.id + "-script-" + sId);',
    '                                }',
    '                            }',
    '                        }',
    '                    });',
    '                    if (sceneGeneration !== startGen3D) return;',
    '                }',
    '                var p3dBehav = (obj.behaviors || []).find(function(b) { return b.name === "Player3D"; });',
    '                var plat3DBehav = (obj.behaviors || []).find(function(b) { return b.name === "PlatformerCharacter"; });',
    '                var mp3DBehav = (obj.behaviors || []).find(function(b) { return b.name === "MultiplayerTag" && b.properties && b.properties.movementType === "platformer"; });',
    '                var animCharB = p3dBehav || plat3DBehav || mp3DBehav;',
    '                if (animCharB) {',
    '                    var nowTime3D = performance.now();',
    '                    var remoteAtk3D = Boolean(obj._netRemoteAttack);',
    '                    obj._netRemoteAttack = false;',
    '                    var localAtk3D = (isCurrentControlled && slotActions3D.attackAction) || frameAttacks.some(function(a) { return a.id === obj.id; });',
    '                    if (!isRemoteNetControlled3D && localAtk3D) obj._pendingNetAttack = true;',
    '                    var isAtkNow3D = localAtk3D || remoteAtk3D;',
    '                    var bProps = animCharB.properties || {};',
    '                    var atkId3D = bProps.attackAnimId;',
    '                    var idleId3D = bProps.idleAnimId;',
    '                    var runId3D = bProps.runAnimId;',
    '                    var jumpId3D = bProps.jumpAnimId;',
    '                    var fallId3D = bProps.fallAnimId;',
    '                    var allPosesExport = typeof poseAnimations !== "undefined" ? poseAnimations : [];',
    '                    var entry3D = (typeof threeEngine !== "undefined" && threeEngine && threeEngine.meshMap) ? threeEngine.meshMap.get(obj.id) : null;',
    '                    var glbClips3D = (entry3D && entry3D.group && entry3D.group.userData && entry3D.group.userData.animations) ? entry3D.group.userData.animations : [];',
    '                    var findClip3D = function(prefId, keywords) {',
    '                        if (!glbClips3D || glbClips3D.length === 0) return null;',
    '                        if (prefId) {',
    '                            var pl = String(prefId).toLowerCase();',
    '                            var mPref = glbClips3D.find(function(c) { return c.name && c.name.toLowerCase() === pl; }) ||',
    '                                glbClips3D.find(function(c) { return c.name && c.name.toLowerCase().indexOf(pl) !== -1; });',
    '                            if (mPref) return mPref;',
    '                        }',
    '                        if (keywords && keywords.length > 0) {',
    '                            var mKw = glbClips3D.find(function(c) {',
    '                                var cn = (c.name || "").toLowerCase();',
    '                                return keywords.some(function(kw) { return cn.indexOf(kw) !== -1; });',
    '                            });',
    '                            if (mKw) return mKw;',
    '                        }',
    '                        return null;',
    '                    };',
    '                    var restoreOrigVisual3D = function(origV) {',
    '                        if (!origV) return;',
    '                        obj.shape3D = origV.shape3D;',
    '                        if (origV.color !== undefined) obj.color = origV.color;',
    '                        obj.emissive3D = origV.emissive3D;',
    '                        obj.emissiveIntensity3D = origV.emissiveIntensity3D;',
    '                        obj.modelUrl = origV.modelUrl;',
    '                    };',
    '                    var startAutoPose3D = function(targetPose, isAirPose) {',
    '                        if (!targetPose || typeof activePoseAnimations === "undefined") return;',
    '                        var curP = activePoseAnimations.get(obj.id);',
    '                        if (!curP || String(curP.poseAnimation.id) !== String(targetPose.id)) {',
    '                            var prevHadClip = Boolean(curP && curP.poseAnimation && curP.poseAnimation.frames && curP.poseAnimation.frames.some(function(f) { return f.modelAnimName; }));',
    '                            if (curP && curP.origVisual) {',
    '                                restoreOrigVisual3D(curP.origVisual);',
    '                            }',
    '                            var origVis = (curP && curP.origVisual) || { shape3D: obj.shape3D, color: obj.color, emissive3D: obj.emissive3D, emissiveIntensity3D: obj.emissiveIntensity3D, modelUrl: obj.modelUrl };',
    '                            activePoseAnimations.set(obj.id, { poseAnimation: targetPose, startTime: nowTime3D, loop: targetPose.loop !== false, speed: 1, isAutoPose: true, isAutoAirPose: Boolean(isAirPose), origVisual: origVis });',
    '                            var nextHasClip = Boolean(targetPose.frames && targetPose.frames[0] && targetPose.frames[0].modelAnimName);',
    '                            if (prevHadClip && !nextHasClip) {',
    '                                delete obj._runtimeAnim3D;',
    '                                if (entry3D && entry3D.group && entry3D.group.userData) {',
    '                                    delete entry3D.group.userData.pendingAnimation3D;',
    '                                    if (obj.animation3D && entry3D.group.userData.playAnimation3D) {',
    '                                        entry3D.group.userData.playAnimation3D(obj.animation3D, obj.animation3DLoop !== false, Number(obj.animation3DSpeed !== undefined ? obj.animation3DSpeed : 1) || 1);',
    '                                    } else if (entry3D.group.userData.stopAnimation3D) {',
    '                                        entry3D.group.userData.stopAnimation3D();',
    '                                    }',
    '                                }',
    '                            }',
    '                        }',
    '                    };',
    '                    if (isAtkNow3D) {',
    '                        var matchAtkPose = (atkId3D && allPosesExport.find(function(pa) { return String(pa.id) === String(atkId3D) || pa.name === atkId3D; })) ||',
    '                            allPosesExport.find(function(pa) { var nl = pa.name.toLowerCase(); return nl.indexOf((obj.name || "").toLowerCase()) !== -1 && (nl.indexOf("attack") !== -1 || nl.indexOf("atacar") !== -1 || nl.indexOf("golpe") !== -1); }) ||',
    '                            allPosesExport.find(function(pa) { var nl = pa.name.toLowerCase(); return nl.indexOf("attack") !== -1 || nl.indexOf("atacar") !== -1 || nl.indexOf("golpe") !== -1; });',
    '                        var atkDur = 350;',
    '                        if (matchAtkPose && matchAtkPose.frames && matchAtkPose.frames.length) {',
    '                            atkDur = matchAtkPose.frames.reduce(function(sum, f) { return sum + Math.max(20, Number(f.duration) || 300); }, 0);',
    '                        }',
    '                        obj.rpgAttackEndTime = nowTime3D + atkDur;',
    '                        if (matchAtkPose && typeof activePoseAnimations !== "undefined") {',
    '                            startAutoPose3D(matchAtkPose, false);',
    '                        } else if (atkId3D && entry3D && entry3D.group && entry3D.group.userData && entry3D.group.userData.playAnimation3D) {',
    '                            var atkClip3D = findClip3D(atkId3D, []);',
    '                            if (atkClip3D) entry3D.group.userData.playAnimation3D(atkClip3D.name, false, 1);',
    '                        }',
    '                    }',
    '                    var isCurAtk3D = nowTime3D < (obj.rpgAttackEndTime || 0);',
    '                    var hasScAtk3D = obj._scriptAnimTime && (nowTime3D - obj._scriptAnimTime < 120);',
    '                    if (!isCurAtk3D && !hasScAtk3D) {',
    '                        var inAir3D = !obj.grounded3D;',
    '                        var curVy3D = obj.vy3D !== undefined ? obj.vy3D : ((obj._effectiveVel3D && obj._effectiveVel3D.y) || 0);',
    '                        var clearAirPose3D = function() {',
    '                            if (typeof activePoseAnimations === "undefined") return;',
    '                            var curP = activePoseAnimations.get(obj.id);',
    '                            if (curP && curP.poseAnimation) {',
    '                                var n = (curP.poseAnimation.name || "").toLowerCase();',
    '                                var pid = String(curP.poseAnimation.id);',
    '                                var matchesConfiguredAirId = (jumpId3D && (pid === String(jumpId3D) || curP.poseAnimation.name === jumpId3D)) || (fallId3D && (pid === String(fallId3D) || curP.poseAnimation.name === fallId3D));',
    '                                var isAirKeyword = n.indexOf("jump") !== -1 || n.indexOf("salto") !== -1 || n.indexOf("saltar") !== -1 || n.indexOf("brinco") !== -1 || n.indexOf("fall") !== -1 || n.indexOf("caer") !== -1 || n.indexOf("caida") !== -1 || n.indexOf("caída") !== -1;',
    '                                if (curP.isAutoAirPose || curP.startedInAir || matchesConfiguredAirId || isAirKeyword) {',
    '                                    var hadClip = Boolean(curP.poseAnimation.frames && curP.poseAnimation.frames.some(function(f) { return f.modelAnimName; }));',
    '                                    if (curP.origVisual) restoreOrigVisual3D(curP.origVisual);',
    '                                    activePoseAnimations.delete(obj.id);',
    '                                    if (entry3D && entry3D.group) entry3D.group.scale.set(1, 1, 1);',
    '                                    if (hadClip) {',
    '                                        delete obj._runtimeAnim3D;',
    '                                        if (entry3D && entry3D.group && entry3D.group.userData) {',
    '                                            delete entry3D.group.userData.pendingAnimation3D;',
    '                                            if (obj.animation3D && entry3D.group.userData.playAnimation3D) {',
    '                                                entry3D.group.userData.playAnimation3D(obj.animation3D, obj.animation3DLoop !== false, Number(obj.animation3DSpeed !== undefined ? obj.animation3DSpeed : 1) || 1);',
    '                                            } else if (entry3D.group.userData.stopAnimation3D) {',
    '                                                entry3D.group.userData.stopAnimation3D();',
    '                                            }',
    '                                        }',
    '                                    }',
    '                                }',
    '                            }',
    '                        };',
    '                        if (inAir3D) {',
    '                            var curPAir = typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(obj.id) : null;',
    '                            var isFalling3D = curVy3D < -0.05;',
    '                            var targetPoseAir = null;',
    '                            var targetClipObjAir = null;',
    '                            if (isFalling3D) {',
    '                                targetPoseAir = (fallId3D && allPosesExport.find(function(p) { return String(p.id) === String(fallId3D) || p.name === fallId3D; })) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf((obj.name || "").toLowerCase()) !== -1 && (n.indexOf("fall") !== -1 || n.indexOf("caer") !== -1 || n.indexOf("caida") !== -1 || n.indexOf("caída") !== -1); }) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf("fall") !== -1 || n.indexOf("caer") !== -1 || n.indexOf("caida") !== -1 || n.indexOf("caída") !== -1; }) ||',
    '                                    (jumpId3D && allPosesExport.find(function(p) { return String(p.id) === String(jumpId3D) || p.name === jumpId3D; })) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf("jump") !== -1 || n.indexOf("salto") !== -1 || n.indexOf("saltar") !== -1 || n.indexOf("brinco") !== -1; });',
    '                                if (!targetPoseAir) targetClipObjAir = findClip3D(fallId3D, ["fall", "caer", "caida", "caída"]) || findClip3D(jumpId3D, ["jump", "salto", "saltar", "brinco"]);',
    '                            } else {',
    '                                targetPoseAir = (jumpId3D && allPosesExport.find(function(p) { return String(p.id) === String(jumpId3D) || p.name === jumpId3D; })) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf((obj.name || "").toLowerCase()) !== -1 && (n.indexOf("jump") !== -1 || n.indexOf("salto") !== -1 || n.indexOf("saltar") !== -1 || n.indexOf("brinco") !== -1); }) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf("jump") !== -1 || n.indexOf("salto") !== -1 || n.indexOf("saltar") !== -1 || n.indexOf("brinco") !== -1; }) ||',
    '                                    (fallId3D && allPosesExport.find(function(p) { return String(p.id) === String(fallId3D) || p.name === fallId3D; })) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf("fall") !== -1 || n.indexOf("caer") !== -1 || n.indexOf("caida") !== -1 || n.indexOf("caída") !== -1; });',
    '                                if (!targetPoseAir) targetClipObjAir = findClip3D(jumpId3D, ["jump", "salto", "saltar", "brinco"]) || findClip3D(fallId3D, ["fall", "caer", "caida", "caída"]);',
    '                            }',
    '                            var keepExplicitAirScriptPose = Boolean(curPAir && curPAir.isAutoPose === false && !isFalling3D);',
    '                            if (!keepExplicitAirScriptPose) {',
    '                                if (targetPoseAir && typeof activePoseAnimations !== "undefined") {',
    '                                    startAutoPose3D(targetPoseAir, true);',
    '                                } else if (targetClipObjAir && entry3D && entry3D.group && entry3D.group.userData && entry3D.group.userData.playAnimation3D) {',
    '                                    if ((entry3D.group.userData.currentActionName || "").toLowerCase() !== (targetClipObjAir.name || "").toLowerCase()) {',
    '                                        entry3D.group.userData.playAnimation3D(targetClipObjAir.name, true, 1);',
    '                                    }',
    '                                }',
    '                            }',
    '                        } else {',
    '                            var isMovHoriz3D = Math.hypot(moveVelX, moveVelZ) > 0.08 || Math.hypot(obj.vx3D || 0, obj.vz3D || 0) > 0.08;',
    '                            if (isMovHoriz3D) {',
    '                                var targetRunPose = (runId3D && allPosesExport.find(function(p) { return String(p.id) === String(runId3D) || p.name === runId3D; })) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf((obj.name || "").toLowerCase()) !== -1 && (n.indexOf("run") !== -1 || n.indexOf("correr") !== -1 || n.indexOf("walk") !== -1 || n.indexOf("caminar") !== -1); }) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf("run") !== -1 || n.indexOf("correr") !== -1 || n.indexOf("walk") !== -1 || n.indexOf("caminar") !== -1; });',
    '                                if (targetRunPose && typeof activePoseAnimations !== "undefined") {',
    '                                    startAutoPose3D(targetRunPose, false);',
    '                                } else {',
    '                                    clearAirPose3D();',
    '                                    var targetRunClip = findClip3D(runId3D, ["run", "correr", "walk", "caminar"]);',
    '                                    if (targetRunClip && entry3D && entry3D.group && entry3D.group.userData && entry3D.group.userData.playAnimation3D) {',
    '                                        if ((entry3D.group.userData.currentActionName || "").toLowerCase() !== (targetRunClip.name || "").toLowerCase()) {',
    '                                            entry3D.group.userData.playAnimation3D(targetRunClip.name, true, 1);',
    '                                        }',
    '                                    }',
    '                                }',
    '                            } else {',
    '                                var targetIdlePose = (idleId3D && allPosesExport.find(function(p) { return String(p.id) === String(idleId3D) || p.name === idleId3D; })) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf((obj.name || "").toLowerCase()) !== -1 && (n.indexOf("idle") !== -1 || n.indexOf("quieto") !== -1 || n.indexOf("reposo") !== -1 || n.indexOf("stand") !== -1); }) ||',
    '                                    allPosesExport.find(function(p) { var n = p.name.toLowerCase(); return n.indexOf("idle") !== -1 || n.indexOf("quieto") !== -1 || n.indexOf("reposo") !== -1 || n.indexOf("stand") !== -1; });',
    '                                if (targetIdlePose && typeof activePoseAnimations !== "undefined") {',
    '                                    startAutoPose3D(targetIdlePose, false);',
    '                                } else {',
    '                                    clearAirPose3D();',
    '                                    var targetIdleClip = findClip3D(idleId3D, ["idle", "quieto", "reposo", "stand"]);',
    '                                    if (targetIdleClip && entry3D && entry3D.group && entry3D.group.userData && entry3D.group.userData.playAnimation3D) {',
    '                                        if ((entry3D.group.userData.currentActionName || "").toLowerCase() !== (targetIdleClip.name || "").toLowerCase()) {',
    '                                            entry3D.group.userData.playAnimation3D(targetIdleClip.name, true, 1);',
    '                                        }',
    '                                    }',
    '                                }',
    '                            }',
    '                        }',
    '                    }',
    '                }',
    '                sync3DTo2D(obj);',
    '            });',
    '',
    '            if (sceneGeneration !== startGen3D) return;',
    '            var overlapMap3D = new Map();',
    '            for (var om3 = 0; om3 < gameObjects.length; om3++) overlapMap3D.set(gameObjects[om3].id, gameObjects[om3]);',
    '            var nowOverlap3D = nowMs;',
    '            for (var i = 0; i < gameObjects.length; i++) {',
    '                if (sceneGeneration !== startGen3D) return;',
    '                for (var j = i + 1; j < gameObjects.length; j++) {',
    '                    if (sceneGeneration !== startGen3D) return;',
    '                    var o1 = gameObjects[i], o2 = gameObjects[j];',
    '                    if (o1.isUI || o2.isUI || o1.visible === false || o2.visible === false || o1.isTouchable === false || o2.isTouchable === false || (typeof isObjectActiveInScene === "function" && (!isObjectActiveInScene(o1) || !isObjectActiveInScene(o2)))) continue;',
    '                    var act1 = typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(o1.id) : null;',
    '                    var act2 = typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(o2.id) : null;',
    '                    var b1_3d = getEffectiveObject3DBoundsExport(o1, act1, nowOverlap3D, { objectsById: overlapMap3D });',
    '                    var b2_3d = getEffectiveObject3DBoundsExport(o2, act2, nowOverlap3D, { objectsById: overlapMap3D });',
    '                    if (solveOBBCollision3DExport(b1_3d, b2_3d, 0.04) !== null) {',
    '                        pushCollisionEvent({ obj1Id: o1.id, obj2Id: o2.id, obj1Name: o1.name, obj2Name: o2.name, type: "OnCollisionWith" });',
    '                        if (typeof handleTeamCollisionPair === "function") handleTeamCollisionPair(o1, o2);',
    '                        var ovX = Math.min(b1_3d.maxX, b2_3d.maxX) - Math.max(b1_3d.minX, b2_3d.minX);',
    '                        var ovZ = Math.min(b1_3d.maxZ, b2_3d.maxZ) - Math.max(b1_3d.minZ, b2_3d.minZ);',
    '                        var ovY = Math.min(b1_3d.maxY, b2_3d.maxY) - Math.max(b1_3d.minY, b2_3d.minY);',
    '                        var hPen = Math.min(ovX, ovZ);',
    '                        var p1Prev = o1._prevBounds3D;',
    '                        var p2Prev = o2._prevBounds3D;',
    '                        var wasSepV3 = p1Prev && p2Prev && ((p1Prev.minY >= p2Prev.maxY - 0.08) || (p1Prev.maxY <= p2Prev.minY + 0.08));',
    '                        var wasSepH3 = p1Prev && p2Prev && ((p1Prev.maxX <= p2Prev.minX + 0.08) || (p1Prev.minX >= p2Prev.maxX - 0.08) || (p1Prev.maxZ <= p2Prev.minZ + 0.08) || (p1Prev.minZ >= p2Prev.maxZ - 0.08));',
    '                        var dX3 = b1_3d.centerX <= b2_3d.centerX ? -1 : 1;',
    '                        var dY3 = b1_3d.centerY >= b2_3d.centerY ? -1 : 1;',
    '                        if (wasSepV3 && !wasSepH3) {',
    '                            pushCollisionEvent({ obj1Id: o1.id, obj2Id: o2.id, obj1Name: o1.name, obj2Name: o2.name, type: "OnVerticalCollision", dirX: 0, dirY: p1Prev.centerY >= p2Prev.centerY ? -1 : 1 });',
    '                        } else if (wasSepH3 && !wasSepV3) {',
    '                            pushCollisionEvent({ obj1Id: o1.id, obj2Id: o2.id, obj1Name: o1.name, obj2Name: o2.name, type: "OnHorizontalCollision", dirX: p1Prev.centerX <= p2Prev.centerX ? -1 : 1, dirY: 0 });',
    '                        } else if (ovY <= hPen + 0.04) {',
    '                            pushCollisionEvent({ obj1Id: o1.id, obj2Id: o2.id, obj1Name: o1.name, obj2Name: o2.name, type: "OnVerticalCollision", dirX: 0, dirY: dY3 });',
    '                        } else {',
    '                            pushCollisionEvent({ obj1Id: o1.id, obj2Id: o2.id, obj1Name: o1.name, obj2Name: o2.name, type: "OnHorizontalCollision", dirX: dX3, dirY: 0 });',
    '                        }',
    '                    }',
    '                }',
    '            }',
    '            var dispatchedColScripts3D = new Set();',
    '            frameCollisions.forEach(function(fc) {',
    '                if (sceneGeneration !== startGen3D) return;',
    '                var co1 = overlapMap3D.get(fc.obj1Id);',
    '                var co2 = overlapMap3D.get(fc.obj2Id);',
    '                if (co1 && co1.scripts) {',
    '                    var tDict1 = {}; if (co2) tDict1[co2.name] = [co2];',
    '                    co1.scripts.forEach(function(sc3) {',
    '                        if (sceneGeneration !== startGen3D) return;',
    '                        if (sc3.trigger === "OnTeamCollision") {',
    '                            if (co2 && typeof matchesTeamQuery === "function" && matchesTeamQuery(co2, (sc3.params && (sc3.params.teamName || sc3.params.targetObjectName)) || "")) {',
    '                                var sIdT1 = sc3.id || sc3.trigger;',
    '                                var kT1 = co1.id + ":" + co2.id + ":" + sIdT1;',
    '                                if (!dispatchedColScripts3D.has(kT1)) {',
    '                                    dispatchedColScripts3D.add(kT1);',
    '                                    executeActionsSequential(sc3.actions, co1, false, deltaTime, false, tDict1, "obj-" + co1.id + "-script-" + sIdT1);',
    '                                }',
    '                            }',
    '                        } else if (["OnCollisionWith", "OnVerticalCollision", "OnHorizontalCollision"].indexOf(sc3.trigger) !== -1) {',
    '                            var cObj1 = { object: co1.name, trigger: sc3.trigger, target: sc3.params && sc3.params.targetObjectName, params: sc3.params };',
    '                            var m1 = matchesCollisionCondition(fc, cObj1);',
    '                            if (m1.matched && m1.obj1Id === co1.id) {',
    '                                var sId1 = sc3.id || sc3.trigger;',
    '                                var k1 = co1.id + ":" + m1.obj2Id + ":" + sId1;',
    '                                if (!dispatchedColScripts3D.has(k1)) {',
    '                                    dispatchedColScripts3D.add(k1);',
    '                                    executeActionsSequential(sc3.actions, co1, false, deltaTime, false, tDict1, "obj-" + co1.id + "-script-" + sId1);',
    '                                }',
    '                            }',
    '                        }',
    '                    });',
    '                }',
    '                if (sceneGeneration !== startGen3D) return;',
    '                if (co2 && co2.scripts) {',
    '                    var tDict2 = {}; if (co1) tDict2[co1.name] = [co1];',
    '                    co2.scripts.forEach(function(sc3b) {',
    '                        if (sceneGeneration !== startGen3D) return;',
    '                        if (sc3b.trigger === "OnTeamCollision") {',
    '                            if (co1 && typeof matchesTeamQuery === "function" && matchesTeamQuery(co1, (sc3b.params && (sc3b.params.teamName || sc3b.params.targetObjectName)) || "")) {',
    '                                var sIdT2 = sc3b.id || sc3b.trigger;',
    '                                var kT2 = co2.id + ":" + co1.id + ":" + sIdT2;',
    '                                if (!dispatchedColScripts3D.has(kT2)) {',
    '                                    dispatchedColScripts3D.add(kT2);',
    '                                    executeActionsSequential(sc3b.actions, co2, false, deltaTime, false, tDict2, "obj-" + co2.id + "-script-" + sIdT2);',
    '                                }',
    '                            }',
    '                        } else if (["OnCollisionWith", "OnVerticalCollision", "OnHorizontalCollision"].indexOf(sc3b.trigger) !== -1) {',
    '                            var cObj2 = { object: co2.name, trigger: sc3b.trigger, target: sc3b.params && sc3b.params.targetObjectName, params: sc3b.params };',
    '                            var m2 = matchesCollisionCondition(fc, cObj2);',
    '                            if (m2.matched && m2.obj1Id === co2.id) {',
    '                                var sId2 = sc3b.id || sc3b.trigger;',
    '                                var k2 = co2.id + ":" + m2.obj2Id + ":" + sId2;',
    '                                if (!dispatchedColScripts3D.has(k2)) {',
    '                                    dispatchedColScripts3D.add(k2);',
    '                                    executeActionsSequential(sc3b.actions, co2, false, deltaTime, false, tDict2, "obj-" + co2.id + "-script-" + sId2);',
    '                                }',
    '                            }',
    '                        }',
    '                    });',
    '                }',
    '            });',
    '',
    '            if (sceneGeneration !== startGen3D) return;',
    '            updateInteractables();',
    '            gameObjects.forEach(function(oPre) {',
    '                oPre._preEvt = { x: oPre.x, y: oPre.y, zIndex: oPre.zIndex || 0, rotation: oPre.rotation || 0, scaleX: oPre.scaleX !== undefined ? oPre.scaleX : 1, scaleY: oPre.scaleY !== undefined ? oPre.scaleY : 1 };',
    '                oPre._mutatedBy3DAction = false;',
    '            });',
    '            if (isGameStarted) {',
    '                evaluateEvents(deltaTime);',
    '                if (sceneGeneration !== startGen3D) return;',
    '                stepActiveSequences(deltaTime);',
    '                if (sceneGeneration !== startGen3D) return;',
    '            }',
    '            gameObjects.forEach(function(oPost) {',
    '                if (!oPost.isUI) {',
    '                    var preE = oPost._preEvt;',
    '                    if (preE && !oPost._mutatedBy3DAction) {',
    '                        var pPost = getObject3DPosition(oPost), rPost = getObject3DRotation(oPost), ch2D = false;',
    '                        if (oPost.x !== preE.x) { pPost.x += (oPost.x - preE.x) / 50; ch2D = true; }',
    '                        if (oPost.y !== preE.y) { pPost.z += (oPost.y - preE.y) / 50; ch2D = true; }',
    '                        if ((oPost.zIndex || 0) !== preE.zIndex) { pPost.y += ((oPost.zIndex || 0) - preE.zIndex) * 0.1; ch2D = true; }',
    '                        if ((oPost.rotation || 0) !== preE.rotation) { rPost.y += (((oPost.rotation || 0) - preE.rotation) * Math.PI) / 180; oPost.rotation3D = rPost; ch2D = true; }',
    '                        var curSxP = oPost.scaleX !== undefined ? oPost.scaleX : 1, curSyP = oPost.scaleY !== undefined ? oPost.scaleY : 1;',
    '                        if ((curSxP !== preE.scaleX && preE.scaleX > 0) || (curSyP !== preE.scaleY && preE.scaleY > 0)) {',
    '                            var dCurP = getObject3DDimensions(oPost);',
    '                            var ns3 = { x: dCurP.w, y: dCurP.h, z: dCurP.d };',
    '                            if (curSxP !== preE.scaleX && preE.scaleX > 0) ns3.x = Math.max(0.05, dCurP.w * (curSxP / preE.scaleX));',
    '                            if (curSyP !== preE.scaleY && preE.scaleY > 0) ns3.z = Math.max(0.05, dCurP.d * (curSyP / preE.scaleY));',
    '                            oPost.scale3D = ns3; ch2D = true;',
    '                        }',
    '                        if (ch2D) {',
    '                            oPost.position3D = pPost;',
    '                            oPost._moved3DThisFrame = true;',
    '                        }',
    '                    }',
    '                    if (oPost._customVx !== undefined && !oPost.vx3D) oPost.vx3D = Number(oPost._customVx) / 50;',
    '                    if (oPost._customVy !== undefined && !oPost.vz3D) oPost.vz3D = Number(oPost._customVy) / 50;',
    '                    if (oPost._moved3DThisFrame && !isSolidObject3D(oPost)) {',
    '                        oPost._moved3DThisFrame = false;',
    '                        resolve3DSolidsForObject(oPost, 0, 0, 0, 0, false, false);',
    '                    }',
    '                    sync3DTo2D(oPost);',
    '                }',
    '                delete oPost._preEvt; delete oPost._mutatedBy3DAction;',
    '                oPost._solidUpdatedInPrepass3D = false;',
    '                if (!oPost.isUI && isSolidObject3D(oPost) && oPost.position3D) {',
    '                    oPost._lastSolidPos3D = { x: oPost.position3D.x, y: oPost.position3D.y, z: oPost.position3D.z };',
    '                }',
    '            });',
    '            if (typeof stepActiveAnimations2D === "function") stepActiveAnimations2D(nowMs);',
    '            updateUIDOMElements();',
    '',
    '            var eng = ensureThreeEngine();',
    '            if (eng) {',
    '                var bgHex3 = runtimeBackgroundColor || "#111827";',
    '                var skyUrl3 = camera3DRuntime.skyboxImageUrl || "";',
    '                if (skyUrl3) {',
    '                    if (threeSkyboxUrl !== skyUrl3) {',
    '                        threeSkyboxUrl = skyUrl3;',
    '                        try {',
    '                            var skyLoader = new eng.THREE.TextureLoader();',
    '                            skyLoader.load(',
    '                                skyUrl3,',
    '                                function(tex) {',
    '                                    if (threeSkyboxUrl !== skyUrl3 || !eng || !eng.scene) {',
    '                                        tex.dispose();',
    '                                        return;',
    '                                    }',
    '                                    if (threeSkyboxTexture && threeSkyboxTexture !== tex) threeSkyboxTexture.dispose();',
    '                                    tex.mapping = eng.THREE.EquirectangularReflectionMapping;',
    '                                    if (eng.THREE.SRGBColorSpace !== undefined) tex.colorSpace = eng.THREE.SRGBColorSpace;',
    '                                    tex.needsUpdate = true;',
    '                                    threeSkyboxTexture = tex;',
    '                                    eng.scene.background = tex;',
    '                                },',
    '                                undefined,',
    '                                function() {}',
    '                            );',
    '                        } catch (eSky) {}',
    '                    } else if (threeSkyboxTexture && eng.scene.background !== threeSkyboxTexture) {',
    '                        eng.scene.background = threeSkyboxTexture;',
    '                    }',
    '                } else {',
    '                    if (threeSkyboxUrl) {',
    '                        threeSkyboxUrl = "";',
    '                        if (threeSkyboxTexture) {',
    '                            threeSkyboxTexture.dispose();',
    '                            threeSkyboxTexture = null;',
    '                        }',
    '                    }',
    '                    eng.scene.background = new eng.THREE.Color(bgHex3);',
    '                }',
    '                eng.ambient.intensity = camera3DRuntime.ambientIntensity !== undefined ? camera3DRuntime.ambientIntensity : 0.85;',
    '                eng.sun.intensity = camera3DRuntime.sunIntensity !== undefined ? camera3DRuntime.sunIntensity : 1.55;',
    '                if (camera3DRuntime.fogEnabled) eng.scene.fog = new eng.THREE.FogExp2(camera3DRuntime.fogColor || "#111827", camera3DRuntime.fogDensity || 0.02);',
    '                else eng.scene.fog = null;',
    '                var activeIds = new Set();',
    '                var active3DList = [];',
    '                var activeObjMap3D = new Map();',
    '                gameObjects.forEach(function(obj) {',
    '                    if (obj.isUI) return;',
    '                    activeIds.add(obj.id);',
    '                    active3DList.push(obj);',
    '                    activeObjMap3D.set(obj.id, obj);',
    '                    var animPosOffX = 0, animPosOffY = 0, animPosOffZ = 0;',
    '                    var animRotOffX = 0, animRotOffY = 0, animRotOffZ = 0;',
    '                    var animSclX = 1, animSclY = 1, animSclZ = 1;',
    '                    var pendingFrameClip = null;',
    '                    var activePose = typeof activePoseAnimations !== "undefined" ? activePoseAnimations.get(obj.id) : null;',
    '                    if (activePose && activePose.poseAnimation && activePose.poseAnimation.frames && activePose.poseAnimation.frames.length > 0) {',
    '                        var pFrames = activePose.poseAnimation.frames;',
    '                        var totalMsP = pFrames.reduce(function(sum, f) { return sum + Math.max(20, Number(f.duration) || 300); }, 0);',
    '                        var rawElapsedP = Math.max(0, (performance.now() - activePose.startTime) * (activePose.speed || 1));',
    '                        if (!activePose.loop && rawElapsedP >= totalMsP) activePose.finished = true;',
    '                        var sampledP = samplePoseTimeline3D(pFrames, rawElapsedP, activePose.loop);',
    '                        var deg2rad = Math.PI / 180;',
    '                        animPosOffX = sampledP.position.x || 0;',
    '                        animPosOffY = sampledP.position.y || 0;',
    '                        animPosOffZ = sampledP.position.z || 0;',
    '                        animRotOffX = (sampledP.rotation.x || 0) * deg2rad;',
    '                        animRotOffY = (sampledP.rotation.y || 0) * deg2rad;',
    '                        animRotOffZ = (sampledP.rotation.z || 0) * deg2rad;',
    '                        animSclX = Math.max(0.05, sampledP.scale.x || 1);',
    '                        animSclY = Math.max(0.05, sampledP.scale.y || 1);',
    '                        animSclZ = Math.max(0.05, sampledP.scale.z || 1);',
    '                        var vf = sampledP.visualFrame;',
    '                        if (vf && vf.id !== activePose.lastVisualFrameId) {',
    '                            activePose.lastVisualFrameId = vf.id;',
    '                            var origV = activePose.origVisual || {};',
    '                            var preservedModelUrl = origV.modelUrl || obj.modelUrl;',
    '                            var origShape = origV.shape3D || inferShape3D(Object.assign({}, obj, { shape3D: undefined }));',
    '                            var origColor = origV.color || "";',
    '                            var origEmissive = origV.emissive3D || "";',
    '                            var origEmissiveInt = origV.emissiveIntensity3D || 0;',
    '                            var hasModelM = pFrames.some(function(f) { return Boolean(f.modelUrl) && f.modelUrl !== (origV.modelUrl || ""); });',
    '                            var activeFrameModelUrl = vf.modelUrl || (hasModelM ? origV.modelUrl : preservedModelUrl);',
    '                            var hasShapeM = !activeFrameModelUrl && pFrames.some(function(f) { return Boolean(f.shape3D) && f.shape3D !== origShape; });',
    '                            var hasColorM = pFrames.some(function(f) { return Boolean(f.color) && f.color !== origColor; });',
    '                            var hasEmissM = pFrames.some(function(f) { return (f.emissive3D || "") !== origEmissive || (f.emissiveIntensity3D || 0) !== origEmissiveInt; });',
    '                            if (hasShapeM && vf.shape3D) obj.shape3D = vf.shape3D;',
    '                            if (hasColorM && vf.color) obj.color = vf.color;',
    '                            if (hasEmissM) { obj.emissive3D = vf.emissive3D; obj.emissiveIntensity3D = vf.emissiveIntensity3D; }',
    '                            if (hasModelM && vf.modelUrl) obj.modelUrl = vf.modelUrl;',
    '                            else if (origV.modelUrl && !vf.modelUrl) obj.modelUrl = origV.modelUrl;',
    '                            if (vf.modelAnimName) {',
    '                                pendingFrameClip = { name: vf.modelAnimName, loop: activePose.loop, speed: Number(vf.modelAnimSpeed !== undefined ? vf.modelAnimSpeed : (activePose.speed || 1)) || 1 };',
    '                                obj._runtimeAnim3D = pendingFrameClip;',
    '                            }',
    '                        }',
    '                    }',
    '                    var sig = build3DSignature(obj);',
    '                    var d3Sig = getObject3DDimensions(obj);',
    '                    var dimsSig = d3Sig.w.toFixed(3) + "|" + d3Sig.h.toFixed(3) + "|" + d3Sig.d.toFixed(3);',
    '                    var existing = eng.meshMap.get(obj.id);',
    '                    var grp;',
    '                    if (existing && obj.modelUrl && existing.group.userData.loadedModelUrl === obj.modelUrl && existing.group.userData._dimsSig === dimsSig) {',
    '                        grp = existing.group;',
    '                        if (existing.signature !== sig) {',
    '                            applyMaterialTintToGroup3D(grp, obj, eng.THREE);',
    '                            existing.signature = sig;',
    '                        }',
    '                    } else if (!existing || existing.signature !== sig) {',
    '                        if (existing && obj.modelUrl && !getExportedGLTFSync(obj.modelUrl)) {',
    '                            preloadExportedGLTFs([obj.modelUrl]);',
    '                            grp = existing.group;',
    '                        } else {',
    '                            if (existing) {',
    '                                var savedChildren = existing.group.children.slice();',
    '                                for (var sci = 0; sci < savedChildren.length; sci++) {',
    '                                    if (savedChildren[sci] && savedChildren[sci].userData && savedChildren[sci].userData.isGameObjectRoot) {',
    '                                        eng.scene.add(savedChildren[sci]);',
    '                                    }',
    '                                }',
    '                                if (existing.group.parent) existing.group.parent.remove(existing.group);',
    '                                disposeThreeResources(existing.group);',
    '                            }',
    '                            grp = createExportedMesh3D(obj, eng.THREE, eng.GLTFLoader);',
    '                            grp.userData.gameObjectId = obj.id;',
    '                            grp.userData.isGameObjectRoot = true;',
    '                            grp.userData._dimsSig = dimsSig;',
    '                            eng.scene.add(grp);',
    '                            eng.meshMap.set(obj.id, { group: grp, signature: sig });',
    '                        }',
    '                    } else {',
    '                        grp = existing.group;',
    '                        grp.userData.isGameObjectRoot = true;',
    '                    }',
    '                    if (pendingFrameClip) {',
    '                        obj._runtimeAnim3D = pendingFrameClip;',
    '                        if (grp.userData && grp.userData.playAnimation3D) {',
    '                            grp.userData.playAnimation3D(pendingFrameClip.name, pendingFrameClip.loop, pendingFrameClip.speed);',
    '                        } else {',
    '                            grp.userData.pendingAnimation3D = pendingFrameClip;',
    '                        }',
    '                    }',
    '                    if (grp.userData && grp.userData.mixer) {',
    '                        grp.userData.mixer.update(deltaTime);',
    '                    }',
    '                    var p = getObject3DPosition(obj), r = getObject3DRotation(obj);',
    '                    grp.visible = obj.visible !== false && (typeof isObjectActiveInScene !== "function" || isObjectActiveInScene(obj));',
    '                    grp.position.set(p.x + animPosOffX, p.y + animPosOffY, p.z + animPosOffZ);',
    '                    grp.rotation.set(r.x + animRotOffX, r.y + animRotOffY, r.z + animRotOffZ);',
    '                    grp.scale.set(animSclX, animSclY, animSclZ);',
    '                });',
    '                eng.meshMap.forEach(function(entry, id) {',
    '                    if (!activeIds.has(id)) {',
    '                        var orphanChildren = entry.group.children.slice();',
    '                        for (var oci = 0; oci < orphanChildren.length; oci++) {',
    '                            if (orphanChildren[oci] && orphanChildren[oci].userData && orphanChildren[oci].userData.isGameObjectRoot) {',
    '                                eng.scene.add(orphanChildren[oci]);',
    '                            }',
    '                        }',
    '                        if (entry.group.parent) entry.group.parent.remove(entry.group);',
    '                        disposeThreeResources(entry.group);',
    '                        eng.meshMap.delete(id);',
    '                        if (typeof activePoseAnimations !== "undefined") activePoseAnimations.delete(id);',
    '                    }',
    '                });',
    '                for (var hi = 0; hi < active3DList.length; hi++) {',
    '                    var hObj = active3DList[hi];',
    '                    var hEntry = eng.meshMap.get(hObj.id);',
    '                    if (!hEntry) continue;',
    '                    var hasValidParent = Boolean(hObj.parentId && hObj.parentId !== hObj.id && !wouldCreateParentCycle3DExport(hObj.id, hObj.parentId, activeObjMap3D) && eng.meshMap.has(hObj.parentId));',
    '                    var targetParentGroup = hasValidParent ? eng.meshMap.get(hObj.parentId).group : eng.scene;',
    '                    if (hEntry.group.parent !== targetParentGroup) {',
    '                        targetParentGroup.add(hEntry.group);',
    '                    }',
    '                }',
    '                var netFollowObj3D = (typeof isOnlineNetActive === "function" && isOnlineNetActive() && !playerWindowsEnabled && typeof netMpState !== "undefined") ? gameObjects.find(function(o) { return !o.isUI && (typeof getObjectPlayerNumber === "function" && getObjectPlayerNumber(o) === netMpState.localSlot) && (typeof isObjectActiveInScene !== "function" || isObjectActiveInScene(o)); }) : null;',
    '                var followObj = netFollowObj3D || (camera3DRuntime.targetObjectName ? gameObjects.find(function(o) { return o.name === camera3DRuntime.targetObjectName && !o.isUI; }) : (currentScene && currentScene.camera3DTargetId ? gameObjects.find(function(o) { return o.id === currentScene.camera3DTargetId && !o.isUI; }) : null)) || gameObjects.find(function(o) { return !o.isUI && (typeof isObjectActiveInScene !== "function" || isObjectActiveInScene(o)) && (o.behaviors || []).some(function(b) { return b.name === "FollowCamera3D" || b.name === "FollowCamera" || b.name === "Player3D" || b.name === "PlatformerCharacter"; }); });',
    '                var mode = resolveCam3DMode();',
    '                var camMoveAllowed = camera3DRuntime.movementEnabled !== false;',
    '                var effStickSlot = (typeof getEffectiveFocusedSlot === "function") ? getEffectiveFocusedSlot() : 1;',
    '                var activeCamStateStick = (typeof playerWindowsEnabled !== "undefined" && playerWindowsEnabled && typeof get3DCamStateForSlot === "function") ? get3DCamStateForSlot(effStickSlot) : camera3DRuntime;',
    '                if (camMoveAllowed && camera3DRuntime.rightStickEnabled === true && typeof gamepadRightStick !== "undefined" && (gamepadRightStick.x !== 0 || gamepadRightStick.y !== 0)) {',
    '                    var rSens = Number(camera3DRuntime.rightStickSensitivity !== undefined ? camera3DRuntime.rightStickSensitivity : 2.4) * deltaTime;',
    '                    if (mode === "freeOrbit" && eng.controls) {',
    '                        var tVecR = eng.controls.target || new eng.THREE.Vector3(0, 0, 0);',
    '                        var relPosR = eng.camera.position.clone().sub(tVecR);',
    '                        var sphR = new eng.THREE.Spherical().setFromVector3(relPosR);',
    '                        sphR.theta -= gamepadRightStick.x * rSens;',
    '                        sphR.phi = Math.max(0.12, Math.min(Math.PI - 0.12, sphR.phi + gamepadRightStick.y * rSens * 0.85));',
    '                        relPosR.setFromSpherical(sphR);',
    '                        eng.camera.position.copy(tVecR).add(relPosR);',
    '                        eng.camera.lookAt(tVecR);',
    '                    } else {',
    '                        activeCamStateStick.yaw = (activeCamStateStick.yaw || 0) - gamepadRightStick.x * rSens;',
    '                        if (mode === "firstPerson") {',
    '                            var fpCurR = activeCamStateStick.fpPitch !== undefined ? activeCamStateStick.fpPitch : 0;',
    '                            activeCamStateStick.fpPitch = Math.max(-1.35, Math.min(1.35, fpCurR - gamepadRightStick.y * rSens * 0.8));',
    '                        } else {',
    '                            var tpCurR = activeCamStateStick.pitch !== undefined ? activeCamStateStick.pitch : 0.38;',
    '                            activeCamStateStick.pitch = Math.max(-0.35, Math.min(1.45, tpCurR + gamepadRightStick.y * rSens * 0.8));',
    '                        }',
    '                    }',
    '                }',
    '                var positionThreeCamForTarget = function(targetObj, instantCam, slotRaw) {',
    '                    if (!targetObj) return;',
    '                    var camStateSlot = (typeof playerWindowsEnabled !== "undefined" && playerWindowsEnabled && slotRaw && typeof get3DCamStateForSlot === "function") ? get3DCamStateForSlot(slotRaw) : camera3DRuntime;',
    '                    var tp = getWorldTransform3DExport(targetObj, activeObjMap3D).pos;',
    '                    var dimsF = getObject3DDimensions(targetObj);',
    '                    var alpha = instantCam ? 1 : (1 - Math.exp(-14 * deltaTime));',
    '                    var targetH = Math.max(0.6, dimsF.h * 0.5);',
    '                    var targetX = tp.x;',
    '                    var targetY = tp.y + targetH;',
    '                    var targetZ = tp.z;',
    '                    if (currentScene && currentScene.cameraBounds && currentScene.cameraBounds.enabled) {',
    '                        var bX3 = currentScene.cameraBounds.x || 0;',
    '                        var bY3 = currentScene.cameraBounds.y || 0;',
    '                        var bW3 = Math.max(10, currentScene.cameraBounds.width || 100);',
    '                        var bH3 = Math.max(10, currentScene.cameraBounds.height || 100);',
    '                        var min3X = bX3 / 50;',
    '                        var max3X = (bX3 + bW3) / 50;',
    '                        var min3Z = bY3 / 50;',
    '                        var max3Z = (bY3 + bH3) / 50;',
    '                        targetX = Math.max(min3X, Math.min(max3X, targetX));',
    '                        targetZ = Math.max(min3Z, Math.min(max3Z, targetZ));',
    '                    }',
    '                    var camScratchVec = eng.camera.userData._r2dScratchVec || (eng.camera.userData._r2dScratchVec = new eng.THREE.Vector3());',
    '                    if (mode === "firstPerson") {',
    '                        var eyeY = tp.y + dimsF.h * 0.85;',
    '                        camScratchVec.set(targetX, eyeY, targetZ);',
    '                        eng.camera.position.lerp(camScratchVec, alpha);',
    '                        var pitchFp = Math.max(-1.35, Math.min(1.35, camStateSlot.fpPitch || 0));',
    '                        var yawFp = camStateSlot.yaw || 0;',
    '                        var cosPitchFp = Math.cos(pitchFp);',
    '                        var lookFwdX = -Math.sin(yawFp) * cosPitchFp;',
    '                        var lookFwdZ = -Math.cos(yawFp) * cosPitchFp;',
    '                        eng.camera.lookAt(eng.camera.position.x + lookFwdX * 10, eng.camera.position.y + Math.sin(pitchFp) * 10, eng.camera.position.z + lookFwdZ * 10);',
    '                    } else if (mode === "isometric") {',
    '                        var isoDist = camStateSlot.distance || 14;',
    '                        camScratchVec.set(targetX + isoDist * 0.7, targetY + isoDist * 0.6, targetZ + isoDist * 0.7);',
    '                        eng.camera.position.lerp(camScratchVec, alpha);',
    '                        eng.camera.lookAt(targetX, targetY, targetZ);',
    '                    } else if (mode === "topDown3D") {',
    '                        var topDist = camStateSlot.distance || 16;',
    '                        camScratchVec.set(targetX, targetY + topDist, targetZ + 0.1);',
    '                        eng.camera.position.lerp(camScratchVec, alpha);',
    '                        eng.camera.lookAt(targetX, targetY, targetZ);',
    '                    } else {',
    '                        var yawThird = camStateSlot.yaw || 0;',
    '                        var pitchThird = Math.max(-0.35, Math.min(1.45, camStateSlot.pitch !== undefined ? camStateSlot.pitch : 0.38));',
    '                        var distThird = Math.max(2.5, Math.min(35, camStateSlot.distance || 9));',
    '                        var cyThird = Math.cos(pitchThird);',
    '                        var syThird = Math.sin(pitchThird);',
    '                        var desiredX = targetX + distThird * Math.sin(yawThird) * cyThird;',
    '                        var desiredY = Math.max(0.25, targetY + distThird * syThird);',
    '                        var desiredZ = targetZ + distThird * Math.cos(yawThird) * cyThird;',
    '                        camScratchVec.set(desiredX, desiredY, desiredZ);',
    '                        eng.camera.position.lerp(camScratchVec, alpha);',
    '                        eng.camera.lookAt(targetX, targetY, targetZ);',
    '                    }',
    '                };',
    '                var active3DWinSlots = (typeof playerWindowsEnabled !== "undefined" && playerWindowsEnabled && typeof getActiveWindowSlots === "function") ? getActiveWindowSlots() : [];',
    '                var win3DEntries = active3DWinSlots.map(function(slot) {',
    '                    return {',
    '                        slot: slot,',
    '                        isJoined: Boolean(joinedPlayers && joinedPlayers[slot]),',
    '                        isSelecting: Boolean(typeof pendingSelectSlots !== "undefined" && pendingSelectSlots[slot]),',
    '                        obj: (typeof getObjectPlayerNumber === "function" && typeof isObjectActiveInScene === "function") ? gameObjects.find(function(o) { return !o.isUI && getObjectPlayerNumber(o) === slot && isObjectActiveInScene(o); }) : null',
    '                    };',
    '                });',
    '                if (!eng.renderer.userData) eng.renderer.userData = {};',
    '                var container3d = document.getElementById("game3d-container");',
    '                var targetRenW = Math.max(1, (container3d && container3d.clientWidth) || window.innerWidth || 1024);',
    '                var targetRenH = Math.max(1, (container3d && container3d.clientHeight) || window.innerHeight || 768);',
    '                var renSize = eng.renderer.userData._r2dSizeVec || (eng.renderer.userData._r2dSizeVec = new eng.THREE.Vector2());',
    '                if (typeof eng.renderer.getSize === \'function\') eng.renderer.getSize(renSize);',
    '                if (Math.round(renSize.x) !== Math.round(targetRenW) || Math.round(renSize.y) !== Math.round(targetRenH)) {',
    '                    eng.renderer.setSize(targetRenW, targetRenH);',
    '                    renSize.set(targetRenW, targetRenH);',
    '                }',
    '                var renW = Math.max(1, renSize.x || targetRenW);',
    '                var renH = Math.max(1, renSize.y || targetRenH);',
    '                if (typeof playerWindowsEnabled !== "undefined" && playerWindowsEnabled && typeof computePlayerViewports === "function") {',
    '                    if (eng.controls) eng.controls.enabled = false;',
    '                    var topRes3 = (typeof MP_WINDOW_TOP_RESERVE !== "undefined") ? MP_WINDOW_TOP_RESERVE : 46;',
    '                    var vps3 = win3DEntries.length > 0 ? computePlayerViewports(win3DEntries.length, renW, renH, currentScene && currentScene.playerWindowLayout, topRes3) : [];',
    '                    if (typeof updateViewportBadgesOverlay === "function") {',
    '                        updateViewportBadgesOverlay(vps3, win3DEntries, renW, renH, true);',
    '                    }',
    '                    eng.renderer.setScissorTest(false);',
    '                    eng.renderer.setViewport(0, 0, renW, renH);',
    '                    eng.renderer.clear();',
    '                    eng.renderer.setScissorTest(true);',
    '                    for (var vi = 0; vi < vps3.length; vi++) {',
    '                        var vp3 = vps3[vi];',
    '                        var entry3 = win3DEntries[vi];',
    '                        if (!entry3 || !entry3.isJoined || !entry3.obj) continue;',
    '                        var bx3 = vp3.bodyX !== undefined ? vp3.bodyX : vp3.x;',
    '                        var by3 = vp3.bodyY !== undefined ? vp3.bodyY : vp3.y;',
    '                        var bw3 = Math.max(1, vp3.bodyW !== undefined ? vp3.bodyW : vp3.w);',
    '                        var bh3 = Math.max(1, vp3.bodyH !== undefined ? vp3.bodyH : vp3.h);',
    '                        eng.camera.aspect = bw3 / bh3;',
    '                        eng.camera.updateProjectionMatrix();',
    '                        positionThreeCamForTarget(entry3.obj, true, entry3.slot);',
    '                        var bottomY3 = Math.max(0, renH - by3 - bh3);',
    '                        eng.renderer.setViewport(bx3, bottomY3, bw3, bh3);',
    '                        eng.renderer.setScissor(bx3, bottomY3, bw3, bh3);',
    '                        eng.renderer.render(eng.scene, eng.camera);',
    '                    }',
    '                } else {',
    '                    if (typeof updateViewportBadgesOverlay === "function") {',
    '                        updateViewportBadgesOverlay([], [], renW, renH, true);',
    '                    }',
    '                    eng.renderer.setScissorTest(false);',
    '                    eng.renderer.setViewport(0, 0, renW, renH);',
    '                    eng.camera.aspect = renW / renH;',
    '                    eng.camera.updateProjectionMatrix();',
    '                    if (mode === "freeOrbit" && eng.controls) {',
    '                        eng.controls.enabled = camMoveAllowed;',
    '                        if (eng.controls.enabled) eng.controls.update();',
    '                    } else {',
    '                        if (eng.controls) eng.controls.enabled = false;',
    '                        positionThreeCamForTarget(followObj, false);',
    '                    }',
    '                    eng.renderer.render(eng.scene, eng.camera);',
    '                }',
    '            }',
    '        }',
].join('\n');

export const generateGameHTML = (projectData?: ProjectData | null, instantStartOrOptions: boolean | ExportOptions = true, optionsArg?: ExportOptions): string => {
    if (!projectData) return '';
    const options = typeof instantStartOrOptions === 'object' ? instantStartOrOptions : optionsArg;
    const instantStart = typeof instantStartOrOptions === 'boolean' ? instantStartOrOptions : true;
    const resolvedInstantStart = options?.skipStartScreen !== undefined ? Boolean(options.skipStartScreen) : instantStart;
    const filteredProjectData = applyExportDimensionFilter(projectData, options);
    const has3DScenes = Boolean(filteredProjectData.scenes?.some(s => getSceneDimension(s) === '3d'));
    const exported3DScript = has3DScenes ? getExported3DRetryHelpersScript() : `
        let isCurrentScene3D = false;
        let threeEngine = null;
        let camera3DRuntime = { mode: "thirdPerson", offset: { x: 0, y: 5, z: 9 }, fogEnabled: false, fogColor: "#111827", fogDensity: 0.02, skyboxImageUrl: "", movementEnabled: true, rightStickEnabled: false, rightStickSensitivity: 2.4 };
        let gamepadRightStick = { x: 0, y: 0 };
        function ensureThreeEngine() { return null; }
        function resolveSceneIs3D() { return false; }
        function clearThreeMeshes() {}
        function stepAndRender3D() {}
    `;

    // This script is a self-contained game engine, adapted from GameView.tsx
    // to provide full feature parity with the in-editor preview.
    const gameEngineScript = `
        const canvas = document.getElementById('gameCanvas');
        if (!canvas) throw new Error("Canvas not found");
        let ctx = null;
        try { ctx = canvas.getContext('2d'); } catch(e) {}
        ${exported3DScript}

        // Game State
        let gameObjects = [];
        let keysPressed = {};
        let actionsPressed = {};
        let gameVariables = {};
        const memorySaveSlots = new Map();
        let sceneElapsedMs = 0;
        const teamDamageCooldowns = new Map();
        const TRANSIENT_SERIALIZE_KEYS = new Set([
            '_originalBehaviors', '_solidUpdatedInPrepass', '_solidUpdatedInPrepass3D', '_preEvt',
            '_mutatedBy3DAction', '_moved3DThisFrame', '_lastSolidPos3D', '_lastSolidX', '_lastSolidY',
            '_platformDx', '_platformDy', '_platformDx3D', '_platformDy3D', '_platformDz3D',
            '_standingPlatformId', '_standingPlatformId3D', '_pendingLoopImpulse3D', '_burstImpulse3D',
            '_effectiveVel3D', '_prevPoseOffY', '_runtimeAnim3D', '_prevBounds3D', '_prevColBox2D',
            '_knockbackGravityUntil3D', '_knockbackFloorY3D', '_invincibleUntil',
            'mixer', 'material', 'geometry'
        ]);
        const safeSerialize = (obj) => {
            const stack = [];
            const cloneClean = (value) => {
                if (value === null || value === undefined) return value;
                const t = typeof value;
                if (t === 'function' || t === 'symbol') return undefined;
                if (t !== 'object') return value;
                if ((typeof HTMLElement !== 'undefined' && value instanceof HTMLElement) ||
                    (typeof Window !== 'undefined' && value instanceof Window) ||
                    (typeof Document !== 'undefined' && value instanceof Document)) {
                    return undefined;
                }
                if (stack.indexOf(value) !== -1) return undefined;
                stack.push(value);
                try {
                    if (Array.isArray(value)) {
                        const arr = [];
                        for (let i = 0; i < value.length; i++) {
                            const item = cloneClean(value[i]);
                            arr.push(item === undefined ? null : item);
                        }
                        return arr;
                    }
                    const out = {};
                    const keys = Object.keys(value);
                    for (let i = 0; i < keys.length; i++) {
                        const key = keys[i];
                        if (key.indexOf('_three') === 0 || TRANSIENT_SERIALIZE_KEYS.has(key)) continue;
                        const cleaned = cloneClean(value[key]);
                        if (cleaned !== undefined) out[key] = cleaned;
                    }
                    return out;
                } finally {
                    stack.pop();
                }
            };
            return JSON.stringify(cloneClean(obj));
        };
        const parseNumericValue = (raw) => {
            if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
            if (typeof raw === 'number') return isFinite(raw) ? raw : null;
            const trimmed = String(raw).trim().replace(',', '.');
            if (trimmed === '') return null;
            const num = Number(trimmed);
            return isFinite(num) ? num : null;
        };
        const roundCleanNumber = (num) => {
            const rounded = Math.round(num * 1e9) / 1e9;
            return Object.is(rounded, -0) ? 0 : rounded;
        };
        const normalizeVariableInputValue = (raw) => {
            if (typeof raw === 'boolean') return raw;
            if (typeof raw === 'number') return isFinite(raw) ? roundCleanNumber(raw) : 0;
            if (raw === null || raw === undefined) return '';
            const num = parseNumericValue(raw);
            return num !== null ? roundCleanNumber(num) : String(raw);
        };
        const sanitizeLoadedGameObjects = (rawObjects, is3D) => {
            if (!Array.isArray(rawObjects)) return [];
            return rawObjects.filter(o => o && typeof o === 'object').map(raw => {
                const obj = { ...raw };
                obj.behaviors = Array.isArray(obj.behaviors) ? obj.behaviors.filter(b => b && typeof b === 'object' && b.name) : [];
                if (Array.isArray(obj._originalBehaviors)) {
                    const cleanOrig = obj._originalBehaviors.filter(b => b && typeof b === 'object' && b.name);
                    obj._originalBehaviors = cleanOrig.length > 0 ? cleanOrig : obj.behaviors.map(b => ({ ...b, properties: { ...(b.properties || {}) } }));
                } else {
                    obj._originalBehaviors = obj.behaviors.map(b => ({ ...b, properties: { ...(b.properties || {}) } }));
                }
                TRANSIENT_SERIALIZE_KEYS.forEach(k => { if (k !== '_originalBehaviors') delete obj[k]; });
                obj.vx = 0;
                obj.vy = 0;
                obj.vx3D = 0;
                obj.vy3D = 0;
                obj.vz3D = 0;
                obj._customVx = undefined;
                obj._customVy = undefined;
                obj.rpgKnockbackVx = 0;
                obj.rpgKnockbackVy = 0;
                obj.pendingMovements = [];
                delete obj.initialX;
                delete obj.initialY;
                delete obj.initialScaleX;
                delete obj.initialScaleY;
                delete obj.initial3D;
                delete obj.patrolStartX;
                delete obj.oscillation;
                delete obj.scaleOscillation;
                delete obj.tweenPathIndex;
                delete obj.tweenPathProgress;
                delete obj.rotationSpeed;
                delete obj.rotationSpeed3D;
                delete obj.scaleSpeedX;
                delete obj.scaleSpeedY;
                delete obj.followTarget;
                delete obj.followSpeed;
                delete obj.animOffsetX;
                delete obj.animOffsetY;
                delete obj.animRotation;
                delete obj.animScaleX;
                delete obj.animScaleY;
                delete obj._lastAttackTime;
                delete obj.lastX;
                delete obj.platformVx;
                delete obj.platformVy;
                if (is3D && !obj.isUI && typeof getObject3DPosition === 'function') {
                    obj.position3D = getObject3DPosition(obj);
                    const dims = getObject3DDimensions(obj);
                    obj.scale3D = { x: dims.w, y: dims.h, z: dims.d };
                    obj.rotation3D = getObject3DRotation(obj);
                    sync3DTo2D(obj);
                }
                return obj;
            });
        };
        // Initialize gameVariables with global values from project data
        if (window.projectData && window.projectData.globalVariables) {
            window.projectData.globalVariables.forEach(v => {
                gameVariables[v.name] = v.value;
            });
        }

        let imageCache = new Map();
        let audioCache = new Map();
        let videoCache = new Map();
        let backgroundMusicPlayer = null;
        let currentBackgroundMusicId = null;
        let currentBackgroundMusicUrl = null;
        let activeAnimations = new Map();
        let activePoseAnimations = new Map();
        let camera = { x: 0, y: 0, zoom: 1 };
        let currentScene = null;
        let runtimeBackgroundColor = '#111827';
        let interactionRequired = true;
        let selectedPlayerId = null;
        let playerPressStates = {};
        let joinedPlayers = { 1: true }; 
        let pendingSelectSlots = {};
        let pendingSelectPrompts = {};
        let focusedPlayerSlot = 1;
        let lastPlayerInputTime = { 1: Date.now() };
        let playerWindowsEnabled = false;
        let playerMaxCount = 1;
        let playerControlOverrides = {};
        let activePlayerSelectSlot = null;
        let lastViewportSig = '';
        let camera3DStateBySlot = {};
        let activeCamera3DOrbitSlot = null;
        const MP_WINDOW_TOP_RESERVE = 46;
        const MP_WINDOW_HEADER_H = 28;
        let uiLayerStates = {};
        let netMpState = {
            active: false,
            manualActive: false,
            clientId: 'cli_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36),
            createdAt: Date.now(),
            roomId: '',
            maxPlayers: 4,
            localSlot: 1,
            preferredSlot: null,
            ws: null,
            wsConnected: false,
            wsEndpointIdx: 0,
            wsConnectTimeout: null,
            wsReconnectTimer: null,
            mqttWs: null,
            mqttConnected: false,
            mqttBrokerIdx: 0,
            mqttConnectTimeout: null,
            mqttReconnectTimer: null,
            mqttPingTimer: null,
            mqttRxBuf: null,
            mqttTopicBase: '',
            heartbeatTimer: null,
            wsAttempts: 0,
            wsPeers: {},
            bc: null,
            bcPeers: {},
            remotePlayers: {},
            announcedJoinSlots: {},
            publishSeq: 0,
            lastPublishTime: 0,
            lastMqttPublishTime: 0,
            lastPublishSig: '',
            lastBcHelloTime: 0,
            lastBcElectTime: 0
        };

        const resolveBackgroundMusicTrack = (soundId) => {
            if (!soundId) return null;
            const musicAsset = (assets || []).find(a => String(a.id) === String(soundId) || a.url === soundId || a.name === soundId);
            const musicUrl = musicAsset ? musicAsset.url : String(soundId);
            const trackId = musicAsset ? String(musicAsset.id) : String(soundId);
            return musicUrl ? { trackId, musicUrl } : null;
        };

        const playBackgroundMusicTrack = (soundId, loop = true, forceRestart = false) => {
            const resolved = resolveBackgroundMusicTrack(soundId);
            if (!resolved) return;
            const { trackId, musicUrl } = resolved;
            if (!forceRestart && backgroundMusicPlayer && (currentBackgroundMusicId === trackId || currentBackgroundMusicUrl === musicUrl)) {
                backgroundMusicPlayer.loop = loop;
                if (backgroundMusicPlayer.paused) {
                    backgroundMusicPlayer.play().catch(() => {});
                }
                return;
            }
            if (backgroundMusicPlayer) {
                try { backgroundMusicPlayer.pause(); } catch (e) {}
                backgroundMusicPlayer = null;
            }
            currentBackgroundMusicId = trackId;
            currentBackgroundMusicUrl = musicUrl;
            let cachedAudio = audioCache.get(musicUrl) || audioCache.get(trackId);
            if (!cachedAudio) {
                cachedAudio = new Audio(musicUrl);
                audioCache.set(musicUrl, cachedAudio);
            }
            if (cachedAudio) {
                backgroundMusicPlayer = cachedAudio.cloneNode();
                backgroundMusicPlayer.loop = loop;
                const playPromise = backgroundMusicPlayer.play();
                if (playPromise && typeof playPromise.catch === 'function') {
                    playPromise.catch(() => {
                        const playOnGesture = () => {
                            if (backgroundMusicPlayer) {
                                backgroundMusicPlayer.play().catch(() => {});
                            }
                            window.removeEventListener('pointerdown', playOnGesture);
                            window.removeEventListener('click', playOnGesture);
                            window.removeEventListener('keydown', playOnGesture);
                            window.removeEventListener('touchstart', playOnGesture);
                        };
                        window.addEventListener('pointerdown', playOnGesture, { once: true });
                        window.addEventListener('click', playOnGesture, { once: true });
                        window.addEventListener('keydown', playOnGesture, { once: true });
                        window.addEventListener('touchstart', playOnGesture, { once: true });
                    });
                }
            }
        };

        const getObjectPlayerNumber = (obj) => {
            if (!obj) return 0;
            const mpBeh = (obj.behaviors || []).find(b => b.name === 'MultiplayerTag');
            const rawSlot = obj.playerNumber ?? (mpBeh && mpBeh.properties && mpBeh.properties.playerNumber);
            const num = Number(rawSlot || 0);
            return (num >= 1 && num <= 8) ? Math.floor(num) : 0;
        };

        const isObjectActiveInScene = (obj) => {
            if (!obj || obj.isUI) return true;
            const pNum = getObjectPlayerNumber(obj);
            if (pNum <= 0) return true;
            if (pNum > playerMaxCount) return false;
            if (!playerWindowsEnabled && !isOnlineNetActive()) {
                return joinedPlayers[pNum] !== false;
            }
            return Boolean(joinedPlayers[pNum]);
        };

        const isPlayerJoined = (pNum) => {
            return !!joinedPlayers[pNum];
        };

        const getUiLayerKey = (layerName) => String(layerName || '').trim().toLowerCase();

        let uiLayerStatesBySlot = {};

        function initUILayersForScene(sc) {
            uiLayerStatesBySlot = {};
            uiLayerStates = {};
            const maxP = Math.max(1, Math.min(8, Number(sc?.maxPlayers || playerMaxCount || 4)));
            for (let s = 1; s <= maxP; s++) {
                uiLayerStatesBySlot[s] = {};
                if (sc && Array.isArray(sc.uiLayers)) {
                    sc.uiLayers.forEach(l => {
                        const k = getUiLayerKey(l && l.name);
                        if (k) {
                            uiLayerStatesBySlot[s][k] = l.visible !== false;
                            if (s === 1) uiLayerStates[k] = l.visible !== false;
                        }
                    });
                }
            }
        }

        function isUIObjectVisible(obj, objMap, slot = 1) {
            const map = objMap || new Map(gameObjects.map(o => [o.id, o]));
            const targetSlot = Math.max(1, Math.min(8, Math.floor(Number(slot) || (netMpState?.localSlot) || 1)));
            const slotStates = (uiLayerStatesBySlot && uiLayerStatesBySlot[targetSlot]) ? uiLayerStatesBySlot[targetSlot] : uiLayerStates;
            let curr = obj;
            let safety = 64;
            const visited = new Set();
            while (curr && safety-- > 0 && !visited.has(curr.id)) {
                visited.add(curr.id);
                if (curr.visible === false) return false;
                const lk = getUiLayerKey(curr.uiLayer);
                if (lk && slotStates && slotStates[lk] === false) return false;
                if (!curr.parentId) break;
                curr = map.get(curr.parentId);
            }
            return true;
        }

        function clearHiddenUIInteractions() {
            const map = new Map(gameObjects.map(o => [o.id, o]));
            gameObjects.forEach(o => {
                if (!o.isUI) return;
                if (!isUIObjectVisible(o, map)) {
                    if (o.controlAction) {
                        actionsPressed[o.controlAction] = false;
                        actionsPressed[o.controlAction + '_ui'] = false;
                    }
                    if (dragging && dragging.objectId === o.id) dragging = null;
                    if (pointerDownObject && pointerDownObject.id === o.id) pointerDownObject = null;
                    if (pointerDownUiId === o.id) pointerDownUiId = null;
                }
            });
            updateUIDOMElements();
        }

        function isOnlineNetActive() {
            return Boolean(netMpState.manualActive || (currentScene && currentScene.onlineMultiplayerEnabled));
        }

        function getNetRoomId(customRoom) {
            if (customRoom && String(customRoom).trim()) return String(customRoom).trim();
            if (currentScene && currentScene.onlineRoomId && String(currentScene.onlineRoomId).trim()) {
                return String(currentScene.onlineRoomId).trim();
            }
            const projName = (window.projectData && window.projectData.name) ? String(window.projectData.name) : 'game';
            return 'ret_' + projName.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        }

        function hasPlayerMovementBehav(o) {
            return Boolean(o && (o.behaviors || []).some(b => ['Player3D', 'PlatformerCharacter', 'TopDownRPGMovement'].indexOf(b.name) !== -1));
        }

        function markNetSlotJoined(slotRaw) {
            const slot = Math.max(1, Math.min(8, Math.floor(Number(slotRaw) || 1)));
            joinedPlayers[slot] = true;
            if (!netMpState.announcedJoinSlots) netMpState.announcedJoinSlots = {};
            if (!netMpState.announcedJoinSlots[slot]) {
                netMpState.announcedJoinSlots[slot] = true;
                framePlayerJoined = true;
                if (!frameJoinedSlots.includes(slot)) frameJoinedSlots.push(slot);
            }
        }

        function ensureRemotePlayerObject(slotRaw) {
            const slot = Math.max(1, Math.min(8, Math.floor(Number(slotRaw) || 1)));
            if (isOnlineNetActive() && playerMaxCount < Math.max(2, slot)) {
                playerMaxCount = Math.max(playerMaxCount, netMpState.maxPlayers || 4, slot);
            }
            let existing = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === slot);
            if (!existing && slot === 1) {
                const unassignedPrimary = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === 0 && hasPlayerMovementBehav(o))
                    || gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === 0 && ['player', 'jugador', 'player_1', 'jugador_1'].indexOf(String(o.name || '').toLowerCase()) !== -1);
                if (unassignedPrimary) {
                    unassignedPrimary.playerNumber = 1;
                    existing = unassignedPrimary;
                }
            }
            if (existing) {
                if (existing.visible === false && joinedPlayers[slot] !== false) existing.visible = true;
                if (!existing._baseImageUrl && existing.imageUrl) existing._baseImageUrl = existing.imageUrl;
                markNetSlotJoined(slot);
                return existing;
            }
            const sceneObjs = (currentScene && currentScene.gameObjects) ? currentScene.gameObjects : [];
            const tpl = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === 1)
                || gameObjects.find(o => !o.isUI && hasPlayerMovementBehav(o))
                || sceneObjs.find(o => !o.isUI && (getObjectPlayerNumber(o) > 0 || hasPlayerMovementBehav(o)))
                || (globalObjects || []).find(o => !o.isUI && hasPlayerMovementBehav(o));
            if (!tpl) return null;

            const cleanTpl = sceneObjs.find(o => !o.isUI && o.name === tpl.name)
                || (globalObjects || []).find(o => !o.isUI && o.name === tpl.name)
                || tpl;
            const offset2D = (slot - 1) * ((cleanTpl.width || tpl.width || 48) * 0.9 + 16);
            let baseX = (cleanTpl.x !== undefined ? cleanTpl.x : (tpl.x || 160)) + offset2D;
            let baseY = cleanTpl.y !== undefined ? cleanTpl.y : (tpl.y || 200);
            const tplPos3D = cleanTpl.position3D || tpl.position3D;
            let basePos3D = tplPos3D
                ? { x: Number(tplPos3D.x || 0) + (slot - 1) * 1.4, y: Number(tplPos3D.y || 0), z: Number(tplPos3D.z || 0) }
                : { x: baseX / 50, y: 0, z: baseY / 50 };

            const pendingRemote = netMpState.remotePlayers[slot];
            const sameSceneRemote = pendingRemote && (!pendingRemote.sc || !currentScene || !currentScene.name || pendingRemote.sc === currentScene.name);
            if (sameSceneRemote) {
                if (typeof pendingRemote.x === 'number' && !isCurrentScene3D) {
                    baseX = pendingRemote.x;
                    baseY = typeof pendingRemote.y === 'number' ? pendingRemote.y : baseY;
                }
                const p3 = pendingRemote.p3d || (typeof pendingRemote.p3x === 'number' ? { x: pendingRemote.p3x, y: pendingRemote.p3y || 0, z: pendingRemote.p3z || 0 } : null);
                if (p3 && isCurrentScene3D) {
                    basePos3D = { x: Number(p3.x || 0), y: Number(p3.y || 0), z: Number(p3.z || 0) };
                }
            }

            const inst = instantiateGlobalObjectExport(cleanTpl, {
                x: baseX,
                y: baseY,
                position3D: basePos3D
            }, isCurrentScene3D);
            const rootObj = (inst && inst.root) ? inst.root : inst;
            const spawnedAll = (inst && Array.isArray(inst.allObjects) && inst.allObjects.length > 0) ? inst.allObjects : [rootObj];
            if (!rootObj) return null;

            rootObj.name = (cleanTpl.name || tpl.name || 'Jugador') + '_J' + slot;
            rootObj._templateName = cleanTpl.name || tpl.name || '';
            rootObj._baseImageUrl = cleanTpl.imageUrl || tpl.imageUrl || '';
            rootObj.playerNumber = slot;
            rootObj._isNetRemoteClone = true;
            rootObj.visible = true;
            spawnedAll.forEach(s => {
                if (s !== rootObj) {
                    s._isNetRemoteClone = true;
                    s.visible = true;
                }
                if (Array.isArray(s.behaviors)) {
                    s.behaviors = s.behaviors.filter(b => b.name !== 'FollowCamera' && b.name !== 'FollowCamera3D');
                }
                if (Array.isArray(s._originalBehaviors)) {
                    s._originalBehaviors = s._originalBehaviors.filter(b => b.name !== 'FollowCamera' && b.name !== 'FollowCamera3D');
                }
                gameObjects.push(s);
            });

            markNetSlotJoined(slot);
            renderOnlineNetHudDOM();
            return rootObj;
        }

        function switchLocalNetSlot(nextSlotRaw) {
            const nextSlot = Math.max(1, Math.min(8, Math.floor(Number(nextSlotRaw) || 1)));
            const prevSlot = netMpState.localSlot;
            if (prevSlot !== nextSlot) {
                const prevObj = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === prevSlot);
                if (prevObj) {
                    prevObj.vx = 0;
                    prevObj.vy = 0;
                    prevObj.vx3D = 0;
                    prevObj.vy3D = 0;
                    prevObj.vz3D = 0;
                    prevObj._customVx = undefined;
                    prevObj._customVy = undefined;
                    prevObj._pendingNetAttack = false;
                }
                netMpState.localSlot = nextSlot;
                netMpState.lastPublishSig = '';
                netMpState.lastPublishTime = 0;
                lastViewportSig = '';
            }
            const nextObj = ensureRemotePlayerObject(nextSlot);
            if (nextObj) {
                nextObj.vx = nextObj.vx || 0;
                nextObj.vy = nextObj.vy || 0;
            }
            publishLocalNetState(true);
            renderOnlineNetHudDOM();
            return nextObj;
        }

        function releaseRemoteNetPeerSlot(slotRaw) {
            const slot = Math.max(1, Math.min(8, Math.floor(Number(slotRaw) || 1)));
            delete netMpState.remotePlayers[slot];
            if (slot === netMpState.localSlot) return;
            if (netMpState.announcedJoinSlots) delete netMpState.announcedJoinSlots[slot];
            const beforeLen = gameObjects.length;
            gameObjects = gameObjects.filter(o => {
                const removeClone = Boolean(o._isNetRemoteClone && getObjectPlayerNumber(o) === slot);
                if (removeClone) {
                    activeAnimations.delete(o.id);
                    if (typeof activePoseAnimations !== 'undefined') activePoseAnimations.delete(o.id);
                }
                return !removeClone;
            });
            if (gameObjects.length === beforeLen && (playerWindowsEnabled || isOnlineNetActive())) {
                joinedPlayers[slot] = false;
            } else if (isOnlineNetActive()) {
                joinedPlayers[slot] = false;
            }
            framePlayerLeft = true;
            if (!frameLeftSlots.includes(slot)) frameLeftSlots.push(slot);
            renderOnlineNetHudDOM();
        }

        function applyRemoteNetState3D(obj, slot, dt) {
            const st = netMpState.remotePlayers[slot];
            if (!st) return false;
            if (st.sc && currentScene && currentScene.name && st.sc !== currentScene.name) return false;
            const p = st.p3d || (typeof st.p3x === 'number' ? {
                x: st.p3x,
                y: st.p3y || 0,
                z: st.p3z || 0,
                ry: typeof st.ry3 === 'number' ? st.ry3 : 0,
                vx: st.vx || 0,
                vy: st.vy || 0,
                vz: 0,
                grounded: st.gr3 !== undefined ? st.gr3 : st.g
            } : null);
            if (!p) return false;
            if (!obj.position3D) obj.position3D = getObject3DPosition(obj);
            if (!obj.rotation3D) obj.rotation3D = getObject3DRotation(obj);

            const ageSec = Math.min(0.05, Math.max(0, (Date.now() - (st._rxAt || Date.now())) / 1000));
            const isGround = Boolean(p.grounded);
            const targetX = (p.x || 0) + (p.vx || 0) * ageSec;
            const targetY = (p.y || 0) + (isGround ? 0 : (p.vy || 0) * ageSec);
            const targetZ = (p.z || 0) + (p.vz || 0) * ageSec;

            const dx = targetX - obj.position3D.x;
            const dy = targetY - obj.position3D.y;
            const dz = targetZ - obj.position3D.z;
            const dist = Math.hypot(dx, dy, dz);
            if (dist > 5) {
                obj.position3D.x = targetX;
                obj.position3D.y = targetY;
                obj.position3D.z = targetZ;
            } else {
                const alpha = Math.min(1, Math.max(0.24, 1 - Math.exp(-26 * Math.max(0.008, dt || 0.016))));
                const alphaY = isGround ? Math.max(alpha, 0.58) : alpha;
                obj.position3D.x = Math.abs(dx) < 0.015 ? targetX : (obj.position3D.x + dx * alpha);
                obj.position3D.y = Math.abs(dy) < (isGround ? 0.04 : 0.015) ? targetY : (obj.position3D.y + dy * alphaY);
                obj.position3D.z = Math.abs(dz) < 0.015 ? targetZ : (obj.position3D.z + dz * alpha);
            }
            if (typeof p.ry === 'number') {
                let diff = p.ry - (obj.rotation3D.y || 0);
                while (diff > Math.PI) diff -= Math.PI * 2;
                while (diff < -Math.PI) diff += Math.PI * 2;
                obj.rotation3D.y = Math.abs(diff) < 0.02 ? p.ry : ((obj.rotation3D.y || 0) + diff * Math.min(1, Math.max(0.3, dt * 22)));
            }
            obj.vx3D = p.vx || 0;
            obj.vy3D = isGround ? 0 : (p.vy || 0);
            obj.vz3D = p.vz || 0;
            obj.grounded3D = isGround;
            obj.grounded = isGround;
            if (st.dir || st.d) obj.direction = st.dir || st.d;
            if (st.vis !== undefined) obj.visible = Boolean(st.vis);
            if (st.hp !== undefined && obj.stats) obj.stats.hp = Number(st.hp);
            if (st.atk && !st._atkConsumed) {
                st._atkConsumed = true;
                obj._netRemoteAttack = true;
            }
            sync3DTo2D(obj);
            return true;
        }

        function applyRemoteNetState2D(obj, slot, dt) {
            const st = netMpState.remotePlayers[slot];
            if (!st) return false;
            if (st.sc && currentScene && currentScene.name && st.sc !== currentScene.name) return false;
            if (typeof st.x !== 'number' || typeof st.y !== 'number') return false;

            const ageSec = Math.min(0.05, Math.max(0, (Date.now() - (st._rxAt || Date.now())) / 1000));
            const isGround = Boolean(st.g);
            const isClimb = Boolean(st.cl);
            const targetX = st.x + (st.vx || 0) * ageSec;
            const targetY = st.y + ((isGround || isClimb) ? 0 : (st.vy || 0) * ageSec);

            const dx = targetX - (obj.x || 0);
            const dy = targetY - (obj.y || 0);
            const dist = Math.hypot(dx, dy);
            if (dist > 280) {
                obj.x = targetX;
                obj.y = targetY;
            } else {
                const alpha = Math.min(1, Math.max(0.24, 1 - Math.exp(-26 * Math.max(0.008, dt || 0.016))));
                const alphaY = (isGround || isClimb) ? Math.max(alpha, 0.58) : alpha;
                obj.x = Math.abs(dx) < 1.25 ? targetX : ((obj.x || 0) + dx * alpha);
                obj.y = Math.abs(dy) < (isGround ? 4 : 1.25) ? targetY : ((obj.y || 0) + dy * alphaY);
            }
            obj.vx = st.vx || 0;
            obj.vy = isGround ? 0 : (st.vy || 0);
            obj.grounded = isGround;
            obj.isClimbing = isClimb;
            if (st.dir || st.d) obj.direction = st.dir || st.d;
            if (typeof st.rot === 'number') obj.rotation = st.rot;
            if (typeof st.sx === 'number') obj.scaleX = st.sx;
            if (typeof st.sy === 'number') obj.scaleY = st.sy;
            if (st.vis !== undefined) obj.visible = Boolean(st.vis);
            if (st.hp !== undefined && obj.stats) obj.stats.hp = Number(st.hp);
            if (st.atk && !st._atkConsumed) {
                st._atkConsumed = true;
                obj._netRemoteAttack = true;
            }
            return true;
        }

        function handleIncomingNetStatePacket(msg, fromClientId) {
            if (!msg || !isOnlineNetActive()) return;
            if (fromClientId && fromClientId === netMpState.clientId) return;
            const slot = Math.max(1, Math.min(8, Math.floor(Number(msg.slot) || 0)));
            if (!slot || slot === netMpState.localSlot) return;
            const prev = netMpState.remotePlayers[slot];
            if (fromClientId && prev && prev._fromClientId === fromClientId && typeof msg.seq === 'number' && typeof prev.seq === 'number' && msg.seq <= prev.seq) {
                return;
            }
            const isNew = !prev;
            const normalized = { ...msg, slot, _fromClientId: fromClientId || (prev && prev._fromClientId) || '', _rxAt: Date.now(), _atkConsumed: false };
            if (!normalized.p3d && typeof normalized.p3x === 'number') {
                normalized.p3d = {
                    x: normalized.p3x,
                    y: normalized.p3y || 0,
                    z: normalized.p3z || 0,
                    ry: typeof normalized.ry3 === 'number' ? normalized.ry3 : 0,
                    vx: normalized.vx || 0,
                    vy: normalized.vy || 0,
                    vz: 0,
                    grounded: normalized.gr3 !== undefined ? normalized.gr3 : normalized.g
                };
            }
            netMpState.remotePlayers[slot] = normalized;
            const sameScene = !normalized.sc || !currentScene || !currentScene.name || normalized.sc === currentScene.name;
            if (!sameScene) return;
            const obj = ensureRemotePlayerObject(slot);
            if (isNew && obj) {
                if (typeof normalized.x === 'number' && !isCurrentScene3D) {
                    obj.x = normalized.x;
                    obj.y = typeof normalized.y === 'number' ? normalized.y : obj.y;
                    obj.vx = normalized.vx || 0;
                    obj.vy = normalized.g ? 0 : (normalized.vy || 0);
                    obj.grounded = Boolean(normalized.g);
                    obj.isClimbing = Boolean(normalized.cl);
                    if (normalized.dir || normalized.d) obj.direction = normalized.dir || normalized.d;
                }
                if (normalized.p3d && isCurrentScene3D) {
                    obj.position3D = { x: normalized.p3d.x || 0, y: normalized.p3d.y || 0, z: normalized.p3d.z || 0 };
                    if (typeof normalized.p3d.ry === 'number') {
                        obj.rotation3D = { ...(obj.rotation3D || { x: 0, y: 0, z: 0 }), y: normalized.p3d.ry };
                    }
                    obj.grounded3D = Boolean(normalized.p3d.grounded);
                    obj.grounded = obj.grounded3D;
                    sync3DTo2D(obj);
                }
                renderOnlineNetHudDOM();
            }
        }

        function electSlotFromBcPeers() {
            const nowT = Date.now();
            Object.keys(netMpState.bcPeers).forEach(cid => {
                if (nowT - (netMpState.bcPeers[cid].lastSeen || 0) > 12000) {
                    const goneSlot = netMpState.bcPeers[cid].assignedSlot;
                    delete netMpState.bcPeers[cid];
                    if (goneSlot && goneSlot !== netMpState.localSlot) {
                        const stillHasOther = Object.values(netMpState.bcPeers).some(p => p.assignedSlot === goneSlot);
                        const hasWsPeer = Object.values(netMpState.wsPeers || {}).some(p => p && p.slot === goneSlot);
                        if (!stillHasOther && !hasWsPeer) releaseRemoteNetPeerSlot(goneSlot);
                    }
                }
            });
            const wsPeerList = Object.values(netMpState.wsPeers || {});
            const allBcKnownOnWs = wsPeerList.length > 0 && Object.keys(netMpState.bcPeers).every(cid => Boolean(netMpState.wsPeers[cid]));
            if (netMpState.wsConnected && allBcKnownOnWs) return;
            const selfEntry = {
                clientId: netMpState.clientId,
                createdAt: netMpState.createdAt,
                preferredSlot: netMpState.preferredSlot,
                wsSlot: (netMpState.wsConnected && wsPeerList.length > 0) ? netMpState.localSlot : null
            };
            const list = [selfEntry, ...Object.values(netMpState.bcPeers)];
            list.sort((a, b) => (a.createdAt - b.createdAt) || String(a.clientId).localeCompare(String(b.clientId)));
            const used = new Set();
            const maxP = Math.max(2, Math.min(8, netMpState.maxPlayers || 4));
            list.forEach(p => {
                let chosen = 0;
                const pref = Number(p.wsSlot || p.preferredSlot || 0);
                if (pref >= 1 && pref <= maxP && !used.has(pref)) chosen = pref;
                if (!chosen) {
                    for (let s = 1; s <= maxP; s++) {
                        if (!used.has(s)) { chosen = s; break; }
                    }
                }
                if (!chosen) chosen = maxP;
                used.add(chosen);
                p.assignedSlot = chosen;
                if (p.clientId === netMpState.clientId && netMpState.localSlot !== chosen) {
                    switchLocalNetSlot(chosen);
                }
            });
        }

        function computeRoomTopicBase(roomId) {
            const projName = (window.projectData && window.projectData.name) ? String(window.projectData.name) : 'rge';
            const sc0 = (window.projectData && Array.isArray(window.projectData.scenes) && window.projectData.scenes[0])
                ? String(window.projectData.scenes[0].id || window.projectData.scenes[0].name || '')
                : '';
            const rawKey = projName + '|' + sc0 + '|' + String(roomId || 'room');
            let hash = 2166136261;
            for (let i = 0; i < rawKey.length; i++) {
                hash ^= rawKey.charCodeAt(i);
                hash = Math.imul(hash, 16777619);
            }
            const safeRoom = String(roomId || 'room').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 28) || 'room';
            return 'rge_mp/' + safeRoom + '_' + (hash >>> 0).toString(36);
        }

        function handleIncomingPeerEnvelope(m) {
            if (!m || !m.type || m.clientId === netMpState.clientId) return;
            if (m.type === 'bc:hello') {
                const isNewPeer = !netMpState.bcPeers[m.clientId];
                netMpState.bcPeers[m.clientId] = {
                    clientId: m.clientId,
                    createdAt: m.createdAt || Date.now(),
                    preferredSlot: m.preferredSlot || null,
                    wsSlot: m.wsSlot || null,
                    sceneName: m.sceneName || '',
                    lastSeen: Date.now()
                };
                electSlotFromBcPeers();
                const peerEntry = netMpState.bcPeers[m.clientId];
                const peerSlot = peerEntry && (peerEntry.assignedSlot || peerEntry.wsSlot || peerEntry.preferredSlot);
                const samePeerScene = !m.sceneName || !currentScene || !currentScene.name || m.sceneName === currentScene.name;
                if (peerSlot && peerSlot !== netMpState.localSlot && samePeerScene) {
                    ensureRemotePlayerObject(peerSlot);
                }
                if (isNewPeer || m.replyRequested) {
                    broadcastBcHello(false);
                    publishLocalNetState(true);
                }
                renderOnlineNetHudDOM();
            } else if (m.type === 'bc:bye') {
                const gone = netMpState.bcPeers[m.clientId];
                delete netMpState.bcPeers[m.clientId];
                if (gone && gone.assignedSlot) releaseRemoteNetPeerSlot(gone.assignedSlot);
                electSlotFromBcPeers();
                renderOnlineNetHudDOM();
            } else if (m.type === 'bc:state') {
                if (m.state) handleIncomingNetStatePacket(m.state, m.clientId);
            } else if (m.type === 'bc:event') {
                frameReceiveNetworkMessage = true;
                if (m.message !== undefined) frameNetworkMessages.push(String(m.message));
            }
        }

        function mqttUtf8Bytes(str) {
            if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(str || ''));
            const s = unescape(encodeURIComponent(String(str || '')));
            const arr = new Uint8Array(s.length);
            for (let i = 0; i < s.length; i++) arr[i] = s.charCodeAt(i);
            return arr;
        }

        function mqttDecodeUtf8(bytes) {
            if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            return decodeURIComponent(escape(bin));
        }

        function mqttEncodeStr(str) {
            const b = mqttUtf8Bytes(str);
            const out = new Uint8Array(2 + b.length);
            out[0] = (b.length >> 8) & 0xff;
            out[1] = b.length & 0xff;
            out.set(b, 2);
            return out;
        }

        function mqttBuildPacket(headByte, bodyParts) {
            let total = 0;
            for (let i = 0; i < bodyParts.length; i++) total += bodyParts[i].length;
            const remBytes = [];
            let rem = total;
            do {
                let enc = rem % 128;
                rem = Math.floor(rem / 128);
                if (rem > 0) enc |= 128;
                remBytes.push(enc);
            } while (rem > 0);
            const pkt = new Uint8Array(1 + remBytes.length + total);
            pkt[0] = headByte;
            for (let i = 0; i < remBytes.length; i++) pkt[1 + i] = remBytes[i];
            let off = 1 + remBytes.length;
            for (let i = 0; i < bodyParts.length; i++) {
                pkt.set(bodyParts[i], off);
                off += bodyParts[i].length;
            }
            return pkt;
        }

        function mqttPublishJson(subTopic, dataObj) {
            const ws = netMpState.mqttWs;
            if (!ws || !netMpState.mqttConnected || ws.readyState !== 1 || !netMpState.mqttTopicBase) return false;
            if (subTopic === '/s' && ws.bufferedAmount > 8192) return false;
            try {
                const topicBytes = mqttEncodeStr(netMpState.mqttTopicBase + subTopic);
                const payloadBytes = mqttUtf8Bytes(JSON.stringify(dataObj));
                const pkt = mqttBuildPacket(0x30, [topicBytes, payloadBytes]);
                ws.send(pkt);
                return true;
            } catch (e) {
                return false;
            }
        }

        function getMqttRelayUrls() {
            return [
                'wss://broker.emqx.io:8084/mqtt',
                'wss://broker.hivemq.com:8884/mqtt'
            ];
        }

        function connectMqttRelay(roomId) {
            if (typeof WebSocket === 'undefined' || typeof Uint8Array === 'undefined') return;
            const brokers = getMqttRelayUrls();
            if (!brokers.length) return;
            const url = brokers[netMpState.mqttBrokerIdx % brokers.length];
            clearTimeout(netMpState.mqttConnectTimeout);
            clearTimeout(netMpState.mqttReconnectTimer);
            clearInterval(netMpState.mqttPingTimer);
            if (netMpState.mqttWs) {
                try { netMpState.mqttWs.close(); } catch (e) {}
                netMpState.mqttWs = null;
            }
            netMpState.mqttConnected = false;
            netMpState.mqttRxBuf = new Uint8Array(0);
            netMpState.mqttTopicBase = computeRoomTopicBase(roomId);
            try {
                const ws = new WebSocket(url, ['mqtt']);
                ws.binaryType = 'arraybuffer';
                netMpState.mqttWs = ws;
                netMpState.mqttConnectTimeout = setTimeout(() => {
                    if (netMpState.mqttWs === ws && !netMpState.mqttConnected) {
                        try { ws.close(); } catch (e) {}
                    }
                }, 4000);

                ws.onopen = () => {
                    if (netMpState.mqttWs !== ws) return;
                    const cid = 'rge_' + String(netMpState.clientId || '').replace(/[^a-zA-Z0-9]/g, '').slice(-16);
                    const varHdr = new Uint8Array([0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, 0x04, 0x02, 0x00, 45]);
                    const cidBytes = mqttEncodeStr(cid);
                    ws.send(mqttBuildPacket(0x10, [varHdr, cidBytes]));
                };

                const processMqttRxChunk = (chunk) => {
                    if (!chunk || !chunk.length || netMpState.mqttWs !== ws) return;
                    const prevBuf = netMpState.mqttRxBuf || new Uint8Array(0);
                    const merged = new Uint8Array(prevBuf.length + chunk.length);
                    merged.set(prevBuf, 0);
                    merged.set(chunk, prevBuf.length);
                    let buf = merged;

                    while (buf.length >= 2) {
                        const head = buf[0];
                        let mult = 1;
                        let remLen = 0;
                        let pos = 1;
                        let malformed = false;
                        while (true) {
                            if (pos >= buf.length) { malformed = true; break; }
                            const eb = buf[pos++];
                            remLen += (eb & 127) * mult;
                            if ((eb & 128) === 0) break;
                            mult *= 128;
                            if (mult > 2097152) { buf = new Uint8Array(0); malformed = true; break; }
                        }
                        if (malformed || buf.length < pos + remLen) break;

                        const pktType = head >> 4;
                        const body = buf.subarray(pos, pos + remLen);
                        buf = buf.subarray(pos + remLen);

                        if (pktType === 2 && body.length >= 2 && body[1] === 0) {
                            clearTimeout(netMpState.mqttConnectTimeout);
                            netMpState.mqttConnected = true;
                            const subTopic = mqttEncodeStr(netMpState.mqttTopicBase + '/#');
                            ws.send(mqttBuildPacket(0x82, [new Uint8Array([0x00, 0x01]), subTopic, new Uint8Array([0x00])]));
                            clearInterval(netMpState.mqttPingTimer);
                            netMpState.mqttPingTimer = setInterval(() => {
                                if (netMpState.mqttWs === ws && ws.readyState === 1) {
                                    try { ws.send(new Uint8Array([0xc0, 0x00])); } catch (e) {}
                                }
                            }, 20000);
                        } else if (pktType === 9) {
                            broadcastBcHello(true);
                            publishLocalNetState(true);
                        } else if (pktType === 3 && body.length >= 2) {
                            const qos = (head >> 1) & 0x03;
                            const tLen = (body[0] << 8) | body[1];
                            let pStart = 2 + tLen + (qos > 0 ? 2 : 0);
                            if (pStart <= body.length) {
                                try {
                                    const jsonStr = mqttDecodeUtf8(body.subarray(pStart));
                                    const parsed = JSON.parse(jsonStr);
                                    handleIncomingPeerEnvelope(parsed);
                                } catch (e) {}
                            }
                        }
                    }
                    netMpState.mqttRxBuf = buf;
                };

                ws.onmessage = (ev) => {
                    if (netMpState.mqttWs !== ws || !ev || !ev.data) return;
                    const d = ev.data;
                    if (typeof Blob !== 'undefined' && d instanceof Blob) {
                        d.arrayBuffer().then(ab => processMqttRxChunk(new Uint8Array(ab))).catch(() => {});
                        return;
                    }
                    if (d.buffer && typeof d.byteLength === 'number') {
                        processMqttRxChunk(new Uint8Array(d.buffer, d.byteOffset || 0, d.byteLength));
                        return;
                    }
                    if (d instanceof ArrayBuffer || Object.prototype.toString.call(d) === '[object ArrayBuffer]' || typeof d.byteLength === 'number') {
                        processMqttRxChunk(new Uint8Array(d));
                    }
                };

                ws.onclose = () => {
                    if (netMpState.mqttWs !== ws) return;
                    clearTimeout(netMpState.mqttConnectTimeout);
                    clearInterval(netMpState.mqttPingTimer);
                    const wasConn = netMpState.mqttConnected;
                    netMpState.mqttConnected = false;
                    netMpState.mqttWs = null;
                    if (!wasConn) netMpState.mqttBrokerIdx = (netMpState.mqttBrokerIdx + 1) % brokers.length;
                    if (isOnlineNetActive() && netMpState.roomId === roomId) {
                        clearTimeout(netMpState.mqttReconnectTimer);
                        netMpState.mqttReconnectTimer = setTimeout(() => {
                            if (isOnlineNetActive() && netMpState.roomId === roomId) {
                                connectMqttRelay(roomId);
                            }
                        }, wasConn ? 1000 : 1800);
                    }
                };
                ws.onerror = () => {};
            } catch (e) {}
        }

        function broadcastBcHello(replyRequested) {
            if (!isOnlineNetActive()) return;
            const helloMsg = {
                type: 'bc:hello',
                clientId: netMpState.clientId,
                createdAt: netMpState.createdAt,
                preferredSlot: netMpState.preferredSlot,
                wsSlot: (netMpState.wsConnected && Object.keys(netMpState.wsPeers || {}).length > 0) ? netMpState.localSlot : null,
                sceneName: (currentScene && currentScene.name) || '',
                replyRequested: Boolean(replyRequested)
            };
            if (netMpState.bc) {
                try { netMpState.bc.postMessage(helloMsg); } catch (e) {}
            }
            mqttPublishJson('/p', helloMsg);
        }

        function toWsUrlFromHttp(httpUrl) {
            if (!httpUrl || typeof httpUrl !== 'string') return '';
            const srv = httpUrl.trim();
            const lower = srv.toLowerCase();
            if (lower.startsWith('https://') || lower.startsWith('http://')) {
                const clean = srv.endsWith('/') ? srv.slice(0, -1) : srv;
                const isHttps = lower.startsWith('https://');
                return (isHttps ? 'wss://' : 'ws://') + clean.slice(isHttps ? 8 : 7) + '/ws/multiplayer';
            }
            if (lower.startsWith('wss://') || lower.startsWith('ws://')) {
                const clean = srv.endsWith('/') ? srv.slice(0, -1) : srv;
                return clean.endsWith('/ws/multiplayer') ? clean : clean + '/ws/multiplayer';
            }
            return '';
        }

        function getWsEndpointCandidates() {
            const list = [];
            const pushUnique = (u) => {
                if (u && list.indexOf(u) === -1) list.push(u);
            };
            try {
                if (window.location && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
                    const wsProto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
                    pushUnique(wsProto + window.location.host + '/ws/multiplayer');
                }
                const srv = typeof window.MULTIPLAYER_SERVER === 'string' ? window.MULTIPLAYER_SERVER.trim() : '';
                if (srv) {
                    const wsFromSrv = toWsUrlFromHttp(srv);
                    pushUnique(wsFromSrv);
                    if (wsFromSrv.indexOf('wss://ais-dev-') === 0) {
                        pushUnique(wsFromSrv.replace('wss://ais-dev-', 'wss://ais-pre-'));
                    }
                }
                const proto = window.location ? window.location.protocol : '';
                const host = window.location ? String(window.location.hostname || '').toLowerCase() : '';
                if (proto === 'file:' || !proto || host === 'localhost' || host === '127.0.0.1') {
                    pushUnique('ws://localhost:3000/ws/multiplayer');
                    pushUnique('ws://127.0.0.1:3000/ws/multiplayer');
                }
            } catch (e) {}
            return list;
        }

        function connectWebSocketMp(roomId) {
            const candidates = getWsEndpointCandidates();
            if (!candidates.length || typeof WebSocket === 'undefined') return;
            const url = candidates[netMpState.wsEndpointIdx % candidates.length];
            clearTimeout(netMpState.wsConnectTimeout);
            if (netMpState.ws) {
                try { netMpState.ws.close(); } catch (e) {}
                netMpState.ws = null;
            }
            netMpState.wsConnected = false;
            try {
                const ws = new WebSocket(url);
                netMpState.ws = ws;
                netMpState.wsConnectTimeout = setTimeout(() => {
                    if (netMpState.ws === ws && ws.readyState === 0) {
                        try { ws.close(); } catch (e) {}
                    }
                }, 1800);
                ws.onopen = () => {
                    if (netMpState.ws !== ws) return;
                    clearTimeout(netMpState.wsConnectTimeout);
                    netMpState.wsConnected = true;
                    netMpState.wsAttempts = 0;
                    ws.send(JSON.stringify({
                        type: 'join',
                        roomId: roomId,
                        clientId: netMpState.clientId,
                        maxPlayers: netMpState.maxPlayers,
                        preferredSlot: netMpState.preferredSlot,
                        sceneName: (currentScene && currentScene.name) || ''
                    }));
                    renderOnlineNetHudDOM();
                };
                ws.onmessage = (ev) => {
                    if (netMpState.ws !== ws) return;
                    let msg = null;
                    try { msg = JSON.parse(ev.data); } catch (e) { return; }
                    if (!msg || !msg.type) return;
                    if (msg.type === 'welcome') {
                        if (msg.clientId && msg.clientId !== netMpState.clientId) {
                            delete netMpState.bcPeers[msg.clientId];
                            netMpState.clientId = msg.clientId;
                        }
                        netMpState.wsPeers = {};
                        const hasExternalPeers = Object.keys(netMpState.bcPeers).some(cid => !(Array.isArray(msg.peers) && msg.peers.some(p => p && p.clientId === cid)));
                        const assignedSlot = (Array.isArray(msg.peers) && msg.peers.length > 0) || !hasExternalPeers
                            ? Math.max(1, Math.min(8, Number(msg.slot || 1)))
                            : netMpState.localSlot;
                        if (assignedSlot !== netMpState.localSlot || (Array.isArray(msg.peers) && msg.peers.length > 0)) {
                            switchLocalNetSlot(assignedSlot);
                        }
                        if (Array.isArray(msg.peers)) {
                            msg.peers.forEach(p => {
                                if (p && p.slot && p.slot !== netMpState.localSlot) {
                                    if (p.clientId) netMpState.wsPeers[p.clientId] = p;
                                    ensureRemotePlayerObject(p.slot);
                                    if (p.state) handleIncomingNetStatePacket(p.state, p.clientId);
                                }
                            });
                        }
                        frameMatchFound = true;
                        broadcastBcHello(false);
                        publishLocalNetState(true);
                        renderOnlineNetHudDOM();
                    } else if (msg.type === 'peer:join') {
                        if (msg.slot && msg.slot !== netMpState.localSlot) {
                            if (msg.clientId) netMpState.wsPeers[msg.clientId] = { clientId: msg.clientId, slot: msg.slot, sceneName: msg.sceneName };
                            ensureRemotePlayerObject(msg.slot);
                            publishLocalNetState(true);
                            renderOnlineNetHudDOM();
                        }
                    } else if (msg.type === 'state') {
                        const pkt = (msg.state && typeof msg.state === 'object') ? msg.state : msg;
                        const senderId = msg.fromClientId || msg.clientId;
                        handleIncomingNetStatePacket(pkt, senderId);
                    } else if (msg.type === 'event' || msg.type === 'network-message') {
                        const senderId = msg.fromClientId || msg.clientId;
                        if (senderId !== netMpState.clientId) {
                            const evtText = (msg.payload && msg.payload.message !== undefined) ? msg.payload.message : msg.message;
                            frameReceiveNetworkMessage = true;
                            if (evtText !== undefined) {
                                frameNetworkMessages.push(String(evtText));
                            }
                        }
                    } else if (msg.type === 'peer:leave') {
                        if (msg.clientId) delete netMpState.wsPeers[msg.clientId];
                        if (msg.slot && msg.slot !== netMpState.localSlot) {
                            releaseRemoteNetPeerSlot(msg.slot);
                        }
                    }
                };
                ws.onclose = () => {
                    if (netMpState.ws !== ws) return;
                    clearTimeout(netMpState.wsConnectTimeout);
                    const hadConnected = netMpState.wsConnected;
                    netMpState.wsConnected = false;
                    netMpState.wsPeers = {};
                    netMpState.ws = null;
                    renderOnlineNetHudDOM();
                    if (isOnlineNetActive() && netMpState.roomId === roomId) {
                        if (!hadConnected) {
                            netMpState.wsEndpointIdx = (netMpState.wsEndpointIdx + 1) % candidates.length;
                        }
                        const delay = (!hadConnected && netMpState.wsAttempts < candidates.length)
                            ? 200
                            : Math.min(5000, 1200 + netMpState.wsAttempts * 800);
                        netMpState.wsAttempts++;
                        clearTimeout(netMpState.wsReconnectTimer);
                        netMpState.wsReconnectTimer = setTimeout(() => {
                            if (isOnlineNetActive() && netMpState.roomId === roomId) {
                                connectWebSocketMp(roomId);
                            }
                        }, delay);
                    }
                };
                ws.onerror = () => {};
            } catch (e) {}
        }

        function closeMultiplayerNet() {
            clearTimeout(netMpState.wsConnectTimeout);
            clearTimeout(netMpState.wsReconnectTimer);
            clearTimeout(netMpState.mqttConnectTimeout);
            clearTimeout(netMpState.mqttReconnectTimer);
            clearInterval(netMpState.mqttPingTimer);
            netMpState.wsConnectTimeout = null;
            netMpState.wsReconnectTimer = null;
            netMpState.mqttConnectTimeout = null;
            netMpState.mqttReconnectTimer = null;
            netMpState.mqttPingTimer = null;
            if (netMpState.heartbeatTimer) {
                clearInterval(netMpState.heartbeatTimer);
                netMpState.heartbeatTimer = null;
            }
            if (netMpState.bc) {
                try {
                    netMpState.bc.postMessage({ type: 'bc:bye', clientId: netMpState.clientId, slot: netMpState.localSlot });
                    netMpState.bc.close();
                } catch (e) {}
                netMpState.bc = null;
            }
            if (netMpState.mqttWs) {
                try {
                    mqttPublishJson('/p', { type: 'bc:bye', clientId: netMpState.clientId, slot: netMpState.localSlot });
                    if (netMpState.mqttWs.readyState === 1) netMpState.mqttWs.send(new Uint8Array([0xe0, 0x00]));
                    netMpState.mqttWs.close();
                } catch (e) {}
                netMpState.mqttWs = null;
            }
            if (netMpState.ws) {
                try {
                    if (netMpState.ws.readyState === 1) netMpState.ws.send(JSON.stringify({ type: 'leave' }));
                    netMpState.ws.close();
                } catch (e) {}
                netMpState.ws = null;
            }
            netMpState.wsConnected = false;
            netMpState.mqttConnected = false;
            netMpState.mqttRxBuf = null;
            netMpState.mqttTopicBase = '';
            netMpState.wsPeers = {};
            netMpState.bcPeers = {};
            netMpState.remotePlayers = {};
            netMpState.announcedJoinSlots = {};
            netMpState.publishSeq = 0;
            netMpState.lastPublishSig = '';
            netMpState.lastPublishTime = 0;
            netMpState.lastMqttPublishTime = 0;
            netMpState.roomId = '';
            const pill = document.getElementById('mp-online-net-pill');
            if (pill) pill.remove();
        }

        function startMultiplayerNetForScene(customRoom) {
            if (!isOnlineNetActive()) {
                closeMultiplayerNet();
                return;
            }
            if (playerWindowsEnabled) {
                playerWindowsEnabled = false;
                if (typeof renderMultiplayerHudDOM === 'function') renderMultiplayerHudDOM();
            }
            const nextRoom = getNetRoomId(customRoom);
            const nextMax = Math.max(2, Math.min(8, Number((currentScene && currentScene.maxPlayers) || netMpState.maxPlayers || 4)));
            netMpState.maxPlayers = nextMax;
            if (playerMaxCount < nextMax) playerMaxCount = nextMax;
            if (netMpState.roomId === nextRoom && (netMpState.bc || netMpState.ws || netMpState.mqttWs)) {
                ensureRemotePlayerObject(netMpState.localSlot);
                Object.keys(netMpState.remotePlayers).forEach(sk => {
                    const sNum = Number(sk);
                    const rp = netMpState.remotePlayers[sk];
                    const sameRpScene = !rp || !rp.sc || !currentScene || !currentScene.name || rp.sc === currentScene.name;
                    if (sNum && sNum !== netMpState.localSlot && sameRpScene) ensureRemotePlayerObject(sNum);
                });
                Object.values(netMpState.wsPeers || {}).forEach(wp => {
                    const sameWpScene = !wp || !wp.sceneName || !currentScene || !currentScene.name || wp.sceneName === currentScene.name;
                    if (wp && wp.slot && wp.slot !== netMpState.localSlot && sameWpScene) ensureRemotePlayerObject(wp.slot);
                });
                Object.values(netMpState.bcPeers || {}).forEach(bp => {
                    const sameBpScene = !bp || !bp.sceneName || !currentScene || !currentScene.name || bp.sceneName === currentScene.name;
                    const bs = bp && (bp.assignedSlot || bp.wsSlot || bp.preferredSlot);
                    if (bs && bs !== netMpState.localSlot && sameBpScene) ensureRemotePlayerObject(bs);
                });
                netMpState.lastPublishSig = '';
                broadcastBcHello(true);
                publishLocalNetState(true);
                renderOnlineNetHudDOM();
                return;
            }
            closeMultiplayerNet();
            netMpState.roomId = nextRoom;
            netMpState.wsEndpointIdx = 0;
            netMpState.wsAttempts = 0;
            netMpState.mqttBrokerIdx = 0;
            netMpState.localSlot = Math.max(1, Math.min(nextMax, Number(netMpState.preferredSlot || 1)));
            ensureRemotePlayerObject(netMpState.localSlot);
            if (typeof BroadcastChannel !== 'undefined') {
                try {
                    const ch = new BroadcastChannel('ret_mp_' + nextRoom);
                    netMpState.bc = ch;
                    ch.onmessage = (ev) => handleIncomingPeerEnvelope(ev && ev.data);
                    broadcastBcHello(true);
                    publishLocalNetState(true);
                } catch (e) {}
            }
            connectWebSocketMp(nextRoom);
            connectMqttRelay(nextRoom);
            netMpState.heartbeatTimer = setInterval(() => {
                if (!isOnlineNetActive()) return;
                const nowHb = Date.now();
                if (nowHb - netMpState.lastBcHelloTime >= 750) {
                    netMpState.lastBcHelloTime = nowHb;
                    broadcastBcHello(false);
                }
                if (nowHb - netMpState.lastBcElectTime >= 900) {
                    netMpState.lastBcElectTime = nowHb;
                    electSlotFromBcPeers();
                }
                if (nowHb - netMpState.lastPublishTime >= 180) {
                    publishLocalNetState(true);
                }
            }, 200);
            renderOnlineNetHudDOM();
        }

        function sendNetEvent(message) {
            if (!isOnlineNetActive()) return;
            const msgStr = String(message || '');
            const evtMsg = { type: 'bc:event', clientId: netMpState.clientId, message: msgStr, fromSlot: netMpState.localSlot };
            if (netMpState.bc) {
                try { netMpState.bc.postMessage(evtMsg); } catch (e) {}
            }
            mqttPublishJson('/e', evtMsg);
            if (netMpState.ws && netMpState.ws.readyState === 1) {
                try {
                    netMpState.ws.send(JSON.stringify({ type: 'event', payload: { roomId: netMpState.roomId, message: msgStr, fromSlot: netMpState.localSlot } }));
                } catch (e) {}
            }
        }

        function publishLocalNetState(forceHeartbeat) {
            if (!isOnlineNetActive()) return;
            const slot = netMpState.localSlot || 1;
            let localObj = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === slot);
            if (!localObj) {
                localObj = ensureRemotePlayerObject(slot);
            }
            if (!localObj) return;
            const hasPendingAtk = Boolean(localObj._pendingNetAttack);
            const sigPayload = {
                slot: slot,
                sc: (currentScene && currentScene.name) || '',
                x: Math.round((localObj.x || 0) * 10) / 10,
                y: Math.round((localObj.y || 0) * 10) / 10,
                vx: Math.round((localObj.vx || 0) * 10) / 10,
                vy: Math.round((localObj.vy || 0) * 10) / 10,
                g: localObj.grounded ? 1 : 0,
                cl: localObj.isClimbing ? 1 : 0,
                atk: hasPendingAtk ? 1 : 0,
                sx: localObj.scaleX !== undefined ? Number(Number(localObj.scaleX).toFixed(3)) : 1,
                sy: localObj.scaleY !== undefined ? Number(Number(localObj.scaleY).toFixed(3)) : 1,
                rot: Math.round((localObj.rotation || 0) * 10) / 10,
                dir: localObj.direction || 'right',
                vis: localObj.visible !== false ? 1 : 0,
                hp: localObj.stats && typeof localObj.stats.hp === 'number' ? Math.round(localObj.stats.hp * 10) / 10 : undefined,
                p3d: (isCurrentScene3D && localObj.position3D) ? {
                    x: Number(Number(localObj.position3D.x || 0).toFixed(3)),
                    y: Number(Number(localObj.position3D.y || 0).toFixed(3)),
                    z: Number(Number(localObj.position3D.z || 0).toFixed(3)),
                    ry: Number(Number((localObj.rotation3D && localObj.rotation3D.y) || 0).toFixed(3)),
                    vx: Number(Number(localObj.vx3D || 0).toFixed(2)),
                    vy: Number(Number(localObj.vy3D || 0).toFixed(2)),
                    vz: Number(Number(localObj.vz3D || 0).toFixed(2)),
                    grounded: localObj.grounded3D ? 1 : 0
                } : null
            };
            const sig = JSON.stringify(sigPayload);
            const nowMsNet = Date.now();
            if (!forceHeartbeat && !hasPendingAtk && sig === netMpState.lastPublishSig && (nowMsNet - netMpState.lastPublishTime) < 250) {
                return;
            }
            if (hasPendingAtk) localObj._pendingNetAttack = false;
            netMpState.publishSeq = (netMpState.publishSeq || 0) + 1;
            const payload = { ...sigPayload, seq: netMpState.publishSeq };
            netMpState.lastPublishSig = sig;
            netMpState.lastPublishTime = nowMsNet;
            if (netMpState.bc) {
                try {
                    netMpState.bc.postMessage({ type: 'bc:state', clientId: netMpState.clientId, state: payload });
                } catch (e) {}
            }
            if (netMpState.ws && netMpState.ws.readyState === 1) {
                try {
                    netMpState.ws.send(JSON.stringify({ type: 'state', state: payload }));
                } catch (e) {}
            }
            const wsCoversAllPeers = netMpState.wsConnected && Object.keys(netMpState.wsPeers || {}).length > 0 && Object.keys(netMpState.bcPeers).every(cid => Boolean(netMpState.wsPeers[cid]));
            if (netMpState.mqttConnected && !wsCoversAllPeers && (forceHeartbeat || hasPendingAtk || nowMsNet - (netMpState.lastMqttPublishTime || 0) >= 33)) {
                netMpState.lastMqttPublishTime = nowMsNet;
                mqttPublishJson('/s', { type: 'bc:state', clientId: netMpState.clientId, state: payload });
            }
        }

        function stepMultiplayerNetSync() {
            if (!isOnlineNetActive()) return;
            const nowMs = Date.now();
            if (nowMs - netMpState.lastBcHelloTime > 750) {
                netMpState.lastBcHelloTime = nowMs;
                broadcastBcHello(false);
            }
            if (nowMs - netMpState.lastBcElectTime > 900) {
                netMpState.lastBcElectTime = nowMs;
                electSlotFromBcPeers();
            }
            Object.keys(netMpState.remotePlayers).forEach(sk => {
                const st = netMpState.remotePlayers[sk];
                if (st && nowMs - (st._rxAt || 0) > 15000) {
                    const hasBc = Object.values(netMpState.bcPeers).some(p => p.assignedSlot === Number(sk));
                    const hasWs = Object.values(netMpState.wsPeers || {}).some(p => p && p.slot === Number(sk));
                    if (!hasBc && !hasWs) releaseRemoteNetPeerSlot(Number(sk));
                }
            });
            const curLocal = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === (netMpState.localSlot || 1));
            if ((curLocal && curLocal._pendingNetAttack) || nowMs - netMpState.lastPublishTime >= 25) {
                publishLocalNetState(false);
            }
        }

        function renderOnlineNetHudDOM() {
            if (typeof document === 'undefined' || !document) return;
            const pill = document.getElementById('mp-online-net-pill');
            if (pill) pill.remove();
        }

        if (typeof window !== 'undefined') {
            window.addEventListener('beforeunload', () => closeMultiplayerNet());
            window.addEventListener('pagehide', () => closeMultiplayerNet());
        }
        
        // Project Data
        let allScenes = [];
        let assets = [];
        let animations = [];
        let poseAnimations = [];
        let globalObjects = [];
        
        // Loop and Event Management
        let animationFrameId;
        let dialogueElement = null;
        let frameCollisions = [];
        let frameClicks = [];
        let frameInteractions = [];
        let frameJoystickEvents = [];
        let frameTimerEvents = [];
        let frameAttacks = [];
        let frameKeyPresses = [];
        let frameKeyReleases = [];
        let frameObjectReleases = [];
        let frameButtonDown = [];
        let frameButtonUp = [];
        let frameTriggerDown = [];
        let frameTriggerUp = [];
        let frameConsoleCommands = [];
        let framePlayerJoined = false;
        let framePlayerLeft = false;
        let frameJoinedSlots = [];
        let frameLeftSlots = [];
        let frameMatchFound = false;
        let frameReceiveNetworkMessage = false;
        let frameNetworkMessages = [];
        let sceneGeneration = 0;
        let sceneChangeRequested = false;
        let sequenceFrame = 0;
        let timers = new Map();
        let intervals = new Map();
        let joystickState = { active: false, angle: 0, distance: 0 };
        let joystickTouchId = null;
        let joystickPointerId = null;
        let joystickUpPreviousFrame = false;
        let activeJoystickBase = null;
        let activeJoystickHandle = null;
        let joystickWindowListenersAttached = false;
        const suppressedKeysUntilRelease = new Set();
        let gamepadMoveLockUntilNeutral = false;
        window.audioContext = null;
        let joystickSize = 120;
        let dragging = null;
        let pointerDownObject = null;
        let pointerDownUiId = null;
        let buttonState = {};
        let activeInteractable = null;
        let floatingFeedbacks = [];

        const KEY_ALIAS_MAP = {
            ' ': ['space', 'spacebar', 'espacio', ' '],
            space: ['space', 'spacebar', 'espacio', ' '],
            spacebar: ['space', 'spacebar', 'espacio', ' '],
            espacio: ['space', 'spacebar', 'espacio', ' '],
            arrowup: ['arrowup', 'up', 'arriba'],
            up: ['arrowup', 'up', 'arriba'],
            arriba: ['arrowup', 'up', 'arriba'],
            arrowdown: ['arrowdown', 'down', 'abajo'],
            down: ['arrowdown', 'down', 'abajo'],
            abajo: ['arrowdown', 'down', 'abajo'],
            arrowleft: ['arrowleft', 'left', 'izquierda'],
            left: ['arrowleft', 'left', 'izquierda'],
            izquierda: ['arrowleft', 'left', 'izquierda'],
            arrowright: ['arrowright', 'right', 'derecha'],
            right: ['arrowright', 'right', 'derecha'],
            derecha: ['arrowright', 'right', 'derecha'],
            control: ['control', 'ctrl', 'controlleft', 'controlright'],
            ctrl: ['control', 'ctrl', 'controlleft', 'controlright'],
            controlleft: ['control', 'ctrl', 'controlleft'],
            controlright: ['control', 'ctrl', 'controlright'],
            shift: ['shift', 'shiftleft', 'shiftright'],
            shiftleft: ['shift', 'shiftleft'],
            shiftright: ['shift', 'shiftright'],
            alt: ['alt', 'altleft', 'altright'],
            altleft: ['alt', 'altleft'],
            altright: ['alt', 'altright'],
            enter: ['enter', 'return', 'numpadenter', 'intro'],
            return: ['enter', 'return', 'numpadenter', 'intro'],
            numpadenter: ['enter', 'return', 'numpadenter', 'intro'],
            intro: ['enter', 'return', 'numpadenter', 'intro'],
            escape: ['escape', 'esc'],
            esc: ['escape', 'esc'],
            backspace: ['backspace', 'retroceso'],
            delete: ['delete', 'del', 'supr']
        };

        const expandKeyboardEventTokens = (rawKey, rawCode) => {
            const out = new Set();
            const key = (rawKey || '').toLowerCase();
            const code = (rawCode || '').toLowerCase();
            const addWithAliases = (tok) => {
                if (!tok) return;
                out.add(tok);
                const aliases = KEY_ALIAS_MAP[tok];
                if (aliases) aliases.forEach(a => out.add(a));
            };
            addWithAliases(key);
            addWithAliases(code);
            if (/^key([a-z])$/.test(code)) addWithAliases(code.slice(3));
            if (/^digit([0-9])$/.test(code)) addWithAliases(code.slice(5));
            if (/^numpad([0-9])$/.test(code)) {
                addWithAliases(code.slice(6));
                out.add('num' + code.slice(6));
            }
            return Array.from(out);
        };

        const matchesKeyToken = (expectedRaw, activeTokensOrMap, checkMap = false) => {
            const expected = expectedRaw ? String(expectedRaw).trim().toLowerCase() : '';
            if (!expected) return false;
            const candidates = [expected, ...(KEY_ALIAS_MAP[expected] || [])];
            if (checkMap) {
                return candidates.some(c => Boolean(activeTokensOrMap[c]));
            }
            return candidates.some(c => activeTokensOrMap.includes(c));
        };

        const pushCollisionEvent = (entry) => {
            const existing = frameCollisions.find(c =>
                c.type === entry.type &&
                ((c.obj1Id === entry.obj1Id && c.obj2Id === entry.obj2Id) || (c.obj1Id === entry.obj2Id && c.obj2Id === entry.obj1Id))
            );
            if (!existing) {
                frameCollisions.push(entry);
            } else if ((existing.dirX === undefined || existing.dirX === 0) && (existing.dirY === undefined || existing.dirY === 0)) {
                if (existing.obj1Id === entry.obj1Id) {
                    existing.dirX = entry.dirX;
                    existing.dirY = entry.dirY;
                } else {
                    existing.dirX = entry.dirX !== undefined ? -entry.dirX : 0;
                    existing.dirY = entry.dirY !== undefined ? -entry.dirY : 0;
                }
            }
        };

        const matchesCollisionCondition = (c, cond) => {
            if (cond.trigger !== 'OnCollisionWith' && c.type !== cond.trigger) return { matched: false };
            const targetName = cond.target || cond.params?.targetObjectName || '';
            const isAnyTarget = !targetName || targetName === 'Any' || targetName === '*';
            const side = cond.params?.side ? String(cond.params.side).toLowerCase() : 'any';

            const checkSide = (relDirX, relDirY) => {
                if (!side || side === 'any') return true;
                if (cond.trigger === 'OnVerticalCollision') {
                    if (side === 'top') return relDirY < 0;
                    if (side === 'bottom') return relDirY > 0;
                }
                if (cond.trigger === 'OnHorizontalCollision') {
                    if (side === 'left') return relDirX < 0;
                    if (side === 'right') return relDirX > 0;
                }
                return true;
            };

            if (c.obj1Name === cond.object && (isAnyTarget || c.obj2Name === targetName)) {
                if (checkSide(c.dirX || 0, c.dirY || 0)) {
                    return { matched: true, obj1Id: c.obj1Id, obj2Id: c.obj2Id };
                }
            }
            if (c.obj2Name === cond.object && (isAnyTarget || c.obj1Name === targetName)) {
                if (checkSide(-(c.dirX || 0), -(c.dirY || 0))) {
                    return { matched: true, obj1Id: c.obj2Id, obj2Id: c.obj1Id };
                }
            }
            return { matched: false };
        };

        function updateJoystickVisualsDOM() {
            const handle = activeJoystickHandle || document.getElementById('joystick-handle');
            if (!handle) return;
            if (joystickState.active) {
                const x = joystickState.distance * Math.cos(joystickState.angle * Math.PI / 180);
                const y = joystickState.distance * Math.sin(joystickState.angle * Math.PI / 180);
                handle.style.transform = 'translate(' + x + 'px, ' + y + 'px)';
            } else {
                handle.style.transform = 'translate(0, 0)';
            }
        }

        function updateJoystickFromClient(clientX, clientY) {
            const base = activeJoystickBase || document.getElementById('joystick-base');
            if (!base || base.style.display === 'none') {
                resetJoystick();
                return;
            }
            const rect = base.getBoundingClientRect();
            if (!rect || rect.width <= 0 || rect.height <= 0) {
                resetJoystick();
                return;
            }
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            const dx = clientX - centerX;
            const dy = clientY - centerY;
            const angle = Math.atan2(dy, dx) * (180 / Math.PI);
            const distance = Math.min(joystickSize / 2, Math.hypot(dx, dy));
            joystickState = { active: true, angle, distance };
            updateJoystickVisualsDOM();
        }

        function resetJoystick() {
            joystickState = { active: false, angle: 0, distance: 0 };
            joystickTouchId = null;
            joystickPointerId = null;
            joystickUpPreviousFrame = false;
            frameJoystickEvents = [];
            actionsPressed.moveHorizontalIntensity = 0;
            actionsPressed.moveVerticalIntensity = 0;
            ['moveLeft', 'moveRight', 'moveUp', 'moveDown'].forEach(act => {
                if (!actionsPressed[act + '_ui']) actionsPressed[act] = false;
            });
            updateJoystickVisualsDOM();
        }

        function isGamepadDirectionalActive(gp) {
            if (!gp) return false;
            if (gp.buttons && (gp.buttons[12]?.pressed || gp.buttons[13]?.pressed || gp.buttons[14]?.pressed || gp.buttons[15]?.pressed)) {
                return true;
            }
            if (gp.axes && gp.axes.length >= 2 && (Math.abs(gp.axes[0]) > 0.18 || Math.abs(gp.axes[1]) > 0.18)) {
                return true;
            }
            return false;
        }

        function resetAllInputs(fromSceneChange = false) {
            resetJoystick();
            if (fromSceneChange === true) {
                Object.keys(keysPressed).forEach(k => {
                    if (keysPressed[k]) suppressedKeysUntilRelease.add(k);
                });
                try {
                    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
                    for (const gp of gps) {
                        if (isGamepadDirectionalActive(gp)) {
                            gamepadMoveLockUntilNeutral = true;
                            break;
                        }
                    }
                } catch (e) {}
            } else {
                suppressedKeysUntilRelease.clear();
                gamepadMoveLockUntilNeutral = false;
            }
            Object.keys(keysPressed).forEach(k => { keysPressed[k] = false; });
            Object.keys(actionsPressed).forEach(k => {
                actionsPressed[k] = (k === 'moveHorizontalIntensity' || k === 'moveVerticalIntensity') ? 0 : false;
            });
            frameKeyPresses = [];
            frameKeyReleases = [];
            frameCollisions = [];
            frameClicks = [];
            frameInteractions = [];
            frameTimerEvents = [];
            frameAttacks = [];
            frameObjectReleases = [];
            frameButtonDown = [];
            frameButtonUp = [];
            frameTriggerDown = [];
            frameTriggerUp = [];
            frameDialogueEnd = false;
            playerPressStates = {};
            buttonState = {};
            pointerDownObject = null;
            pointerDownUiId = null;
            dragging = null;
            activeDrag3D = null;
        }

        const parseCharacterImageMapping = (mappingStr) => {
            const map = {};
            if (!mappingStr) return map;
            const lines = mappingStr.split(/[\\n,]/);
            lines.forEach(line => {
                const parts = line.split('=');
                if (parts.length >= 2) {
                    const char = parts[0].trim();
                    const url = parts.slice(1).join('=').trim();
                    if (char) {
                        map[char] = url;
                    }
                }
            });
            return map;
        };

        const getActivePlayerNumber = () => { return 1; };

        const PRESET_KEY_SCHEMES = {
            wasd: { preset: 'wasd', left: 'a', right: 'd', up: 'w', down: 's', jump: 'space', attack: 'f', run: 'shift' },
            arrows: { preset: 'arrows', left: 'arrowleft', right: 'arrowright', up: 'arrowup', down: 'arrowdown', jump: 'enter', attack: 'control', run: 'shiftright' },
            ijkl: { preset: 'ijkl', left: 'j', right: 'l', up: 'i', down: 'k', jump: 'u', attack: 'o', run: 'p' },
            numpad: { preset: 'numpad', left: 'num4', right: 'num6', up: 'num8', down: 'num5', jump: 'num0', attack: 'numenter', run: 'num+' }
        };

        const getDefaultSchemeForSlot = (slot) => {
            if (slot === 1) return PRESET_KEY_SCHEMES.wasd;
            if (slot === 2) return PRESET_KEY_SCHEMES.arrows;
            if (slot === 3) return PRESET_KEY_SCHEMES.ijkl;
            if (slot === 4) return PRESET_KEY_SCHEMES.numpad;
            return { preset: 'custom', left: '', right: '', up: '', down: '', jump: '', attack: '', run: '' };
        };

        const resolveControlsForSlot = (slot, obj) => {
            const base = getDefaultSchemeForSlot(slot);
            const objCfg = obj && obj.playerControls ? obj.playerControls : undefined;
            const overrideCfg = playerControlOverrides[slot];
            const mergedPreset = (overrideCfg && overrideCfg.preset) || (objCfg && objCfg.preset) || base.preset || 'auto';
            const presetFill = (mergedPreset && PRESET_KEY_SCHEMES[mergedPreset]) ? PRESET_KEY_SCHEMES[mergedPreset] : base;
            return {
                preset: mergedPreset,
                left: (overrideCfg && overrideCfg.left !== undefined) ? overrideCfg.left : ((objCfg && objCfg.left) || presetFill.left || ''),
                right: (overrideCfg && overrideCfg.right !== undefined) ? overrideCfg.right : ((objCfg && objCfg.right) || presetFill.right || ''),
                up: (overrideCfg && overrideCfg.up !== undefined) ? overrideCfg.up : ((objCfg && objCfg.up) || presetFill.up || ''),
                down: (overrideCfg && overrideCfg.down !== undefined) ? overrideCfg.down : ((objCfg && objCfg.down) || presetFill.down || ''),
                jump: (overrideCfg && overrideCfg.jump !== undefined) ? overrideCfg.jump : ((objCfg && objCfg.jump) || presetFill.jump || ''),
                attack: (overrideCfg && overrideCfg.attack !== undefined) ? overrideCfg.attack : ((objCfg && objCfg.attack) || presetFill.attack || ''),
                run: (overrideCfg && overrideCfg.run !== undefined) ? overrideCfg.run : ((objCfg && objCfg.run) || presetFill.run || '')
            };
        };

        const getActiveWindowSlots = () => {
            if (!playerWindowsEnabled) return [];
            const out = [];
            const maxS = Math.max(1, Math.min(8, Number(playerMaxCount || 4)));
            for (let s = 1; s <= maxS; s++) {
                if (joinedPlayers[s] || pendingSelectSlots[s]) {
                    out.push(s);
                }
            }
            return out;
        };

        const getEffectiveFocusedSlot = () => {
            if (!playerWindowsEnabled) return 1;
            const active = getActiveWindowSlots();
            if (focusedPlayerSlot && (joinedPlayers[focusedPlayerSlot] || pendingSelectSlots[focusedPlayerSlot])) {
                return focusedPlayerSlot;
            }
            const firstJoined = active.find(s => Boolean(joinedPlayers[s]));
            return firstJoined || active[0] || 1;
        };

        const get3DCamStateForSlot = (slotRaw) => {
            const slot = Math.max(1, Math.min(8, Math.floor(Number(slotRaw) || 1)));
            if (!camera3DStateBySlot[slot]) {
                camera3DStateBySlot[slot] = {
                    yaw: (typeof camera3DRuntime !== 'undefined' && camera3DRuntime.yaw) ? camera3DRuntime.yaw : 0,
                    pitch: (typeof camera3DRuntime !== 'undefined' && camera3DRuntime.pitch !== undefined) ? camera3DRuntime.pitch : 0.38,
                    fpPitch: (typeof camera3DRuntime !== 'undefined' && camera3DRuntime.fpPitch) ? camera3DRuntime.fpPitch : 0,
                    distance: (typeof camera3DRuntime !== 'undefined' && camera3DRuntime.distance) ? camera3DRuntime.distance : 9
                };
            }
            return camera3DStateBySlot[slot];
        };

        const syncWindowFocusVisuals = () => {
            const effSlot = getEffectiveFocusedSlot();
            const overlay = document.getElementById('viewport-badges-overlay');
            if (overlay) {
                const panes = overlay.querySelectorAll('.player-window-pane');
                panes.forEach(pane => {
                    const pSlot = Number(pane.getAttribute('data-player-slot') || 0);
                    const isFoc = pSlot === effSlot;
                    pane.style.border = isFoc ? '2px solid #38bdf8' : '1px solid #272c38';
                    pane.style.boxShadow = isFoc ? '0 0 0 1px rgba(56,189,248,0.28), 0 10px 26px rgba(0,0,0,0.45)' : '0 4px 16px rgba(0,0,0,0.35)';
                    const pill = pane.querySelector('.mp-win-focus-tag');
                    if (pill) {
                        pill.textContent = isFoc ? 'Controlando' : 'Clic para controlar';
                        pill.style.color = isFoc ? '#38bdf8' : '#94a3b8';
                        pill.style.backgroundColor = isFoc ? 'rgba(14,165,233,0.16)' : 'rgba(255,255,255,0.04)';
                        pill.style.borderColor = isFoc ? 'rgba(56,189,248,0.5)' : '#272c38';
                    }
                });
            }
            const hudFocus = document.getElementById('mp-hud-focus-label');
            if (hudFocus) {
                hudFocus.textContent = 'Controlando: J' + effSlot;
            }
            const hud = document.getElementById('mp-windows-hud');
            if (hud) {
                hud.querySelectorAll('button[data-mp-slot]').forEach(btn => {
                    const s = Number(btn.getAttribute('data-mp-slot') || 0);
                    const isJ = Boolean(joinedPlayers[s]);
                    const isP = Boolean(pendingSelectSlots[s]);
                    const isF = s === effSlot && (isJ || isP);
                    btn.style.border = isF ? '1px solid #38bdf8' : (isJ ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid #272c38');
                    btn.style.backgroundColor = isF ? 'rgba(14, 165, 233, 0.32)' : (isJ ? 'rgba(14, 165, 233, 0.14)' : '#171a23');
                });
            }
        };

        const setFocusedPlayerSlot = (slotRaw) => {
            const slot = Math.max(1, Math.min(8, Math.floor(Number(slotRaw) || 1)));
            if (focusedPlayerSlot === slot) return;
            focusedPlayerSlot = slot;
            syncWindowFocusVisuals();
        };

        const isSinglePlayerKeyboardMode = () => {
            let activeSlotCount = 0;
            let hasSlotTwoOrMore = false;
            gameObjects.forEach(o => {
                if (o.isUI) return;
                const p = getObjectPlayerNumber(o);
                if (p > 1 && isObjectActiveInScene(o)) hasSlotTwoOrMore = true;
                if (p >= 1 && isObjectActiveInScene(o)) activeSlotCount++;
            });
            return activeSlotCount <= 1 && !hasSlotTwoOrMore;
        };

        const getPlayerActions = (pNum, obj) => {
            const slot = Math.max(1, Math.min(8, Number(pNum || 1)));
            const netWindowOwned = isOnlineNetActive() && !playerWindowsEnabled;
            if (netWindowOwned && slot !== netMpState.localSlot) {
                return {
                    moveLeft: false, moveRight: false, moveUp: false, moveDown: false,
                    jump: false, jumpAction: false, attack: false, attackAction: false,
                    run: false, moveHorizontalIntensity: 0, moveVerticalIntensity: 0, allowJoystick: false
                };
            }
            const scheme = resolveControlsForSlot(slot, obj);
            const effFocus = playerWindowsEnabled ? getEffectiveFocusedSlot() : (netWindowOwned ? netMpState.localSlot : 1);
            const isInteractedSlot = playerWindowsEnabled ? (slot === effFocus) : (netWindowOwned ? (slot === netMpState.localSlot) : (slot === 1 && isSinglePlayerKeyboardMode()));
            const allowStandardInput = playerWindowsEnabled ? isInteractedSlot : (netWindowOwned ? (slot === netMpState.localSlot) : (slot === 1 && isSinglePlayerKeyboardMode()));
            const allowJoystick = playerWindowsEnabled ? isInteractedSlot : (netWindowOwned ? (slot === netMpState.localSlot) : (slot === 1 && isSinglePlayerKeyboardMode()));

            const act = {
                moveLeft: allowStandardInput ? Boolean(actionsPressed.moveLeft_ui || actionsPressed.moveLeft) : false,
                moveRight: allowStandardInput ? Boolean(actionsPressed.moveRight_ui || actionsPressed.moveRight) : false,
                moveUp: allowStandardInput ? Boolean(actionsPressed.moveUp_ui || actionsPressed.moveUp) : false,
                moveDown: allowStandardInput ? Boolean(actionsPressed.moveDown_ui || actionsPressed.moveDown) : false,
                jump: allowStandardInput ? Boolean(actionsPressed.jump_ui) : false,
                jumpAction: false,
                attack: allowStandardInput ? Boolean(actionsPressed.attack_ui) : false,
                attackAction: false,
                run: allowStandardInput ? Boolean(actionsPressed.run_ui) : false,
                moveHorizontalIntensity: 0,
                moveVerticalIntensity: 0,
                allowJoystick
            };

            if (!playerWindowsEnabled || isInteractedSlot) {
                if (scheme.left && matchesKeyToken(scheme.left, keysPressed, true)) act.moveLeft = true;
                if (scheme.right && matchesKeyToken(scheme.right, keysPressed, true)) act.moveRight = true;
                if (scheme.up && matchesKeyToken(scheme.up, keysPressed, true)) act.moveUp = true;
                if (scheme.down && matchesKeyToken(scheme.down, keysPressed, true)) act.moveDown = true;
                if (scheme.jump && matchesKeyToken(scheme.jump, keysPressed, true)) act.jump = true;
                if (scheme.attack && matchesKeyToken(scheme.attack, keysPressed, true)) act.attack = true;
                if (scheme.run && matchesKeyToken(scheme.run, keysPressed, true)) act.run = true;
            }

            if (allowStandardInput) {
                if (keysPressed['arrowleft'] || keysPressed['keya']) act.moveLeft = true;
                if (keysPressed['arrowright'] || keysPressed['keyd']) act.moveRight = true;
                if (keysPressed['arrowup'] || keysPressed['keyw']) act.moveUp = true;
                if (keysPressed['arrowdown'] || keysPressed['keys']) act.moveDown = true;
                if (keysPressed['space']) act.jump = true;
                if (keysPressed['keyx']) act.attack = true;
                if (keysPressed['shift'] || keysPressed['shiftleft'] || keysPressed['keyz']) act.run = true;
                if (joystickState.active && actionsPressed.moveHorizontalIntensity) {
                    act.moveHorizontalIntensity = actionsPressed.moveHorizontalIntensity;
                }
                if (joystickState.active && actionsPressed.moveVerticalIntensity) {
                    act.moveVerticalIntensity = actionsPressed.moveVerticalIntensity;
                }
            }

            try {
                const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
                const gp = gamepads[slot - 1];
                if (gp && !gamepadMoveLockUntilNeutral) {
                    if (gp.buttons) {
                        if ((gp.buttons[0] && gp.buttons[0].pressed) || (gp.buttons[3] && gp.buttons[3].pressed)) act.jump = true;
                        if ((gp.buttons[1] && gp.buttons[1].pressed) || (gp.buttons[2] && gp.buttons[2].pressed) || (gp.buttons[7] && (gp.buttons[7].pressed || gp.buttons[7].value > 0.3))) act.attack = true;
                        if ((gp.buttons[4] && gp.buttons[4].pressed) || (gp.buttons[5] && gp.buttons[5].pressed) || (gp.buttons[6] && (gp.buttons[6].pressed || gp.buttons[6].value > 0.3))) act.run = true;
                        if (gp.buttons[12] && gp.buttons[12].pressed) { act.moveUp = true; act.moveVerticalIntensity = -1; }
                        if (gp.buttons[13] && gp.buttons[13].pressed) { act.moveDown = true; act.moveVerticalIntensity = 1; }
                        if (gp.buttons[14] && gp.buttons[14].pressed) { act.moveLeft = true; act.moveHorizontalIntensity = -1; }
                        if (gp.buttons[15] && gp.buttons[15].pressed) { act.moveRight = true; act.moveHorizontalIntensity = 1; }
                    }
                    if (gp.axes && gp.axes.length >= 2) {
                        const gx = gp.axes[0] || 0;
                        const gy = gp.axes[1] || 0;
                        if (Math.abs(gx) > 0.18) {
                            act.moveHorizontalIntensity = gx;
                            if (gx > 0.18) act.moveRight = true;
                            if (gx < -0.18) act.moveLeft = true;
                        }
                        if (Math.abs(gy) > 0.18) {
                            act.moveVerticalIntensity = gy;
                            if (gy > 0.18) act.moveDown = true;
                            if (gy < -0.18) act.moveUp = true;
                        }
                    }
                }
            } catch (e) {}

            if (act.moveHorizontalIntensity === 0) {
                if (act.moveLeft) act.moveHorizontalIntensity -= 1;
                if (act.moveRight) act.moveHorizontalIntensity += 1;
            }
            if (act.moveVerticalIntensity === 0) {
                if (act.moveUp) act.moveVerticalIntensity -= 1;
                if (act.moveDown) act.moveVerticalIntensity += 1;
            }

            if (!playerPressStates) playerPressStates = {};
            if (!playerPressStates[slot]) playerPressStates[slot] = { jumpPressed: false, attackPressed: false };
            const state = playerPressStates[slot];
            if (act.jump) {
                if (!state.jumpPressed) {
                    act.jumpAction = true;
                    state.jumpPressed = true;
                }
            } else {
                state.jumpPressed = false;
            }
            if (act.attack) {
                if (!state.attackPressed) {
                    act.attackAction = true;
                    state.attackPressed = true;
                }
            } else {
                state.attackPressed = false;
            }

            act.moveHorizontalIntensity = Math.max(-1, Math.min(1, act.moveHorizontalIntensity));
            act.moveVerticalIntensity = Math.max(-1, Math.min(1, act.moveVerticalIntensity));
            return act;
        };

        const getSelectablePlayerArchetypes = () => {
            const sceneObjs = (currentScene && currentScene.gameObjects) ? currentScene.gameObjects : [];
            const candidates = [...sceneObjs, ...(globalObjects || [])].filter(o => {
                if (!o || o.isUI) return false;
                if (o.playerSelectable === false) return false;
                if (o.playerSelectable === true) return true;
                if (getObjectPlayerNumber(o) > 0) return true;
                return Boolean((o.behaviors || []).some(b => ['PlatformerCharacter', 'TopDownRPGMovement', 'Player3D'].includes(b.name)));
            });
            const seen = new Set();
            return candidates.filter(c => {
                const key = String(c.name || '') + '|' + String(c.playerRoleLabel || '');
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
        };

        const computePlayerViewports = (count, W, H, layout, topReserve = 0) => {
            const n = Math.max(1, Math.min(8, count));
            const pad = 6;
            const gap = 6;
            const startY = Math.max(pad, Number(topReserve || 0));
            const availW = Math.max(60, W - pad * 2);
            const availH = Math.max(60, H - startY - pad);
            let cols = 1;
            let rows = 1;
            if (n === 1) {
                cols = 1; rows = 1;
            } else if (n === 2) {
                if (H > W && layout !== 'split') { cols = 1; rows = 2; }
                else { cols = 2; rows = 1; }
            } else if (n <= 4) {
                cols = 2; rows = 2;
            } else if (n <= 6) {
                if (H > W) { cols = 2; rows = 3; } else { cols = 3; rows = 2; }
            } else {
                if (H > W) { cols = 2; rows = 4; } else { cols = 4; rows = 2; }
            }
            const cellW = Math.max(40, (availW - gap * (cols - 1)) / cols);
            const cellH = Math.max(56, (availH - gap * (rows - 1)) / rows);
            const list = [];
            for (let i = 0; i < n; i++) {
                const r = Math.floor(i / cols);
                const c = i % cols;
                const x = pad + c * (cellW + gap);
                const y = startY + r * (cellH + gap);
                const bodyX = x + 2;
                const bodyY = y + MP_WINDOW_HEADER_H;
                const bodyW = Math.max(1, cellW - 4);
                const bodyH = Math.max(1, cellH - MP_WINDOW_HEADER_H - 2);
                list.push({ x, y, w: cellW, h: cellH, bodyX, bodyY, bodyW, bodyH });
            }
            return list;
        };

        const computeCamForObj2DExport = (targetO, vpW, vpH) => {
            let cx = camera.x;
            let cy = camera.y;
            if (targetO) {
                const objectsByIdCam = new Map(gameObjects.map(o => [o.id, o]));
                const absP = getObjectAbsolutePosition(targetO.id, objectsByIdCam);
                const box = getCollisionBox({ ...targetO, ...absP });
                cx = box.x + box.width / 2;
                cy = box.y + box.height / 2;
            }
            if (currentScene?.cameraBounds?.enabled) {
                const bounds = currentScene.cameraBounds;
                const safeZoom = Math.max(0.01, camera.zoom || 1);
                const bX = Number(bounds.x || 0);
                const bY = Number(bounds.y || 0);
                const bW = Math.max(10, Number(bounds.width || 100));
                const bH = Math.max(10, Number(bounds.height || 100));
                const zoomedW = vpW / safeZoom;
                const zoomedH = vpH / safeZoom;
                const minCamX = bX + zoomedW / 2;
                const maxCamX = bX + bW - zoomedW / 2;
                const minCamY = bY + zoomedH / 2;
                const maxCamY = bY + bH - zoomedH / 2;
                cx = (bW <= zoomedW || maxCamX < minCamX) ? (bX + bW / 2) : Math.max(minCamX, Math.min(cx, maxCamX));
                cy = (bH <= zoomedH || maxCamY < minCamY) ? (bY + bH / 2) : Math.max(minCamY, Math.min(cy, maxCamY));
            }
            return { cx, cy };
        };

        const resolve2DViewportAtCanvasPoint = (mouseX, mouseY) => {
            if (!playerWindowsEnabled) {
                return { slot: 0, vp: { x: 0, y: 0, w: canvas.width, h: canvas.height, bodyX: 0, bodyY: 0, bodyW: canvas.width, bodyH: canvas.height }, camX: camera.x, camY: camera.y };
            }
            const activeSlots = getActiveWindowSlots();
            if (activeSlots.length === 0) {
                return { slot: 0, vp: { x: 0, y: 0, w: canvas.width, h: canvas.height, bodyX: 0, bodyY: 0, bodyW: canvas.width, bodyH: canvas.height }, camX: camera.x, camY: camera.y };
            }
            const vps = computePlayerViewports(activeSlots.length, canvas.width, canvas.height, currentScene?.playerWindowLayout, MP_WINDOW_TOP_RESERVE);
            let hitIdx = vps.findIndex(vp => mouseX >= vp.x && mouseX <= vp.x + vp.w && mouseY >= vp.y && mouseY <= vp.y + vp.h);
            if (hitIdx === -1) {
                const eff = getEffectiveFocusedSlot();
                hitIdx = Math.max(0, activeSlots.indexOf(eff));
            }
            const slot = activeSlots[hitIdx] || activeSlots[0];
            const vp = vps[hitIdx] || vps[0];
            const slotObj = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === slot && isObjectActiveInScene(o));
            const { cx, cy } = computeCamForObj2DExport(slotObj, vp.bodyW, vp.bodyH);
            return { slot, vp, camX: cx, camY: cy, obj: slotObj };
        };

        const resolve3DViewportAtClientPoint = (clientX, clientY, forceSlot) => {
            const el = (threeEngine && threeEngine.renderer && threeEngine.renderer.domElement) ? threeEngine.renderer.domElement : document.getElementById('game3d-container');
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            const renW = Math.max(1, rect.width || el.clientWidth || window.innerWidth || 1024);
            const renH = Math.max(1, rect.height || el.clientHeight || window.innerHeight || 768);
            const localX = clientX - rect.left;
            const localY = clientY - rect.top;
            const activeSlots = getActiveWindowSlots();
            if (!playerWindowsEnabled || activeSlots.length === 0) {
                return {
                    slot: forceSlot || 1,
                    vp: { x: 0, y: 0, w: renW, h: renH, bodyX: 0, bodyY: 0, bodyW: renW, bodyH: renH },
                    ndcX: (localX / renW) * 2 - 1,
                    ndcY: -(localY / renH) * 2 + 1,
                    obj: gameObjects.find(o => !o.isUI && isObjectActiveInScene(o))
                };
            }
            const vps = computePlayerViewports(activeSlots.length, renW, renH, currentScene?.playerWindowLayout, MP_WINDOW_TOP_RESERVE);
            let idx = forceSlot ? activeSlots.indexOf(forceSlot) : vps.findIndex(vp => localX >= vp.x && localX <= vp.x + vp.w && localY >= vp.y && localY <= vp.y + vp.h);
            if (idx === -1) {
                idx = Math.max(0, activeSlots.indexOf(getEffectiveFocusedSlot()));
            }
            const slot = activeSlots[idx] || activeSlots[0];
            const vp = vps[idx] || vps[0];
            const bodyX = vp.bodyX !== undefined ? vp.bodyX : vp.x;
            const bodyY = vp.bodyY !== undefined ? vp.bodyY : vp.y;
            const bodyW = Math.max(1, vp.bodyW || vp.w);
            const bodyH = Math.max(1, vp.bodyH || vp.h);
            const ndcX = ((localX - bodyX) / bodyW) * 2 - 1;
            const ndcY = -((localY - bodyY) / bodyH) * 2 + 1;
            const obj = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === slot && isObjectActiveInScene(o));
            return { slot, vp, ndcX, ndcY, obj };
        };

        const joinPlayerSlot = (slotRaw, templateName) => {
            const slot = Math.max(1, Math.min(8, Math.floor(Number(slotRaw) || 1)));
            delete pendingSelectSlots[slot];
            delete pendingSelectPrompts[slot];
            joinedPlayers[slot] = true;
            focusedPlayerSlot = slot;
            framePlayerJoined = true;
            if (!frameJoinedSlots.includes(slot)) frameJoinedSlots.push(slot);

            const sceneObjs = (currentScene && currentScene.gameObjects) ? currentScene.gameObjects : [];
            const templateObj = templateName
                ? (sceneObjs.find(o => o.name === templateName) || (globalObjects || []).find(o => o.name === templateName) || gameObjects.find(o => o.name === templateName))
                : undefined;
            let existingSlotObj = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === slot);

            if (templateObj) {
                if (existingSlotObj && existingSlotObj.name !== templateObj.name) {
                    existingSlotObj.imageUrl = templateObj.imageUrl;
                    existingSlotObj.assetId = templateObj.assetId;
                    existingSlotObj.modelUrl = templateObj.modelUrl;
                    existingSlotObj.shape3D = templateObj.shape3D;
                    existingSlotObj.color = templateObj.color;
                    existingSlotObj.width = templateObj.width;
                    existingSlotObj.height = templateObj.height;
                    existingSlotObj.scaleX = templateObj.scaleX ?? 1;
                    existingSlotObj.scaleY = templateObj.scaleY ?? 1;
                    if (templateObj.scale3D) existingSlotObj.scale3D = { ...templateObj.scale3D };
                    if (templateObj.animations) existingSlotObj.animations = JSON.parse(JSON.stringify(templateObj.animations));
                    existingSlotObj.poseAnimationId = templateObj.poseAnimationId;
                    existingSlotObj.animation3D = templateObj.animation3D;
                    existingSlotObj.playerRoleLabel = templateObj.playerRoleLabel || templateObj.name;
                    if (templateObj.behaviors) existingSlotObj.behaviors = JSON.parse(JSON.stringify(templateObj.behaviors));
                    if (templateObj.stats) existingSlotObj.stats = JSON.parse(JSON.stringify(templateObj.stats));
                    existingSlotObj.visible = true;
                } else if (!existingSlotObj) {
                    const baseX = (templateObj.x || 200) + (slot - 1) * ((templateObj.width || 48) + 24);
                    const basePos3D = templateObj.position3D
                        ? { x: templateObj.position3D.x + (slot - 1) * 1.8, y: templateObj.position3D.y, z: templateObj.position3D.z }
                        : { x: baseX / 50, y: 0, z: (templateObj.y || 200) / 50 };
                    const spawned = instantiateGlobalObjectExport(templateObj, {
                        x: baseX,
                        y: templateObj.y || 200,
                        position3D: basePos3D,
                        playerNumber: slot,
                        visible: true
                    }, isCurrentScene3D);
                    spawned.root.name = String(templateObj.name || 'Player') + '_P' + slot;
                    spawned.root.playerRoleLabel = templateObj.playerRoleLabel || templateObj.name;
                    spawned.allObjects.forEach(s => gameObjects.push(s));
                } else {
                    existingSlotObj.visible = true;
                }
            } else if (!existingSlotObj) {
                const fallback = getSelectablePlayerArchetypes()[0];
                if (fallback) {
                    const baseX = (fallback.x || 200) + (slot - 1) * ((fallback.width || 48) + 24);
                    const basePos3D = fallback.position3D
                        ? { x: fallback.position3D.x + (slot - 1) * 1.8, y: fallback.position3D.y, z: fallback.position3D.z }
                        : { x: baseX / 50, y: 0, z: (fallback.y || 200) / 50 };
                    const spawned = instantiateGlobalObjectExport(fallback, {
                        x: baseX,
                        y: fallback.y || 200,
                        position3D: basePos3D,
                        playerNumber: slot,
                        visible: true
                    }, isCurrentScene3D);
                    spawned.root.name = String(fallback.name || 'Player') + '_P' + slot;
                    spawned.root.playerRoleLabel = fallback.playerRoleLabel || fallback.name;
                    spawned.allObjects.forEach(s => gameObjects.push(s));
                }
            } else {
                existingSlotObj.visible = true;
            }
            lastViewportSig = '';
            if (typeof renderMultiplayerHudDOM === 'function') renderMultiplayerHudDOM();
        };

        const leavePlayerSlot = (slotRaw) => {
            const slot = Math.max(1, Math.min(8, Math.floor(Number(slotRaw) || 1)));
            joinedPlayers[slot] = false;
            delete pendingSelectSlots[slot];
            delete pendingSelectPrompts[slot];
            framePlayerLeft = true;
            if (!frameLeftSlots.includes(slot)) frameLeftSlots.push(slot);
            if (focusedPlayerSlot === slot) {
                const remaining = getActiveWindowSlots();
                focusedPlayerSlot = remaining[0] || 1;
            }
            lastViewportSig = '';
            if (typeof renderMultiplayerHudDOM === 'function') renderMultiplayerHudDOM();
        };

        function buildInWindowSelectorDOM(slot, promptText) {
            const wrap = document.createElement('div');
            wrap.setAttribute('data-testid', 'player-select-modal');
            wrap.setAttribute('data-select-slot', String(slot));
            wrap.style.width = '100%';
            wrap.style.height = '100%';
            wrap.style.backgroundColor = 'rgba(9, 10, 15, 0.96)';
            wrap.style.display = 'flex';
            wrap.style.flexDirection = 'column';
            wrap.style.alignItems = 'center';
            wrap.style.justifyContent = 'center';
            wrap.style.padding = '12px';
            wrap.style.boxSizing = 'border-box';
            wrap.style.overflowY = 'auto';
            wrap.style.pointerEvents = 'auto';
            wrap.addEventListener('pointerdown', () => setFocusedPlayerSlot(slot));

            const inner = document.createElement('div');
            inner.style.width = '100%';
            inner.style.maxWidth = '420px';
            inner.style.backgroundColor = '#111319';
            inner.style.border = '1px solid #272c38';
            inner.style.borderRadius = '10px';
            inner.style.overflow = 'hidden';

            const hdr = document.createElement('div');
            hdr.style.padding = '10px 12px';
            hdr.style.backgroundColor = '#171a23';
            hdr.style.borderBottom = '1px solid #272c38';
            hdr.style.display = 'flex';
            hdr.style.alignItems = 'center';
            hdr.style.justifyContent = 'space-between';
            const hdrTxt = document.createElement('div');
            hdrTxt.style.fontSize = '12px';
            hdrTxt.style.fontWeight = '700';
            hdrTxt.style.color = '#f8fafc';
            hdrTxt.textContent = promptText || ('Elige personaje · Player ' + slot);
            hdr.appendChild(hdrTxt);
            inner.appendChild(hdr);

            const grid = document.createElement('div');
            grid.style.padding = '10px';
            grid.style.display = 'grid';
            grid.style.gridTemplateColumns = 'repeat(auto-fit, minmax(145px, 1fr))';
            grid.style.gap = '8px';
            grid.style.maxHeight = '220px';
            grid.style.overflowY = 'auto';

            const options = getSelectablePlayerArchetypes();
            if (options.length > 0) {
                options.forEach(opt => {
                    let previewUrl = opt.imageUrl || '';
                    if (!previewUrl && opt.assetId) {
                        const foundA = (assets || []).find(a => String(a.id) === String(opt.assetId));
                        if (foundA) previewUrl = foundA.url;
                    }
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.style.display = 'flex';
                    btn.style.alignItems = 'center';
                    btn.style.gap = '8px';
                    btn.style.padding = '8px 10px';
                    btn.style.borderRadius = '8px';
                    btn.style.backgroundColor = '#171a23';
                    btn.style.border = '1px solid #272c38';
                    btn.style.color = '#ffffff';
                    btn.style.textAlign = 'left';
                    btn.style.cursor = 'pointer';
                    btn.onmouseenter = () => { btn.style.borderColor = '#38bdf8'; btn.style.backgroundColor = '#1e2330'; };
                    btn.onmouseleave = () => { btn.style.borderColor = '#272c38'; btn.style.backgroundColor = '#171a23'; };

                    const thumb = document.createElement('div');
                    thumb.style.width = '32px';
                    thumb.style.height = '32px';
                    thumb.style.borderRadius = '6px';
                    thumb.style.flexShrink = '0';
                    thumb.style.display = 'flex';
                    thumb.style.alignItems = 'center';
                    thumb.style.justifyContent = 'center';
                    thumb.style.overflow = 'hidden';
                    thumb.style.backgroundColor = previewUrl ? '#090a0f' : (opt.color || '#3b82f6');
                    if (previewUrl) {
                        const img = document.createElement('img');
                        img.src = previewUrl;
                        img.alt = opt.name || '';
                        img.style.width = '100%';
                        img.style.height = '100%';
                        img.style.objectFit = 'contain';
                        thumb.appendChild(img);
                    } else {
                        const span = document.createElement('span');
                        span.style.fontSize = '11px';
                        span.style.fontWeight = '700';
                        span.textContent = opt.modelUrl ? '3D' : String(opt.name || 'P').slice(0, 2).toUpperCase();
                        thumb.appendChild(span);
                    }

                    const info = document.createElement('div');
                    info.style.minWidth = '0';
                    const nameEl = document.createElement('div');
                    nameEl.style.fontSize = '12px';
                    nameEl.style.fontWeight = '700';
                    nameEl.style.whiteSpace = 'nowrap';
                    nameEl.style.overflow = 'hidden';
                    nameEl.style.textOverflow = 'ellipsis';
                    nameEl.textContent = opt.playerRoleLabel || opt.name;
                    const subEl = document.createElement('div');
                    subEl.style.fontSize = '10px';
                    subEl.style.color = '#94a3b8';
                    subEl.textContent = 'Entrar J' + slot;
                    info.appendChild(nameEl);
                    info.appendChild(subEl);

                    btn.appendChild(thumb);
                    btn.appendChild(info);
                    btn.onclick = (ev) => {
                        ev.stopPropagation();
                        joinPlayerSlot(slot, opt.name);
                    };
                    grid.appendChild(btn);
                });
            } else {
                const enterBtn = document.createElement('button');
                enterBtn.type = 'button';
                enterBtn.textContent = 'Entrar como Player ' + slot;
                enterBtn.style.gridColumn = '1 / -1';
                enterBtn.style.padding = '10px 14px';
                enterBtn.style.borderRadius = '8px';
                enterBtn.style.border = 'none';
                enterBtn.style.backgroundColor = '#0284c7';
                enterBtn.style.color = '#ffffff';
                enterBtn.style.fontWeight = '700';
                enterBtn.style.cursor = 'pointer';
                enterBtn.onclick = (ev) => {
                    ev.stopPropagation();
                    joinPlayerSlot(slot);
                };
                grid.appendChild(enterBtn);
            }

            inner.appendChild(grid);
            wrap.appendChild(inner);
            return wrap;
        }

        function updateViewportBadgesOverlay(vps, windowEntries, renW, renH, is3DRender) {
            const overlay = document.getElementById('viewport-badges-overlay');
            if (!overlay) return;
            if (!playerWindowsEnabled || !vps || vps.length === 0 || !windowEntries || windowEntries.length === 0 || renW <= 0 || renH <= 0) {
                if (lastViewportSig !== '') {
                    lastViewportSig = '';
                    overlay.style.display = 'none';
                    overlay.innerHTML = '';
                }
                return;
            }
            const container = document.getElementById('game-container');
            const surfEl = is3DRender
                ? ((threeEngine && threeEngine.renderer && threeEngine.renderer.domElement) ? threeEngine.renderer.domElement : document.getElementById('game3d-container'))
                : canvas;
            if (container && surfEl) {
                const cRect = container.getBoundingClientRect();
                const sRect = surfEl.getBoundingClientRect();
                if (cRect.width > 0 && sRect.width > 0) {
                    overlay.style.left = (sRect.left - cRect.left) + 'px';
                    overlay.style.top = (sRect.top - cRect.top) + 'px';
                    overlay.style.width = sRect.width + 'px';
                    overlay.style.height = sRect.height + 'px';
                    overlay.style.right = 'auto';
                    overlay.style.bottom = 'auto';
                }
            }
            const effFocus = getEffectiveFocusedSlot();
            const sig = vps.map((vp, idx) => {
                const entry = windowEntries[idx];
                const nm = entry && entry.obj ? (entry.obj.playerRoleLabel || entry.obj.name) : ('P' + (entry ? entry.slot : idx));
                return (entry ? entry.slot : idx) + ':' + nm + ':' + (entry?.isJoined ? '1' : '0') + ':' + (entry?.isSelecting ? '1' : '0') + ':' + vp.x.toFixed(1) + ':' + vp.y.toFixed(1) + ':' + vp.w.toFixed(1) + ':' + vp.h.toFixed(1);
            }).join('|') + '|ren:' + renW + 'x' + renH;
            if (lastViewportSig === sig) {
                syncWindowFocusVisuals();
                return;
            }
            lastViewportSig = sig;
            overlay.style.display = 'block';
            overlay.innerHTML = '';

            vps.forEach((vp, idx) => {
                const entry = windowEntries[idx];
                if (!entry) return;
                const slot = entry.slot;
                const isFoc = slot === effFocus;
                const slotColor = ['#38bdf8', '#f472b6', '#34d399', '#fbbf24', '#a78bfa', '#fb7185', '#2dd4bf', '#f97316'][(slot - 1) % 8];

                const pane = document.createElement('div');
                pane.className = 'player-window-pane';
                pane.setAttribute('data-player-slot', String(slot));
                pane.style.position = 'absolute';
                pane.style.left = ((vp.x / renW) * 100).toFixed(3) + '%';
                pane.style.top = ((vp.y / renH) * 100).toFixed(3) + '%';
                pane.style.width = ((vp.w / renW) * 100).toFixed(3) + '%';
                pane.style.height = ((vp.h / renH) * 100).toFixed(3) + '%';
                pane.style.borderRadius = '8px';
                pane.style.overflow = 'hidden';
                pane.style.boxSizing = 'border-box';
                pane.style.border = isFoc ? '2px solid #38bdf8' : '1px solid #272c38';
                pane.style.boxShadow = isFoc ? '0 0 0 1px rgba(56,189,248,0.28), 0 10px 26px rgba(0,0,0,0.45)' : '0 4px 16px rgba(0,0,0,0.35)';
                pane.style.display = 'flex';
                pane.style.flexDirection = 'column';
                pane.style.pointerEvents = 'none';

                const headerBar = document.createElement('div');
                headerBar.style.height = MP_WINDOW_HEADER_H + 'px';
                headerBar.style.flexShrink = '0';
                headerBar.style.backgroundColor = '#171a23';
                headerBar.style.borderBottom = '1px solid #272c38';
                headerBar.style.display = 'flex';
                headerBar.style.alignItems = 'center';
                headerBar.style.justifyContent = 'space-between';
                headerBar.style.padding = '0 8px';
                headerBar.style.gap = '6px';
                headerBar.style.pointerEvents = 'auto';
                headerBar.style.cursor = 'pointer';
                headerBar.onclick = () => setFocusedPlayerSlot(slot);

                const leftSide = document.createElement('div');
                leftSide.style.display = 'flex';
                leftSide.style.alignItems = 'center';
                leftSide.style.gap = '6px';
                leftSide.style.minWidth = '0';
                const dot = document.createElement('span');
                dot.style.width = '8px';
                dot.style.height = '8px';
                dot.style.borderRadius = '2px';
                dot.style.backgroundColor = slotColor;
                dot.style.flexShrink = '0';
                const titleTxt = document.createElement('span');
                titleTxt.style.fontSize = '11px';
                titleTxt.style.fontWeight = '700';
                titleTxt.style.color = '#f1f5f9';
                titleTxt.style.whiteSpace = 'nowrap';
                titleTxt.style.overflow = 'hidden';
                titleTxt.style.textOverflow = 'ellipsis';
                const objLabel = entry.obj ? (entry.obj.playerRoleLabel || entry.obj.name) : 'Eligiendo personaje';
                titleTxt.textContent = 'Ventana J' + slot + ' · ' + objLabel;
                leftSide.appendChild(dot);
                leftSide.appendChild(titleTxt);

                const rightSide = document.createElement('div');
                rightSide.style.display = 'flex';
                rightSide.style.alignItems = 'center';
                rightSide.style.gap = '6px';
                rightSide.style.flexShrink = '0';

                const focusTag = document.createElement('span');
                focusTag.className = 'mp-win-focus-tag';
                focusTag.style.fontSize = '10px';
                focusTag.style.fontWeight = '700';
                focusTag.style.padding = '1px 6px';
                focusTag.style.borderRadius = '4px';
                focusTag.style.border = isFoc ? '1px solid rgba(56,189,248,0.5)' : '1px solid #272c38';
                focusTag.style.backgroundColor = isFoc ? 'rgba(14,165,233,0.16)' : 'rgba(255,255,255,0.04)';
                focusTag.style.color = isFoc ? '#38bdf8' : '#94a3b8';
                focusTag.textContent = isFoc ? 'Controlando' : 'Clic para controlar';

                const closeWinBtn = document.createElement('button');
                closeWinBtn.type = 'button';
                closeWinBtn.textContent = '×';
                closeWinBtn.title = 'Salir Player ' + slot;
                closeWinBtn.style.width = '18px';
                closeWinBtn.style.height = '18px';
                closeWinBtn.style.lineHeight = '16px';
                closeWinBtn.style.textAlign = 'center';
                closeWinBtn.style.borderRadius = '4px';
                closeWinBtn.style.border = '1px solid #272c38';
                closeWinBtn.style.backgroundColor = '#111319';
                closeWinBtn.style.color = '#cbd5e1';
                closeWinBtn.style.fontSize = '13px';
                closeWinBtn.style.fontWeight = '700';
                closeWinBtn.style.cursor = 'pointer';
                closeWinBtn.onclick = (ev) => {
                    ev.stopPropagation();
                    if (entry.isSelecting && !entry.isJoined) {
                        hidePlayerSelectModalDOM(slot);
                    } else {
                        leavePlayerSlot(slot);
                    }
                };

                rightSide.appendChild(focusTag);
                rightSide.appendChild(closeWinBtn);
                headerBar.appendChild(leftSide);
                headerBar.appendChild(rightSide);
                pane.appendChild(headerBar);

                const bodyEl = document.createElement('div');
                bodyEl.style.flex = '1';
                bodyEl.style.position = 'relative';
                bodyEl.style.minHeight = '0';
                bodyEl.style.pointerEvents = entry.isSelecting ? 'auto' : 'none';
                if (entry.isSelecting) {
                    bodyEl.appendChild(buildInWindowSelectorDOM(slot, pendingSelectPrompts[slot]));
                }
                pane.appendChild(bodyEl);
                overlay.appendChild(pane);
            });
        }

        function hidePlayerSelectModalDOM(slotRaw) {
            if (slotRaw !== undefined && slotRaw !== null) {
                const slot = Math.max(1, Math.min(8, Math.floor(Number(slotRaw) || 1)));
                delete pendingSelectSlots[slot];
                delete pendingSelectPrompts[slot];
            } else {
                pendingSelectSlots = {};
                pendingSelectPrompts = {};
            }
            activePlayerSelectSlot = null;
            const modal = document.getElementById('player-select-modal');
            if (modal) modal.remove();
            lastViewportSig = '';
            if (typeof renderMultiplayerHudDOM === 'function') renderMultiplayerHudDOM();
        }

        function showPlayerSelectModalDOM(slotRaw, promptText) {
            if (!playerWindowsEnabled) return;
            const slot = Math.max(1, Math.min(8, Math.floor(Number(slotRaw) || 1)));
            pendingSelectSlots[slot] = true;
            pendingSelectPrompts[slot] = promptText || ('Elige tu personaje (Player ' + slot + ')');
            activePlayerSelectSlot = slot;
            focusedPlayerSlot = slot;
            lastViewportSig = '';
            if (typeof renderMultiplayerHudDOM === 'function') renderMultiplayerHudDOM();
        }

        function renderMultiplayerHudDOM() {
            const parent = document.getElementById('game-container');
            if (!parent) return;
            let hud = document.getElementById('mp-windows-hud');
            if (!playerWindowsEnabled) {
                if (hud) hud.remove();
                const overlay = document.getElementById('viewport-badges-overlay');
                if (overlay) {
                    overlay.style.display = 'none';
                    overlay.innerHTML = '';
                }
                lastViewportSig = '';
                return;
            }
            if (!hud) {
                hud = document.createElement('div');
                hud.id = 'mp-windows-hud';
                hud.style.position = 'absolute';
                hud.style.top = '6px';
                hud.style.left = '8px';
                hud.style.right = '8px';
                hud.style.zIndex = '100020';
                hud.style.display = 'flex';
                hud.style.flexWrap = 'wrap';
                hud.style.alignItems = 'center';
                hud.style.justifyContent = 'space-between';
                hud.style.gap = '6px';
                hud.style.backgroundColor = 'rgba(9, 10, 15, 0.94)';
                hud.style.border = '1px solid #272c38';
                hud.style.borderRadius = '8px';
                hud.style.padding = '5px 10px';
                hud.style.pointerEvents = 'auto';
                parent.appendChild(hud);
            }
            hud.innerHTML = '';

            const leftGroup = document.createElement('div');
            leftGroup.style.display = 'flex';
            leftGroup.style.flexWrap = 'wrap';
            leftGroup.style.alignItems = 'center';
            leftGroup.style.gap = '5px';

            const label = document.createElement('span');
            label.style.fontSize = '10px';
            label.style.fontWeight = '700';
            label.style.textTransform = 'uppercase';
            label.style.letterSpacing = '0.06em';
            label.style.color = '#94a3b8';
            label.style.marginRight = '4px';
            label.textContent = 'Ventanas';
            leftGroup.appendChild(label);

            const effFocus = getEffectiveFocusedSlot();
            const totalSlots = Math.max(1, Math.min(8, playerMaxCount || 4));
            for (let slot = 1; slot <= totalSlots; slot++) {
                const isJoined = Boolean(joinedPlayers[slot]);
                const isPending = Boolean(pendingSelectSlots[slot]);
                const isFocused = (isJoined || isPending) && effFocus === slot;
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.setAttribute('data-mp-slot', String(slot));
                btn.textContent = isJoined ? ('J' + slot + ' ✓') : (isPending ? ('J' + slot + ' …') : ('+ J' + slot));
                btn.title = isJoined ? ('Controlar ventana Player ' + slot) : ('Abrir ventana Player ' + slot);
                btn.style.padding = '3px 8px';
                btn.style.borderRadius = '5px';
                btn.style.fontSize = '11px';
                btn.style.fontWeight = '700';
                btn.style.cursor = 'pointer';
                btn.style.border = isFocused ? '1px solid #38bdf8' : (isJoined ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid #272c38');
                btn.style.backgroundColor = isFocused ? 'rgba(14, 165, 233, 0.32)' : (isJoined ? 'rgba(14, 165, 233, 0.14)' : '#171a23');
                btn.style.color = isJoined ? '#e0f2fe' : '#cbd5e1';
                btn.onclick = () => {
                    if (!isJoined) {
                        if (isPending) {
                            setFocusedPlayerSlot(slot);
                        } else if (currentScene?.playerJoinSelectEnabled) {
                            showPlayerSelectModalDOM(slot, 'Elige tu personaje (Player ' + slot + ')');
                        } else {
                            joinPlayerSlot(slot);
                        }
                    } else {
                        setFocusedPlayerSlot(slot);
                    }
                };
                leftGroup.appendChild(btn);
            }
            hud.appendChild(leftGroup);

            const focusBadge = document.createElement('span');
            focusBadge.id = 'mp-hud-focus-label';
            focusBadge.style.fontSize = '11px';
            focusBadge.style.fontWeight = '700';
            focusBadge.style.color = '#38bdf8';
            focusBadge.textContent = 'Controlando: J' + effFocus;
            hud.appendChild(focusBadge);
        }

        function renderPlayerLobbyDOM() {
            var parent = document.getElementById('game-container');
            if (!parent) return;
            var lobby = document.getElementById('mp-player-lobby');
            var activeSlots = getActiveWindowSlots();
            var maxS = Math.max(1, Math.min(8, playerMaxCount || 4));

            if (!playerWindowsEnabled || activeSlots.length > 0) {
                if (lobby) lobby.remove();
                return;
            }

            if (!lobby) {
                lobby = document.createElement('div');
                lobby.id = 'mp-player-lobby';
                lobby.style.position = 'absolute';
                lobby.style.inset = '0';
                lobby.style.zIndex = '100050';
                lobby.style.backgroundColor = 'rgba(10, 11, 16, 0.95)';
                lobby.style.display = 'flex';
                lobby.style.flexDirection = 'column';
                lobby.style.alignItems = 'center';
                lobby.style.justifyContent = 'center';
                lobby.style.padding = '24px';
                lobby.style.boxSizing = 'border-box';
                parent.appendChild(lobby);
            }

            lobby.innerHTML = '<div style="max-width: 600px; width: 100%; background: #171a23; border: 1px solid #272c38; border-radius: 14px; padding: 28px; box-shadow: 0 16px 40px rgba(0,0,0,0.6); text-align: center; color: #f8fafc; font-family: system-ui, sans-serif;">' +
                '<div style="font-size: 24px; font-weight: 800; color: #38bdf8; margin-bottom: 6px;">SELECCIÓN DE JUGADORES</div>' +
                '<div style="font-size: 13px; color: #94a3b8; margin-bottom: 24px;">Elige los jugadores que participarán en las ventanas del juego (hasta ' + maxS + ' jugadores). Al menos 1 jugador debe unirse para comenzar.</div>' +
                '<div id="mp-lobby-slots-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; margin-bottom: 24px;"></div>' +
                '<div style="font-size: 11px; color: #64748b;">Haz clic en "+ Unir Player" para configurar o seleccionar el personaje para cada ventana.</div>' +
                '</div>';

            var grid = lobby.querySelector('#mp-lobby-slots-grid');
            if (grid) {
                grid.innerHTML = '';
                for (var s = 1; s <= maxS; s++) {
                    var isJoined = Boolean(joinedPlayers[s]);
                    var isPending = Boolean(pendingSelectSlots[s]);
                    var card = document.createElement('div');
                    card.style.background = isJoined ? 'rgba(14, 165, 233, 0.18)' : '#0f1117';
                    card.style.border = isJoined ? '1px solid #38bdf8' : '1px solid #272c38';
                    card.style.borderRadius = '10px';
                    card.style.padding = '14px';
                    card.style.display = 'flex';
                    card.style.flexDirection = 'column';
                    card.style.alignItems = 'center';
                    card.style.gap = '8px';

                    card.innerHTML = '<div style="font-size: 14px; font-weight: 700; color: #e2e8f0;">Player ' + s + '</div>' +
                        '<div style="font-size: 11px; color: ' + (isJoined ? '#38bdf8' : '#94a3b8') + ';">' + (isJoined ? '✓ Unido (Activo)' : (isPending ? '… Seleccionando' : 'Disponible')) + '</div>' +
                        '<button type="button" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; border: 1px solid ' + (isJoined ? '#38bdf8' : '#272c38') + '; background: ' + (isJoined ? '#0284c7' : '#1e293b') + '; color: #fff;">' +
                        (isJoined ? 'Configurar / Cambiar' : '+ Unir J' + s) +
                        '</button>';

                    var btn = card.querySelector('button');
                    if (btn) {
                        (function(slotNum) {
                            btn.onclick = function() {
                                showPlayerSelectModalDOM(slotNum, 'Elige tu personaje (Player ' + slotNum + ')');
                            };
                        })(s);
                    }
                    grid.appendChild(card);
                }
            }
        }

        const spawnFloatingFeedback = (obj, val, label) => {
            const numVal = Number(val);
            if (isNaN(numVal) || numVal === 0) return;
            
            let displayX = (window.projectData?.gameWidth || 1024) / 2;
            let displayY = (window.projectData?.gameHeight || 768) / 2;
            if (obj && typeof obj.x === 'number') {
                displayX = obj.x + (obj.width || 0) / 2;
                displayY = obj.y - 10;
            }
            
            const isNegative = numVal < 0;
            const text = isNegative ? (String(numVal) + (label ? ' ' + label.toUpperCase() : '')) : ('+' + numVal + (label ? ' ' + label.toUpperCase() : ''));
            const color = isNegative ? 'rgb(239, 68, 68)' : 'rgb(34, 197, 94)';
            
            floatingFeedbacks.push({
                x: displayX,
                y: displayY,
                vx: (Math.random() - 0.5) * 20,
                vy: -60,
                text: text,
                color: color,
                opacity: 1.0,
                lifetime: 1.2
            });
        };

        const DEFAULT_EXPORT_TEAMS = [
            { id: 'team-player', name: 'Jugador', color: '#38bdf8', role: 'player', invincible: false, destroyOnEnemyHit: false, contactDamage: 0 },
            { id: 'team-enemy', name: 'Enemigo', color: '#ef4444', role: 'enemy', invincible: false, destroyOnEnemyHit: false, contactDamage: 10 },
            { id: 'team-invincible', name: 'Invencible', color: '#facc15', role: 'invincible', invincible: true, destroyOnEnemyHit: true, contactDamage: 25 },
            { id: 'team-ally', name: 'Aliado', color: '#34d399', role: 'ally', invincible: false, destroyOnEnemyHit: false, contactDamage: 0 },
            { id: 'team-neutral', name: 'Neutral', color: '#94a3b8', role: 'neutral', invincible: false, destroyOnEnemyHit: false, contactDamage: 0 }
        ];

        const spawnStatusFeedback = (obj, text, color = 'rgb(250, 204, 21)') => {
            if (!text) return;
            let displayX = (window.projectData?.gameWidth || 1024) / 2;
            let displayY = (window.projectData?.gameHeight || 768) / 2;
            if (obj && typeof obj.x === 'number') {
                displayX = obj.x + (obj.width || 0) / 2;
                displayY = obj.y - 12;
            }
            floatingFeedbacks.push({
                x: displayX,
                y: displayY,
                vx: (Math.random() - 0.5) * 16,
                vy: -55,
                text: String(text),
                color: color,
                opacity: 1.0,
                lifetime: 1.0
            });
        };

        const getTeamConfig = (teamNameRaw) => {
            const q = String(teamNameRaw || '').trim().toLowerCase();
            if (!q) return null;
            const customTeams = window.projectData && Array.isArray(window.projectData.teams) && window.projectData.teams.length > 0
                ? window.projectData.teams
                : DEFAULT_EXPORT_TEAMS;
            return customTeams.find(t =>
                String(t.name || '').toLowerCase() === q ||
                String(t.id || '').toLowerCase() === q ||
                String(t.role || '').toLowerCase() === q
            ) || null;
        };

        const isObjectInvincible = (obj) => {
            if (!obj) return false;
            if (obj.isInvincible) return true;
            if (Number(obj._invincibleUntil || 0) > sceneElapsedMs) return true;
            const cfg = getTeamConfig(obj.team);
            return Boolean(cfg && (cfg.invincible || cfg.role === 'invincible'));
        };

        const matchesTeamQuery = (obj, teamQueryRaw) => {
            if (!obj) return false;
            const q = String(teamQueryRaw || '').trim().toLowerCase();
            if (!q || q === 'any' || q === '*') return Boolean(obj.team);
            if (String(obj.team || '').trim().toLowerCase() === q) return true;
            const cfg = getTeamConfig(obj.team);
            if (cfg && (String(cfg.name || '').toLowerCase() === q || String(cfg.id || '').toLowerCase() === q || String(cfg.role || '').toLowerCase() === q)) return true;
            if (q === 'invencible' || q === 'invincible') return isObjectInvincible(obj);
            if ((q === 'player' || q === 'jugador' || q === 'controlador') && obj.behaviors?.some(b => ['PlatformerCharacter', 'TopDownRPGMovement', 'Player3D'].includes(b.name))) return true;
            if ((q === 'enemy' || q === 'enemigo') && (obj.behaviors?.some(b => b.name === 'Boss' || b.name === 'Boss3D') || (obj.name || '').toLowerCase().includes('enem') || (obj.name || '').toLowerCase().includes('enemy'))) return true;
            return false;
        };

        const handleTeamCollisionPair = (o1, o2) => {
            if (!o1 || !o2 || o1.isProjectile || o2.isProjectile) return;
            const cfg1 = getTeamConfig(o1.team);
            const cfg2 = getTeamConfig(o2.team);
            const role1 = cfg1?.role || (matchesTeamQuery(o1, 'enemy') ? 'enemy' : (matchesTeamQuery(o1, 'player') ? 'player' : 'neutral'));
            const role2 = cfg2?.role || (matchesTeamQuery(o2, 'enemy') ? 'enemy' : (matchesTeamQuery(o2, 'player') ? 'player' : 'neutral'));
            const inv1 = isObjectInvincible(o1);
            const inv2 = isObjectInvincible(o2);

            const applyDestroyIfNeeded = (winner, winnerCfg, winnerInv, loser, loserRole, loserInv) => {
                if (!loserInv && (winnerCfg?.destroyOnEnemyHit || winnerInv) && loserRole === 'enemy') {
                    gameObjects = gameObjects.filter(g => g.id !== loser.id);
                    spawnStatusFeedback(loser, 'Derrotado', '#facc15');
                    return true;
                }
                return false;
            };

            if (applyDestroyIfNeeded(o1, cfg1, inv1, o2, role2, inv2)) return;
            if (applyDestroyIfNeeded(o2, cfg2, inv2, o1, role1, inv1)) return;

            const pairKey = o1.id < o2.id ? (o1.id + ':' + o2.id) : (o2.id + ':' + o1.id);
            const lastHit = teamDamageCooldowns.has(pairKey) ? teamDamageCooldowns.get(pairKey) : -9999;
            if (sceneElapsedMs - lastHit < 450) return;

            const isHostilePair =
                (o1.team && o2.team && String(o1.team).toLowerCase() !== String(o2.team).toLowerCase() && (role1 === 'enemy' || role2 === 'enemy' || role1 === 'invincible' || role2 === 'invincible')) ||
                (role1 === 'enemy' && (role2 === 'player' || role2 === 'ally' || role2 === 'invincible')) ||
                (role2 === 'enemy' && (role1 === 'player' || role1 === 'ally' || role1 === 'invincible'));
            if (!isHostilePair) return;

            let appliedDamage = false;
            if (cfg1 && Number(cfg1.contactDamage || 0) > 0 && !inv2 && o2.stats && typeof o2.stats.hp === 'number') {
                const dmg = Number(cfg1.contactDamage || 0);
                o2.stats.hp = Math.max(0, roundCleanNumber(o2.stats.hp - dmg));
                spawnFloatingFeedback(o2, -dmg, 'HP');
                appliedDamage = true;
            }
            if (cfg2 && Number(cfg2.contactDamage || 0) > 0 && !inv1 && o1.stats && typeof o1.stats.hp === 'number') {
                const dmg = Number(cfg2.contactDamage || 0);
                o1.stats.hp = Math.max(0, roundCleanNumber(o1.stats.hp - dmg));
                spawnFloatingFeedback(o1, -dmg, 'HP');
                appliedDamage = true;
            }
            if (appliedDamage) {
                teamDamageCooldowns.set(pairKey, sceneElapsedMs);
            }
        };

        const getObjectAbsolutePosition = (objectId, objectsById) => {
            let currentId = objectId;
            let absX = 0;
            let absY = 0;
            let currentRotation = 0;
            let safety = 100;
            const path = [];
            
            while(currentId && safety-- > 0) {
                const obj = objectsById.get(currentId);
                if (!obj) break;
                path.unshift(obj);
                currentId = obj.parentId;
            }
            
            for (const obj of path) {
                // Apply current rotation to this object's position
                const rad = currentRotation * Math.PI / 180;
                const rotatedX = obj.x * Math.cos(rad) - obj.y * Math.sin(rad);
                const rotatedY = obj.x * Math.sin(rad) + obj.y * Math.cos(rad);
                
                absX += rotatedX;
                absY += rotatedY;
                
                currentRotation += (obj.rotation || 0) + (obj.animRotation || 0);
            }
            return { x: absX, y: absY, rotation: currentRotation };
        };

        const isObjectUI = (obj, objectsById) => {
            let curr = obj;
            let safety = 100;
            while (curr && safety-- > 0) {
                if (curr.isUI) return true;
                if (!curr.parentId) break;
                curr = objectsById.get(curr.parentId);
            }
            return false;
        };

        let _exportIdCounter = 1;
        const nextExportUniqueId = () => {
            _exportIdCounter = (_exportIdCounter + 1) % 1000;
            return Date.now() * 1000 + _exportIdCounter;
        };

        const wouldCreateParentCycleExport = (childId, newParentId, objectsById) => {
            if (newParentId === null || newParentId === undefined) return false;
            if (newParentId === childId) return true;
            let currId = newParentId;
            let safety = 100;
            while (currId && safety-- > 0) {
                if (currId === childId) return true;
                currId = objectsById.get(currId)?.parentId;
            }
            return false;
        };

        const composeEulerXYZMat34Runtime = (px, py, pz, rx, ry, rz) => {
            const cx = Math.cos(rx), sx = Math.sin(rx);
            const cy = Math.cos(ry), sy = Math.sin(ry);
            const cz = Math.cos(rz), sz = Math.sin(rz);
            return [
                cy * cz, -cy * sz, sy, px,
                cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy, py,
                sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy, pz
            ];
        };

        const mulMat34Runtime = (a, b) => [
            a[0] * b[0] + a[1] * b[4] + a[2] * b[8],
            a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
            a[0] * b[2] + a[1] * b[6] + a[2] * b[10],
            a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],
            a[4] * b[0] + a[5] * b[4] + a[6] * b[8],
            a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
            a[4] * b[2] + a[5] * b[6] + a[6] * b[10],
            a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],
            a[8] * b[0] + a[9] * b[4] + a[10] * b[8],
            a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
            a[8] * b[2] + a[9] * b[6] + a[10] * b[10],
            a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11]
        ];

        const invertRigidMat34Runtime = (m) => {
            const r00 = m[0], r01 = m[4], r02 = m[8];
            const r10 = m[1], r11 = m[5], r12 = m[9];
            const r20 = m[2], r21 = m[6], r22 = m[10];
            const tx = m[3], ty = m[7], tz = m[11];
            return [
                r00, r01, r02, -(r00 * tx + r01 * ty + r02 * tz),
                r10, r11, r12, -(r10 * tx + r11 * ty + r12 * tz),
                r20, r21, r22, -(r20 * tx + r21 * ty + r22 * tz)
            ];
        };

        const extractEulerXYZRuntime = (m) => {
            const m11 = m[0], m12 = m[1], m13 = m[2];
            const m22 = m[5], m23 = m[6];
            const m32 = m[9], m33 = m[10];
            const ey = Math.asin(Math.max(-1, Math.min(1, m13)));
            let ex = 0, ez = 0;
            if (Math.abs(m13) < 0.9999999) {
                ex = Math.atan2(-m23, m33);
                ez = Math.atan2(-m12, m11);
            } else {
                ex = Math.atan2(m32, m22);
                ez = 0;
            }
            return { x: ex, y: ey, z: ez };
        };

        const getObjPos3DFallback = (obj) => {
            if (typeof getObject3DPosition === 'function') return getObject3DPosition(obj);
            if (obj.position3D) return { x: Number(obj.position3D.x || 0), y: Number(obj.position3D.y || 0), z: Number(obj.position3D.z || 0) };
            const cx = (obj.x || 0) + (obj.width || 50) / 2;
            const cy = (obj.y || 0) + (obj.height || 50) / 2;
            return { x: cx / 50, y: 0, z: cy / 50 };
        };

        const getObjRot3DFallback = (obj) => {
            if (typeof getObject3DRotation === 'function') return getObject3DRotation(obj);
            if (obj.rotation3D) return { x: Number(obj.rotation3D.x || 0), y: Number(obj.rotation3D.y || 0), z: Number(obj.rotation3D.z || 0) };
            return { x: 0, y: -((obj.rotation || 0) * Math.PI) / 180, z: 0 };
        };

        const getWorldMatrix34Runtime = (obj, objectsById) => {
            const chain = [];
            const visited = new Set();
            let curr = obj;
            let safety = 64;
            while (curr && safety-- > 0 && !visited.has(curr.id)) {
                visited.add(curr.id);
                chain.push(curr);
                if (!curr.parentId || curr.isUI) break;
                curr = objectsById.get(curr.parentId);
            }
            let acc = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
            for (let i = chain.length - 1; i >= 0; i--) {
                const lp = getObjPos3DFallback(chain[i]);
                const lr = getObjRot3DFallback(chain[i]);
                acc = mulMat34Runtime(acc, composeEulerXYZMat34Runtime(lp.x, lp.y, lp.z, lr.x, lr.y, lr.z));
            }
            return acc;
        };

        const getWorldTransform3DRuntime = (obj, objectsById) => {
            if (!obj) return { pos: { x: 0, y: 0, z: 0 }, rot: { x: 0, y: 0, z: 0 } };
            if (!obj.parentId || obj.isUI || !objectsById) {
                return { pos: getObjPos3DFallback(obj), rot: getObjRot3DFallback(obj) };
            }
            const m = getWorldMatrix34Runtime(obj, objectsById);
            return {
                pos: { x: m[3], y: m[7], z: m[11] },
                rot: extractEulerXYZRuntime(m)
            };
        };

        const reparentGameObjectExport = (childId, newParentId, list) => {
            const byId = new Map(list.map(o => [o.id, o]));
            const child = byId.get(childId);
            if (!child) return null;
            const targetParentId = newParentId ?? null;
            if (targetParentId !== null) {
                if (!byId.has(targetParentId)) return null;
                if (wouldCreateParentCycleExport(childId, targetParentId, byId)) return null;
            }
            const childAbs2D = getObjectAbsolutePosition(childId, byId);
            let nextX = childAbs2D.x;
            let nextY = childAbs2D.y;
            if (targetParentId !== null) {
                const parentAbs2D = getObjectAbsolutePosition(targetParentId, byId);
                nextX = childAbs2D.x - parentAbs2D.x;
                nextY = childAbs2D.y - parentAbs2D.y;
            }
            const childWorld3D = getWorldTransform3DRuntime(child, byId);
            let nextPos3D = { x: Number(childWorld3D.pos.x.toFixed(3)), y: Number(childWorld3D.pos.y.toFixed(3)), z: Number(childWorld3D.pos.z.toFixed(3)) };
            let nextRot3D = { x: Number(childWorld3D.rot.x.toFixed(4)), y: Number(childWorld3D.rot.y.toFixed(4)), z: Number(childWorld3D.rot.z.toFixed(4)) };
            if (targetParentId !== null) {
                const parentObj = byId.get(targetParentId);
                const childM = composeEulerXYZMat34Runtime(childWorld3D.pos.x, childWorld3D.pos.y, childWorld3D.pos.z, childWorld3D.rot.x, childWorld3D.rot.y, childWorld3D.rot.z);
                const parentM = getWorldMatrix34Runtime(parentObj, byId);
                const localM = mulMat34Runtime(invertRigidMat34Runtime(parentM), childM);
                const localRot = extractEulerXYZRuntime(localM);
                nextPos3D = { x: Number(localM[3].toFixed(3)), y: Number(localM[7].toFixed(3)), z: Number(localM[11].toFixed(3)) };
                nextRot3D = { x: Number(localRot.x.toFixed(4)), y: Number(localRot.y.toFixed(4)), z: Number(localRot.z.toFixed(4)) };
            }
            return {
                parentId: targetParentId,
                x: Math.round(nextX),
                y: Math.round(nextY),
                position3D: nextPos3D,
                rotation3D: nextRot3D,
                rotation: Math.round((-nextRot3D.y * 180) / Math.PI)
            };
        };

        const stripTransientRuntimeProps = (obj) => {
            const cloned = JSON.parse(JSON.stringify(obj));
            Object.keys(cloned).forEach(k => {
                if (k.startsWith('_') && k !== '_globalChildren' && k !== '_originalBehaviors') {
                    delete cloned[k];
                }
            });
            return cloned;
        };

        const instantiateGlobalObjectExport = (template, overrides, sync3dFlag) => {
            const rootClone = stripTransientRuntimeProps(template);
            const storedChildren = Array.isArray(rootClone._globalChildren)
                ? rootClone._globalChildren.map(c => stripTransientRuntimeProps(c))
                : [];
            delete rootClone._globalChildren;

            const newRootId = nextExportUniqueId();
            rootClone.id = newRootId;
            rootClone.parentId = overrides && overrides.parentId !== undefined ? overrides.parentId : null;
            rootClone.vx = 0; rootClone.vy = 0;
            rootClone.vx3D = 0; rootClone.vy3D = 0; rootClone.vz3D = 0;
            rootClone.grounded = false; rootClone.grounded3D = false;

            if (overrides && typeof overrides.x === 'number') rootClone.x = overrides.x;
            if (overrides && typeof overrides.y === 'number') rootClone.y = overrides.y;
            if (overrides && overrides.position3D) {
                rootClone.position3D = { ...overrides.position3D };
            } else if (rootClone.position3D) {
                rootClone.position3D = { ...rootClone.position3D };
            }
            if (sync3dFlag && typeof sync3DTo2D === 'function') sync3DTo2D(rootClone);

            const allObjects = [rootClone];
            if (storedChildren.length > 0) {
                const idMap = new Map();
                idMap.set(template.id, newRootId);
                storedChildren.forEach(ch => idMap.set(ch.id, nextExportUniqueId()));
                storedChildren.forEach(ch => {
                    const mappedId = idMap.get(ch.id) || nextExportUniqueId();
                    const mappedParentId = (ch.parentId !== null && ch.parentId !== undefined && idMap.has(ch.parentId))
                        ? idMap.get(ch.parentId)
                        : newRootId;
                    const childObj = {
                        ...ch,
                        id: mappedId,
                        parentId: mappedParentId,
                        vx: 0, vy: 0,
                        vx3D: 0, vy3D: 0, vz3D: 0,
                        grounded: false, grounded3D: false
                    };
                    if (sync3dFlag && typeof sync3DTo2D === 'function') sync3DTo2D(childObj);
                    allObjects.push(childObj);
                });
            }
            return { root: rootClone, allObjects };
        };

        const getCollisionBox = (objWithAbsPos) => {
            const scaleX = Math.abs((objWithAbsPos.scaleX ?? 1) * (objWithAbsPos.animScaleX ?? 1));
            const scaleY = Math.abs((objWithAbsPos.scaleY ?? 1) * (objWithAbsPos.animScaleY ?? 1));
            
            const offsetX = objWithAbsPos.animOffsetX ?? 0;
            const offsetY = objWithAbsPos.animOffsetY ?? 0;
            const rotDeg = objWithAbsPos.absRotation !== undefined
                ? objWithAbsPos.absRotation
                : ((objWithAbsPos.rotation || 0) + (objWithAbsPos.animRotation || 0));
            const rotation = rotDeg * Math.PI / 180;

            const baseObjX = objWithAbsPos.absX !== undefined ? objWithAbsPos.absX : objWithAbsPos.x;
            const baseObjY = objWithAbsPos.absY !== undefined ? objWithAbsPos.absY : objWithAbsPos.y;

            let w = objWithAbsPos.width * scaleX;
            let h = objWithAbsPos.height * scaleY;
            let cx = baseObjX + offsetX + objWithAbsPos.width / 2;
            let cy = baseObjY + offsetY + objWithAbsPos.height / 2;

            if (objWithAbsPos.useCustomCollision && objWithAbsPos.collision) {
                w = objWithAbsPos.collision.width * scaleX;
                h = objWithAbsPos.collision.height * scaleY;
                cx = baseObjX + offsetX + objWithAbsPos.width / 2 + (objWithAbsPos.collision.offsetX + objWithAbsPos.collision.width / 2 - objWithAbsPos.width / 2) * scaleX;
                cy = baseObjY + offsetY + objWithAbsPos.height / 2 + (objWithAbsPos.collision.offsetY + objWithAbsPos.collision.height / 2 - objWithAbsPos.height / 2) * scaleY;
            }

            const halfW = w / 2;
            const halfH = h / 2;

            if (Math.abs(rotation) < 1e-4) {
                return {
                    x: cx - halfW,
                    y: cy - halfH,
                    width: w,
                    height: h,
                    cx,
                    cy,
                    halfW,
                    halfH,
                    rotRad: 0
                };
            }

            const cos = Math.abs(Math.cos(rotation));
            const sin = Math.abs(Math.sin(rotation));
            const newW = w * cos + h * sin;
            const newH = w * sin + h * cos;

            return {
                x: cx - newW / 2,
                y: cy - newH / 2,
                width: newW,
                height: newH,
                cx,
                cy,
                halfW,
                halfH,
                rotRad: rotation
            };
        };

        const getCollisionMTV2D = (b1, b2) => {
            if (
                b1.x >= b2.x + b2.width ||
                b1.x + b1.width <= b2.x ||
                b1.y >= b2.y + b2.height ||
                b1.y + b1.height <= b2.y
            ) {
                return null;
            }

            const r1Angle = b1.rotRad || 0;
            const r2Angle = b2.rotRad || 0;
            const c1x = b1.cx !== undefined ? b1.cx : (b1.x + b1.width / 2);
            const c1y = b1.cy !== undefined ? b1.cy : (b1.y + b1.height / 2);
            const c2x = b2.cx !== undefined ? b2.cx : (b2.x + b2.width / 2);
            const c2y = b2.cy !== undefined ? b2.cy : (b2.y + b2.height / 2);
            const hw1 = b1.halfW !== undefined ? b1.halfW : (b1.width / 2);
            const hh1 = b1.halfH !== undefined ? b1.halfH : (b1.height / 2);
            const hw2 = b2.halfW !== undefined ? b2.halfW : (b2.width / 2);
            const hh2 = b2.halfH !== undefined ? b2.halfH : (b2.height / 2);

            if (Math.abs(r1Angle) < 1e-4 && Math.abs(r2Angle) < 1e-4) {
                const ox = Math.min(b1.x + b1.width, b2.x + b2.width) - Math.max(b1.x, b2.x);
                const oy = Math.min(b1.y + b1.height, b2.y + b2.height) - Math.max(b1.y, b2.y);
                if (ox <= 0 || oy <= 0) return null;
                if (ox < oy) {
                    return { x: c1x < c2x ? -ox : ox, y: 0, depth: ox };
                }
                return { x: 0, y: c1y < c2y ? -oy : oy, depth: oy };
            }

            const cos1 = Math.cos(r1Angle), sin1 = Math.sin(r1Angle);
            const cos2 = Math.cos(r2Angle), sin2 = Math.sin(r2Angle);
            const u1x = cos1, u1y = sin1, v1x = -sin1, v1y = cos1;
            const u2x = cos2, u2y = sin2, v2x = -sin2, v2y = cos2;

            const dx = c1x - c2x;
            const dy = c1y - c2y;
            const axes = [
                [u1x, u1y],
                [v1x, v1y],
                [u2x, u2y],
                [v2x, v2y]
            ];

            let minOverlap = Infinity;
            let bestX = 0;
            let bestY = -1;

            for (let i = 0; i < axes.length; i++) {
                const ax = axes[i][0];
                const ay = axes[i][1];
                const proj1 = Math.abs(ax * u1x + ay * u1y) * hw1 + Math.abs(ax * v1x + ay * v1y) * hh1;
                const proj2 = Math.abs(ax * u2x + ay * u2y) * hw2 + Math.abs(ax * v2x + ay * v2y) * hh2;
                const dist = dx * ax + dy * ay;
                const overlap = proj1 + proj2 - Math.abs(dist);
                if (overlap <= 0) return null;
                if (overlap < minOverlap) {
                    minOverlap = overlap;
                    const sign = dist >= 0 ? 1 : -1;
                    bestX = ax * sign;
                    bestY = ay * sign;
                }
            }

            if (!isFinite(minOverlap)) return null;
            return { x: bestX * minOverlap, y: bestY * minOverlap, depth: minOverlap };
        };

        const getRotatedSurfaceY = (playerX, playerWidth, solid) => {
            const rotDeg = solid.absRotation !== undefined ? solid.absRotation : (solid.rotation || 0);
            const mod90 = Math.abs(rotDeg % 90);
            if (mod90 < 0.5 || Math.abs(mod90 - 90) < 0.5) {
                return null;
            }

            const box = getCollisionBox({
                ...solid,
                x: solid.absX !== undefined ? solid.absX : solid.x,
                y: solid.absY !== undefined ? solid.absY : solid.y
            });
            const cos = Math.cos(box.rotRad);
            const sin = Math.sin(box.rotRad);
            const ux = cos, uy = sin;
            const vx = -sin, vy = cos;

            const candidates = [
                [-vx, -vy, box.halfH, ux, uy, box.halfW],
                [vx, vy, box.halfH, ux, uy, box.halfW],
                [ux, uy, box.halfW, vx, vy, box.halfH],
                [-ux, -uy, box.halfW, vx, vy, box.halfH]
            ];

            let topEdge = candidates[0];
            for (let i = 1; i < candidates.length; i++) {
                if (candidates[i][1] < topEdge[1]) {
                    topEdge = candidates[i];
                }
            }
            const nx = topEdge[0], ny = topEdge[1], dF = topEdge[2];
            const tx = topEdge[3], ty = topEdge[4], hT = topEdge[5];

            if (ny > -0.35) {
                return null;
            }

            const mx = box.cx + nx * dF;
            const my = box.cy + ny * dF;
            const p1x = mx - tx * hT;
            const p2x = mx + tx * hT;
            const minEdgeX = Math.min(p1x, p2x);
            const maxEdgeX = Math.max(p1x, p2x);

            const pLeft = playerX;
            const pRight = playerX + playerWidth;
            if (pRight < minEdgeX - 2 || pLeft > maxEdgeX + 2) {
                return null;
            }

            const clampedLeft = Math.max(minEdgeX, Math.min(maxEdgeX, pLeft));
            const clampedMid = Math.max(minEdgeX, Math.min(maxEdgeX, playerX + playerWidth * 0.5));
            const clampedRight = Math.max(minEdgeX, Math.min(maxEdgeX, pRight));
            const sampleXs = [clampedLeft, clampedMid, clampedRight];

            let highestSurfaceY = null;
            for (let si = 0; si < sampleXs.length; si++) {
                const sx = sampleXs[si];
                const sy = my - ((sx - mx) * nx) / ny;
                if (isFinite(sy) && (highestSurfaceY === null || sy < highestSurfaceY)) {
                    highestSurfaceY = sy;
                }
            }
            return highestSurfaceY;
        };

        const isColliding = (box1, box2) => {
            return getCollisionMTV2D(box1, box2) !== null;
        };
        
        const showDialogue = (text, onComplete) => {
            if (dialogueElement) dialogueElement.remove();
            dialogueElement = document.createElement('div');
            dialogueElement.style.position = 'fixed';
            dialogueElement.style.bottom = '10%';
            dialogueElement.style.left = '50%';
            dialogueElement.style.transform = 'translateX(-50%)';
            dialogueElement.style.width = '80%';
            dialogueElement.style.maxWidth = '600px';
            dialogueElement.style.padding = '1rem';
            dialogueElement.style.backgroundColor = 'rgba(0,0,0,0.8)';
            dialogueElement.style.color = 'white';
            dialogueElement.style.border = '2px solid #6366f1';
            dialogueElement.style.borderRadius = '8px';
            dialogueElement.style.cursor = 'pointer';
            dialogueElement.style.zIndex = '10000';
            dialogueElement.innerText = text;
            dialogueElement._onComplete = onComplete;
            document.body.appendChild(dialogueElement);
            dialogueElement.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const cb = dialogueElement ? dialogueElement._onComplete : null;
                if (dialogueElement) dialogueElement.remove();
                dialogueElement = null;
                frameDialogueEnd = true;
                if (typeof cb === 'function') cb();
            });
        };
        
        const executeActionSingle = (action, self, targetOverride, isContinuous = false, deltaTime = 0, forceRestart = false) => {
            let params = action.params;
            if (typeof params === 'string') {
                try {
                    params = JSON.parse(params);
                } catch (e) {}
            }

            let targetObj;
            if (targetOverride) {
                targetObj = gameObjects.find(o => o.id === targetOverride.id);
            } else if ((action.object === 'Self' || (self && action.object === self.name)) && self) {
                targetObj = gameObjects.find(o => o.id === self.id);
            } else {
                targetObj = gameObjects.find(o => o.name === action.object) || gameObjects.find(o => o.id === action.object);
                if (!targetObj && typeof action.object === 'string') {
                    const slotHintMatch = action.object.trim().match(/^(?:player|jugador|j)[\\s_-]*([1-8])$/i);
                    if (slotHintMatch) {
                        const hintSlot = Number(slotHintMatch[1]);
                        targetObj = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === hintSlot);
                    }
                }
            }

            const GLOBAL_ACTIONS = new Set([
                'SetVariable', 'SetBooleanVariable', 'ToggleBooleanVariable', 'AddToVariable',
                'GoToScene', 'ChangeScene', 'SetSceneUnlocked', 'PlayMusic', 'StopMusic', 'PlaySound',
                'SetBackgroundMusic', 'PauseBackgroundMusic', 'ResumeBackgroundMusic', 'StopBackgroundMusic', 'SetBackgroundMusicVolume',
                'SaveGame', 'LoadGame', 'SetCameraZoom', 'StartTimer', 'StopTimer',
                'SetPlayerSkin', 'CreatePlayers', 'DisconnectPlayers', 'SetJoystickEnabled',
                'CreateMatch', 'JoinMatch', 'SendNetworkMessage',
                'SetPlayerControls', 'ShowPlayerSelectScreen', 'JoinPlayerSlot', 'LeavePlayerSlot', 'SetPlayerWindowsMode',
                'SetUILayer',
                'SetCamera3DMode', 'SetCamera3DOffset', 'SetCamera3DMovement', 'CreateObject', 'CreateObject3D', 'GenerateObjectAt',
                'SetFog3D', 'SetSkybox3D', 'SetBackgroundColor', 'ConsoleLog', 'ShowDialogue', 'SetQuestState'
            ]);
            if (!targetObj && action.object && action.object !== 'System' && action.object !== 'Camera' && !GLOBAL_ACTIONS.has(action.action)) return;

            switch (action.action) {
                case 'SetVisible':
                    if (targetObj) {
                        targetObj.visible = params?.visible !== false && params?.visible !== 'false';
                        if (targetObj.isUI) clearHiddenUIInteractions();
                    }
                    break;
                case 'SetUILayer': {
                    const rawName = String(params?.uiLayerName || params?.layerName || params?.name || params?.value || '').trim();
                    const targetKey = getUiLayerKey(rawName);
                    if (targetKey) {
                        const mode = String(params?.layerMode || params?.mode || 'switch').toLowerCase();
                        const explicitSlot = Number(params?.playerSlot ?? 0);
                        const selfSlot = self ? getObjectPlayerNumber(self) : 0;
                        const targetSlot = explicitSlot > 0 ? explicitSlot : (selfSlot > 0 ? selfSlot : (netMpState?.localSlot || 1));

                        if (!uiLayerStatesBySlot[targetSlot]) uiLayerStatesBySlot[targetSlot] = {};
                        const slotStates = uiLayerStatesBySlot[targetSlot];

                        if (mode === 'switch' || mode === 'only' || mode === 'solo') {
                            const knownKeys = new Set(Object.keys(slotStates));
                            (currentScene?.uiLayers || []).forEach(l => {
                                const k = getUiLayerKey(l && l.name);
                                if (k) knownKeys.add(k);
                            });
                            gameObjects.forEach(o => {
                                if (o.isUI && o.uiLayer) {
                                    const k = getUiLayerKey(o.uiLayer);
                                    if (k) knownKeys.add(k);
                                }
                            });
                            knownKeys.forEach(k => { slotStates[k] = false; });
                            slotStates[targetKey] = true;
                        } else if (mode === 'show' || mode === 'mostrar') {
                            slotStates[targetKey] = true;
                        } else if (mode === 'hide' || mode === 'esconder') {
                            slotStates[targetKey] = false;
                        } else if (mode === 'toggle' || mode === 'alternar') {
                            const curVis = slotStates[targetKey] !== false;
                            slotStates[targetKey] = !curVis;
                        }
                        if (targetSlot === 1) {
                            uiLayerStates = { ...slotStates };
                        }
                        clearHiddenUIInteractions();
                    }
                    break;
                }
                case 'SetOpacity':
                    if (targetObj) targetObj.opacity = Number(params?.opacity ?? 1);
                    break;
                case 'SetZIndex':
                    if (targetObj) targetObj.zIndex = Number(params?.zIndex ?? 0);
                    break;
                case 'SetFlipX':
                    if (targetObj) targetObj.direction = (params?.flip === true || params?.flip === 'true') ? 'left' : 'right';
                    break;
                case 'SetFlipY':
                    if (targetObj) targetObj.flipY = (params?.flip === true || params?.flip === 'true');
                    break;
                case 'Destroy':
                    if (targetObj) {
                        const idsToDestroy = new Set([targetObj.id]);
                        let added = true;
                        while (added) {
                            added = false;
                            gameObjects.forEach(o => {
                                if (o.parentId && idsToDestroy.has(o.parentId) && !idsToDestroy.has(o.id)) {
                                    idsToDestroy.add(o.id);
                                    added = true;
                                }
                            });
                        }
                        gameObjects = gameObjects.filter(o => !idsToDestroy.has(o.id));
                    }
                    break;
                case 'SetVariable': {
                    const varName = params?.variable ? String(params.variable).trim() : '';
                    if (varName) {
                        gameVariables[varName] = normalizeVariableInputValue(params.value);
                    }
                    break;
                }
                case 'SetBooleanVariable': {
                    const varName = params?.variable ? String(params.variable).trim() : '';
                    if (varName) {
                        gameVariables[varName] = (params.valueBoolean === true || params.valueBoolean === 'true');
                    }
                    break;
                }
                case 'ToggleBooleanVariable': {
                    const varName = params?.variable ? String(params.variable).trim() : '';
                    if (varName) {
                        const cur = gameVariables[varName];
                        const curBool = cur === 'false' ? false : (cur === 'true' ? true : !!cur);
                        gameVariables[varName] = !curBool;
                    }
                    break;
                }
                case 'SetObjectPosition':
                    if (targetObj && params) {
                        if (params.x != null && params.x !== '') targetObj.x = Number(params.x);
                        if (params.y != null && params.y !== '') targetObj.y = Number(params.y);
                        if (isCurrentScene3D) {
                            const pSet2D = getObject3DPosition(targetObj);
                            if (params.x != null && params.x !== '') pSet2D.x = (Number(params.x) + (targetObj.width || 50) / 2) / 50;
                            if (params.y != null && params.y !== '') pSet2D.z = (Number(params.y) + (targetObj.height || 50) / 2) / 50;
                            targetObj.position3D = pSet2D;
                            targetObj._moved3DThisFrame = true;
                            targetObj._mutatedBy3DAction = true;
                            sync3DTo2D(targetObj);
                        }
                    }
                    break;
                case 'TeleportToObject':
                    if (targetObj && params?.targetObjectName) {
                        const targetToTeleport = gameObjects.find(o => o.name === params.targetObjectName);
                        if (targetToTeleport) {
                            targetObj.x = targetToTeleport.x;
                            targetObj.y = targetToTeleport.y;
                            if (isCurrentScene3D) {
                                const pTel = getObject3DPosition(targetToTeleport);
                                targetObj.position3D = { x: pTel.x, y: pTel.y, z: pTel.z };
                                targetObj._moved3DThisFrame = true;
                                targetObj._mutatedBy3DAction = true;
                                sync3DTo2D(targetObj);
                            }
                        }
                    }
                    break;
                case 'SetParent':
                    if (targetObj) {
                        if (!params?.parentName) {
                            const updates = reparentGameObjectExport(targetObj.id, null, gameObjects);
                            if (updates) {
                                targetObj.parentId = null;
                                targetObj.x = updates.x;
                                targetObj.y = updates.y;
                                if (isCurrentScene3D) {
                                    targetObj.position3D = updates.position3D;
                                    targetObj.rotation3D = updates.rotation3D;
                                    targetObj.rotation = updates.rotation;
                                    targetObj._moved3DThisFrame = true;
                                    targetObj._mutatedBy3DAction = true;
                                }
                            } else {
                                targetObj.parentId = null;
                            }
                        } else {
                            const parentObj = gameObjects.find(o => o.name === params.parentName);
                            if (parentObj && parentObj.id !== targetObj.id) {
                                const updates = reparentGameObjectExport(targetObj.id, parentObj.id, gameObjects);
                                if (updates) {
                                    targetObj.parentId = parentObj.id;
                                    targetObj.x = updates.x;
                                    targetObj.y = updates.y;
                                    if (isCurrentScene3D) {
                                        targetObj.position3D = updates.position3D;
                                        targetObj.rotation3D = updates.rotation3D;
                                        targetObj.rotation = updates.rotation;
                                        targetObj._moved3DThisFrame = true;
                                        targetObj._mutatedBy3DAction = true;
                                    }
                                }
                            }
                        }
                    }
                    break;
                case 'AddToVariable': {
                    const varName = params?.variable ? String(params.variable).trim() : '';
                    if (varName) {
                        const currentRaw = gameVariables[varName];
                        const parsedCurrent = (currentRaw === undefined || currentRaw === null || currentRaw === '') ? 0 : (parseNumericValue(currentRaw) ?? 0);
                        const toAdd = parseNumericValue(params?.value ?? 0) ?? 0;
                        const result = roundCleanNumber(parsedCurrent + toAdd);
                        gameVariables[varName] = result;
                        spawnFloatingFeedback(targetObj || self, toAdd, varName);
                    }
                    break;
                }
                case 'SetObjectVariable': {
                    const varName = params?.variable ? String(params.variable).trim() : '';
                    if (targetObj && varName) {
                        if (!targetObj.variables) targetObj.variables = [];
                        const v = targetObj.variables.find(v => v.name === varName);
                        const finalVal = normalizeVariableInputValue(params.value);
                        if (v) v.value = finalVal;
                        else targetObj.variables.push({ name: varName, value: finalVal });
                    }
                    break;
                }
                case 'SetObjectBooleanVariable': {
                    const varName = params?.variable ? String(params.variable).trim() : '';
                    if (targetObj && varName) {
                        if (!targetObj.variables) targetObj.variables = [];
                        const v = targetObj.variables.find(v => v.name === varName);
                        const objBoolVal = (params.valueBoolean === true || params.valueBoolean === 'true');
                        if (v) v.value = objBoolVal;
                        else targetObj.variables.push({ name: varName, value: objBoolVal });
                    }
                    break;
                }
                case 'ToggleObjectBooleanVariable': {
                    const varName = params?.variable ? String(params.variable).trim() : '';
                    if (targetObj && varName) {
                        if (!targetObj.variables) targetObj.variables = [];
                        const v = targetObj.variables.find(v => v.name === varName);
                        if (v) {
                            const curBool = v.value === 'false' ? false : (v.value === 'true' ? true : !!v.value);
                            v.value = !curBool;
                        } else {
                            targetObj.variables.push({ name: varName, value: true });
                        }
                    }
                    break;
                }
                case 'AddToObjectVariable': {
                    const varName = params?.variable ? String(params.variable).trim() : '';
                    if (targetObj && varName) {
                        if (!targetObj.variables) targetObj.variables = [];
                        const v = targetObj.variables.find(v => v.name === varName);
                        const currentVal = v ? (parseNumericValue(v.value) ?? 0) : 0;
                        const toAdd = parseNumericValue(params?.value ?? 0) ?? 0;
                        const result = roundCleanNumber(currentVal + toAdd);
                        if (v) v.value = result;
                        else targetObj.variables.push({ name: varName, value: result });
                        spawnFloatingFeedback(targetObj, toAdd, varName);
                    }
                    break;
                }
                case 'GoToScene':
                case 'ChangeScene':
                    if (params?.sceneName) {
                        sceneChangeRequested = true;
                        loadSceneByName(params.sceneName);
                    }
                    break;
                case 'SetSceneUnlocked':
                    if (params?.sceneName) {
                        const unlocked = params.valueBoolean !== false && params.valueBoolean !== 'false';
                        gameVariables['scene_unlocked_' + params.sceneName] = unlocked;
                    }
                    break;
                case 'CreateMatch':
                    frameMatchFound = true;
                    framePlayerJoined = true;
                    netMpState.manualActive = true;
                    if (params?.playerSlot) netMpState.preferredSlot = Number(params.playerSlot);
                    startMultiplayerNetForScene(params?.roomId);
                    break;
                case 'JoinMatch':
                    frameMatchFound = true;
                    framePlayerJoined = true;
                    netMpState.manualActive = true;
                    if (params?.playerSlot) netMpState.preferredSlot = Number(params.playerSlot);
                    startMultiplayerNetForScene(params?.roomId);
                    break;
                case 'SendNetworkMessage':
                    frameReceiveNetworkMessage = true;
                    if (params?.message) {
                        frameNetworkMessages.push(String(params.message));
                        sendNetEvent(String(params.message));
                    }
                    break;
                case 'SetPlayerName':
                    if (targetObj) {
                        targetObj.name = params?.name || params?.value || 'Jugador';
                    }
                    break;
                case 'PlayAnimation':
                    if (targetObj && params?.animationId) {
                        targetObj._scriptAnimTime = performance.now();
                        const animId = String(params.animationId);
                        const objAnims = [...animations, ...(targetObj.animations || [])];
                        const anim = objAnims.find(a => String(a.id) === animId || a.name === animId);
                        if (anim && anim.frames && anim.frames.length > 0) {
                            const currentAnim = activeAnimations.get(targetObj.id);
                            const isOneShotProtected = currentAnim && (currentAnim.isOneShotProtected !== undefined
                                ? currentAnim.isOneShotProtected
                                : (currentAnim.animation.loop === false && !currentAnim.startedContinuous));
                            const transitioningOutOfAirJump = Boolean(
                                currentAnim && currentAnim.startedWhileRising &&
                                (targetObj.grounded || targetObj.grounded3D || (targetObj.vy || 0) > 0.5 || (targetObj.vy3D || 0) < -0.05)
                            );
                            let stillPlaying = false;
                            if (isOneShotProtected && !transitioningOutOfAirJump) {
                                const totalDuration = currentAnim.animation.frames.reduce((sum, f) => sum + Math.max(20, Number(f?.duration) || 100), 0);
                                const elapsed = performance.now() - currentAnim.startTime;
                                if (elapsed < totalDuration) {
                                    stillPlaying = true;
                                }
                            }
                            if (forceRestart || !currentAnim || (String(currentAnim.animation.id) !== String(anim.id) && !stillPlaying)) {
                                const clonedAnim = { ...anim, frames: anim.frames.map(f => ({ ...f })) };
                                activeAnimations.set(targetObj.id, {
                                    animation: clonedAnim,
                                    startTime: performance.now(),
                                    startedContinuous: Boolean(isContinuous),
                                    isOneShotProtected: !isContinuous && clonedAnim.loop === false,
                                    startedWhileRising: Boolean(!targetObj.grounded && (targetObj.vy || 0) <= 0.5 && (targetObj.vy3D === undefined || targetObj.vy3D >= -0.05)),
                                    isAutoAnim: false,
                                });
                            }
                        } else {
                            const pAnimCompat = (poseAnimations || []).find(pa => String(pa.id) === animId || pa.name === animId);
                            const entry3DCompat = (typeof threeEngine !== 'undefined' && threeEngine && threeEngine.meshMap) ? threeEngine.meshMap.get(targetObj.id) : null;
                            if (pAnimCompat) {
                                const curP = activePoseAnimations.get(targetObj.id);
                                const shouldStartC = forceRestart || !curP || String(curP.poseAnimation.id) !== String(pAnimCompat.id) || (!isContinuous && curP.finished);
                                if (shouldStartC) {
                                    if (curP && String(curP.poseAnimation.id) !== String(pAnimCompat.id) && curP.origVisual) {
                                        targetObj.shape3D = curP.origVisual.shape3D;
                                        if (curP.origVisual.color !== undefined) targetObj.color = curP.origVisual.color;
                                        targetObj.emissive3D = curP.origVisual.emissive3D;
                                        targetObj.emissiveIntensity3D = curP.origVisual.emissiveIntensity3D;
                                        targetObj.modelUrl = curP.origVisual.modelUrl;
                                    }
                                    const origVisualC = (curP && curP.origVisual) || {
                                        shape3D: targetObj.shape3D,
                                        color: targetObj.color,
                                        emissive3D: targetObj.emissive3D,
                                        emissiveIntensity3D: targetObj.emissiveIntensity3D,
                                        modelUrl: targetObj.modelUrl
                                    };
                                    activePoseAnimations.set(targetObj.id, {
                                        poseAnimation: pAnimCompat,
                                        startTime: performance.now(),
                                        loop: pAnimCompat.loop !== false,
                                        speed: 1,
                                        isAutoPose: false,
                                        startedInAir: Boolean(!targetObj.grounded3D && !targetObj.grounded) || (targetObj.vy3D !== undefined && targetObj.vy3D > 0.05),
                                        origVisual: origVisualC
                                    });
                                    const firstClipCompat = pAnimCompat.frames && pAnimCompat.frames[0] && pAnimCompat.frames[0].modelAnimName;
                                    if (firstClipCompat) {
                                        const clipSpdC = Number((pAnimCompat.frames && pAnimCompat.frames[0] && pAnimCompat.frames[0].modelAnimSpeed) ?? 1) || 1;
                                        targetObj._runtimeAnim3D = { name: firstClipCompat, loop: pAnimCompat.loop !== false, speed: clipSpdC };
                                        if (entry3DCompat && entry3DCompat.group && entry3DCompat.group.userData && entry3DCompat.group.userData.playAnimation3D) {
                                            entry3DCompat.group.userData.playAnimation3D(firstClipCompat, pAnimCompat.loop !== false, clipSpdC);
                                        } else if (entry3DCompat && entry3DCompat.group) {
                                            entry3DCompat.group.userData.pendingAnimation3D = { name: firstClipCompat, loop: pAnimCompat.loop !== false, speed: clipSpdC };
                                        }
                                    } else if (targetObj.animation3D) {
                                        const defLoopC = targetObj.animation3DLoop !== false;
                                        const defSpdC = Number(targetObj.animation3DSpeed ?? 1) || 1;
                                        delete targetObj._runtimeAnim3D;
                                        if (entry3DCompat && entry3DCompat.group && entry3DCompat.group.userData && entry3DCompat.group.userData.playAnimation3D) {
                                            entry3DCompat.group.userData.playAnimation3D(targetObj.animation3D, defLoopC, defSpdC);
                                        }
                                    } else {
                                        delete targetObj._runtimeAnim3D;
                                        if (entry3DCompat && entry3DCompat.group) {
                                            delete entry3DCompat.group.userData.pendingAnimation3D;
                                            if (entry3DCompat.group.userData.stopAnimation3D) entry3DCompat.group.userData.stopAnimation3D();
                                        }
                                    }
                                }
                            } else if (animId) {
                                const clipLoopC = params?.loop !== false && params?.loop !== 'false';
                                const clipSpeedC = Number(params?.speed ?? 1) || 1;
                                targetObj._runtimeAnim3D = { name: animId, loop: clipLoopC, speed: clipSpeedC };
                                if (entry3DCompat && entry3DCompat.group && entry3DCompat.group.userData && entry3DCompat.group.userData.playAnimation3D) {
                                    if (forceRestart || !isContinuous || (entry3DCompat.group.userData.currentActionName || '').toLowerCase() !== animId.toLowerCase()) {
                                        entry3DCompat.group.userData.playAnimation3D(animId, clipLoopC, clipSpeedC);
                                    }
                                } else if (entry3DCompat && entry3DCompat.group) {
                                    entry3DCompat.group.userData.pendingAnimation3D = { name: animId, loop: clipLoopC, speed: clipSpeedC };
                                }
                            }
                        }
                    }
                    break;
                case 'PlayAnimation3D':
                    if (targetObj) {
                        targetObj._scriptAnimTime = performance.now();
                        const poseAnimId = String(params?.poseAnimationId || params?.animationId || params?.animationName || '');
                        const modelAnimName = String(params?.modelAnimName || '');
                        const loopParam = params?.loop3D !== undefined ? params.loop3D : params?.loop;
                        const speed3D = Math.max(0.05, Number(params?.speed ?? 1) || 1);
                        const entry3D = (typeof threeEngine !== 'undefined' && threeEngine && threeEngine.meshMap) ? threeEngine.meshMap.get(targetObj.id) : null;
                        const pAnim = poseAnimId ? (poseAnimations || []).find(pa => String(pa.id) === poseAnimId || pa.name === poseAnimId) : null;
                        if (pAnim) {
                            const resolvedLoop = (loopParam === 'true' || loopParam === true)
                                ? true
                                : (loopParam === 'false' || loopParam === false)
                                ? false
                                : (pAnim.loop !== false);
                            const currentPose = activePoseAnimations.get(targetObj.id);
                            const shouldStart = forceRestart || !currentPose || String(currentPose.poseAnimation.id) !== String(pAnim.id) || (!isContinuous && currentPose.finished);
                            if (shouldStart) {
                                if (currentPose && String(currentPose.poseAnimation.id) !== String(pAnim.id) && currentPose.origVisual) {
                                    targetObj.shape3D = currentPose.origVisual.shape3D;
                                    if (currentPose.origVisual.color !== undefined) targetObj.color = currentPose.origVisual.color;
                                    targetObj.emissive3D = currentPose.origVisual.emissive3D;
                                    targetObj.emissiveIntensity3D = currentPose.origVisual.emissiveIntensity3D;
                                    targetObj.modelUrl = currentPose.origVisual.modelUrl;
                                }
                                const origVisual = (currentPose && currentPose.origVisual) || {
                                    shape3D: targetObj.shape3D,
                                    color: targetObj.color,
                                    emissive3D: targetObj.emissive3D,
                                    emissiveIntensity3D: targetObj.emissiveIntensity3D,
                                    modelUrl: targetObj.modelUrl
                                };
                                activePoseAnimations.set(targetObj.id, {
                                    poseAnimation: pAnim,
                                    startTime: performance.now(),
                                    loop: resolvedLoop,
                                    speed: speed3D,
                                    isAutoPose: false,
                                    startedInAir: Boolean(!targetObj.grounded3D && !targetObj.grounded) || (targetObj.vy3D !== undefined && targetObj.vy3D > 0.05),
                                    origVisual
                                });
                                const firstClip = modelAnimName || (pAnim.frames && pAnim.frames[0] && pAnim.frames[0].modelAnimName);
                                if (firstClip) {
                                    const clipSpd = Number((pAnim.frames && pAnim.frames[0] && pAnim.frames[0].modelAnimSpeed) ?? speed3D) || speed3D;
                                    targetObj._runtimeAnim3D = { name: firstClip, loop: resolvedLoop, speed: clipSpd };
                                    if (entry3D && entry3D.group && entry3D.group.userData && entry3D.group.userData.playAnimation3D) {
                                        entry3D.group.userData.playAnimation3D(firstClip, resolvedLoop, clipSpd);
                                    } else if (entry3D && entry3D.group) {
                                        entry3D.group.userData.pendingAnimation3D = { name: firstClip, loop: resolvedLoop, speed: clipSpd };
                                    }
                                } else if (targetObj.animation3D) {
                                    const defLoop = targetObj.animation3DLoop !== false;
                                    const defSpd = Number(targetObj.animation3DSpeed ?? 1) || 1;
                                    delete targetObj._runtimeAnim3D;
                                    if (entry3D && entry3D.group && entry3D.group.userData && entry3D.group.userData.playAnimation3D) {
                                        entry3D.group.userData.playAnimation3D(targetObj.animation3D, defLoop, defSpd);
                                    }
                                } else {
                                    delete targetObj._runtimeAnim3D;
                                    if (entry3D && entry3D.group) {
                                        delete entry3D.group.userData.pendingAnimation3D;
                                        if (entry3D.group.userData.stopAnimation3D) entry3D.group.userData.stopAnimation3D();
                                    }
                                }
                            }
                        } else if (modelAnimName || poseAnimId) {
                            const prevPose = activePoseAnimations.get(targetObj.id);
                            if (prevPose) {
                                if (prevPose.origVisual) {
                                    targetObj.shape3D = prevPose.origVisual.shape3D;
                                    if (prevPose.origVisual.color !== undefined) targetObj.color = prevPose.origVisual.color;
                                    targetObj.emissive3D = prevPose.origVisual.emissive3D;
                                    targetObj.emissiveIntensity3D = prevPose.origVisual.emissiveIntensity3D;
                                    targetObj.modelUrl = prevPose.origVisual.modelUrl;
                                }
                                activePoseAnimations.delete(targetObj.id);
                                if (entry3D && entry3D.group) entry3D.group.scale.set(1, 1, 1);
                            }
                            const clipToPlay = modelAnimName || poseAnimId;
                            const resolvedLoop = !(loopParam === 'false' || loopParam === false);
                            targetObj._runtimeAnim3D = { name: clipToPlay, loop: resolvedLoop, speed: speed3D };
                            if (entry3D && entry3D.group && entry3D.group.userData && entry3D.group.userData.playAnimation3D) {
                                if (forceRestart || !isContinuous || (entry3D.group.userData.currentActionName || '').toLowerCase() !== clipToPlay.toLowerCase()) {
                                    entry3D.group.userData.playAnimation3D(clipToPlay, resolvedLoop, speed3D);
                                }
                            } else if (entry3D && entry3D.group) {
                                entry3D.group.userData.pendingAnimation3D = { name: clipToPlay, loop: resolvedLoop, speed: speed3D };
                            }
                        }
                    }
                    break;
                case 'StopAnimation3D':
                    if (targetObj) {
                        const curPoseStop = activePoseAnimations.get(targetObj.id);
                        if (curPoseStop && curPoseStop.origVisual) {
                            targetObj.shape3D = curPoseStop.origVisual.shape3D;
                            if (curPoseStop.origVisual.color !== undefined) targetObj.color = curPoseStop.origVisual.color;
                            targetObj.emissive3D = curPoseStop.origVisual.emissive3D;
                            targetObj.emissiveIntensity3D = curPoseStop.origVisual.emissiveIntensity3D;
                            targetObj.modelUrl = curPoseStop.origVisual.modelUrl;
                        }
                        activePoseAnimations.delete(targetObj.id);
                        delete targetObj._runtimeAnim3D;
                        const entry3DStop = (typeof threeEngine !== 'undefined' && threeEngine && threeEngine.meshMap) ? threeEngine.meshMap.get(targetObj.id) : null;
                        if (entry3DStop && entry3DStop.group) {
                            delete entry3DStop.group.userData.pendingAnimation3D;
                            entry3DStop.group.scale.set(1, 1, 1);
                            if (entry3DStop.group.userData && entry3DStop.group.userData.stopAnimation3D) {
                                entry3DStop.group.userData.stopAnimation3D();
                            }
                        }
                    }
                    break;
                case 'SetUIText':
                    if (targetObj && targetObj.isUI && typeof params?.text === 'string') {
                        targetObj.text = params.text;
                    }
                    break;
                case 'MoveObject':
                    if (targetObj && params?.direction && params?.speed != null) {
                        const speed = Number(params.speed);
                        const direction = (params.direction || '').toLowerCase();
                        if (isContinuous) {
                            if (!targetObj.pendingMovements) targetObj.pendingMovements = [];
                            targetObj.pendingMovements.push({ direction, speed });
                        } else if (isCurrentScene3D) {
                            const curP3 = getObject3DPosition(targetObj);
                            const step3 = speed / 50;
                            switch (direction) {
                                case 'right': curP3.x += step3; targetObj.direction = 'right'; break;
                                case 'left': curP3.x -= step3; targetObj.direction = 'left'; break;
                                case 'up': case 'forward': curP3.z -= step3; break;
                                case 'down': case 'backward': curP3.z += step3; break;
                            }
                            targetObj.position3D = curP3;
                            targetObj._moved3DThisFrame = true;
                            targetObj._mutatedBy3DAction = true;
                            sync3DTo2D(targetObj);
                        } else {
                            switch (direction) {
                                case 'right': targetObj.x += speed; targetObj.direction = 'right'; break;
                                case 'left': targetObj.x -= speed; targetObj.direction = 'left'; break;
                                case 'up': targetObj.y -= speed; break;
                                case 'down': targetObj.y += speed; break;
                            }
                        }
                    }
                    break;
                case 'MoveInDirection':
                    if (targetObj && params?.direction && params?.speed != null) {
                        const speed = Number(params.speed);
                        const direction = (params.direction || '').toLowerCase();
                        switch (direction) {
                            case 'right':
                                targetObj.vx = speed;
                                targetObj._customVx = speed;
                                targetObj.direction = 'right';
                                if (isCurrentScene3D) targetObj.vx3D = speed / 50;
                                break;
                            case 'left':
                                targetObj.vx = -speed;
                                targetObj._customVx = -speed;
                                targetObj.direction = 'left';
                                if (isCurrentScene3D) targetObj.vx3D = -speed / 50;
                                break;
                            case 'up':
                            case 'forward':
                                targetObj.vy = -speed;
                                targetObj._customVy = -speed;
                                if (isCurrentScene3D) targetObj.vz3D = -speed / 50;
                                break;
                            case 'down':
                            case 'backward':
                                targetObj.vy = speed;
                                targetObj._customVy = speed;
                                if (isCurrentScene3D) targetObj.vz3D = speed / 50;
                                break;
                        }
                    }
                    break;
                case 'FollowObject':
                    if (targetObj && params?.targetObjectName) {
                        targetObj.followTarget = String(params.targetObjectName);
                        targetObj.followSpeed = Number(params.speed || 100);
                    }
                    break;
                case 'RunAtSpeed':
                    if (targetObj) {
                        const runMode = String(params?.runMode || 'active');
                        const rawSpd = Number(params?.speed ?? (isCurrentScene3D ? 12 : 400));
                        if (runMode === 'stop' || !Number.isFinite(rawSpd) || rawSpd <= 0) {
                            targetObj._customRunSpeed = undefined;
                            targetObj._customRunActive = false;
                            targetObj._configuredSprintSpeed = undefined;
                            targetObj._autoRunSpeed = undefined;
                        } else if (runMode === 'onSprint') {
                            targetObj._configuredSprintSpeed = rawSpd;
                            targetObj._autoRunSpeed = undefined;
                        } else if (runMode === 'autoMove') {
                            targetObj._customRunSpeed = rawSpd;
                            targetObj._customRunActive = true;
                            targetObj._autoRunSpeed = rawSpd;
                        } else {
                            targetObj._customRunSpeed = rawSpd;
                            targetObj._customRunActive = true;
                            targetObj._autoRunSpeed = undefined;
                        }
                    }
                    break;
                case 'SetVelocityX':
                    if (targetObj && (params?.vx != null || params?.velocity != null)) {
                        const val = Number(params?.vx ?? params?.velocity);
                        targetObj.vx = val;
                        targetObj._customVx = val;
                        if (isCurrentScene3D) targetObj.vx3D = val / 50;
                        if (val > 0) targetObj.direction = 'right';
                        if (val < 0) targetObj.direction = 'left';
                    }
                    break;
                case 'SetVelocityY':
                    if (targetObj && (params?.vy != null || params?.velocity != null)) {
                        const val = Number(params?.vy ?? params?.velocity);
                        targetObj.vy = val;
                        targetObj._customVy = val;
                        if (isCurrentScene3D) targetObj.vy3D = -val / 50;
                        if (val < 0) {
                            targetObj.grounded = false;
                            targetObj.grounded3D = false;
                        }
                    }
                    break;
                case 'SetRotationSpeed':
                    if (targetObj && params?.speed != null) {
                        targetObj.rotationSpeed = Number(params.speed);
                    }
                    break;
                case 'SetScaleSpeedX':
                    if (targetObj && params?.speed != null) {
                        targetObj.scaleSpeedX = Number(params.speed);
                    }
                    break;
                case 'SetScaleSpeedY':
                    if (targetObj && params?.speed != null) {
                        targetObj.scaleSpeedY = Number(params.speed);
                    }
                    break;
                case 'OscillateObject':
                    if (targetObj && params?.axis && params?.distance != null && params?.speed != null) {
                        targetObj.oscillation = {
                            axis: params.axis,
                            distance: Number(params.distance),
                            speed: Number(params.speed),
                            initialX: targetObj.initialX ?? targetObj.x,
                            initialY: targetObj.initialY ?? targetObj.y,
                            startTime: sceneElapsedMs
                        };
                        if (targetObj.initialX === undefined) targetObj.initialX = targetObj.x;
                        if (targetObj.initialY === undefined) targetObj.initialY = targetObj.y;
                    }
                    break;
                case 'OscillateScale':
                    if (targetObj && params?.distance != null && params?.speed != null) {
                        targetObj.scaleOscillation = {
                            distance: Number(params.distance),
                            speed: Number(params.speed),
                            initialScaleX: targetObj.initialScaleX ?? (targetObj.scaleX || 1),
                            initialScaleY: targetObj.initialScaleY ?? (targetObj.scaleY || 1),
                            startTime: sceneElapsedMs
                        };
                        if (targetObj.initialScaleX === undefined) targetObj.initialScaleX = targetObj.scaleX || 1;
                        if (targetObj.initialScaleY === undefined) targetObj.initialScaleY = targetObj.scaleY || 1;
                    }
                    break;
                case 'RotateContinuously':
                    if (targetObj && params?.speed != null) {
                        targetObj.rotationSpeed = Number(params.speed);
                    }
                    break;
                case 'SetTeam':
                    if (targetObj) {
                        const nextTeam = String(params?.teamName || params?.value || '').trim();
                        targetObj.team = nextTeam || undefined;
                        const teamCfg = getTeamConfig(nextTeam);
                        if (teamCfg) {
                            targetObj.isInvincible = Boolean(teamCfg.invincible || teamCfg.role === 'invincible');
                        }
                    }
                    break;
                case 'SetInvincible':
                    if (targetObj) {
                        const rawEnabled = params?.enabled !== undefined ? params.enabled : params?.valueBoolean;
                        const enabled = rawEnabled !== false && rawEnabled !== 'false';
                        targetObj.isInvincible = enabled;
                        const durSec = Number(params?.duration || 0);
                        if (enabled && durSec > 0) {
                            targetObj._invincibleUntil = sceneElapsedMs + durSec * 1000;
                        } else {
                            delete targetObj._invincibleUntil;
                        }
                        if (enabled) {
                            spawnStatusFeedback(targetObj, 'Invencible', '#facc15');
                        }
                    }
                    break;
                case 'RotateObject':
                    if (targetObj && params?.rotation != null) {
                        const rotation = Number(params.rotation || 0);
                        const deltaRot = isContinuous ? rotation * deltaTime : rotation;
                        targetObj.rotation = ((targetObj.rotation || 0) + deltaRot) % 360;
                        if (targetObj.rotation < 0) targetObj.rotation += 360;
                        if (isCurrentScene3D) {
                            const rObj = getObject3DRotation(targetObj);
                            rObj.y += (deltaRot * Math.PI) / 180;
                            targetObj.rotation3D = rObj;
                            targetObj._mutatedBy3DAction = true;
                        }
                    }
                    break;
                case 'ScaleObject':
                    if (targetObj && params?.scaleX != null && params?.scaleY != null) {
                        const scaleX = Number(params.scaleX || 1);
                        const scaleY = Number(params.scaleY || 1);
                        if (isContinuous) {
                            targetObj.scaleX = Math.max(0.01, (targetObj.scaleX ?? 1) + (scaleX - 1) * deltaTime);
                            targetObj.scaleY = Math.max(0.01, (targetObj.scaleY ?? 1) + (scaleY - 1) * deltaTime);
                        } else {
                            targetObj.scaleX = Math.max(0.01, (targetObj.scaleX ?? 1) * scaleX);
                            targetObj.scaleY = Math.max(0.01, (targetObj.scaleY ?? 1) * scaleY);
                        }
                        if (isCurrentScene3D) {
                            const dCur = getObject3DDimensions(targetObj);
                            targetObj.scale3D = isContinuous
                                ? { x: Math.max(0.05, dCur.w + (scaleX - 1) * deltaTime), y: Math.max(0.05, dCur.h + (scaleY - 1) * deltaTime), z: Math.max(0.05, dCur.d + (scaleX - 1) * deltaTime) }
                                : { x: Math.max(0.05, dCur.w * scaleX), y: Math.max(0.05, dCur.h * scaleY), z: Math.max(0.05, dCur.d * scaleX) };
                            targetObj._mutatedBy3DAction = true;
                        }
                    }
                    break;
                case 'SetScale':
                    if (targetObj && params?.scaleX != null && params?.scaleY != null) {
                        const sxVal = Math.max(0.01, Number(params.scaleX));
                        const syVal = Math.max(0.01, Number(params.scaleY));
                        targetObj.scaleX = sxVal;
                        targetObj.scaleY = syVal;
                        if (isCurrentScene3D) {
                            const dSetS = getObject3DDimensions(targetObj);
                            targetObj.scale3D = { x: Math.max(0.05, sxVal), y: Math.max(0.05, syVal), z: Math.max(0.05, dSetS.d) };
                            targetObj._mutatedBy3DAction = true;
                        }
                    }
                    break;
                case 'MoveTo':
                    if (targetObj && params?.x != null && params?.y != null) {
                        const duration = Number(params.duration || 1);
                        if (!targetObj.tweens) targetObj.tweens = [];
                        targetObj.tweens = targetObj.tweens.filter(t => t.type !== 'position');
                        targetObj.tweens.push({
                            type: 'position',
                            startX: targetObj.x,
                            startY: targetObj.y,
                            endX: Number(params.x),
                            endY: Number(params.y),
                            startTime: sceneElapsedMs,
                            duration: duration * 1000
                        });
                    }
                    break;
                case 'RotateTo':
                    if (targetObj && params?.rotation != null) {
                        const duration = Number(params.duration || 1);
                        if (!targetObj.tweens) targetObj.tweens = [];
                        targetObj.tweens = targetObj.tweens.filter(t => t.type !== 'rotation');
                        targetObj.tweens.push({
                            type: 'rotation',
                            startRotation: targetObj.rotation || 0,
                            endRotation: Number(params.rotation),
                            startTime: sceneElapsedMs,
                            duration: duration * 1000
                        });
                    }
                    break;
                case 'ScaleTo':
                    if (targetObj && params?.scaleX != null && params?.scaleY != null) {
                        const duration = Number(params.duration || 1);
                        if (!targetObj.tweens) targetObj.tweens = [];
                        targetObj.tweens = targetObj.tweens.filter(t => t.type !== 'scale');
                        targetObj.tweens.push({
                            type: 'scale',
                            startScaleX: targetObj.scaleX || 1,
                            startScaleY: targetObj.scaleY || 1,
                            endScaleX: Number(params.scaleX),
                            endScaleY: Number(params.scaleY),
                            startTime: sceneElapsedMs,
                            duration: duration * 1000
                        });
                    }
                    break;
                case 'SlideTo':
                    if (targetObj && params?.x != null && params?.y != null) {
                        const duration = Number(params.duration || 1);
                        if (!targetObj.tweens) targetObj.tweens = [];
                        targetObj.tweens = targetObj.tweens.filter(t => t.type !== 'position');
                        targetObj.tweens.push({
                            type: 'position',
                            startX: targetObj.x,
                            startY: targetObj.y,
                            endX: Number(params.x),
                            endY: Number(params.y),
                            startTime: sceneElapsedMs,
                            duration: duration * 1000
                        });
                    }
                    break;
                case 'SetDraggable':
                    if (targetObj) {
                        targetObj.isDraggable = params?.enabled !== false && params?.enabled !== 'false';
                        targetObj.dragXLocked = !!params?.lockX;
                        targetObj.dragYLocked = !!params?.lockY;
                        if (params?.minX != null) targetObj.dragMinX = Number(params.minX);
                        if (params?.maxX != null) targetObj.dragMaxX = Number(params.maxX);
                        if (params?.minY != null) targetObj.dragMinY = Number(params.minY);
                        if (params?.maxY != null) targetObj.dragMaxY = Number(params.maxY);
                        if (params?.dropBehavior) targetObj.dragDropBehavior = params.dropBehavior;
                        if (params?.randomMinX != null) targetObj.dragRandomMinX = Number(params.randomMinX);
                        if (params?.randomMaxX != null) targetObj.dragRandomMaxX = Number(params.randomMaxX);
                        if (params?.randomMinY != null) targetObj.dragRandomMinY = Number(params.randomMinY);
                        if (params?.randomMaxY != null) targetObj.dragRandomMaxY = Number(params.randomMaxY);
                    }
                    break;
                case 'EnableCollision':
                    if (targetObj) {
                        targetObj.isTouchable = true;
                    }
                    break;
                case 'DisableCollision':
                    if (targetObj) {
                        targetObj.isTouchable = false;
                    }
                    break;
                case 'ShowConsole':
                    if (typeof showConsole === 'function') showConsole();
                    break;
                case 'CreateObject':
                    if (params?.templateObjectName) {
                        const templateName = params.templateObjectName;
                        const templateObj = allScenes.flatMap(s => s.gameObjects).find(o => o.name === templateName) || globalObjects.find(o => o.name === templateName) || gameObjects.find(o => o.name === templateName);
                        if (templateObj) {
                            let spawnX = Number(params.x) || 0;
                            let spawnY = Number(params.y) || 0;
                            let spawnPos3 = templateObj.position3D ? { ...templateObj.position3D } : { x: 0, y: 1, z: 0 };
                            if (params.positionType === 'relativeToObject' && params.relativeToObjectName) {
                                const relObj = gameObjects.find(o => o.name === params.relativeToObjectName);
                                if (relObj) {
                                    const objMapNow = new Map(gameObjects.map(o => [o.id, o]));
                                    const parentAbsPos = getObjectAbsolutePosition(relObj.id, objMapNow);
                                    spawnX = parentAbsPos.x + (Number(params.offsetX) || 0);
                                    spawnY = parentAbsPos.y + (Number(params.offsetY) || 0);
                                    const rp3 = getWorldTransform3DRuntime(relObj, objMapNow).pos;
                                    spawnPos3 = {
                                        x: rp3.x + (Number(params.offsetX) || 0) / 50,
                                        y: rp3.y,
                                        z: rp3.z + (Number(params.offsetY) || 0) / 50
                                    };
                                }
                            } else if (params.x !== undefined || params.y !== undefined) {
                                spawnPos3 = { x: spawnX / 50, y: spawnPos3.y, z: spawnY / 50 };
                            }
                            const spawned = instantiateGlobalObjectExport(templateObj, {
                                x: spawnX,
                                y: spawnY,
                                position3D: isCurrentScene3D ? spawnPos3 : templateObj.position3D,
                                parentId: null
                            }, isCurrentScene3D);
                            spawned.allObjects.forEach(o => gameObjects.push(o));
                        }
                    }
                    break;
                case 'GenerateObjectAt':
                    if (params?.templateObjectName && params?.targetObjectName) {
                        const templateName = params.templateObjectName;
                        const targetName = params.targetObjectName;
                        const templateObj = allScenes.flatMap(s => s.gameObjects).find(o => o.name === templateName) || globalObjects.find(o => o.name === templateName) || gameObjects.find(o => o.name === templateName);
                        const targetObjRef = gameObjects.find(o => o.name === targetName);
                        if (templateObj && targetObjRef) {
                            const objMapNow = new Map(gameObjects.map(o => [o.id, o]));
                            const targetAbsPos = getObjectAbsolutePosition(targetObjRef.id, objMapNow);
                            const tp3 = getWorldTransform3DRuntime(targetObjRef, objMapNow).pos;
                            const spawned = instantiateGlobalObjectExport(templateObj, {
                                x: targetAbsPos.x,
                                y: targetAbsPos.y,
                                position3D: isCurrentScene3D ? { x: tp3.x, y: tp3.y, z: tp3.z } : templateObj.position3D,
                                parentId: null
                            }, isCurrentScene3D);
                            spawned.allObjects.forEach(o => gameObjects.push(o));
                        }
                    }
                    break;
                case 'PlaySound':
                    if (params?.soundId) {
                        const soundAsset = (assets || []).find(a => String(a.id) === String(params.soundId) || a.url === params.soundId || a.name === params.soundId);
                        const soundUrl = soundAsset ? soundAsset.url : params.soundId;
                        if (soundUrl) {
                            let cachedAudio = audioCache.get(soundUrl);
                            if (!cachedAudio) {
                                cachedAudio = new Audio(soundUrl);
                                audioCache.set(soundUrl, cachedAudio);
                            }
                            if (cachedAudio) {
                                try {
                                    const clone = cachedAudio.cloneNode();
                                    clone.loop = params.loop === true || params.loop === 'true';
                                    if (typeof params.volume === 'number') {
                                        clone.volume = Math.max(0, Math.min(1, params.volume));
                                    }
                                    clone.play().catch(() => {});
                                } catch(e) {}
                            }
                        }
                    }
                    break;
                case 'SetBackgroundMusic':
                    if (params?.soundId) {
                        playBackgroundMusicTrack(params.soundId, params.loop !== false && params.loop !== 'false', false);
                    }
                    break;
                case 'StopBackgroundMusic':
                    if (backgroundMusicPlayer) {
                        backgroundMusicPlayer.pause();
                        backgroundMusicPlayer.currentTime = 0;
                        backgroundMusicPlayer = null;
                        currentBackgroundMusicId = null;
                        currentBackgroundMusicUrl = null;
                    }
                    break;
                case 'PauseBackgroundMusic':
                    if (backgroundMusicPlayer) backgroundMusicPlayer.pause();
                    break;
                case 'ResumeBackgroundMusic':
                    if (backgroundMusicPlayer) backgroundMusicPlayer.play().catch(()=>{});
                    break;
                case 'SetBackgroundMusicVolume':
                    if (backgroundMusicPlayer && params?.volume != null) {
                        backgroundMusicPlayer.volume = Math.max(0, Math.min(100, Number(params.volume))) / 100;
                    }
                    break;
                case 'SetBackgroundColor':
                    if (params?.color) runtimeBackgroundColor = params.color;
                    break;
                case 'PlayVideo': {
                    const selectedAsset = (assets || []).find(a => String(a.id) === String(params?.videoAssetId) || a.url === params?.videoAssetId || a.name === params?.videoAssetId);
                    const url = selectedAsset ? selectedAsset.url : targetObj?.videoUrl;
                    if (url) {
                        let video = videoCache.get(url);
                        if (!video) {
                            video = document.createElement('video');
                            video.muted = targetObj?.videoMuted !== false;
                            video.playsInline = true;
                            video.setAttribute('webkit-playsinline', 'true');
                            video.loop = targetObj?.videoLoop !== false;
                            video.src = url;
                            video.load();
                            videoCache.set(url, video);
                        }
                        if (video) {
                            video.dataset.playState = 'playing';
                            video.play().catch(()=>{});
                        }
                        if (targetObj) targetObj.videoUrl = url;
                    }
                    break;
                }
                case 'PauseVideo': {
                    const selectedAsset = (assets || []).find(a => String(a.id) === String(params?.videoAssetId) || a.url === params?.videoAssetId || a.name === params?.videoAssetId);
                    const url = selectedAsset ? selectedAsset.url : targetObj?.videoUrl;
                    if (url) {
                        let video = videoCache.get(url);
                        if (!video) {
                            video = document.createElement('video');
                            video.muted = targetObj?.videoMuted !== false;
                            video.playsInline = true;
                            video.setAttribute('webkit-playsinline', 'true');
                            video.loop = targetObj?.videoLoop !== false;
                            video.src = url;
                            video.load();
                            videoCache.set(url, video);
                        }
                        if (video) {
                            video.dataset.playState = 'paused';
                            video.pause();
                        }
                    }
                    break;
                }
                case 'StopVideo': {
                    const selectedAsset = (assets || []).find(a => String(a.id) === String(params?.videoAssetId) || a.url === params?.videoAssetId || a.name === params?.videoAssetId);
                    const url = selectedAsset ? selectedAsset.url : targetObj?.videoUrl;
                    if (url) {
                        let video = videoCache.get(url);
                        if (!video) {
                            video = document.createElement('video');
                            video.muted = targetObj?.videoMuted !== false;
                            video.playsInline = true;
                            video.setAttribute('webkit-playsinline', 'true');
                            video.loop = targetObj?.videoLoop !== false;
                            video.src = url;
                            video.load();
                            videoCache.set(url, video);
                        }
                        if (video) {
                            video.dataset.playState = 'paused';
                            video.pause();
                            video.currentTime = 0;
                        }
                    }
                    break;
                }
                case 'ModifyStat':
                    if (targetObj?.stats && params?.stat && params?.operation && params?.value != null) {
                        const { stat, operation, value } = params;
                        const valNum = parseNumericValue(value);
                        if (valNum === null) break;
                        let currentVal = Number(targetObj.stats[stat] ?? 0);
                        
                        let diff = 0;
                        if (operation === 'add') diff = valNum;
                        else if (operation === 'subtract') diff = -valNum;
                        else if (operation === 'set') diff = valNum - currentVal;

                        if (operation === 'add') currentVal = roundCleanNumber(currentVal + valNum);
                        else if (operation === 'subtract') currentVal = roundCleanNumber(currentVal - valNum);
                        else if (operation === 'set') currentVal = roundCleanNumber(valNum);

                        if (stat === 'hp') {
                            const prevHp = Number(targetObj.stats.hp ?? targetObj.stats.maxHp ?? 100);
                            if (currentVal < prevHp && isObjectInvincible(targetObj)) break;
                            targetObj.stats.hp = Math.max(0, Math.min(targetObj.stats.maxHp, currentVal));
                            spawnFloatingFeedback(targetObj, diff, 'HP');
                        } else {
                            targetObj.stats[stat] = currentVal;
                            spawnFloatingFeedback(targetObj, diff, stat);
                        }
                    }
                    break;
                case 'GainHealth':
                    if (targetObj && targetObj.stats && params?.value != null) {
                        const gain = parseNumericValue(params.value);
                        if (gain !== null) {
                            const curHp = targetObj.stats.hp ?? 100;
                            targetObj.stats.hp = Math.max(0, Math.min(targetObj.stats.maxHp, roundCleanNumber(curHp + gain)));
                            spawnFloatingFeedback(targetObj, gain, 'HP');
                        }
                    }
                    break;
                case 'LoseHealth':
                    if (targetObj && targetObj.stats && params?.value != null) {
                        if (isObjectInvincible(targetObj)) break;
                        const loss = parseNumericValue(params.value);
                        if (loss !== null) {
                            const curHp = targetObj.stats.hp ?? 100;
                            targetObj.stats.hp = Math.max(0, roundCleanNumber(curHp - loss));
                            spawnFloatingFeedback(targetObj, -loss, 'HP');
                        }
                    }
                    break;
                case 'Knockback':
                    if (targetObj) {
                        const force = Number(params?.force || 300);
                        const sourceName = params?.fromObjectName;
                        if (isCurrentScene3D) {
                            const pTKb = getObject3DPosition(targetObj);
                            const rotYKb = targetObj.rotation3D?.y || 0;
                            const fallbackDxKb = Math.abs(rotYKb) > 0.001 ? -Math.sin(rotYKb) : (targetObj.direction === 'left' ? 1 : -1);
                            const fallbackDzKb = Math.abs(rotYKb) > 0.001 ? -Math.cos(rotYKb) : 0;
                            let dxKb = fallbackDxKb;
                            let dzKb = fallbackDzKb;
                            const srcKb = sourceName === 'Self' ? self : (sourceName ? gameObjects.find(o => o.name === sourceName) : null);
                            if (srcKb && srcKb.id !== targetObj.id) {
                                const pSKb = getObject3DPosition(srcKb);
                                const candDxKb = pTKb.x - pSKb.x;
                                const candDzKb = pTKb.z - pSKb.z;
                                if (Math.hypot(candDxKb, candDzKb) > 0.001) {
                                    dxKb = candDxKb;
                                    dzKb = candDzKb;
                                }
                            }
                            const magKb = Math.hypot(dxKb, dzKb) || 1;
                            const f3Kb = force > 25 ? Math.min(28, Math.max(4, force / 32)) : Math.max(2, force);
                            targetObj._burstImpulse3D = {
                                x: (dxKb / magKb) * f3Kb,
                                y: 0,
                                z: (dzKb / magKb) * f3Kb,
                            };
                            targetObj.vy3D = Math.max(targetObj.vy3D || 0, Math.min(11, Math.max(4.5, f3Kb * 0.55)));
                            targetObj.grounded3D = false;
                            targetObj.grounded = false;
                            const hasGrav3DKb = targetObj.behaviors?.some(b =>
                                ['Player3D', 'PlatformerCharacter', 'Physics3D', 'Physics', 'Boss3D', 'Boss'].includes(b.name)
                            );
                            if (!hasGrav3DKb) {
                                targetObj._knockbackFloorY3D = Math.min(
                                    typeof targetObj._knockbackFloorY3D === 'number' ? targetObj._knockbackFloorY3D : pTKb.y,
                                    pTKb.y
                                );
                                targetObj._knockbackGravityUntil3D = performance.now() + 950;
                            }
                        } else {
                            const tcxKb = (targetObj.x || 0) + (targetObj.width || 0) / 2;
                            const tcyKb = (targetObj.y || 0) + (targetObj.height || 0) / 2;
                            let dxKb2 = targetObj.direction === 'left' ? 1 : -1;
                            let dyKb2 = -0.35;
                            const sourceObjKb = sourceName === 'Self'
                                ? self
                                : (sourceName ? gameObjects.find(o => o.name === sourceName) : null);
                            if (sourceObjKb && sourceObjKb.id !== targetObj.id) {
                                const scxKb = (sourceObjKb.x || 0) + (sourceObjKb.width || 0) / 2;
                                const scyKb = (sourceObjKb.y || 0) + (sourceObjKb.height || 0) / 2;
                                const candDx2 = tcxKb - scxKb;
                                const candDy2 = tcyKb - scyKb;
                                if (Math.hypot(candDx2, candDy2) > 0.5) {
                                    dxKb2 = candDx2;
                                    dyKb2 = candDy2;
                                }
                            }
                            const magKb2 = Math.hypot(dxKb2, dyKb2) || 1;
                            let nxKb2 = dxKb2 / magKb2;
                            const nyKb2 = dyKb2 / magKb2;
                            const hasGravity2DKb = targetObj.behaviors?.some(b =>
                                ['PlatformerCharacter', 'Physics', 'Boss'].includes(b.name)
                            );
                            if (hasGravity2DKb) {
                                if (Math.abs(nxKb2) < 0.35) {
                                    const fallbackSignKb = nxKb2 !== 0 ? Math.sign(nxKb2) : (targetObj.direction === 'left' ? 1 : -1);
                                    nxKb2 = fallbackSignKb * 0.75;
                                }
                                targetObj.rpgKnockbackVx = nxKb2 * force;
                                targetObj.rpgKnockbackVy = 0;
                                const hopVyKb = nyKb2 * force < -100 ? nyKb2 * force : -Math.max(180, force * 0.55);
                                targetObj.vy = Math.min(targetObj.vy || 0, hopVyKb);
                                targetObj.grounded = false;
                            } else {
                                targetObj.rpgKnockbackVx = nxKb2 * force;
                                targetObj.rpgKnockbackVy = nyKb2 * force;
                            }
                        }
                    }
                    break;
                case 'Attack':
                    if (targetObj) {
                        try {
                            if (typeof AudioContext !== 'undefined' || typeof webkitAudioContext !== 'undefined') {
                                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                                if (ctx.state === 'suspended') ctx.resume();
                                const osc = ctx.createOscillator();
                                const gain = ctx.createGain();
                                osc.connect(gain);
                                gain.connect(ctx.destination);
                                osc.type = 'triangle';
                                osc.frequency.setValueAtTime(120, ctx.currentTime);
                                osc.frequency.exponentialRampToValueAtTime(500, ctx.currentTime + 0.08);
                                gain.gain.setValueAtTime(0.2, ctx.currentTime);
                                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.08);
                                osc.start();
                                osc.stop(ctx.currentTime + 0.08);
                            }
                        } catch (e) {}

                        targetObj.attackEndTime = Date.now() + 150;

                        const damageVal = params?.damage !== undefined ? Number(params.damage) : 15;
                        const attackP3 = getObject3DPosition(targetObj);
                        const attackR3 = getObject3DRotation(targetObj);
                        const attackBox = {
                            id: Date.now() + Math.random(),
                            name: 'AttackBox',
                            x: targetObj.x + (targetObj.direction === 'left' ? -35 : targetObj.width + 5),
                            y: targetObj.y + (targetObj.height * 0.1),
                            width: 35,
                            height: targetObj.height * 0.8,
                            shape3D: 'box',
                            position3D: isCurrentScene3D ? { x: attackP3.x + Math.sin(attackR3.y) * 1.1, y: attackP3.y + 0.3, z: attackP3.z + Math.cos(attackR3.y) * 1.1 } : undefined,
                            scale3D: isCurrentScene3D ? { x: 1.0, y: 1.0, z: 1.0 } : undefined,
                            isProjectile: true,
                            projectileLifetime: 0.15,
                            behaviors: [],
                            color: '#ffffff',
                            opacity: 0.6,
                            zIndex: 10,
                            stats: { hp: 1, maxHp: 1, attack: damageVal }
                        };
                        gameObjects.push(attackBox);
                    }
                    break;
                case 'Shoot':
                    if (targetObj) {
                        try {
                            if (typeof AudioContext !== 'undefined' || typeof webkitAudioContext !== 'undefined') {
                                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                                if (ctx.state === 'suspended') ctx.resume();
                                const osc = ctx.createOscillator();
                                const gain = ctx.createGain();
                                osc.connect(gain);
                                gain.connect(ctx.destination);
                                osc.type = 'sawtooth';
                                osc.frequency.setValueAtTime(400, ctx.currentTime);
                                osc.frequency.exponentialRampToValueAtTime(100, ctx.currentTime + 0.12);
                                gain.gain.setValueAtTime(0.15, ctx.currentTime);
                                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
                                osc.start();
                                osc.stop(ctx.currentTime + 0.12);
                            }
                        } catch (e) {}

                        targetObj.attackEndTime = Date.now() + 100;

                        const bSpeed = Number(params?.speed || 400);
                        const bDamage = Number(params?.damage || 15);
                        const bDir = targetObj.direction === 'left' ? -1 : 1;
                        const shP3 = getObject3DPosition(targetObj);
                        const shR3 = getObject3DRotation(targetObj);
                        const bSpeed3 = Math.max(4, bSpeed / 30);

                        const bulletBox = {
                            id: Date.now() + Math.random(),
                            name: 'Bullet',
                            x: targetObj.x + (bDir === -1 ? -15 : targetObj.width + 5),
                            y: targetObj.y + targetObj.height / 2 - 4,
                            width: 12,
                            height: 6,
                            shape3D: 'sphere',
                            position3D: isCurrentScene3D ? { x: shP3.x + Math.sin(shR3.y) * 0.9, y: shP3.y + 0.4, z: shP3.z + Math.cos(shR3.y) * 0.9 } : undefined,
                            scale3D: isCurrentScene3D ? { x: 0.35, y: 0.35, z: 0.35 } : undefined,
                            vx3D: isCurrentScene3D ? Math.sin(shR3.y) * bSpeed3 : undefined,
                            vz3D: isCurrentScene3D ? Math.cos(shR3.y) * bSpeed3 : undefined,
                            vy3D: 0,
                            isProjectile: true,
                            projectileLifetime: 3.0,
                            vx: bDir * bSpeed,
                            vy: 0,
                            color: params?.color || '#ffff00',
                            opacity: 0.9,
                            zIndex: 12,
                            stats: { hp: 1, maxHp: 1, attack: bDamage }
                        };
                        gameObjects.push(bulletBox);
                    }
                    break;
                case 'CreatePlayers':
                    {
                        const pCount = Math.max(2, Math.min(8, Number(params?.count || params?.value || 2)));
                        playerMaxCount = Math.max(playerMaxCount, pCount);
                        const mainPlayer = gameObjects.find(obj => 
                            obj.behaviors?.some(b => b.name === 'PlatformerCharacter' || b.name === 'TopDownRPGMovement' || b.name === 'Player3D')
                        );
                        if (mainPlayer) {
                            if (!getObjectPlayerNumber(mainPlayer)) mainPlayer.playerNumber = 1;
                            joinedPlayers[1] = true;
                            const rootName = mainPlayer.name.split('_Player')[0];
                            const existingClones = gameObjects.filter(obj => 
                                obj.id !== mainPlayer.id && obj.name.startsWith(rootName + '_Player')
                            );
                            if (existingClones.length + 1 !== pCount) {
                                gameObjects = gameObjects.filter(obj => 
                                    obj.id === mainPlayer.id || !obj.name.startsWith(rootName + '_Player')
                                );
                                for (let i = 1; i < pCount; i++) {
                                    const slot = i + 1;
                                    const clone = JSON.parse(JSON.stringify(mainPlayer));
                                    clone.id = Date.now() + Math.random() + i;
                                    clone.name = rootName + '_Player' + slot;
                                    clone.playerNumber = slot;
                                    clone.visible = true;
                                    clone.x = mainPlayer.x + i * ((mainPlayer.width || 48) + 12);
                                    if (isCurrentScene3D && clone.position3D) {
                                        clone.position3D.x += i * 1.5;
                                    }
                                    gameObjects.push(clone);
                                    joinedPlayers[slot] = true;
                                    if (!frameJoinedSlots.includes(slot)) frameJoinedSlots.push(slot);
                                }
                            }
                            framePlayerJoined = true;
                            renderMultiplayerHudDOM();
                        }
                    }
                    break;
                case 'DisconnectPlayers':
                    {
                        const mainPlayer = gameObjects.find(obj => 
                            obj.behaviors?.some(b => b.name === 'PlatformerCharacter' || b.name === 'TopDownRPGMovement' || b.name === 'Player3D')
                        );
                        if (mainPlayer) {
                            const rootName = mainPlayer.name.split('_Player')[0];
                            gameObjects = gameObjects.filter(obj => 
                                obj.id === mainPlayer.id || !obj.name.startsWith(rootName + '_Player')
                            );
                            for (let s = 2; s <= 8; s++) {
                                if (joinedPlayers[s]) {
                                    joinedPlayers[s] = false;
                                    if (!frameLeftSlots.includes(s)) frameLeftSlots.push(s);
                                }
                            }
                            framePlayerLeft = true;
                            renderMultiplayerHudDOM();
                        }
                    }
                    break;
                case 'SetPlayerControls': {
                    const slot = Math.max(1, Math.min(8, Number(params?.playerSlot || 1)));
                    const preset = params?.controlPreset || 'custom';
                    const scheme = {
                        preset,
                        left: params?.leftKey !== undefined ? String(params.leftKey).toLowerCase() : undefined,
                        right: params?.rightKey !== undefined ? String(params.rightKey).toLowerCase() : undefined,
                        up: params?.upKey !== undefined ? String(params.upKey).toLowerCase() : undefined,
                        down: params?.downKey !== undefined ? String(params.downKey).toLowerCase() : undefined,
                        jump: params?.jumpKey !== undefined ? String(params.jumpKey).toLowerCase() : undefined,
                        attack: params?.attackKey !== undefined ? String(params.attackKey).toLowerCase() : undefined,
                        run: params?.runKey !== undefined ? String(params.runKey).toLowerCase() : undefined
                    };
                    playerControlOverrides[slot] = { ...(playerControlOverrides[slot] || {}), ...scheme };
                    gameObjects.forEach(o => {
                        if (getObjectPlayerNumber(o) === slot) {
                            o.playerControls = { ...(o.playerControls || {}), ...scheme };
                        }
                    });
                    break;
                }
                case 'ShowPlayerSelectScreen': {
                    const slot = Math.max(1, Math.min(8, Number(params?.playerSlot || 1)));
                    const promptText = String(params?.prompt || ('Elige tu personaje (Player ' + slot + ')'));
                    showPlayerSelectModalDOM(slot, promptText);
                    break;
                }
                case 'JoinPlayerSlot': {
                    const slot = Math.max(1, Math.min(8, Number(params?.playerSlot || 1)));
                    const tplName = params?.templateObjectName ? String(params.templateObjectName).trim() : '';
                    joinPlayerSlot(slot, tplName || undefined);
                    break;
                }
                case 'LeavePlayerSlot': {
                    const slot = Math.max(1, Math.min(8, Number(params?.playerSlot || 1)));
                    leavePlayerSlot(slot);
                    break;
                }
                case 'SetPlayerWindowsMode': {
                    playerWindowsEnabled = params?.enabled !== false && params?.enabled !== 'false';
                    if (params?.maxPlayers !== undefined && params?.maxPlayers !== '') {
                        playerMaxCount = Math.max(1, Math.min(8, Number(params.maxPlayers) || 4));
                    }
                    if (!playerWindowsEnabled) {
                        pendingSelectSlots = {};
                        pendingSelectPrompts = {};
                        hidePlayerSelectModalDOM();
                    } else {
                        focusedPlayerSlot = getEffectiveFocusedSlot();
                    }
                    lastViewportSig = '';
                    renderMultiplayerHudDOM();
                    break;
                }
                case 'ShowDialogue':
                    if (params?.dialogueText) {
                        const onCompActs = action.onCompleteActions;
                        showDialogue(params.dialogueText, () => {
                            if (Array.isArray(onCompActs) && onCompActs.length > 0) {
                                executeActionsSequential(onCompActs, self, false, 0, false, undefined, 'dialogue-complete-' + Date.now());
                            }
                        });
                    }
                    break;
                case 'SetQuestState':
                    if (params?.questId && params?.questState) gameVariables['quest_' + params.questId] = params.questState;
                    break;
                case 'ForceJump':
                    if (targetObj && params?.jumpForce != null) {
                        const jfNum = Number(params.jumpForce);
                        if (isCurrentScene3D) {
                            targetObj.vy3D = jfNum > 25 ? jfNum / 45 : jfNum;
                            targetObj.grounded3D = false;
                            targetObj.grounded = false;
                        } else if (targetObj.behaviors?.some(b => ['PlatformerCharacter', 'Physics'].includes(b.name))) {
                            targetObj.vy = -jfNum;
                            targetObj.grounded = false;
                        }
                    }
                    break;
                case 'TriggerAttack':
                    if (targetObj) {
                        frameAttacks.push({ name: targetObj.name, id: targetObj.id });
                    }
                    break;
                case 'SaveGame': {
                    const slot = String(params?.slot || '1').trim() || '1';
                    try {
                        const joyBase = document.getElementById('joystick-base');
                        const joystickEnabled = joyBase ? (joyBase.style.display !== 'none') : false;
                        const activePosesSerialized = (typeof activePoseAnimations !== 'undefined')
                            ? Array.from(activePoseAnimations.entries()).map(([id, p]) => ({
                                id,
                                poseAnimation: p.poseAnimation,
                                loop: p.loop,
                                speed: p.speed,
                                elapsedMs: performance.now() - (p.startTime || performance.now())
                            }))
                            : [];
                        const savedCam3D = (typeof camera3DRuntime !== 'undefined' && camera3DRuntime) ? {
                            mode: camera3DRuntime.mode,
                            offset: camera3DRuntime.offset,
                            targetObjectName: camera3DRuntime.targetObjectName,
                            fogEnabled: camera3DRuntime.fogEnabled,
                            fogColor: camera3DRuntime.fogColor,
                            fogDensity: camera3DRuntime.fogDensity,
                            ambientIntensity: camera3DRuntime.ambientIntensity,
                            sunIntensity: camera3DRuntime.sunIntensity,
                            sunColor: camera3DRuntime.sunColor,
                            skyboxImageUrl: camera3DRuntime.skyboxImageUrl || '',
                            movementEnabled: camera3DRuntime.movementEnabled !== false,
                            rightStickEnabled: camera3DRuntime.rightStickEnabled === true,
                            rightStickSensitivity: camera3DRuntime.rightStickSensitivity ?? 2.4,
                            yaw: camera3DRuntime.yaw,
                            pitch: camera3DRuntime.pitch,
                            fpPitch: camera3DRuntime.fpPitch,
                            distance: camera3DRuntime.distance
                        } : null;
                        const jsonStr = safeSerialize({
                            sceneName: currentScene?.name,
                            sceneId: currentScene?.id,
                            backgroundColor: runtimeBackgroundColor,
                            gameObjects,
                            gameVariables,
                            camera,
                            camera3DRuntime: savedCam3D,
                            selectedPlayerId,
                            joystickEnabled,
                            sceneElapsedMs,
                            activePoseAnimations: activePosesSerialized
                        });
                        memorySaveSlots.set('return-2d-save-slot-' + slot, jsonStr);
                        try {
                            localStorage.setItem('return-2d-save-slot-' + slot, jsonStr);
                        } catch (lsErr) {
                            console.warn('LocalStorage save failed, using memory slot fallback:', lsErr);
                        }
                    } catch (e) { console.error('Error saving game:', e); }
                    break;
                }
                case 'LoadGame': {
                    const slot = String(params?.slot || '1').trim() || '1';
                    try {
                        let rawSaved = null;
                        try {
                            rawSaved = localStorage.getItem('return-2d-save-slot-' + slot);
                        } catch (lsErr) {
                            console.warn('LocalStorage read failed, checking memory slot:', lsErr);
                        }
                        if (!rawSaved && memorySaveSlots.has('return-2d-save-slot-' + slot)) {
                            rawSaved = memorySaveSlots.get('return-2d-save-slot-' + slot);
                        }
                        const saved = rawSaved ? JSON.parse(rawSaved) : null;
                        if (saved) {
                            loadSceneByName(saved.sceneName || saved.sceneId || currentScene?.name, saved);
                            if (saved.joystickEnabled !== undefined) {
                                const joyBase = document.getElementById('joystick-base');
                                if (joyBase) {
                                    joyBase.style.display = saved.joystickEnabled ? 'block' : 'none';
                                }
                            }
                        }
                    } catch(e) { console.error('Error loading game:', e); }
                    break;
                }
                case 'SetCameraZoom':
                    if (params?.zoomLevel) {
                        camera.zoom = Math.max(0.1, Number(params.zoomLevel));
                        if (isCurrentScene3D) {
                            camera3DRuntime.distance = Math.max(2.5, Math.min(35, 9 / camera.zoom));
                        }
                    }
                    break;
                case 'StartTimer':
                    if (params?.timerName && params?.duration != null) {
                        timers.set(params.timerName, { startTime: performance.now(), duration: Number(params.duration) * 1000 });
                    }
                    break;
                case 'StopTimer':
                    if (params?.timerName) {
                        timers.delete(params.timerName);
                    }
                    break;
                case 'SetJoystickEnabled': {
                    const rawVal = params?.enabled !== undefined ? params.enabled : params?.valueBoolean;
                    const isEnabled = rawVal === true || rawVal === 'true' || rawVal === undefined;
                    const joystickBase = document.getElementById('joystick-base');
                    if (joystickBase) {
                        joystickBase.style.display = isEnabled ? 'block' : 'none';
                    }
                    if (!isEnabled) {
                        resetJoystick();
                    }
                    break;
                }
                case 'EnableBehavior': {
                    if (targetObj && (targetObj.behaviors || targetObj._originalBehaviors) && params?.behaviorName) {
                        const origBehavs = targetObj._originalBehaviors || targetObj.behaviors || [];
                        origBehavs.forEach(b => {
                            if (b.name === params.behaviorName) {
                                b.disabled = false;
                            }
                        });
                    }
                    break;
                }
                case 'DisableBehavior': {
                    if (targetObj && (targetObj.behaviors || targetObj._originalBehaviors) && params?.behaviorName) {
                        const origBehavs = targetObj._originalBehaviors || targetObj.behaviors || [];
                        origBehavs.forEach(b => {
                            if (b.name === params.behaviorName) {
                                b.disabled = true;
                            }
                        });
                    }
                    break;
                }
                case 'SetSkin':
                    if (targetObj) {
                        let url = params?.imageUrl;
                        if (params?.assetId) {
                            const asset = (window.projectData?.assets || []).find(a => a.id === params.assetId);
                            if (asset) url = asset.url;
                        }
                        if (url) {
                            targetObj.imageUrl = url;
                        }
                        if (params?.color) {
                            targetObj.color = params.color;
                        }
                    }
                    break;
                case 'SetPlayerSkin': {
                    const playerObj = gameObjects.find(o => 
                        !o.isUI && 
                        (
                            (o.behaviors || []).some(b => ['PlatformerCharacter', 'TopDownRPGMovement', 'Player3D'].includes(b.name)) ||
                            ['player', 'jugador', 'jugador_1', 'player_1'].includes(o.name.toLowerCase())
                        )
                    );
                    const targetToUse = playerObj || targetObj;
                    if (targetToUse) {
                        let url = params?.imageUrl;
                        if (params?.assetId) {
                            const asset = (window.projectData?.assets || []).find(a => a.id === params.assetId);
                            if (asset) url = asset.url;
                        }
                        if (url) {
                            targetToUse.imageUrl = url;
                        }
                        if (params?.color) {
                            targetToUse.color = params.color;
                        }
                    }
                    break;
                }
                case 'SetPosition3D':
                    if (targetObj) {
                        var pSet = getObject3DPosition(targetObj);
                        targetObj.position3D = { x: params?.x3d !== undefined && params?.x3d !== '' ? Number(params.x3d) : pSet.x, y: params?.y3d !== undefined && params?.y3d !== '' ? Number(params.y3d) : pSet.y, z: params?.z3d !== undefined && params?.z3d !== '' ? Number(params.z3d) : pSet.z };
                        targetObj._moved3DThisFrame = true;
                        targetObj._mutatedBy3DAction = true;
                        sync3DTo2D(targetObj);
                    }
                    break;
                case 'Move3D':
                    if (targetObj) {
                        var pMov = getObject3DPosition(targetObj);
                        var multMov = isContinuous ? deltaTime : 1;
                        targetObj.position3D = { x: pMov.x + Number(params?.dx || 0) * multMov, y: pMov.y + Number(params?.dy || 0) * multMov, z: pMov.z + Number(params?.dz || 0) * multMov };
                        targetObj._moved3DThisFrame = true;
                        targetObj._mutatedBy3DAction = true;
                        sync3DTo2D(targetObj);
                    }
                    break;
                case 'Rotate3D':
                    if (targetObj) {
                        var rCur = getObject3DRotation(targetObj);
                        var multR3 = isContinuous ? deltaTime : 1;
                        var nextR3 = { x: rCur.x + (((Number(params?.rx || 0)) * Math.PI) / 180) * multR3, y: rCur.y + (((Number(params?.ry || 0)) * Math.PI) / 180) * multR3, z: rCur.z + (((Number(params?.rz || 0)) * Math.PI) / 180) * multR3 };
                        targetObj.rotation3D = nextR3;
                        targetObj.rotation = (nextR3.y * 180) / Math.PI;
                        targetObj._mutatedBy3DAction = true;
                    }
                    break;
                case 'RotateContinuously3D':
                    if (targetObj) {
                        var ax3 = (params?.axis3d === 'x' || params?.axis3d === 'z') ? params.axis3d : 'y';
                        var radSpd = (Number(params?.speed ?? 90) * Math.PI) / 180;
                        var curRs3 = targetObj.rotationSpeed3D || { x: 0, y: 0, z: 0 };
                        targetObj.rotationSpeed3D = { x: ax3 === 'x' ? radSpd : (curRs3.x || 0), y: ax3 === 'y' ? radSpd : (curRs3.y || 0), z: ax3 === 'z' ? radSpd : (curRs3.z || 0) };
                        targetObj._mutatedBy3DAction = true;
                    }
                    break;
                case 'Scale3D':
                    if (targetObj) {
                        var dScl3 = getObject3DDimensions(targetObj);
                        targetObj.scale3D = {
                            x: (params?.sx != null && params?.sx !== '') ? Math.max(0.05, Number(params.sx)) : dScl3.w,
                            y: (params?.sy != null && params?.sy !== '') ? Math.max(0.05, Number(params.sy)) : dScl3.h,
                            z: (params?.sz != null && params?.sz !== '') ? Math.max(0.05, Number(params.sz)) : dScl3.d
                        };
                        targetObj._mutatedBy3DAction = true;
                    }
                    break;
                case 'ForceJump3D':
                    if (targetObj) {
                        targetObj.vy3D = Number(params?.jumpForce ?? 7);
                        targetObj.grounded3D = false;
                        targetObj.grounded = false;
                        targetObj._mutatedBy3DAction = true;
                    }
                    break;
                case 'ApplyImpulse3D':
                    if (targetObj && params) {
                        const ix = parseNumericValue(params.ix ?? 0) ?? 0;
                        const iy = parseNumericValue(params.iy ?? 0) ?? 0;
                        const iz = parseNumericValue(params.iz ?? 0) ?? 0;
                        const hasGrav = Boolean(targetObj.behaviors?.some(b =>
                            ['Player3D', 'PlatformerCharacter', 'Physics3D', 'Physics', 'Boss3D', 'Boss'].includes(b.name)
                        ));
                        if (isContinuous) {
                            const prevLoop = targetObj._pendingLoopImpulse3D || { x: 0, y: 0, z: 0 };
                            targetObj._pendingLoopImpulse3D = {
                                x: prevLoop.x + ix,
                                y: prevLoop.y + iy,
                                z: prevLoop.z + iz
                            };
                            const burst = targetObj._burstImpulse3D;
                            if (burst) {
                                if (ix !== 0 && burst.x * ix < 0) burst.x = 0;
                                if (iy !== 0 && burst.y * iy < 0) burst.y = 0;
                                if (iz !== 0 && burst.z * iz < 0) burst.z = 0;
                            }
                            if (iy > 0) {
                                targetObj.grounded3D = false;
                                targetObj.grounded = false;
                            }
                        } else {
                            const burst = targetObj._burstImpulse3D || { x: 0, y: 0, z: 0 };
                            if (ix !== 0) burst.x = (burst.x * ix < 0) ? ix : (burst.x + ix);
                            if (iz !== 0) burst.z = (burst.z * iz < 0) ? iz : (burst.z + iz);
                            if (hasGrav) {
                                if (iy !== 0) {
                                    targetObj.vy3D = ((targetObj.vy3D || 0) * iy < 0) ? iy : ((targetObj.vy3D || 0) + iy);
                                    if (iy > 0) {
                                        targetObj.grounded3D = false;
                                        targetObj.grounded = false;
                                    }
                                }
                            } else if (iy !== 0) {
                                burst.y = (burst.y * iy < 0) ? iy : (burst.y + iy);
                                if (iy > 0) {
                                    targetObj.grounded3D = false;
                                    targetObj.grounded = false;
                                }
                            }
                            targetObj._burstImpulse3D = burst;
                        }
                        targetObj._mutatedBy3DAction = true;
                    }
                    break;
                case 'SetModel3D':
                    if (targetObj && (params?.modelUrl || params?.url || params?.value)) {
                        var urlM = String(params.modelUrl || params.url || params.value);
                        targetObj.modelUrl = urlM;
                        if (typeof preloadExportedGLTFs === 'function') {
                            preloadExportedGLTFs([urlM]);
                        }
                        targetObj._mutatedBy3DAction = true;
                    }
                    break;
                case 'SetShape3D':
                    if (targetObj && params?.shape3D) targetObj.shape3D = params.shape3D;
                    break;
                case 'SetColor3D':
                    if (targetObj) {
                        if (params?.color) targetObj.color = params.color;
                        if (params?.emissiveColor) targetObj.emissive3D = params.emissiveColor;
                        if (params?.emissiveIntensity !== undefined && params?.emissiveIntensity !== '') targetObj.emissiveIntensity3D = Number(params.emissiveIntensity);
                    }
                    break;
                case 'SetCamera3DMode':
                    if (params?.cameraMode) camera3DRuntime.mode = params.cameraMode;
                    if (params?.targetObjectName) camera3DRuntime.targetObjectName = params.targetObjectName;
                    break;
                case 'SetCamera3DOffset':
                    camera3DRuntime.offset = {
                        x: (params?.cx != null && params?.cx !== '') ? Number(params.cx) : (camera3DRuntime.offset?.x || 0),
                        y: (params?.cy != null && params?.cy !== '') ? Number(params.cy) : (camera3DRuntime.offset?.y ?? 5),
                        z: (params?.cz != null && params?.cz !== '') ? Number(params.cz) : (camera3DRuntime.offset?.z ?? 9)
                    };
                    break;
                case 'SetCamera3DMovement':
                    camera3DRuntime.movementEnabled = (params?.enabled !== false && params?.enabled !== 'false');
                    if (typeof threeEngine !== 'undefined' && threeEngine && threeEngine.controls) {
                        threeEngine.controls.enabled = (resolveCam3DMode() === 'freeOrbit') && (camera3DRuntime.movementEnabled !== false);
                    }
                    break;
                case 'LookAtObject3D':
                    if (targetObj && params?.targetObjectName) {
                        var tLook = gameObjects.find(function(o) { return o.name === params.targetObjectName; });
                        if (tLook) {
                            var lookMap3D = new Map(gameObjects.map(function(o) { return [o.id, o]; }));
                            var pSrc = getWorldTransform3DRuntime(targetObj, lookMap3D).pos;
                            var pDst = getWorldTransform3DRuntime(tLook, lookMap3D).pos;
                            if (!targetObj.rotation3D) targetObj.rotation3D = { x: 0, y: 0, z: 0 };
                            targetObj.rotation3D.y = Math.atan2(pDst.x - pSrc.x, pDst.z - pSrc.z);
                            targetObj.rotation = (targetObj.rotation3D.y * 180) / Math.PI;
                            targetObj._mutatedBy3DAction = true;
                        }
                    }
                    break;
                case 'MoveTowards3D':
                    if (targetObj && params?.targetObjectName) {
                        var tChase = gameObjects.find(function(o) { return o.name === params.targetObjectName; });
                        if (tChase) {
                            var chaseMap3D = new Map(gameObjects.map(function(o) { return [o.id, o]; }));
                            var pFrom = getWorldTransform3DRuntime(targetObj, chaseMap3D).pos;
                            var pTo = getWorldTransform3DRuntime(tChase, chaseMap3D).pos;
                            var dx3 = pTo.x - pFrom.x, dz3 = pTo.z - pFrom.z, dist3 = Math.hypot(dx3, dz3);
                            if (dist3 > 0.15) {
                                var spd3 = Number(params?.speed ?? 3.5);
                                var stepM3 = isContinuous ? spd3 * deltaTime : Math.min(dist3, spd3 * 0.25);
                                var nextWx = pFrom.x + (dx3 / dist3) * stepM3;
                                var nextWz = pFrom.z + (dz3 / dist3) * stepM3;
                                if (targetObj.parentId && chaseMap3D.has(targetObj.parentId)) {
                                    var parM = getWorldMatrix34Runtime(chaseMap3D.get(targetObj.parentId), chaseMap3D);
                                    var invParM = invertRigidMat34Runtime(parM);
                                    var curLocalP = getObjPos3DFallback(targetObj);
                                    var desiredW = composeEulerXYZMat34Runtime(nextWx, pFrom.y, nextWz, 0, 0, 0);
                                    var nextLocalM = mulMat34Runtime(invParM, desiredW);
                                    targetObj.position3D = { x: nextLocalM[3], y: curLocalP.y, z: nextLocalM[11] };
                                } else {
                                    targetObj.position3D = { x: nextWx, y: pFrom.y, z: nextWz };
                                }
                                if (!targetObj.rotation3D) targetObj.rotation3D = { x: 0, y: 0, z: 0 };
                                targetObj.rotation3D.y = Math.atan2(dx3, dz3);
                                targetObj.rotation = (targetObj.rotation3D.y * 180) / Math.PI;
                                targetObj._moved3DThisFrame = true;
                                targetObj._mutatedBy3DAction = true;
                                sync3DTo2D(targetObj);
                            }
                        }
                    }
                    break;
                case 'CreateObject3D':
                    if (params?.templateObjectName) {
                        var tmpl3 = allScenes.flatMap(function(s) { return s.gameObjects || []; }).find(function(o) { return o.name === params.templateObjectName; }) || (globalObjects || []).find(function(o) { return o.name === params.templateObjectName; }) || gameObjects.find(function(o) { return o.name === params.templateObjectName; });
                        if (tmpl3) {
                            var spawned3 = instantiateGlobalObjectExport(tmpl3, {
                                parentId: null,
                                position3D: { x: Number(params?.x3d ?? 0), y: Number(params?.y3d ?? 0), z: Number(params?.z3d ?? 0) }
                            }, true);
                            spawned3.allObjects.forEach(function(o) { gameObjects.push(o); });
                        }
                    }
                    break;
                case 'Shoot3D':
                    if (targetObj) {
                        try {
                            if (typeof AudioContext !== 'undefined' || typeof webkitAudioContext !== 'undefined') {
                                const ctxSh = new (window.AudioContext || window.webkitAudioContext)();
                                if (ctxSh.state === 'suspended') ctxSh.resume();
                                const oscSh = ctxSh.createOscillator();
                                const gainSh = ctxSh.createGain();
                                oscSh.connect(gainSh);
                                gainSh.connect(ctxSh.destination);
                                oscSh.type = 'sawtooth';
                                oscSh.frequency.setValueAtTime(400, ctxSh.currentTime);
                                oscSh.frequency.exponentialRampToValueAtTime(100, ctxSh.currentTime + 0.12);
                                gainSh.gain.setValueAtTime(0.15, ctxSh.currentTime);
                                gainSh.gain.exponentialRampToValueAtTime(0.01, ctxSh.currentTime + 0.12);
                                oscSh.start();
                                oscSh.stop(ctxSh.currentTime + 0.12);
                            }
                        } catch (eSh) {}
                        var pSh = getObject3DPosition(targetObj), rSh = getObject3DRotation(targetObj);
                        var shSpd = Number(params?.speed ?? 15);
                        var shDmg = Number(params?.damage ?? 20);
                        var bullet3D = {
                            id: Date.now() + Math.random(),
                            name: 'Bullet',
                            shape3D: 'sphere',
                            x: targetObj.x, y: targetObj.y, width: 16, height: 16, zIndex: 15,
                            color: params?.color || '#facc15',
                            emissive3D: params?.color || '#facc15',
                            emissiveIntensity3D: 0.8,
                            position3D: { x: pSh.x + Math.sin(rSh.y) * 0.9, y: pSh.y + 0.8, z: pSh.z + Math.cos(rSh.y) * 0.9 },
                            scale3D: { x: 0.35, y: 0.35, z: 0.35 },
                            vx3D: Math.sin(rSh.y) * shSpd, vy3D: 0, vz3D: Math.cos(rSh.y) * shSpd,
                            isProjectile: true, projectileLifetime: 3.0,
                            stats: { hp: 1, maxHp: 1, attack: shDmg }
                        };
                        sync3DTo2D(bullet3D);
                        gameObjects.push(bullet3D);
                    }
                    break;
                case 'SetLight3D':
                    if (targetObj && params) {
                        if (params.intensity != null && params.intensity !== '') targetObj.lightIntensity3D = Number(params.intensity);
                        if (params.distance != null && params.distance !== '') targetObj.lightDistance3D = Number(params.distance);
                        if (params.color) targetObj.color = params.color;
                    } else if (params) {
                        if (params.intensity != null && params.intensity !== '') {
                            camera3DRuntime.ambientIntensity = Number(params.intensity);
                            camera3DRuntime.sunIntensity = Number(params.intensity);
                        }
                        if (params.color) camera3DRuntime.sunColor = params.color;
                    }
                    break;
                case 'SetFog3D':
                    camera3DRuntime.fogEnabled = params?.enabled !== false && params?.enabled !== 'false';
                    if (params?.color) camera3DRuntime.fogColor = params.color;
                    if (params?.density != null && params?.density !== '') camera3DRuntime.fogDensity = Number(params.density);
                    break;
                case 'SetSkybox3D': {
                    let skyUrl = params?.imageUrl || '';
                    if (!skyUrl && params?.assetId) {
                        const assetSky = (window.projectData?.assets || []).find(a => a.id === params.assetId);
                        if (assetSky) skyUrl = assetSky.url;
                    }
                    camera3DRuntime.skyboxImageUrl = skyUrl || '';
                    break;
                }
            }
        };

        const executeAction = (action, self, isContinuous = false, deltaTime = 0, forceRestart = false, pickedObjects = undefined) => {
            if (!action.object || action.object === 'System' || action.object === 'Camera' || action.object === 'Self' || (self && action.object === self.name)) {
                executeActionSingle(action, self, undefined, isContinuous, deltaTime, forceRestart);
                return;
            }
            
            let targetInstances = pickedObjects && pickedObjects[action.object] ? pickedObjects[action.object] : undefined;
            
            if (!targetInstances || targetInstances.length === 0) {
                targetInstances = gameObjects.filter(o => o.name === action.object || String(o.id) === action.object);
            }
            
            if (targetInstances.length > 0) {
                targetInstances.forEach(inst => {
                    executeActionSingle(action, self, inst, isContinuous, deltaTime, forceRestart);
                });
            } else {
                executeActionSingle(action, self, undefined, isContinuous, deltaTime, forceRestart);
            }
        };

        const sequenceStates = new Map();
        const CONTINUOUS_WAIT_PHASE_ACTIONS = new Set([
            'Move3D', 'MoveTowards3D', 'Rotate3D', 'LookAtObject3D', 'ApplyImpulse3D',
            'MoveObject', 'RotateObject', 'ScaleObject', 'FollowObject', 'MoveInDirection'
        ]);

        const compileSequencePhases = (actionsList) => {
            const phases = [];
            let pendingActions = [];
            const sigParts = [];

            for (let i = 0; i < actionsList.length; i++) {
                const act = actionsList[i];
                if (act.action === 'Wait') {
                    const rawDur = (act.params && act.params.duration !== undefined && act.params.duration !== '') ? Number(act.params.duration) : 1;
                    const secs = Math.max(0, isFinite(rawDur) ? rawDur : 1);
                    sigParts.push('W:' + secs);
                    if (pendingActions.length === 0 && phases.length > 0) {
                        phases[phases.length - 1].waitSeconds += secs;
                    } else {
                        phases.push({ actions: pendingActions, waitSeconds: secs });
                        pendingActions = [];
                    }
                } else {
                    sigParts.push((act.action || '') + ':' + (act.object || ''));
                    pendingActions.push(act);
                }
            }
            if (pendingActions.length > 0) {
                phases.push({ actions: pendingActions, waitSeconds: 0 });
            }
            return { phases: phases, signature: sigParts.join('|') };
        };

        const advanceSequenceState = (key, state, deltaTime) => {
            if (!state.phases.length) {
                sequenceStates.delete(key);
                return;
            }

            let dtLeft = Math.max(0, deltaTime);
            let safety = state.phases.length + 4;
            let ranZeroDt = false;

            while (safety-- > 0) {
                const phase = state.phases[state.phaseIndex];
                if (!phase) {
                    sequenceStates.delete(key);
                    return;
                }

                if (!state.enteredPhase) {
                    state.enteredPhase = true;
                    for (let ai = 0; ai < phase.actions.length; ai++) {
                        const act = phase.actions[ai];
                        if (!state.isContinuous || !CONTINUOUS_WAIT_PHASE_ACTIONS.has(act.action)) {
                            executeAction(act, state.self, false, 0, false, state.pickedObjects);
                            if (sceneChangeRequested) {
                                sceneChangeRequested = false;
                                sequenceStates.delete(key);
                                return;
                            }
                        }
                    }
                }

                const remaining = Math.max(0, phase.waitSeconds - state.elapsedInPhase);
                const stepDt = phase.waitSeconds > 0 ? Math.min(dtLeft, remaining) : 0;

                if (state.isContinuous && (stepDt > 0 || (dtLeft === 0 && !ranZeroDt))) {
                    for (let ai2 = 0; ai2 < phase.actions.length; ai2++) {
                        const act2 = phase.actions[ai2];
                        if (CONTINUOUS_WAIT_PHASE_ACTIONS.has(act2.action)) {
                            executeAction(act2, state.self, true, stepDt, false, state.pickedObjects);
                            if (sceneChangeRequested) {
                                sceneChangeRequested = false;
                                sequenceStates.delete(key);
                                return;
                            }
                        }
                    }
                    ranZeroDt = true;
                }

                state.elapsedInPhase += stepDt;
                dtLeft -= stepDt;

                if (phase.waitSeconds <= 0 || state.elapsedInPhase >= phase.waitSeconds - 1e-6) {
                    if (state.phaseIndex < state.phases.length - 1) {
                        state.phaseIndex += 1;
                        state.elapsedInPhase = 0;
                        state.enteredPhase = false;
                    } else if (state.isContinuous) {
                        state.phaseIndex = 0;
                        state.elapsedInPhase = 0;
                        state.enteredPhase = false;
                        if (dtLeft <= 1e-6) break;
                    } else {
                        sequenceStates.delete(key);
                        return;
                    }
                } else {
                    break;
                }
            }
        };

        const stepActiveSequences = (deltaTime) => {
            const seqGen = sceneGeneration;
            const entries = Array.from(sequenceStates.entries());
            for (let i = 0; i < entries.length; i++) {
                if (sceneGeneration !== seqGen) return;
                const key = entries[i][0];
                const state = entries[i][1];
                if (state.isContinuous) {
                    if (state.lastSeenFrame !== sequenceFrame) {
                        sequenceStates.delete(key);
                    }
                } else {
                    advanceSequenceState(key, state, deltaTime);
                }
            }
        };

        const executeActionsSequential = (actionsList, self, isContinuous = false, deltaTime = 0, forceRestart = false, pickedObjects = undefined, sequenceKey = undefined) => {
            if (!actionsList || actionsList.length === 0) return;
            const hasWait = actionsList.some(a => a.action === 'Wait');
            if (!hasWait) {
                if (sequenceKey) sequenceStates.delete(sequenceKey);
                for (let i = 0; i < actionsList.length; i++) {
                    executeAction(actionsList[i], self, isContinuous, deltaTime, forceRestart, pickedObjects);
                    if (sceneChangeRequested) {
                        sceneChangeRequested = false;
                        break;
                    }
                }
                return;
            }

            const key = sequenceKey || ('anon-' + Date.now() + '-' + Math.random());
            const existing = sequenceStates.get(key);
            if (existing && !existing.isContinuous) {
                if (!isContinuous) {
                    return;
                }
            }

            const compiled = compileSequencePhases(actionsList);
            if (!compiled.phases.length) return;

            if (existing && existing.isContinuous && isContinuous && existing.signature === compiled.signature) {
                let idx = 0;
                let pCursor = 0;
                while (pCursor < existing.phases.length && idx < actionsList.length) {
                    const targetPhase = existing.phases[pCursor];
                    const nextActs = [];
                    let mergedWait = 0;
                    while (idx < actionsList.length && actionsList[idx].action !== 'Wait') {
                        nextActs.push(actionsList[idx++]);
                    }
                    while (idx < actionsList.length && actionsList[idx].action === 'Wait') {
                        const rawD = (actionsList[idx].params && actionsList[idx].params.duration !== undefined && actionsList[idx].params.duration !== '') ? Number(actionsList[idx].params.duration) : 1;
                        mergedWait += Math.max(0, isFinite(rawD) ? rawD : 1);
                        idx++;
                    }
                    targetPhase.actions = nextActs;
                    targetPhase.waitSeconds = mergedWait;
                    pCursor++;
                }
                existing.self = self;
                existing.pickedObjects = pickedObjects;
                existing.lastSeenFrame = sequenceFrame;
                advanceSequenceState(key, existing, deltaTime);
                return;
            }

            const nextState = {
                phases: compiled.phases,
                phaseIndex: 0,
                elapsedInPhase: 0,
                enteredPhase: false,
                isContinuous: isContinuous,
                lastSeenFrame: sequenceFrame,
                self: self,
                pickedObjects: pickedObjects,
                signature: compiled.signature
            };
            sequenceStates.set(key, nextState);
            advanceSequenceState(key, nextState, isContinuous ? deltaTime : 0);
        };

        const checkCondition = (cond, executingObj, executingObj2, continuousLoop = false) => {
            const rawVar = cond.params?.variable;
            const variable = rawVar ? String(rawVar).trim() : '';
            const value = cond.params?.value;
            const stat = cond.params?.stat;
            const operator = cond.params?.operator || '==';
            let obj = executingObj && executingObj.name === cond.object ? executingObj : 
                      executingObj2 && executingObj2.name === cond.object ? executingObj2 :
                      gameObjects.find(o => o.name === cond.object);

            switch (cond.trigger) {
                case 'Always': return true;
                case 'OnCollisionWith': case 'OnVerticalCollision': case 'OnHorizontalCollision':
                    return frameCollisions.some(c => matchesCollisionCondition(c, cond).matched);
                case 'OnTeamCollision': {
                    const teamQuery = cond.params?.teamName || cond.target || '';
                    return frameCollisions.some(c => {
                        const o1 = gameObjects.find(o => o.id === c.obj1Id);
                        const o2 = gameObjects.find(o => o.id === c.obj2Id);
                        if (!o1 || !o2) return false;
                        if (obj) {
                            const other = o1.id === obj.id ? o2 : (o2.id === obj.id ? o1 : null);
                            return Boolean(other && matchesTeamQuery(other, teamQuery));
                        }
                        if (cond.object && cond.object !== 'System') {
                            if (o1.name === cond.object && matchesTeamQuery(o2, teamQuery)) return true;
                            if (o2.name === cond.object && matchesTeamQuery(o1, teamQuery)) return true;
                            return false;
                        }
                        return matchesTeamQuery(o1, teamQuery) || matchesTeamQuery(o2, teamQuery);
                    });
                }
                case 'IsInTeam':
                    return matchesTeamQuery(obj, cond.params?.teamName || cond.target);
                case 'IsInvincible':
                    return isObjectInvincible(obj);
                case 'OnClick':
                case 'OnObjectClicked':
                    if (obj) {
                        return frameClicks.some(c => c.id === obj.id || (cond.object && c.name === cond.object));
                    }
                    if (executingObj) {
                        return frameClicks.some(c => c.id === executingObj.id || c.name === executingObj.name);
                    }
                    if (cond.object && cond.object !== 'System') {
                        return frameClicks.some(c => c.name === cond.object);
                    }
                    return frameClicks.length > 0;
                case 'OnObjectReleased':
                    if (obj) {
                        return frameObjectReleases.some(c => c.id === obj.id || (cond.object && c.name === cond.object));
                    }
                    if (executingObj) {
                        return frameObjectReleases.some(c => c.id === executingObj.id || c.name === executingObj.name);
                    }
                    if (cond.object && cond.object !== 'System') {
                        return frameObjectReleases.some(c => c.name === cond.object);
                    }
                    return frameObjectReleases.length > 0;
                case 'OnInteract': return obj ? frameInteractions.some(c => c.id === obj.id) : frameInteractions.some(c => c.name === cond.object);
                case 'IsSceneUnlocked':
                    if (cond.params?.sceneName) {
                        return !!gameVariables['scene_unlocked_' + cond.params.sceneName];
                    }
                    return false;
                case 'OnKeyPress': {
                    if (!cond.params?.key) return false;
                    return continuousLoop
                        ? (matchesKeyToken(cond.params.key, keysPressed, true) || matchesKeyToken(cond.params.key, frameKeyPresses, false))
                        : matchesKeyToken(cond.params.key, frameKeyPresses, false);
                }
                case 'OnKeyRelease':
                    return !!(cond.params?.key && matchesKeyToken(cond.params.key, frameKeyReleases, false));
                case 'OnAnyKeyPress':
                    return continuousLoop
                        ? (Object.values(keysPressed).some(Boolean) || frameKeyPresses.length > 0)
                        : frameKeyPresses.length > 0;
                case 'OnAnyKeyRelease': return frameKeyReleases.length > 0;
                case 'OnAttack': return obj ? frameAttacks.some(c => c.id === obj.id) : frameAttacks.some(c => c.name === cond.object);
                case 'OnTimerElapsed': return frameTimerEvents.includes(cond.params?.timerName);
                case 'OnDialogueEnd': return frameDialogueEnd;
                case 'OnObjectClicked3D':
                    if (obj) return frameClicks.some(c => c.id === obj.id || c.name === obj.name);
                    if (executingObj) return frameClicks.some(c => c.id === executingObj.id || c.name === executingObj.name);
                    if (cond.object && cond.object !== 'System') return frameClicks.some(c => c.name === cond.object);
                    return frameClicks.length > 0;
                case 'IsGrounded3D':
                    return !!(obj && (!!obj.grounded3D || !!obj.grounded));
                case 'Distance3DLessThan': {
                    const targetName = cond.target || cond.params?.targetObjectName;
                    const sourceObj = obj || executingObj;
                    if (!sourceObj || !targetName) return false;
                    const maxDist = Number(cond.params?.distance ?? 3);
                    const distMap3D = new Map(gameObjects.map(o => [o.id, o]));
                    const p1 = getWorldTransform3DRuntime(sourceObj, distMap3D).pos;
                    if (executingObj2 && executingObj2.name === targetName && executingObj2.id !== sourceObj.id) {
                        const p2 = getWorldTransform3DRuntime(executingObj2, distMap3D).pos;
                        return Math.hypot(p1.x - p2.x, p1.y - p2.y, p1.z - p2.z) <= maxDist;
                    }
                    return gameObjects.some(cand => {
                        if (cand.name !== targetName || cand.id === sourceObj.id) return false;
                        const p2 = getWorldTransform3DRuntime(cand, distMap3D).pos;
                        return Math.hypot(p1.x - p2.x, p1.y - p2.y, p1.z - p2.z) <= maxDist;
                    });
                }
                case 'CompareVariable': {
                    if (!variable) return false;
                    const currentVarRaw = gameVariables[variable];
                    const varValue = (currentVarRaw === undefined || currentVarRaw === null || currentVarRaw === '') ? 0 : currentVarRaw;
                    const compValue = value !== undefined ? String(value).trim() : "";

                    const nVar = parseNumericValue(varValue);
                    const nComp = parseNumericValue(compValue);
                    if (nVar !== null && nComp !== null) {
                        switch (operator) {
                            case '==': return nVar === nComp;
                            case '!=': return nVar !== nComp;
                            case '>': return nVar > nComp;
                            case '<': return nVar < nComp;
                            case '>=': return nVar >= nComp;
                            case '<=': return nVar <= nComp;
                            default: return false;
                        }
                    }

                    switch (operator) {
                        case '==': return String(varValue).trim() === compValue;
                        case '!=': return String(varValue).trim() !== compValue;
                        default: return false;
                    }
                }
                case 'IsMobile':
                    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;
                case 'IsPC':
                    return !(/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768);
                case 'CompareBooleanVariable': {
                    if (!variable) return false;
                    let currentVarRaw = gameVariables[variable];
                    if (currentVarRaw === 'false') currentVarRaw = false;
                    else if (currentVarRaw === 'true') currentVarRaw = true;
                    else currentVarRaw = !!currentVarRaw;

                    const targetBool = cond.params?.valueBoolean === true || cond.params?.valueBoolean === 'true';
                    return currentVarRaw === targetBool;
                }
                case 'CompareObjectVariable': {
                    if (!obj?.variables || !variable) return false;
                    const objVar = obj.variables.find(v => v.name === variable);
                    const varValue = (objVar && objVar.value !== undefined && objVar.value !== null && objVar.value !== '') ? objVar.value : 0;
                    const compValue = value !== undefined ? String(value).trim() : "";

                    const nVar = parseNumericValue(varValue);
                    const nComp = parseNumericValue(compValue);
                    if (nVar !== null && nComp !== null) {
                        switch (operator) {
                            case '==': return nVar === nComp;
                            case '!=': return nVar !== nComp;
                            case '>': return nVar > nComp;
                            case '<': return nVar < nComp;
                            case '>=': return nVar >= nComp;
                            case '<=': return nVar <= nComp;
                            default: return false;
                        }
                    }

                    switch (operator) {
                        case '==': return String(varValue).trim() === compValue;
                        case '!=': return String(varValue).trim() !== compValue;
                        default: return false;
                    }
                }
                case 'CompareObjectBooleanVariable': {
                    if (!obj?.variables || !variable) return false;
                    const objVar = obj.variables.find(v => v.name === variable);
                    let varValue = objVar ? objVar.value : false;
                    if (varValue === 'false') varValue = false;
                    else if (varValue === 'true') varValue = true;
                    else varValue = !!varValue;

                    const targetBool = cond.params?.valueBoolean === true || cond.params?.valueBoolean === 'true';
                    return varValue === targetBool;
                }
                case 'CompareStat': {
                    if (!obj || !stat) return false;
                    const statValue = obj.stats?.[stat] ?? 0;
                    const compValue = value !== undefined ? String(value).trim() : "";

                    const nStat = parseNumericValue(statValue);
                    const nComp = parseNumericValue(compValue);
                    if (nStat !== null && nComp !== null) {
                        switch (operator) {
                            case '==': return nStat === nComp;
                            case '!=': return nStat !== nComp;
                            case '>': return nStat > nComp;
                            case '<': return nStat < nComp;
                            case '>=': return nStat >= nComp;
                            case '<=': return nStat <= nComp;
                            default: return false;
                        }
                    }

                    switch (operator) {
                        case '==': return String(statValue).trim() === compValue;
                        case '!=': return String(statValue).trim() !== compValue;
                        default: return false;
                    }
                }
                case 'IsOnGround': return !!(obj && (!!obj.grounded || !!obj.grounded3D));
                case 'IsMoving': {
                    const ev = obj?._effectiveVel3D;
                    const vx3 = ev ? ev.x : (obj?.vx3D || 0);
                    const vy3 = ev ? ev.y : (obj?.vy3D || 0);
                    const vz3 = ev ? ev.z : (obj?.vz3D || 0);
                    return !!(obj && (Math.abs(obj.vx || 0) > 1 || Math.abs(obj.vy || 0) > 1 || Math.hypot(vx3, vy3, vz3) > 0.05));
                }
                case 'IsIdle': {
                    if (!obj || obj.isClimbing || obj.parentId) return false;
                    const ev = obj._effectiveVel3D;
                    const vx3 = ev ? ev.x : (obj.vx3D || 0);
                    const vz3 = ev ? ev.z : (obj.vz3D || 0);
                    const hasGrav = !!(obj.behaviors || []).some(b => ['PlatformerCharacter', 'Player3D', 'Physics', 'Physics3D', 'Boss', 'Boss3D'].includes(b.name));
                    const hasTopDown = !!(obj.behaviors || []).some(b => b.name === 'TopDownRPGMovement');
                    const isGrounded = !!(obj.grounded || obj.grounded3D || (hasTopDown && !hasGrav));
                    if (!isGrounded) return false;
                    if (isCurrentScene3D) {
                        return Math.hypot(vx3, vz3) <= 0.05;
                    }
                    const moving2D = (hasTopDown && !hasGrav) ? Math.hypot(obj.vx || 0, obj.vy || 0) > 1 : Math.abs(obj.vx || 0) > 1;
                    return !moving2D;
                }
                case 'IsRunning': {
                    if (!obj || obj.isClimbing || obj.parentId) return false;
                    const ev = obj._effectiveVel3D;
                    const vx3 = ev ? ev.x : (obj.vx3D || 0);
                    const vz3 = ev ? ev.z : (obj.vz3D || 0);
                    const hasGrav = !!(obj.behaviors || []).some(b => ['PlatformerCharacter', 'Player3D', 'Physics', 'Physics3D', 'Boss', 'Boss3D'].includes(b.name));
                    const hasTopDown = !!(obj.behaviors || []).some(b => b.name === 'TopDownRPGMovement');
                    const isGrounded = !!(obj.grounded || obj.grounded3D || (hasTopDown && !hasGrav));
                    if (!isGrounded) return false;
                    if (isCurrentScene3D) {
                        return Math.hypot(vx3, vz3) > 0.05;
                    }
                    return (hasTopDown && !hasGrav) ? Math.hypot(obj.vx || 0, obj.vy || 0) > 1 : Math.abs(obj.vx || 0) > 1;
                }
                case 'IsJumping': {
                    if (!obj || obj.isClimbing || obj.parentId) return false;
                    const ev = obj._effectiveVel3D;
                    const vy3 = obj.vy3D !== undefined ? obj.vy3D : (ev ? ev.y : 0);
                    const hasGrav = !!(obj.behaviors || []).some(b => ['PlatformerCharacter', 'Player3D', 'Physics', 'Physics3D', 'Boss', 'Boss3D'].includes(b.name));
                    const hasTopDown = !!(obj.behaviors || []).some(b => b.name === 'TopDownRPGMovement');
                    const isGrounded = isCurrentScene3D ? !!obj.grounded3D : !!(obj.grounded || (hasTopDown && !hasGrav));
                    if (isGrounded) return false;
                    return isCurrentScene3D ? vy3 > 0.05 : (obj.vy || 0) < -0.5;
                }
                case 'IsFalling': {
                    if (!obj || obj.isClimbing || obj.parentId) return false;
                    const ev = obj._effectiveVel3D;
                    const vy3 = obj.vy3D !== undefined ? obj.vy3D : (ev ? ev.y : 0);
                    const hasGrav = !!(obj.behaviors || []).some(b => ['PlatformerCharacter', 'Player3D', 'Physics', 'Physics3D', 'Boss', 'Boss3D'].includes(b.name));
                    const hasTopDown = !!(obj.behaviors || []).some(b => b.name === 'TopDownRPGMovement');
                    const isGrounded = isCurrentScene3D ? !!obj.grounded3D : !!(obj.grounded || (hasTopDown && !hasGrav));
                    if (isGrounded) return false;
                    return isCurrentScene3D ? vy3 < -0.05 : (obj.vy || 0) > 0.5;
                }
                case 'IsClimbing': return !!(obj && !!obj.isClimbing);
                case 'IsLookingLeft': return !!(obj && obj.direction === 'left');
                case 'IsLookingRight': return !!(obj && obj.direction === 'right');
                case 'IsMusicPlaying': {
                    const isPlaying = backgroundMusicPlayer && !backgroundMusicPlayer.paused;
                    if (!isPlaying) return false;
                    if (!cond.params?.soundId) return true;
                    const matchedMus = (assets || []).find(a => String(a.id) === String(cond.params.soundId) || a.url === cond.params.soundId || a.name === cond.params.soundId);
                    return String(currentBackgroundMusicId) === String(cond.params.soundId) || (matchedMus && String(currentBackgroundMusicId) === String(matchedMus.id));
                }
                case 'OnJoystickMove': return joystickState.active || frameJoystickEvents.length > 0;
                case 'OnJoystickUp': return frameJoystickEvents.includes('up');
                case 'OnJoystickDown': return frameJoystickEvents.includes('down');
                case 'OnJoystickLeft': return frameJoystickEvents.includes('left');
                case 'OnJoystickRight': return frameJoystickEvents.includes('right');
                case 'OnButtonDown': {
                    const reqBtnD = cond.params?.buttonName ? String(cond.params.buttonName).toLowerCase() : '';
                    return reqBtnD ? frameButtonDown.some(b => String(b).toLowerCase() === reqBtnD) : frameButtonDown.length > 0;
                }
                case 'OnButtonUp': {
                    const reqBtnU = cond.params?.buttonName ? String(cond.params.buttonName).toLowerCase() : '';
                    return reqBtnU ? frameButtonUp.some(b => String(b).toLowerCase() === reqBtnU) : frameButtonUp.length > 0;
                }
                case 'OnTriggerDown': {
                    const reqTrigD = cond.params?.triggerName ? String(cond.params.triggerName).toLowerCase() : '';
                    return reqTrigD ? frameTriggerDown.some(t => String(t).toLowerCase() === reqTrigD) : frameTriggerDown.length > 0;
                }
                case 'OnTriggerUp': {
                    const reqTrigU = cond.params?.triggerName ? String(cond.params.triggerName).toLowerCase() : '';
                    return reqTrigU ? frameTriggerUp.some(t => String(t).toLowerCase() === reqTrigU) : frameTriggerUp.length > 0;
                }
                case 'OnConsoleCommand': {
                    const reqCmd = cond.params?.command ? String(cond.params.command).toLowerCase() : '';
                    return reqCmd ? frameConsoleCommands.some(c => String(c).toLowerCase() === reqCmd) : frameConsoleCommands.length > 0;
                }
                case 'OnMatchFound': return frameMatchFound;
                case 'OnPlayerJoined': {
                    const rawSlot = cond.params?.playerSlot;
                    let reqSlot = Number(rawSlot ?? 0);
                    if (rawSlot === undefined && cond.object && cond.object !== 'System') {
                        const objRef = gameObjects.find(o => o.name === cond.object);
                        const objSlot = objRef ? getObjectPlayerNumber(objRef) : 0;
                        if (objSlot > 0) reqSlot = objSlot;
                    }
                    if (!reqSlot) return framePlayerJoined || frameJoinedSlots.length > 0;
                    return frameJoinedSlots.includes(reqSlot);
                }
                case 'IsPlayerJoined': {
                    const reqSlot = Number(cond.params?.playerSlot ?? 1);
                    if (!reqSlot) return Object.values(joinedPlayers).some(Boolean);
                    return Boolean(joinedPlayers[reqSlot]);
                }
                case 'OnPlayerControlAction': {
                    const reqSlot = Math.max(1, Math.min(8, Number(cond.params?.playerSlot ?? 1)));
                    const slotObj = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === reqSlot);
                    const slotActs = getPlayerActions(reqSlot, slotObj);
                    const act = String(cond.params?.controlAction || 'jump').toLowerCase();
                    if (act === 'left') return Boolean(slotActs.moveLeft);
                    if (act === 'right') return Boolean(slotActs.moveRight);
                    if (act === 'up') return Boolean(slotActs.moveUp);
                    if (act === 'down') return Boolean(slotActs.moveDown);
                    if (act === 'jump') return Boolean(slotActs.jumpAction || slotActs.jump);
                    if (act === 'attack') return Boolean(slotActs.attackAction || slotActs.attack);
                    if (act === 'run') return Boolean(slotActs.run);
                    return false;
                }
                case 'OnPlayerLeft': {
                    const reqSlot = Number(cond.params?.playerSlot ?? 0);
                    if (!reqSlot) return framePlayerLeft;
                    return frameLeftSlots.includes(reqSlot);
                }
                case 'OnReceiveNetworkMessage':
                    if (cond.params?.message) {
                        return frameNetworkMessages.some(m => String(m).toLowerCase() === String(cond.params.message).toLowerCase());
                    }
                    return frameReceiveNetworkMessage;
                case 'IsUILayerVisible': {
                    const targetKey = getUiLayerKey(cond.params?.uiLayerName || cond.params?.layerName || cond.params?.name || cond.params?.value);
                    if (!targetKey) return false;
                    return uiLayerStates[targetKey] !== false;
                }
                case 'OnHealthDepleted': return !!(obj && obj.stats && obj.stats.hp <= 0);
                default: return false;
            }
        };
        
        let frameDialogueEnd = false;
        const OBJECT_SCOPED_TRIGGERS = new Set([
            'OnClick', 'OnObjectClicked', 'OnObjectClicked3D', 'OnObjectReleased', 'OnInteract',
            'OnHealthDepleted', 'IsIdle', 'IsRunning', 'IsJumping', 'IsFalling', 'IsOnGround',
            'IsGrounded3D', 'Distance3DLessThan', 'IsMoving', 'IsClimbing', 'IsLookingLeft',
            'IsLookingRight', 'CompareObjectVariable', 'CompareStat', 'CompareObjectBooleanVariable',
            'OnAttack', 'IsInTeam', 'IsInvincible'
        ]);
        const ONE_SHOT_TRIGGERS = new Set([
            'OnStart', 'EveryXSeconds', 'OnClick', 'OnObjectClicked', 'OnObjectClicked3D',
            'OnObjectReleased', 'OnInteract', 'OnKeyPress', 'OnKeyRelease', 'OnAnyKeyPress',
            'OnAnyKeyRelease', 'OnAttack', 'OnTimerElapsed', 'OnDialogueEnd', 'OnButtonDown',
            'OnButtonUp', 'OnTriggerDown', 'OnTriggerUp', 'OnConsoleCommand', 'OnMatchFound',
            'OnPlayerJoined', 'OnPlayerLeft', 'OnReceiveNetworkMessage',
            'OnJoystickUp', 'OnJoystickDown', 'OnJoystickLeft', 'OnJoystickRight'
        ]);

        const evaluateSingleEvent = (event, deltaTime = 0, options = {}) => {
            const skipTrigger = options.skipTrigger || null;
            const skipCondIndex = options.skipCondIndex;
            const forceOneShot = !!options.forceOneShot;
            const objectMap = options.objectMap || (() => {
                const map = new Map();
                gameObjects.forEach(o => {
                    if (!map.has(o.name)) map.set(o.name, []);
                    map.get(o.name).push(o);
                });
                return map;
            })();

            const pickedObjects = {};
            let conditionsMet = true;
            const conds = event.conditions || [];
            if (!options._singleJoinSlot && frameJoinedSlots.length > 1 && conds.some(c => c.trigger === 'OnPlayerJoined' && Number(c.params?.playerSlot ?? 0) === 0 && (!c.object || c.object === 'System'))) {
                const origSlots = frameJoinedSlots;
                try {
                    for (let si = 0; si < origSlots.length; si++) {
                        frameJoinedSlots = [origSlots[si]];
                        evaluateSingleEvent(event, deltaTime, { ...options, _singleJoinSlot: origSlots[si] });
                    }
                } finally {
                    frameJoinedSlots = origSlots;
                }
                return;
            }
            if (!options._singleLeftSlot && frameLeftSlots.length > 1 && conds.some(c => c.trigger === 'OnPlayerLeft' && Number(c.params?.playerSlot ?? 0) === 0 && (!c.object || c.object === 'System'))) {
                const origLeft = frameLeftSlots;
                try {
                    for (let li = 0; li < origLeft.length; li++) {
                        frameLeftSlots = [origLeft[li]];
                        evaluateSingleEvent(event, deltaTime, { ...options, _singleLeftSlot: origLeft[li] });
                    }
                } finally {
                    frameLeftSlots = origLeft;
                }
                return;
            }
            const hasAlwaysCond = conds.some(c => c.trigger === 'Always' || c.trigger === 'OnUpdate');

            for (let i = 0; i < conds.length; i++) {
                const cond = conds[i];
                if (skipCondIndex !== undefined && i === skipCondIndex) continue;
                if (skipTrigger && cond.trigger === skipTrigger) continue;

                if (cond.trigger === 'OnTeamCollision') {
                    const objName = cond.object;
                    const teamQuery = cond.params?.teamName || cond.target || '';
                    const candidateObj1 = (objName && objName !== 'System') ? (pickedObjects[objName] || objectMap.get(objName) || []) : gameObjects;
                    const validObj1 = [];
                    frameCollisions.forEach(c => {
                        const o1 = gameObjects.find(o => o.id === c.obj1Id);
                        const o2 = gameObjects.find(o => o.id === c.obj2Id);
                        if (!o1 || !o2) return;
                        if (candidateObj1.some(co => co.id === o1.id) && matchesTeamQuery(o2, teamQuery)) {
                            if (!validObj1.includes(o1)) validObj1.push(o1);
                        }
                        if (candidateObj1.some(co => co.id === o2.id) && matchesTeamQuery(o1, teamQuery)) {
                            if (!validObj1.includes(o2)) validObj1.push(o2);
                        }
                    });
                    if (validObj1.length === 0) {
                        conditionsMet = false;
                        break;
                    }
                    if (objName && objName !== 'System') pickedObjects[objName] = validObj1;
                } else if (cond.trigger === 'OnCollisionWith' || cond.trigger === 'OnVerticalCollision' || cond.trigger === 'OnHorizontalCollision') {
                    const objName = cond.object;
                    const targetName = cond.target || cond.params?.targetObjectName || '';
                    const isAnyTarget = !targetName || targetName === 'Any' || targetName === '*';

                    const candidateObj1 = pickedObjects[objName] || objectMap.get(objName) || [];
                    const candidateObj2 = isAnyTarget
                        ? gameObjects.filter(o => !o.isUI && o.name !== objName)
                        : ((targetName ? (pickedObjects[targetName] || objectMap.get(targetName)) : undefined) || []);

                    const validObj1 = [];
                    const validObj2 = [];

                    frameCollisions.forEach(c => {
                        const res = matchesCollisionCondition(c, cond);
                        if (!res.matched) return;
                        const o1 = candidateObj1.find(o => o.id === res.obj1Id);
                        const o2 = candidateObj2.find(o => o.id === res.obj2Id);
                        if (o1 && o2) {
                            if (!validObj1.includes(o1)) validObj1.push(o1);
                            if (!validObj2.includes(o2)) validObj2.push(o2);
                        }
                    });

                    if (validObj1.length === 0 || validObj2.length === 0) {
                        conditionsMet = false;
                        break;
                    }

                    pickedObjects[objName] = validObj1;
                    if (!isAnyTarget && targetName) pickedObjects[targetName] = validObj2;
                } else if (OBJECT_SCOPED_TRIGGERS.has(cond.trigger)) {
                    const objectName = cond.object;
                    if (cond.trigger === 'Distance3DLessThan') {
                        const targetName = cond.target || cond.params?.targetObjectName;
                        const instances1 = pickedObjects[objectName] || objectMap.get(objectName) || [];
                        const instances2 = (targetName ? (pickedObjects[targetName] || objectMap.get(targetName)) : undefined) || [];
                        const valid1 = [];
                        const valid2 = [];
                        for (let a = 0; a < instances1.length; a++) {
                            const o1 = instances1[a];
                            for (let b = 0; b < instances2.length; b++) {
                                const o2 = instances2[b];
                                if (checkCondition(cond, o1, o2, hasAlwaysCond)) {
                                    if (!valid1.includes(o1)) valid1.push(o1);
                                    if (!valid2.includes(o2)) valid2.push(o2);
                                }
                            }
                        }
                        if (valid1.length === 0) {
                            conditionsMet = false;
                            break;
                        }
                        pickedObjects[objectName] = valid1;
                        if (targetName && valid2.length > 0) pickedObjects[targetName] = valid2;
                    } else if (!objectName || objectName === 'System') {
                        if (!checkCondition(cond, null, null, hasAlwaysCond)) {
                            conditionsMet = false;
                            break;
                        }
                    } else {
                        const instancesToCheck = pickedObjects[objectName] || objectMap.get(objectName) || [];
                        const validInstances = instancesToCheck.filter(inst => checkCondition(cond, inst, null, hasAlwaysCond));
                        if (validInstances.length === 0) {
                            conditionsMet = false;
                            break;
                        }
                        pickedObjects[objectName] = validInstances;
                    }
                } else {
                    if (!checkCondition(cond, null, null, hasAlwaysCond)) {
                        conditionsMet = false;
                        break;
                    }
                }
            }

            if (conditionsMet) {
                const isEventTrigger = forceOneShot || (!hasAlwaysCond && conds.some(c => ONE_SHOT_TRIGGERS.has(c.trigger)));
                const joinCond = conds.find(c => c.trigger === 'OnPlayerJoined');
                const leftCond = !joinCond ? conds.find(c => c.trigger === 'OnPlayerLeft') : null;
                let eventSeqKey = 'event-' + event.id;
                if (joinCond) {
                    const jSlot = options._singleJoinSlot || Number(joinCond.params?.playerSlot || 0) || (frameJoinedSlots.length ? frameJoinedSlots.join('_') : '0');
                    eventSeqKey += '-join-' + jSlot;
                } else if (leftCond) {
                    const lSlot = options._singleLeftSlot || Number(leftCond.params?.playerSlot || 0) || (frameLeftSlots.length ? frameLeftSlots.join('_') : '0');
                    eventSeqKey += '-left-' + lSlot;
                }
                executeActionsSequential(event.actions, null, !isEventTrigger, deltaTime, false, pickedObjects, eventSeqKey);
            }
        };

        const evaluateEvents = (deltaTime = 0) => {
            if (!currentScene || !currentScene.events) return;
            const evalGen = sceneGeneration;
            const objectMap = new Map();
            gameObjects.forEach(o => {
                if (!objectMap.has(o.name)) objectMap.set(o.name, []);
                objectMap.get(o.name).push(o);
            });
            currentScene.events.forEach(event => {
                if (sceneGeneration !== evalGen) return;
                if ((event.conditions || []).some(c => c.trigger === 'OnStart' || c.trigger === 'EveryXSeconds')) return;
                evaluateSingleEvent(event, deltaTime, { objectMap });
            });
        };

        function updateInteractables() {
            const playerObjForInteract = gameObjects.find(o => o.behaviors && o.behaviors.some(b => b.name === 'Player3D' || b.name === 'PlatformerCharacter' || b.name === 'TopDownRPGMovement'));
            let currentActiveInteractable = null;

            if (playerObjForInteract) {
                const interactables = gameObjects.filter(o => o.behaviors && o.behaviors.some(b => b.name === 'Interactable'));
                let minDistance = Infinity;
                for (const item of interactables) {
                    const dist = isCurrentScene3D
                        ? Math.hypot(
                            getObject3DPosition(item).x - getObject3DPosition(playerObjForInteract).x,
                            getObject3DPosition(item).y - getObject3DPosition(playerObjForInteract).y,
                            getObject3DPosition(item).z - getObject3DPosition(playerObjForInteract).z
                          ) * 50
                        : Math.hypot(item.x - playerObjForInteract.x, item.y - playerObjForInteract.y);
                    const interactBehav = item.behaviors.find(b => b.name === 'Interactable');
                    const radius = Number((interactBehav.properties && interactBehav.properties.radius) || 60);

                    if (dist <= radius && dist < minDistance) {
                        minDistance = dist;
                        currentActiveInteractable = {
                            id: item.id,
                            name: item.name,
                            prompt: String((interactBehav.properties && interactBehav.properties.prompt) || 'Interactuar [E]')
                        };
                    }
                }
            }
            activeInteractable = currentActiveInteractable;

            let interactOverlay = document.getElementById('engine-interact-overlay');
            let interactBtn = document.getElementById('engine-interact-btn');
            const uiContainerForInteract = document.getElementById('ui-container');

            if (activeInteractable && uiContainerForInteract) {
                if (!interactOverlay) {
                    interactOverlay = document.createElement('div');
                    interactOverlay.id = 'engine-interact-overlay';
                    interactOverlay.style.position = 'absolute';
                    interactOverlay.style.bottom = '25%';
                    interactOverlay.style.left = '50%';
                    interactOverlay.style.transform = 'translateX(-50%)';
                    interactOverlay.style.backgroundColor = 'rgba(15, 23, 42, 0.9)';
                    interactOverlay.style.border = '1px solid rgba(129, 140, 248, 0.8)';
                    interactOverlay.style.color = '#e0e7ff';
                    interactOverlay.style.padding = '8px 16px';
                    interactOverlay.style.borderRadius = '9999px';
                    interactOverlay.style.boxShadow = '0 10px 25px -5px rgba(0,0,0,0.5)';
                    interactOverlay.style.fontSize = '12px';
                    interactOverlay.style.fontWeight = 'bold';
                    interactOverlay.style.display = 'flex';
                    interactOverlay.style.alignItems = 'center';
                    interactOverlay.style.gap = '8px';
                    interactOverlay.style.zIndex = '99999';
                    interactOverlay.style.pointerEvents = 'auto';
                    interactOverlay.style.cursor = 'pointer';

                    const eBadge = document.createElement('span');
                    eBadge.innerText = 'E';
                    eBadge.style.backgroundColor = '#6366f1';
                    eBadge.style.color = 'white';
                    eBadge.style.borderRadius = '50%';
                    eBadge.style.width = '20px';
                    eBadge.style.height = '20px';
                    eBadge.style.display = 'flex';
                    eBadge.style.alignItems = 'center';
                    eBadge.style.justifyContent = 'center';
                    eBadge.style.fontFamily = 'monospace';

                    const labelSpan = document.createElement('span');
                    labelSpan.id = 'engine-interact-label';

                    interactOverlay.appendChild(eBadge);
                    interactOverlay.appendChild(labelSpan);

                    interactOverlay.addEventListener('click', () => {
                        if (activeInteractable) {
                            frameInteractions.push({
                                id: activeInteractable.id,
                                name: activeInteractable.name
                            });
                        }
                    });

                    uiContainerForInteract.appendChild(interactOverlay);
                }

                const label = document.getElementById('engine-interact-label');
                if (label) label.innerText = activeInteractable.prompt;
                interactOverlay.style.display = 'flex';

                if (!interactBtn) {
                    interactBtn = document.createElement('button');
                    interactBtn.id = 'engine-interact-btn';
                    interactBtn.style.position = 'absolute';
                    interactBtn.style.bottom = '40px';

                    const joyPos = window.projectData?.joystick?.position || 'left';
                    interactBtn.style[joyPos === 'right' ? 'left' : 'right'] = '45px';
                    interactBtn.style.width = '72px';
                    interactBtn.style.height = '72px';
                    interactBtn.style.borderRadius = '50%';
                    interactBtn.style.backgroundColor = 'rgba(99, 102, 241, 0.85)';
                    interactBtn.style.border = '3px solid rgba(255, 255, 255, 0.5)';
                    interactBtn.style.color = 'white';
                    interactBtn.style.fontWeight = 'bold';
                    interactBtn.style.fontSize = '11px';
                    interactBtn.style.display = 'flex';
                    interactBtn.style.flexDirection = 'column';
                    interactBtn.style.alignItems = 'center';
                    interactBtn.style.justifyContent = 'center';
                    interactBtn.style.gap = '2px';
                    interactBtn.style.cursor = 'pointer';
                    interactBtn.style.userSelect = 'none';
                    interactBtn.style.pointerEvents = 'auto';
                    interactBtn.style.zIndex = '99999';

                    const iconSpan = document.createElement('span');
                    iconSpan.innerText = '⚡';
                    iconSpan.style.fontSize = '14px';

                    const textSpan = document.createElement('span');
                    textSpan.innerText = 'INTERACT';

                    interactBtn.appendChild(iconSpan);
                    interactBtn.appendChild(textSpan);

                    interactBtn.addEventListener('click', (e) => {
                        e.preventDefault();
                        if (activeInteractable) {
                            frameInteractions.push({
                                id: activeInteractable.id,
                                name: activeInteractable.name
                            });
                        }
                    });

                    uiContainerForInteract.appendChild(interactBtn);
                }

                const joyPos = window.projectData?.joystick?.position || 'left';
                interactBtn.style.left = joyPos === 'right' ? '45px' : 'auto';
                interactBtn.style.right = joyPos === 'right' ? 'auto' : '45px';
                interactBtn.style.display = 'flex';
            } else {
                if (interactOverlay) interactOverlay.style.display = 'none';
                if (interactBtn) interactBtn.style.display = 'none';
            }
        }
        
        let lastTime = 0;
        let lastFrameTime = 0;
        function gameLoop(timestamp) {
            const loopGen = sceneGeneration;
            if (!currentScene) {
                if (sceneGeneration === loopGen) {
                    animationFrameId = requestAnimationFrame(gameLoop);
                }
                return;
            }
            if (playerWindowsEnabled && getActiveWindowSlots().length === 0) {
                if (typeof renderPlayerLobbyDOM === 'function') renderPlayerLobbyDOM();
                animationFrameId = requestAnimationFrame(gameLoop);
                return;
            } else {
                const lobby = document.getElementById('mp-player-lobby');
                if (lobby) lobby.remove();
            }
            const now = performance.now();
            if (lastTime === 0) {
                lastTime = now;
                lastFrameTime = now;
            }
            let targetFps = window.projectData && window.projectData.fps ? Number(window.projectData.fps) : 60;
            if (isNaN(targetFps) || targetFps <= 0) targetFps = 60;
            const fpsInterval = 1000 / targetFps;
            const elapsed = now - lastFrameTime;
            if (elapsed < fpsInterval) {
                animationFrameId = requestAnimationFrame(gameLoop);
                return;
            }
            
            const deltaTime = Math.min(0.1, elapsed / 1000.0);
            lastTime = now;
            lastFrameTime = now - (elapsed % fpsInterval);
            sceneElapsedMs += deltaTime * 1000;
            sequenceFrame += 1;

            // Filter out behaviors that are disabled
            gameObjects.forEach(obj => {
                if (obj.behaviors) {
                    if (!obj._originalBehaviors) {
                        obj._originalBehaviors = [...obj.behaviors];
                    }
                    obj.behaviors = obj._originalBehaviors.filter(b => b.disabled !== true);
                }
            });

            // Console display logic
            let consoleUI = document.getElementById('engine-console');
            if (consoleUI) consoleUI.style.display = consoleActive ? 'block' : 'none';

            frameJoystickEvents = [];

            // Gamepad Polling
            const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
            for (const gp of gamepads) {
                if (!gp) continue;

                const getButtonName = (idx) => {
                    const mapping = {
                        0: "A", 1: "B", 2: "X", 3: "Y", 
                        4: "L1", 5: "R1", 6: "L2", 7: "R2",
                        8: "Select", 9: "Start", 10: "L3", 11: "R3",
                        12: "DpadUp", 13: "DpadDown", 14: "DpadLeft", 15: "DpadRight",
                        16: "Home", 17: "Capture"
                    };
                    return mapping[idx] || ("button_" + idx);
                };

                gp.buttons.forEach((btn, index) => {
                    const btnName = "button_" + index;
                    const readableName = getButtonName(index);
                    const isBtnPressed = !!(btn && (btn.pressed || ((index === 6 || index === 7) && btn.value > 0.3)));
                    if (isBtnPressed) {
                        if (!buttonState[btnName]) {
                            frameButtonDown.push(btnName);
                            frameButtonDown.push(readableName);

                            // Aliases & Analog Triggers
                            if (index === 6) {
                                frameButtonDown.push('ZL');
                                frameTriggerDown.push('L2', 'ZL', 'LT');
                            }
                            if (index === 7) {
                                frameButtonDown.push('ZR');
                                frameTriggerDown.push('R2', 'ZR', 'RT');
                            }
                            if (index === 8) frameButtonDown.push('Minus');
                            if (index === 9) frameButtonDown.push('Plus');
                            if (index === 4) frameButtonDown.push('L');
                            if (index === 5) frameButtonDown.push('R');

                            buttonState[btnName] = true;
                        }
                    } else if (buttonState[btnName]) {
                        frameButtonUp.push(btnName);
                        frameButtonUp.push(readableName);
                        if (index === 6) {
                            frameButtonUp.push('ZL');
                            frameTriggerUp.push('L2', 'ZL', 'LT');
                        }
                        if (index === 7) {
                            frameButtonUp.push('ZR');
                            frameTriggerUp.push('R2', 'ZR', 'RT');
                        }
                        if (index === 8) frameButtonUp.push('Minus');
                        if (index === 9) frameButtonUp.push('Plus');
                        if (index === 4) frameButtonUp.push('L');
                        if (index === 5) frameButtonUp.push('R');
                        buttonState[btnName] = false;
                    }
                });

                if (gp.axes && gp.axes.length >= 2) {
                    const gx = gp.axes[0], gy = gp.axes[1];
                    if (Math.abs(gx) > 0.3 || Math.abs(gy) > 0.3) {
                        if (!frameJoystickEvents.includes('move')) frameJoystickEvents.push('move');
                        if (gx > 0.3 && !frameJoystickEvents.includes('right')) frameJoystickEvents.push('right');
                        if (gx < -0.3 && !frameJoystickEvents.includes('left')) frameJoystickEvents.push('left');
                        if (gy > 0.3 && !frameJoystickEvents.includes('down')) frameJoystickEvents.push('down');
                        if (gy < -0.3 && !frameJoystickEvents.includes('up')) frameJoystickEvents.push('up');
                    }
                }
            }

            timers.forEach((timer, name) => {
                if (now >= timer.startTime + timer.duration) {
                    frameTimerEvents.push(name);
                    timers.delete(name);
                }
            });

            if (currentScene && currentScene.events) {
                currentScene.events.forEach((event, eventIndex) => {
                    (event.conditions || []).forEach((cond, condIndex) => {
                        if (cond.trigger === 'EveryXSeconds') {
                            const secVal = parseNumericValue(cond.params?.interval ?? 1);
                            if (secVal !== null && secVal > 0) {
                                const key = 'evt-' + (event.id || eventIndex) + '-cond-' + condIndex;
                                const intervalData = intervals.get(key);
                                const intervalMs = secVal * 1000;
                                if (!intervalData) {
                                    intervals.set(key, { interval: intervalMs, lastTriggerTime: now });
                                } else if (now >= intervalData.lastTriggerTime + intervalData.interval) {
                                    evaluateSingleEvent(event, 0, { skipCondIndex: condIndex, forceOneShot: true });
                                    intervalData.lastTriggerTime = now;
                                }
                            }
                        }
                    });
                });
            }

            const objectsById = new Map(gameObjects.map(o => [o.id, o]));

            // Snapshot previous-frame 2D collision boxes before movement/physics for accurate horizontal vs vertical classification
            if (!isCurrentScene3D) {
                gameObjects.forEach(oSnap => {
                    if (oSnap.isUI) return;
                    const absSnap = getObjectAbsolutePosition(oSnap.id, objectsById);
                    oSnap._prevColBox2D = getCollisionBox({ ...oSnap, ...absSnap });
                });
            }

            // Pre-update 2D Solid platforms before building staticCollisionShapes so moving platforms never lag 1 frame or throw players sideways
            if (!isCurrentScene3D) {
                const now2DPre = sceneElapsedMs;
                gameObjects.forEach(s => {
                    if (s.isUI || !s.behaviors?.some(b => b.name === 'Solid')) return;
                    const prevX = s._lastSolidX !== undefined ? s._lastSolidX : s.x;
                    const prevY = s._lastSolidY !== undefined ? s._lastSolidY : s.y;

                    if (s.followTarget) {
                        const target = gameObjects.find(o => o.name === s.followTarget);
                        if (target) {
                            const dx = target.x - s.x;
                            const dy = target.y - s.y;
                            const dist = Math.sqrt(dx * dx + dy * dy);
                            if (dist > 5) {
                                const speed = s.followSpeed || 100;
                                s.x += (dx / dist) * speed * deltaTime;
                                s.y += (dy / dist) * speed * deltaTime;
                            }
                        }
                    }
                    if (s.tweens) {
                        s.tweens = s.tweens.filter(tween => {
                            const elapsedT = now2DPre - tween.startTime;
                            const progress = Math.min(1, elapsedT / Math.max(1, tween.duration));
                            if (tween.type === 'position') {
                                s.x = tween.startX + (tween.endX - tween.startX) * progress;
                                s.y = tween.startY + (tween.endY - tween.startY) * progress;
                            } else if (tween.type === 'rotation') {
                                s.rotation = tween.startRotation + (tween.endRotation - tween.startRotation) * progress;
                            } else if (tween.type === 'scale') {
                                s.scaleX = Math.max(0.01, tween.startScaleX + (tween.endScaleX - tween.startScaleX) * progress);
                                s.scaleY = Math.max(0.01, tween.startScaleY + (tween.endScaleY - tween.startScaleY) * progress);
                            }
                            return progress < 1;
                        });
                    }
                    if (s.oscillation) {
                        const timeOsc = (now2DPre - s.oscillation.startTime) / 1000;
                        const offsetOsc = Math.sin(timeOsc * s.oscillation.speed) * s.oscillation.distance;
                        if (s.oscillation.axis === 'x') s.x = s.oscillation.initialX + offsetOsc;
                        else s.y = s.oscillation.initialY + offsetOsc;
                    }
                    const patS = s.behaviors?.find(b => b.name === 'Patrol');
                    if (patS) {
                        const { speed = 50, range = 100 } = patS.properties;
                        if (s.initialX === undefined) s.initialX = s.x;
                        const tPat = ((now2DPre / 1000) * speed) / Math.max(0.001, range) + 0.5;
                        const cycle = tPat % 2;
                        const offset = cycle < 1 ? cycle * range : (2 - cycle) * range;
                        s.x = s.initialX + offset - range / 2;
                        s.direction = cycle < 1 ? 'right' : 'left';
                    }
                    const oscS = s.behaviors?.find(b => b.name === 'Oscillate');
                    if (oscS) {
                        const { axis = 'x', distance = 100, speed = 2 } = oscS.properties;
                        if (s.initialX === undefined) s.initialX = s.x;
                        if (s.initialY === undefined) s.initialY = s.y;
                        const offset = Math.sin((now2DPre / 1000) * speed) * distance;
                        if (axis === 'x') s.x = s.initialX + offset;
                        else s.y = s.initialY + offset;
                    }
                    const tpS = s.behaviors?.find(b => b.name === 'TweenPath');
                    if (tpS) {
                        const { speed = 100, loop = true, points: pointsStr = '0,0;100,100' } = tpS.properties;
                        const points = String(pointsStr).split(';').map((p) => {
                            const parts = p.split(',');
                            return { x: Number(parts[0] || 0), y: Number(parts[1] || 0) };
                        });
                        if (s.tweenPathIndex === undefined) s.tweenPathIndex = 0;
                        if (s.tweenPathProgress === undefined) s.tweenPathProgress = 0;
                        const p1 = points[s.tweenPathIndex];
                        const p2 = points[(s.tweenPathIndex + 1) % points.length];
                        if (p1 && p2) {
                            const dist = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
                            if (dist === 0) {
                                s.tweenPathIndex = (s.tweenPathIndex + 1) % points.length;
                            } else {
                                s.tweenPathProgress += (speed * deltaTime) / dist;
                                if (s.tweenPathProgress >= 1) {
                                    s.tweenPathProgress = 0;
                                    s.tweenPathIndex = s.tweenPathIndex + 1;
                                    if (!loop && s.tweenPathIndex >= points.length - 1) {
                                        s.tweenPathIndex = points.length - 2;
                                        s.tweenPathProgress = 1;
                                    } else {
                                        s.tweenPathIndex = s.tweenPathIndex % points.length;
                                    }
                                }
                                s.x = p1.x + (p2.x - p1.x) * s.tweenPathProgress;
                                s.y = p1.y + (p2.y - p1.y) * s.tweenPathProgress;
                            }
                        }
                    }
                    if (s.pendingMovements && s.pendingMovements.length > 0) {
                        s.pendingMovements.forEach(move => {
                            const spd = Number(move.speed || 0);
                            const dir = String(move.direction || '').toLowerCase();
                            if (dir === 'right') s.x += spd * deltaTime;
                            else if (dir === 'left') s.x -= spd * deltaTime;
                            else if (dir === 'up') s.y -= spd * deltaTime;
                            else if (dir === 'down') s.y += spd * deltaTime;
                        });
                        s.pendingMovements = [];
                    }
                    s._platformDx = s.x - prevX;
                    s._platformDy = s.y - prevY;
                    if (deltaTime > 0) {
                        s.platformVx = s._platformDx / deltaTime;
                        s.platformVy = s._platformDy / deltaTime;
                    }
                    s._solidUpdatedInPrepass = true;
                });
            }

            const staticCollisionShapes = [];
            const allObjectsWithAbsPosForPhysics = gameObjects.map(o => {
                const absPos = getObjectAbsolutePosition(o.id, objectsById);
                return { ...o, absX: absPos.x, absY: absPos.y, absRotation: absPos.rotation, x: absPos.x, y: absPos.y, rotation: absPos.rotation };
            });
            
            allObjectsWithAbsPosForPhysics.forEach(obj => {
                if (!isObjectActiveInScene(obj)) return;

                if (obj.behaviors?.some(b => b.name === 'Solid')) {
                    staticCollisionShapes.push({ ...getCollisionBox(obj), owner: obj });
                }
                const tilemapBehavior = obj.behaviors?.find(b => b.name === 'Tilemap');
                if (tilemapBehavior) {
                    const { tileSize = 32, collisionData = '' } = tilemapBehavior.properties || {};
                    const rows = String(collisionData).split('\\n');
                    rows.forEach((row, y) => {
                        for (let x = 0; x < row.length; x++) {
                            if (row[x] !== ' ' && row[x] !== '0') {
                                staticCollisionShapes.push({
                                    x: obj.x + x * tileSize,
                                    y: obj.y + y * tileSize,
                                    width: tileSize,
                                    height: tileSize,
                                    owner: obj,
                                });
                            }
                        }
                    });
                }
            });

            ['moveLeft','moveRight','moveUp','moveDown','jump','attack','run'].forEach(act => {
                if (!actionsPressed[act+'_ui']) actionsPressed[act] = false;
            });
            actionsPressed.moveHorizontalIntensity = 0;
            actionsPressed.moveVerticalIntensity = 0;

            // Direct Gamepad (Bluetooth & USB) input processing
            gamepadRightStick = { x: 0, y: 0 };
            if (gamepadMoveLockUntilNeutral) {
                let anyDirActive = false;
                for (const gp of gamepads) {
                    if (isGamepadDirectionalActive(gp)) { anyDirActive = true; break; }
                }
                if (!anyDirActive) gamepadMoveLockUntilNeutral = false;
            }
            if (!gamepadMoveLockUntilNeutral) {
                for (const gp of gamepads) {
                    if (!gp) continue;
                    if (gp.buttons) {
                        if (gp.buttons[0]?.pressed) actionsPressed.jump = true;
                        if (gp.buttons[1]?.pressed || gp.buttons[2]?.pressed) actionsPressed.attack = true;
                        if (gp.buttons[3]?.pressed) actionsPressed.jump = true;
                        if (gp.buttons[4]?.pressed || gp.buttons[5]?.pressed || gp.buttons[6]?.pressed || (gp.buttons[6]?.value > 0.3)) actionsPressed.run = true;
                        if (gp.buttons[7]?.pressed || (gp.buttons[7]?.value > 0.3)) actionsPressed.attack = true;
                        if (gp.buttons[12]?.pressed) actionsPressed.moveUp = true;
                        if (gp.buttons[13]?.pressed) actionsPressed.moveDown = true;
                        if (gp.buttons[14]?.pressed) { actionsPressed.moveLeft = true; actionsPressed.moveHorizontalIntensity = -1; }
                        if (gp.buttons[15]?.pressed) { actionsPressed.moveRight = true; actionsPressed.moveHorizontalIntensity = 1; }
                    }
                    if (gp.axes && gp.axes.length >= 2) {
                        const x = gp.axes[0], y = gp.axes[1];
                        if (Math.abs(x) > 0.18) {
                            actionsPressed.moveHorizontalIntensity = x;
                            if (x > 0.18) actionsPressed.moveRight = true;
                            if (x < -0.18) actionsPressed.moveLeft = true;
                        }
                        if (Math.abs(y) > 0.18) {
                            if (y > 0.18) actionsPressed.moveDown = true;
                            if (y < -0.18) actionsPressed.moveUp = true;
                        }
                    }
                    if (gp.axes && gp.axes.length >= 4) {
                        const rx = gp.axes[2] || 0;
                        const ry = gp.axes[3] || 0;
                        if (Math.abs(rx) > 0.18) {
                            gamepadRightStick.x = ((Math.abs(rx) - 0.18) / 0.82) * Math.sign(rx);
                        }
                        if (Math.abs(ry) > 0.18) {
                            gamepadRightStick.y = ((Math.abs(ry) - 0.18) / 0.82) * Math.sign(ry);
                        }
                    }
                }
            }
            
            if (keysPressed['shift'] || keysPressed['shiftleft'] || keysPressed['shiftright'] || keysPressed['keyz']) {
                actionsPressed.run = true;
            }
            
            const joystickIntensityNow = joystickState.active ? (joystickState.distance / Math.max(1, joystickSize / 2)) : 0;
            const joystickUpNow = joystickState.active && joystickIntensityNow > 0.02 && joystickState.angle > -135 && joystickState.angle < -45;

            joystickUpPreviousFrame = joystickUpNow;

            if (joystickState.active) {
                if (!frameJoystickEvents.includes('move')) frameJoystickEvents.push('move');
                const angle = joystickState.angle;
                const angleRad = angle * (Math.PI / 180);
                const horizontalProjection = Math.cos(angleRad);
                const intensity = joystickIntensityNow;
                
                if (intensity > 0.02 && Math.abs(horizontalProjection) > 0.15) {
                   actionsPressed.moveHorizontalIntensity = horizontalProjection * intensity;
                   if (horizontalProjection > 0) {
                       actionsPressed.moveRight = true;
                       if (!frameJoystickEvents.includes('right')) frameJoystickEvents.push('right');
                   } else {
                       actionsPressed.moveLeft = true;
                       if (!frameJoystickEvents.includes('left')) frameJoystickEvents.push('left');
                   }
                }

                if (intensity > 0.02 && angle > 45 && angle < 135) {
                   actionsPressed.moveDown = true;
                   if (!frameJoystickEvents.includes('down')) frameJoystickEvents.push('down');
                }

                if (joystickUpNow) {
                    actionsPressed.moveUp = true;
                    if (!frameJoystickEvents.includes('up')) frameJoystickEvents.push('up');
                }
            }
            
            let keyboardHorizontal = 0;
            if (keysPressed['arrowleft'] || keysPressed['keya']) keyboardHorizontal -= 1;
            if (keysPressed['arrowright'] || keysPressed['keyd']) keyboardHorizontal += 1;
            
            if (keyboardHorizontal !== 0) {
                actionsPressed.moveHorizontalIntensity = keyboardHorizontal;
            }

            if (keysPressed['arrowleft'] || keysPressed['keya']) actionsPressed.moveLeft = true;
            if (keysPressed['arrowright'] || keysPressed['keyd']) actionsPressed.moveRight = true;
            if (keysPressed['arrowup'] || keysPressed['keyw']) actionsPressed.moveUp = true;
            if (keysPressed['arrowdown'] || keysPressed['keys']) actionsPressed.moveDown = true;
            if (keysPressed['space']) actionsPressed.jump = true;
            if (keysPressed['keyx']) actionsPressed.attack = true;

            // Handle single-press actions like jump and attack so holding the key/button doesn't trigger multiple jumps/attacks
            if (actionsPressed.jump) {
                if (!actionsPressed.jumpPressed) {
                    actionsPressed.jumpAction = true;
                    actionsPressed.jumpPressed = true;
                } else {
                    actionsPressed.jumpAction = false;
                }
            } else {
                actionsPressed.jumpPressed = false;
                actionsPressed.jumpAction = false;
            }

            if (actionsPressed.attack) {
                if (!actionsPressed.attackPressed) {
                    actionsPressed.attackAction = true;
                    actionsPressed.attackPressed = true;
                } else {
                    actionsPressed.attackAction = false;
                }
            } else {
                actionsPressed.attackPressed = false;
                actionsPressed.attackAction = false;
            }
            actionsPressed.runAction = actionsPressed.run;

            if (isCurrentScene3D) {
                stepAndRender3D(deltaTime, actionsPressed);
                frameCollisions = []; frameClicks = []; frameInteractions = []; frameJoystickEvents = []; frameTimerEvents = [];
                frameAttacks = []; frameKeyPresses = []; frameKeyReleases = []; frameObjectReleases = [];
                frameButtonDown = []; frameButtonUp = []; frameTriggerDown = []; frameTriggerUp = [];
                frameConsoleCommands = []; frameNetworkMessages = [];
                framePlayerJoined = false; framePlayerLeft = false;
                frameJoinedSlots = []; frameLeftSlots = [];
                frameMatchFound = false; frameReceiveNetworkMessage = false; frameDialogueEnd = false;
                stepMultiplayerNetSync();
                if (sceneGeneration === loopGen) {
                    animationFrameId = requestAnimationFrame(gameLoop);
                }
                return;
            }

            const controllablePlayers = gameObjects.filter(obj => 
                !obj.isUI && isObjectActiveInScene(obj) && obj.behaviors?.some(b => b.name === 'PlatformerCharacter' || b.name === 'TopDownRPGMovement' )
            );
            const netLocal2DPref = (isOnlineNetActive() && !playerWindowsEnabled)
                ? controllablePlayers.find(p => getObjectPlayerNumber(p) === netMpState.localSlot)
                : null;
            const currentControlledId = netLocal2DPref
                ? netLocal2DPref.id
                : (selectedPlayerId !== null && controllablePlayers.some(p => p.id === selectedPlayerId)
                    ? selectedPlayerId
                    : controllablePlayers[0]?.id);

            gameObjects.forEach(obj => {
                const solidPre2D = Boolean(obj._solidUpdatedInPrepass);

                if (!solidPre2D && obj.followTarget) {
                    const target = gameObjects.find(o => o.name === obj.followTarget);
                    if (target) {
                        const dx = target.x - obj.x;
                        const dy = target.y - obj.y;
                        const dist = Math.sqrt(dx * dx + dy * dy);
                        if (dist > 5) {
                            const speed = obj.followSpeed || 100;
                            const vx = (dx / dist) * speed * deltaTime;
                            const vy = (dy / dist) * speed * deltaTime;
                            obj.x += vx;
                            obj.y += vy;
                        }
                    }
                }

                if (!isObjectActiveInScene(obj)) return;

                if (obj.isProjectile) {
                    obj.x += (obj.vx || 0) * deltaTime;
                    obj.y += (obj.vy || 0) * deltaTime;
                    
                    if (obj.projectileLifetime !== undefined) {
                        obj.projectileLifetime -= deltaTime;
                        if (obj.projectileLifetime <= 0) {
                            setTimeout(() => {
                                gameObjects = gameObjects.filter(o => o.id !== obj.id);
                            }, 0);
                        }
                    }

                    // Check collisions with non-projectile objects
                    const projBox = getCollisionBox(obj);
                    for (const other of gameObjects) {
                        if (other.id !== obj.id && !other.isProjectile && !other.name.includes('Proyectil') && !other.behaviors?.some(b => b.name === 'Boss')) {
                            if (isColliding(projBox, getCollisionBox(other))) {
                                if (other.stats && !isObjectInvincible(other)) {
                                    other.stats.hp = Math.max(0, (other.stats.hp || 100) - 10);
                                }
                                setTimeout(() => {
                                    gameObjects = gameObjects.filter(o => o.id !== obj.id);
                                }, 0);
                                break;
                            }
                        }
                    }
                    return; // Skip standard behavior / scripting for temporary bullet objects
                }

                if (!solidPre2D && obj.oscillation) {
                    const time = (sceneElapsedMs - obj.oscillation.startTime) / 1000;
                    const offset = Math.sin(time * obj.oscillation.speed) * obj.oscillation.distance;
                    if (obj.oscillation.axis === 'x') {
                        obj.x = obj.oscillation.initialX + offset;
                    } else {
                        obj.y = obj.oscillation.initialY + offset;
                    }
                }

                // New Behaviors Implementation
                const patrolBehavior = !solidPre2D ? obj.behaviors?.find(b => b.name === 'Patrol') : undefined;
                if (patrolBehavior) {
                    const { speed = 50, range = 100, sticky = true } = patrolBehavior.properties;
                    if (obj.initialX === undefined) obj.initialX = obj.x;
                    const time = sceneElapsedMs / 1000;
                    const t = (time * speed) / Math.max(0.001, range) + 0.5;
                    const cycle = t % 2;
                    const offset = cycle < 1 ? cycle * range : (2 - cycle) * range;
                    const lastX = obj.x;
                    obj.x = obj.initialX + offset - range / 2;
                    obj.direction = cycle < 1 ? 'right' : 'left';
                    if (sticky && deltaTime > 0) {
                        obj.platformVx = (obj.x - lastX) / deltaTime;
                        obj.platformVy = 0;
                    }
                }

                const oscillateBehavior = !solidPre2D ? obj.behaviors?.find(b => b.name === 'Oscillate') : undefined;
                if (oscillateBehavior) {
                    const { axis = 'x', distance = 100, speed = 2, sticky = true } = oscillateBehavior.properties;
                    if (obj.initialX === undefined) obj.initialX = obj.x;
                    if (obj.initialY === undefined) obj.initialY = obj.y;
                    const time = sceneElapsedMs / 1000;
                    const offset = Math.sin(time * speed) * distance;
                    const lastX = obj.x;
                    const lastY = obj.y;
                    if (axis === 'x') {
                        obj.x = obj.initialX + offset;
                    } else {
                        obj.y = obj.initialY + offset;
                    }
                    if (sticky && deltaTime > 0) {
                        obj.platformVx = (obj.x - lastX) / deltaTime;
                        obj.platformVy = (obj.y - lastY) / deltaTime;
                    }
                }

                const rotateBehavior = obj.behaviors?.find(b => b.name === 'Rotate');
                if (rotateBehavior) {
                    const { rotationSpeed = 90 } = rotateBehavior.properties;
                    obj.rotation = ((obj.rotation || 0) + rotationSpeed * deltaTime) % 360;
                    if (obj.rotation < 0) obj.rotation += 360;
                }

                const pulseBehavior = obj.behaviors?.find(b => b.name === 'Pulse');
                if (pulseBehavior) {
                    const { distance = 0.2, speed = 2 } = pulseBehavior.properties;
                    if (obj.initialScaleX === undefined) obj.initialScaleX = obj.scaleX ?? 1;
                    if (obj.initialScaleY === undefined) obj.initialScaleY = obj.scaleY ?? 1;
                    const time = sceneElapsedMs / 1000;
                    const offset = Math.sin(time * speed) * distance;
                    obj.scaleX = Math.max(0.01, obj.initialScaleX + offset);
                    obj.scaleY = Math.max(0.01, obj.initialScaleY + offset);
                }

                const scoreCounterBehavior = obj.behaviors?.find(b => b.name === 'ScoreCounter');
                if (scoreCounterBehavior) {
                    const { variableName = 'score', format = 'Score: {value}' } = scoreCounterBehavior.properties;
                    const value = gameVariables[variableName] ?? 0;
                    obj.text = String(format).replace('{value}', String(value));
                }
                const textVarBehavior = obj.behaviors?.find(b => b.name === 'TextVariable');
                if (textVarBehavior) {
                    const { variableName = '', prefix = '', suffix = '' } = textVarBehavior.properties;
                    const value = variableName ? (gameVariables[variableName] ?? 0) : '';
                    obj.text = String(prefix || '') + String(value) + String(suffix || '');
                }

                const tweenPathBehavior = !solidPre2D ? obj.behaviors?.find(b => b.name === 'TweenPath') : undefined;
                if (tweenPathBehavior) {
                    const { speed = 100, loop = true, points: pointsStr = '0,0;100,100' } = tweenPathBehavior.properties;
                    const points = String(pointsStr).split(';').map((p) => { 
                        const parts = p.split(','); 
                        return { x: Number(parts[0] || 0), y: Number(parts[1] || 0) }; 
                    });
                    
                    if (obj.tweenPathIndex === undefined) obj.tweenPathIndex = 0;
                    if (obj.tweenPathProgress === undefined) obj.tweenPathProgress = 0;

                    const p1 = points[obj.tweenPathIndex];
                    const p2 = points[(obj.tweenPathIndex + 1) % points.length];
                    
                    if (p1 && p2) {
                        const dist = Math.sqrt((p2.x - p1.x)**2 + (p2.y - p1.y)**2);
                        if (dist === 0) {
                            obj.tweenPathIndex = (obj.tweenPathIndex + 1) % points.length;
                        } else {
                            const step = (speed * deltaTime) / dist;
                            obj.tweenPathProgress += step;
                            if (obj.tweenPathProgress >= 1) {
                                obj.tweenPathProgress = 0;
                                obj.tweenPathIndex = obj.tweenPathIndex + 1;
                                if (!loop && obj.tweenPathIndex >= points.length - 1) {
                                    obj.tweenPathIndex = points.length - 2;
                                    obj.tweenPathProgress = 1;
                                } else {
                                    obj.tweenPathIndex = obj.tweenPathIndex % points.length;
                                }
                            }
                            obj.x = p1.x + (p2.x - p1.x) * obj.tweenPathProgress;
                            obj.y = p1.y + (p2.y - p1.y) * obj.tweenPathProgress;
                        }
                    }
                }

                const bossBehavior = obj.behaviors?.find(b => b.name === 'Boss');
                if (bossBehavior) {
                    const bProps = bossBehavior.properties || {};
                    if (obj.bossSpeed === undefined) obj.bossSpeed = Number(bProps.speed !== undefined ? bProps.speed : 80);
                    if (obj.bossJumpForce === undefined) obj.bossJumpForce = Number(bProps.jumpForce !== undefined ? bProps.jumpForce : 300);
                    if (obj.bossAttackInterval === undefined) obj.bossAttackInterval = Number(bProps.attackInterval !== undefined ? bProps.attackInterval : 2);
                    if (obj.bossAttackSpeed === undefined) obj.bossAttackSpeed = Number(bProps.attackSpeed !== undefined ? bProps.attackSpeed : 300);
                    if (obj.bossFollowPlayer === undefined) obj.bossFollowPlayer = bProps.followPlayer !== undefined ? bProps.followPlayer : true;
                    if (obj.bossProjectileColor === undefined) obj.bossProjectileColor = bProps.projectileColor || '#ef4444';

                    const speed = obj.bossSpeed;
                    const jumpForce = obj.bossJumpForce;
                    const attackInterval = obj.bossAttackInterval;
                    const attackSpeed = obj.bossAttackSpeed;
                    const followPlayer = obj.bossFollowPlayer;
                    const projectileColor = obj.bossProjectileColor;

                    const playerObj = gameObjects.find(o => 
                        o.name.toLowerCase().includes('player') || 
                        o.name.toLowerCase().includes('jugador') ||
                        o.behaviors?.some(b => b.name === 'PlatformerCharacter' || b.name === 'TopDownRPGMovement')
                    );

                    if (followPlayer && playerObj) {
                        if (playerObj.x < obj.x) {
                            obj.direction = 'left';
                            obj.vx = -speed;
                        } else {
                            obj.direction = 'right';
                            obj.vx = speed;
                        }

                        const playerIsHigher = playerObj.y < obj.y - 40;
                        const isBlocked = Math.abs(obj.vx) > 0 && Math.abs((obj.lastX || 0) - obj.x) < 0.2;
                        if (obj.grounded && (isBlocked || (playerIsHigher && Math.random() < 0.015))) {
                            obj.vy = -jumpForce;
                            obj.grounded = false;
                        }
                        obj.lastX = obj.x;
                    }

                    if (!obj._lastAttackTime) obj._lastAttackTime = Date.now();
                    const now = Date.now();
                    if (now - obj._lastAttackTime > attackInterval * 1000) {
                        obj._lastAttackTime = now;
                        if (playerObj) {
                            const projId = Date.now() + Math.floor(Math.random() * 1000);
                            const angle = Math.atan2(playerObj.y - obj.y, playerObj.x - obj.x);
                            const projVx = Math.cos(angle) * attackSpeed;
                            const projVy = Math.sin(angle) * attackSpeed;

                            const bossProjectile = {
                                id: projId,
                                name: obj.name + '_Proyectil',
                                x: obj.direction === 'left' ? obj.x - 15 : obj.x + obj.width + 15,
                                y: obj.y + obj.height / 2 - 5,
                                width: 14,
                                height: 14,
                                color: projectileColor,
                                zIndex: 20,
                                vx: projVx,
                                vy: projVy,
                                isUI: false,
                                behaviors: [
                                    { name: 'Physics', properties: { gravity: 0 } }
                                ],
                                variables: [],
                                stats: { hp: 1, maxHp: 1, attack: 10 },
                                isProjectile: true,
                                projectileLifetime: 3.0
                            };

                            gameObjects.push(bossProjectile);
                        }
                    }
                }

                if (obj.rotationSpeed) {
                    obj.rotation = ((obj.rotation || 0) + obj.rotationSpeed * deltaTime) % 360;
                    if (obj.rotation < 0) obj.rotation += 360;
                }

                if (obj.scaleOscillation) {
                    const time = (sceneElapsedMs - obj.scaleOscillation.startTime) / 1000;
                    const offset = Math.sin(time * obj.scaleOscillation.speed) * obj.scaleOscillation.distance;
                    obj.scaleX = Math.max(0.01, obj.scaleOscillation.initialScaleX + offset);
                    obj.scaleY = Math.max(0.01, obj.scaleOscillation.initialScaleY + offset);
                } else {
                    if (obj.scaleSpeedX) {
                        obj.scaleX = Math.max(0.01, (obj.scaleX ?? 1) + obj.scaleSpeedX * deltaTime);
                    }
                    if (obj.scaleSpeedY) {
                        obj.scaleY = Math.max(0.01, (obj.scaleY ?? 1) + obj.scaleSpeedY * deltaTime);
                    }
                }

                if (obj.pendingMovements) {
                    obj.pendingMovements.forEach(move => {
                        const speed = Number(move.speed || 0);
                        const direction = (move.direction || '').toLowerCase();
                        switch (direction) {
                            case 'right': obj.x += speed * deltaTime; break;
                            case 'left': obj.x -= speed * deltaTime; break;
                            case 'up': obj.y -= speed * deltaTime; break;
                            case 'down': obj.y += speed * deltaTime; break;
                        }
                    });
                    obj.pendingMovements = [];
                }

                if (dragging && dragging.objectId === obj.id) {
                    obj.vx = 0;
                    obj.vy = 0;
                    return;
                }

                if (obj.isUI) {
                    obj.x += (obj.vx || 0) * deltaTime;
                    obj.y += (obj.vy || 0) * deltaTime;
                    return;
                }

                const objPlayerSlot2D = getObjectPlayerNumber(obj);
                const isRemoteNetControlled2D = Boolean(isOnlineNetActive() && !playerWindowsEnabled && objPlayerSlot2D > 0 && objPlayerSlot2D !== netMpState.localSlot);
                const hasRemote2D = isRemoteNetControlled2D ? Boolean(applyRemoteNetState2D(obj, objPlayerSlot2D, deltaTime)) : false;
                const isCurrentControlled = isRemoteNetControlled2D ? false : (objPlayerSlot2D > 0 ? true : (obj.id === currentControlledId));

                const platformer = obj.behaviors?.find(b => b.name === 'PlatformerCharacter');
                const hasRPGMovement = obj.behaviors?.some(b => b.name === 'TopDownRPGMovement');
                const rpgMovement = obj.behaviors?.find(b => b.name === 'TopDownRPGMovement');

                const isControllable = isCurrentControlled;

                let activeActions = isRemoteNetControlled2D
                    ? { moveLeft: false, moveRight: false, moveUp: false, moveDown: false, jump: false, jumpAction: false, attack: false, attackAction: false, run: false, moveHorizontalIntensity: 0, moveVerticalIntensity: 0, allowJoystick: false }
                    : (objPlayerSlot2D > 0 ? getPlayerActions(objPlayerSlot2D, obj) : actionsPressed);
                

                if (!hasRemote2D && platformer && !hasRPGMovement) {
                    let { speed, jumpForce } = platformer.properties;
                    if (obj._customRunActive && Number(obj._customRunSpeed) > 0) {
                        speed = Number(obj._customRunSpeed);
                    } else if (activeActions.run) {
                        speed = Number(obj._configuredSprintSpeed) > 0
                            ? Number(obj._configuredSprintSpeed)
                            : speed * 2;
                    }
                    
                    // Check ladder and climber behavior
                    const climber = obj.behaviors?.find(b => b.name === 'LadderClimber');
                    const ladders = gameObjects.filter(o => o.behaviors?.some(b => b.name === 'Ladder'));
                    const isOverlappingLadder = ladders.some(ladder => {
                        const box1 = getCollisionBox({...obj, ...getObjectAbsolutePosition(obj.id, objectsById)});
                        const box2 = getCollisionBox({...ladder, ...getObjectAbsolutePosition(ladder.id, objectsById)});
                        return box1.x < box2.x + box2.width &&
                               box1.x + box1.width > box2.x &&
                               box1.y < box2.y + box2.height &&
                               box1.y + box1.height > box2.y;
                    });

                    if (!isOverlappingLadder) {
                        obj.isClimbing = false;
                    } else if (climber && isControllable) {
                        const climbUpInput = activeActions.moveUp || (activeActions.moveVerticalIntensity && activeActions.moveVerticalIntensity < -0.3);
                        const climbDownInput = activeActions.moveDown || (activeActions.moveVerticalIntensity && activeActions.moveVerticalIntensity > 0.3);
                        if (climbUpInput || climbDownInput) {
                            obj.isClimbing = true;
                        }
                    }

                    if (isControllable) {
                        if (obj.isClimbing && climber) {
                            const climbSpeed = climber.properties?.speed ?? 100;
                            obj.vx = (activeActions.moveHorizontalIntensity || 0) * speed;
                            if ((obj.vx || 0) > 0) obj.direction = 'right';
                            if ((obj.vx || 0) < 0) obj.direction = 'left';

                            const climbUpInput = activeActions.moveUp || (activeActions.moveVerticalIntensity && activeActions.moveVerticalIntensity < -0.3);
                            const climbDownInput = activeActions.moveDown || (activeActions.moveVerticalIntensity && activeActions.moveVerticalIntensity > 0.3);
                            if (climbUpInput) {
                                obj.vy = -climbSpeed;
                            } else if (climbDownInput) {
                                obj.vy = climbSpeed;
                            } else {
                                obj.vy = 0; // Hanger
                            }

                            if (activeActions.jumpAction) {
                                obj.isClimbing = false;
                                obj.vy = -jumpForce;
                            }
                        } else {
                            const hasHorizInput = (activeActions.moveHorizontalIntensity || 0) !== 0;
                            const autoRunSpd2D = Number(obj._autoRunSpeed || 0);
                            if (hasHorizInput) {
                                obj.vx = (activeActions.moveHorizontalIntensity || 0) * speed;
                                obj._customVx = undefined;
                            } else if (autoRunSpd2D > 0) {
                                obj.vx = (obj.direction === 'left' ? -1 : 1) * autoRunSpd2D;
                            } else if (obj._customVx !== undefined) {
                                obj.vx = obj._customVx;
                            } else {
                                obj.vx = 0;
                            }
                            if ((obj.vx || 0) > 0) obj.direction = 'right';
                            if ((obj.vx || 0) < 0) obj.direction = 'left';

                            if (obj._customVy !== undefined) {
                                obj.vy = obj._customVy;
                                obj._customVy = undefined;
                            }

                            // Double Jump logic
                            if (activeActions.jumpAction) {
                                if (obj.grounded) {
                                    obj.vy = -jumpForce;
                                    obj.grounded = false;
                                    obj.doubleJumped = false;
                                } else if (!obj.doubleJumped && platformer.properties?.doubleJumpEnabled) {
                                    obj.vy = -jumpForce;
                                    obj.doubleJumped = true;
                                }
                            }
                        }
                        if (activeActions.attackAction) {
                            frameAttacks.push({ name: obj.name, id: obj.id });
                        }
                    } else {
                        if (obj._customVx !== undefined) {
                            obj.vx = obj._customVx;
                        } else if (obj.vx === undefined) {
                            obj.vx = 0;
                        }
                        if ((obj.vx || 0) > 0) obj.direction = 'right';
                        if ((obj.vx || 0) < 0) obj.direction = 'left';

                        if (obj._customVy !== undefined) {
                            obj.vy = obj._customVy;
                            obj._customVy = undefined;
                        }
                        if (obj.isClimbing) {
                            obj.vy = 0;
                        }
                    }
                }
                if (!hasRemote2D && rpgMovement) {
                    let { speed } = rpgMovement.properties;
                    if (obj._customRunActive && Number(obj._customRunSpeed) > 0) {
                        speed = Number(obj._customRunSpeed);
                    } else if (activeActions.run) {
                        speed = Number(obj._configuredSprintSpeed) > 0
                            ? Number(obj._configuredSprintSpeed)
                            : speed * 2;
                    }
                    
                    if (isControllable) {
                        if (joystickState.active && activeActions.allowJoystick) {
                            const maxDistance = joystickSize / 2;
                            const intensity = joystickState.distance / maxDistance;
                            const angleRad = joystickState.angle * Math.PI / 180;
                            obj.vx = speed * intensity * Math.cos(angleRad);
                            obj.vy = speed * intensity * Math.sin(angleRad);
                            obj._customVx = undefined;
                            obj._customVy = undefined;
                            if (Math.abs(joystickState.angle) > 90) {
                                obj.direction = 'left';
                            } else {
                                obj.direction = 'right';
                            }
                        } else {
                            let inputVx = 0;
                            let inputVy = 0;
                            if (activeActions.moveLeft) { inputVx = -speed; obj.direction = 'left'; }
                            if (activeActions.moveRight) { inputVx = speed; obj.direction = 'right'; }
                            if (activeActions.moveUp) inputVy = -speed;
                            if (activeActions.moveDown) inputVy = speed;
                            
                            if (inputVx !== 0 && inputVy !== 0) {
                                inputVx /= Math.sqrt(2);
                                inputVy /= Math.sqrt(2);
                            }

                            const autoRunSpdRpg = Number(obj._autoRunSpeed || 0);
                            if (inputVx !== 0 || inputVy !== 0) {
                                obj.vx = inputVx;
                                obj.vy = inputVy;
                                obj._customVx = undefined;
                                obj._customVy = undefined;
                            } else if (autoRunSpdRpg > 0) {
                                obj.vx = (obj.direction === 'left' ? -1 : 1) * autoRunSpdRpg;
                                obj.vy = 0;
                            } else {
                                if (obj._customVx !== undefined) {
                                    obj.vx = obj._customVx;
                                } else {
                                    obj.vx = 0;
                                }
                                if (obj._customVy !== undefined) {
                                    obj.vy = obj._customVy;
                                } else {
                                    obj.vy = 0;
                                }
                            }
                        }
                    } else {
                        if (obj._customVx !== undefined) {
                            obj.vx = obj._customVx;
                        } else if (obj.vx === undefined) {
                            obj.vx = 0;
                        }
                        if (obj._customVy !== undefined) {
                            obj.vy = obj._customVy;
                        } else if (obj.vy === undefined) {
                            obj.vy = 0;
                        }
                    }

                }

                if (!hasRemote2D) {
                    if (!platformer && !rpgMovement && Number(obj._autoRunSpeed || 0) > 0) {
                        obj.vx = (obj.direction === 'left' ? -1 : 1) * Number(obj._autoRunSpeed);
                    }

                    // Apply 2D knockback impulse across ALL 2D objects (Platformer, RPG, Physics, Boss, plain sprites)
                    const kbVx2D = obj.rpgKnockbackVx || 0;
                    const kbVy2D = obj.rpgKnockbackVy || 0;
                    if (rpgMovement && (kbVx2D || kbVy2D)) {
                        obj.vx = (obj.vx || 0) + kbVx2D;
                        obj.vy = (obj.vy || 0) + kbVy2D;
                    }

                    const physics = obj.behaviors?.find(b => ['Physics', 'PlatformerCharacter', 'Boss'].includes(b.name || ''));
                    if ((rpgMovement || physics) && obj._standingPlatformId) {
                        const plat2D = objectsById.get(obj._standingPlatformId);
                        if (plat2D) {
                            const isSticky2D = !(plat2D.behaviors?.some(b => (b.name === 'Oscillate' || b.name === 'Patrol') && b.properties?.sticky === false));
                            if (isSticky2D && (rpgMovement || (obj.vy || 0) >= -5)) {
                                obj.x += plat2D._platformDx || 0;
                                obj.y += plat2D._platformDy || 0;
                            }
                        }
                    }
                    if (rpgMovement) {
                    obj.x += (obj.vx || 0) * deltaTime;
                    let currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                    let objWithAbsPosH = {...obj, ...currentAbsPos};
                    for (const solidShape of staticCollisionShapes) {
                        if (obj.id !== solidShape.owner.id) {
                            const hBoxRpg = getCollisionBox(objWithAbsPosH);
                            const pDyRpg = solidShape.owner._platformDy || 0;
                            const mtvH = getCollisionMTV2D(hBoxRpg, solidShape);
                            if (mtvH) {
                                 if (pDyRpg < -0.001 && (hBoxRpg.y + hBoxRpg.height) <= (solidShape.y - pDyRpg) + 8) {
                                     obj.y += (solidShape.y - hBoxRpg.height) - hBoxRpg.y;
                                     obj._standingPlatformId = solidShape.owner.id;
                                     currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                     objWithAbsPosH = {...obj, ...currentAbsPos};
                                     continue;
                                 }
                                 const isHorizRpg = Math.abs(mtvH.x) >= Math.abs(mtvH.y);
                                 pushCollisionEvent({
                                     obj1Name: obj.name,
                                     obj2Name: solidShape.owner.name,
                                     type: isHorizRpg ? 'OnHorizontalCollision' : 'OnVerticalCollision',
                                     obj1Id: obj.id,
                                     obj2Id: solidShape.owner.id,
                                     dirX: isHorizRpg ? (mtvH.x < 0 ? -1 : 1) : 0,
                                     dirY: !isHorizRpg ? (mtvH.y < 0 ? -1 : 1) : 0
                                 });
                                 obj.x += mtvH.x;
                                 obj.y += mtvH.y;
                                 if (Math.abs(mtvH.x) >= Math.abs(mtvH.y)) { obj.vx = 0; obj.rpgKnockbackVx = 0; }
                                 currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                 objWithAbsPosH = {...obj, ...currentAbsPos};
                            }
                        }
                    }
                    
                    obj._standingPlatformId = null;
                    obj.y += (obj.vy || 0) * deltaTime;
                    currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                    let objWithAbsPosV = {...obj, ...currentAbsPos};
                    for (const solidShape of staticCollisionShapes) {
                        if (obj.id !== solidShape.owner.id) {
                            const verticalBox = getCollisionBox(objWithAbsPosV);
                            const mtvV = getCollisionMTV2D(verticalBox, solidShape);
                            if (mtvV) {
                                 const isVertRpg = Math.abs(mtvV.y) >= Math.abs(mtvV.x);
                                 pushCollisionEvent({
                                     obj1Name: obj.name,
                                     obj2Name: solidShape.owner.name,
                                     type: isVertRpg ? 'OnVerticalCollision' : 'OnHorizontalCollision',
                                     obj1Id: obj.id,
                                     obj2Id: solidShape.owner.id,
                                     dirX: !isVertRpg ? (mtvV.x < 0 ? -1 : 1) : 0,
                                     dirY: isVertRpg ? (mtvV.y < 0 ? -1 : 1) : 0
                                 });
                                 obj.x += mtvV.x;
                                 obj.y += mtvV.y;
                                 if (mtvV.y < 0) {
                                     obj._standingPlatformId = solidShape.owner.id;
                                 }
                                 if (Math.abs(mtvV.y) >= Math.abs(mtvV.x)) { obj.vy = 0; obj.rpgKnockbackVy = 0; }
                                 currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                 objWithAbsPosV = {...obj, ...currentAbsPos};
                            }
                        }
                    }
                } else if (physics) {
                    const wasGrounded2D = Boolean(obj.grounded);
                    let currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                    let objWithAbsPos = {...obj, ...currentAbsPos};
                    if ((obj.vy || 0) >= 0) {
                        for (const solidShape of staticCollisionShapes) {
                            if (obj.id === solidShape.owner.id) continue;
                            const pDy = solidShape.owner._platformDy || 0;
                            if (pDy < -0.001) {
                                const cBox = getCollisionBox(objWithAbsPos);
                                const overX = (cBox.x + 3) < (solidShape.x + solidShape.width) && (cBox.x + cBox.width - 3) > solidShape.x;
                                const prevTop = solidShape.y - pDy;
                                const feet = cBox.y + cBox.height;
                                if (overX && feet <= prevTop + 8 && feet > solidShape.y) {
                                    obj.y += (solidShape.y - cBox.height) - cBox.y;
                                    obj.vy = 0;
                                    obj.grounded = true;
                                    obj._standingPlatformId = solidShape.owner.id;
                                    currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                    objWithAbsPos = {...obj, ...currentAbsPos};
                                }
                            }
                        }
                    }

                    obj.x += ((obj.vx || 0) + kbVx2D) * deltaTime;
                    currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                    objWithAbsPos = {...obj, ...currentAbsPos};

                    for (const solidShape of staticCollisionShapes) {
                        if (obj.id !== solidShape.owner.id) {
                            const horizFullBox = getCollisionBox(objWithAbsPos);
                            const rotDegSolid = solidShape.owner.absRotation !== undefined ? solidShape.owner.absRotation : (solidShape.owner.rotation || 0);
                            const isRotatedSolid = Math.abs(rotDegSolid % 180) > 0.5 || !!(solidShape.owner.fixedColRotate || solidShape.owner.collision?.fixedColRotate);
                            if (isRotatedSolid) {
                                const surfaceY = getRotatedSurfaceY(horizFullBox.cx - horizFullBox.halfW, horizFullBox.halfW * 2, solidShape.owner);
                                if (surfaceY !== null) {
                                    const playerBottom = horizFullBox.y + horizFullBox.height;
                                    const rampSnapDownH = wasGrounded2D ? Math.max(28, Math.abs(obj.vx || 0) * deltaTime * 1.8 + 16) : 20;
                                    if ((obj.vy || 0) >= 0 && playerBottom >= surfaceY - 26 && playerBottom <= surfaceY + rampSnapDownH) {
                                        obj.y += (surfaceY - horizFullBox.height) - horizFullBox.y;
                                        obj.grounded = true;
                                        obj.doubleJumped = false;
                                        obj.vy = 0;
                                        currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                        objWithAbsPos = {...obj, ...currentAbsPos};
                                        continue;
                                    }
                                }
                            }

                            const horizontalBox = getCollisionBox(objWithAbsPos);
                            const shrinkAmountY = 3; 
                            const adjustedBoxH = {
                                ...horizontalBox,
                                y: horizontalBox.y + shrinkAmountY,
                                height: Math.max(1, horizontalBox.height - 2 * shrinkAmountY),
                                halfH: Math.max(0.5, horizontalBox.halfH - shrinkAmountY)
                            };

                            const mtvH = getCollisionMTV2D(adjustedBoxH, solidShape);
                            if (mtvH) {
                                const platDy = solidShape.owner._platformDy || 0;
                                if ((obj.vy || 0) >= 0 && platDy < -0.001 && (horizontalBox.y + horizontalBox.height) <= (solidShape.y - platDy) + 8) {
                                    obj.y += (solidShape.y - horizontalBox.height) - horizontalBox.y;
                                    obj.vy = 0;
                                    obj.grounded = true;
                                    obj._standingPlatformId = solidShape.owner.id;
                                    currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                    objWithAbsPos = {...obj, ...currentAbsPos};
                                    continue;
                                }

                                const maxStepUp = Math.max(12, platDy < 0 ? Math.ceil(Math.abs(platDy)) + 12 : 12);
                                let steppedUp = false;
                                
                                for (let step = 1; step <= maxStepUp; step++) {
                                    const testBox = { ...adjustedBoxH, y: adjustedBoxH.y - step, cy: adjustedBoxH.cy - step };
                                    if (!getCollisionMTV2D(testBox, solidShape)) {
                                        const clearedAll = staticCollisionShapes.every(otherShape => {
                                            if (obj.id === otherShape.owner.id) return true;
                                            const cStep = getCollisionBox({...objWithAbsPos, y: objWithAbsPos.y - step});
                                            const otherTestBox = { 
                                                ...cStep, 
                                                y: cStep.y + shrinkAmountY, 
                                                height: Math.max(1, cStep.height - 2 * shrinkAmountY),
                                                halfH: Math.max(0.5, cStep.halfH - shrinkAmountY)
                                            };
                                            return !getCollisionMTV2D(otherTestBox, otherShape);
                                        });
                                        if (clearedAll) {
                                            obj.y -= step;
                                            steppedUp = true;
                                            currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                            objWithAbsPos = {...obj, ...currentAbsPos};
                                            break;
                                        }
                                    }
                                }
                                
                                if (!steppedUp) {
                                    const isRotVert = isRotatedSolid && Math.abs(mtvH.y) > Math.abs(mtvH.x);
                                    pushCollisionEvent({
                                        obj1Name: obj.name,
                                        obj2Name: solidShape.owner.name,
                                        type: isRotVert ? 'OnVerticalCollision' : 'OnHorizontalCollision',
                                        obj1Id: obj.id,
                                        obj2Id: solidShape.owner.id,
                                        dirX: isRotVert ? 0 : (mtvH.x < 0 ? -1 : 1),
                                        dirY: isRotVert ? (mtvH.y < 0 ? -1 : 1) : 0
                                    });
                                    if (isRotatedSolid && Math.abs(mtvH.x) > 0 && Math.abs(mtvH.y) > 0) {
                                        obj.x += mtvH.x;
                                        obj.y += mtvH.y;
                                        if (mtvH.y < 0) {
                                            obj.grounded = true;
                                            obj.doubleJumped = false;
                                        }
                                    } else {
                                        obj.x += mtvH.x;
                                        obj.vx = 0;
                                        obj.rpgKnockbackVx = 0;
                                    }
                                    currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                    objWithAbsPos = {...obj, ...currentAbsPos};
                                }
                            }
                        }
                    }

                    obj.grounded = false;
                    obj._standingPlatformId = null;
                    const gravity = (obj.isClimbing || obj.parentId) ? 0 : Number(physics.properties?.gravity !== undefined ? physics.properties.gravity : 500);
                    if (!obj.isClimbing && !obj.parentId) {
                        obj.vy = (obj.vy || 0) + gravity * deltaTime;
                    }
                    const preMoveBoxV = getCollisionBox(objWithAbsPos);
                    obj.y += (obj.vy || 0) * deltaTime;
                    
                    currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                    objWithAbsPos = {...obj, ...currentAbsPos};

                    for (const solidShape of staticCollisionShapes) {
                        if (obj.id !== solidShape.owner.id) {
                            const verticalBox = getCollisionBox(objWithAbsPos);
                            const rotDegSolid = solidShape.owner.absRotation !== undefined ? solidShape.owner.absRotation : (solidShape.owner.rotation || 0);
                            const isRotatedSolid = Math.abs(rotDegSolid % 180) > 0.5 || !!(solidShape.owner.fixedColRotate || solidShape.owner.collision?.fixedColRotate);
                            
                            if (isRotatedSolid) {
                                const surfaceY = getRotatedSurfaceY(verticalBox.cx - verticalBox.halfW, verticalBox.halfW * 2, solidShape.owner);
                                if (surfaceY !== null) {
                                    const playerBottom = verticalBox.y + verticalBox.height;
                                    const fallMargin = wasGrounded2D
                                        ? Math.max(24, Math.abs(obj.vx || 0) * deltaTime * 1.8 + Math.abs(obj.vy || 0) * deltaTime + 16)
                                        : Math.max(20, Math.abs(obj.vy || 0) * deltaTime + 14);
                                    if ((obj.vy || 0) >= 0 && playerBottom >= surfaceY - 14 && playerBottom <= surfaceY + fallMargin) {
                                        pushCollisionEvent({ obj1Name: obj.name, obj2Name: solidShape.owner.name, type: 'OnVerticalCollision', obj1Id: obj.id, obj2Id: solidShape.owner.id, dirX: 0, dirY: -1 });
                                        obj.y += (surfaceY - verticalBox.height) - verticalBox.y;
                                        obj.grounded = true;
                                        obj.doubleJumped = false;
                                        obj.vy = 0;
                                        obj._standingPlatformId = solidShape.owner.id;
                                        currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                        objWithAbsPos = {...obj, ...currentAbsPos};
                                        continue;
                                    }
                                }
                            }

                            const shrinkAmountX = 3;
                            const adjustedBoxV = {
                                ...verticalBox,
                                x: verticalBox.x + shrinkAmountX,
                                width: Math.max(1, verticalBox.width - 2 * shrinkAmountX),
                                halfW: Math.max(0.5, verticalBox.halfW - shrinkAmountX)
                            };

                            const mtvV = getCollisionMTV2D(adjustedBoxV, solidShape);
                            if (mtvV) {
                                const vObjCY = verticalBox.y + verticalBox.height / 2;
                                const vSolCY = solidShape.y + solidShape.height / 2;
                                const isLandingTop = mtvV.y < 0 || vObjCY <= vSolCY;
                                pushCollisionEvent({ obj1Name: obj.name, obj2Name: solidShape.owner.name, type: 'OnVerticalCollision', obj1Id: obj.id, obj2Id: solidShape.owner.id, dirX: 0, dirY: isLandingTop ? -1 : 1 });
                                if (isRotatedSolid) {
                                    obj.x += mtvV.x;
                                    obj.y += mtvV.y;
                                    if (mtvV.y < -0.25 * mtvV.depth && (obj.vy || 0) >= 0) {
                                        obj.grounded = true;
                                        obj.doubleJumped = false;
                                        obj.vy = 0;
                                        obj._standingPlatformId = solidShape.owner.id;
                                    } else if (mtvV.y > 0.25 * mtvV.depth && (obj.vy || 0) < 0) {
                                        obj.vy = 0;
                                    }
                                } else {
                                    const vObjCenterY = verticalBox.y + verticalBox.height / 2;
                                    const vSolidCenterY = solidShape.y + solidShape.height / 2;
                                    const wasAbove = preMoveBoxV.y + preMoveBoxV.height <= solidShape.y + 1.5;
                                    const wasBelow = preMoveBoxV.y >= solidShape.y + solidShape.height - 1.5;
                                    if ((obj.vy || 0) >= 0 && (wasAbove || vObjCenterY <= vSolidCenterY + solidShape.height * 0.25)) {
                                        obj.y += (solidShape.y - verticalBox.height) - verticalBox.y;
                                        obj.grounded = true;
                                        obj.doubleJumped = false;
                                        obj.vy = 0;
                                        obj._standingPlatformId = solidShape.owner.id;
                                    } else if ((obj.vy || 0) < 0 && (wasBelow || vObjCenterY >= vSolidCenterY)) {
                                        obj.y += (solidShape.y + solidShape.height) - verticalBox.y;
                                        obj.vy = 0;
                                    }
                                }
                                currentAbsPos = getObjectAbsolutePosition(obj.id, objectsById);
                                objWithAbsPos = {...obj, ...currentAbsPos};
                            }
                        }
                    }
                    } else {
                        obj.x += ((obj.vx || 0) + kbVx2D) * deltaTime;
                        obj.y += ((obj.vy || 0) + kbVy2D) * deltaTime;
                    }
                }

                // Frame-rate-independent knockback decay for ALL 2D objects
                if (!hasRemote2D && (obj.rpgKnockbackVx || obj.rpgKnockbackVy)) {
                    const kbDamp2D = Math.exp(-8.5 * deltaTime);
                    obj.rpgKnockbackVx = (obj.rpgKnockbackVx || 0) * kbDamp2D;
                    obj.rpgKnockbackVy = (obj.rpgKnockbackVy || 0) * kbDamp2D;
                    if (Math.abs(obj.rpgKnockbackVx) < 4) obj.rpgKnockbackVx = 0;
                    if (Math.abs(obj.rpgKnockbackVy) < 4) obj.rpgKnockbackVy = 0;
                }

                // Clamp to camera bounds if enabled and object is a player/moving character
                if (currentScene?.cameraBounds?.enabled && !obj.isUI) {
                    const hasMovement = (obj.behaviors || []).some(b => ['PlatformerCharacter', 'TopDownRPGMovement'].includes(b.name)) ||
                                        ['player', 'jugador', 'jugador_1', 'player_1'].includes(obj.name.toLowerCase());
                    if (hasMovement) {
                        const bounds = currentScene.cameraBounds;
                        const bX = Number(bounds.x || 0);
                        const bY = Number(bounds.y || 0);
                        const bW = Math.max(10, Number(bounds.width || 100));
                        const bH = Math.max(10, Number(bounds.height || 100));
                        const box = getCollisionBox(obj);
                        const offX = box.x - obj.x;
                        const offY = box.y - obj.y;

                        if (bW < box.width) {
                            obj.x = bX + (bW - box.width) / 2 - offX;
                            obj.vx = 0;
                        } else {
                            const minX = bX - offX;
                            const maxX = bX + bW - box.width - offX;
                            if (obj.x < minX) {
                                obj.x = minX;
                                obj.vx = 0;
                            } else if (obj.x > maxX) {
                                obj.x = maxX;
                                obj.vx = 0;
                            }
                        }

                        if (bH < box.height) {
                            obj.y = bY + (bH - box.height) / 2 - offY;
                            obj.vy = 0;
                        } else {
                            const minY = bY - offY;
                            const maxY = bY + bH - box.height - offY;
                            if (obj.y < minY) {
                                obj.y = minY;
                                obj.vy = 0;
                            } else if (obj.y > maxY) {
                                obj.y = maxY;
                                obj.vy = 0;
                            }
                        }
                    }
                }

                // Post-physics unified automatic animations for Platformer and RPG characters
                const mpPlatBehav = obj.behaviors?.find(b => b.name === 'MultiplayerTag' && b.properties?.movementType === 'platformer');
                const platBehav = obj.behaviors?.find(b => b.name === 'PlatformerCharacter') || mpPlatBehav;
                const isPlayerControlled = platBehav || rpgMovement;
                const clearAutoAnim2D = (onlyAir) => {
                    const currentAnim = activeAnimations.get(obj.id);
                    if (!currentAnim) return;
                    const animNameL = String(currentAnim.animation?.name || '').toLowerCase();
                    const isAirAnim = currentAnim.autoKind === 'air' ||
                        animNameL.includes('jump') || animNameL.includes('salto') || animNameL.includes('saltar') || animNameL.includes('brinco') ||
                        animNameL.includes('fall') || animNameL.includes('caer') || animNameL.includes('caida') || animNameL.includes('caída');
                    if (onlyAir ? (currentAnim.autoKind === 'air' || (isAirAnim && currentAnim.animation?.loop)) : currentAnim.animation?.loop) {
                        activeAnimations.delete(obj.id);
                        const originalObject = (currentScene?.gameObjects || []).find(o => o.id === obj.id)
                            || (obj._templateName ? (currentScene?.gameObjects || []).find(o => o.name === obj._templateName) : null);
                        const restoredImg = originalObject ? originalObject.imageUrl : obj._baseImageUrl;
                        if (restoredImg !== undefined) {
                            obj.imageUrl = restoredImg;
                            obj.animOffsetX = 0;
                            obj.animOffsetY = 0;
                            obj.animRotation = 0;
                            obj.animScaleX = 1;
                            obj.animScaleY = 1;
                        }
                    }
                };

                if (isPlayerControlled) {
                    const allObjAnims2D = [...animations, ...(obj.animations || [])];
                    const adaptPoseTo2D = (poseAnim) => {
                        if (!poseAnim || !poseAnim.frames || poseAnim.frames.length === 0) return null;
                        return {
                            id: poseAnim.id,
                            name: poseAnim.name,
                            loop: poseAnim.loop !== false,
                            frames: poseAnim.frames.map(f => ({
                                assetId: f.assetId || '',
                                imageUrl: f.imageUrl,
                                duration: Math.max(20, Number(f.duration) || 150),
                                x: (f.position?.x || 0) * 50,
                                y: -(f.position?.y || 0) * 50,
                                rotation: f.rotation?.z || f.rotation?.y || 0,
                                scaleX: f.scale?.x ?? 1,
                                scaleY: f.scale?.y ?? 1
                            }))
                        };
                    };
                    const resolve2DAnimByIdOrKeywords = (preferredId, keywords) => {
                        if (preferredId) {
                            const byId = allObjAnims2D.find(a => (String(a.id) === String(preferredId) || a.name === preferredId) && a.frames && a.frames.length > 0);
                            if (byId) return byId;
                            const poseMatch = (poseAnimations || []).find(p => (String(p.id) === String(preferredId) || p.name === preferredId) && p.frames && p.frames.length > 0);
                            if (poseMatch) return adaptPoseTo2D(poseMatch);
                        }
                        if (keywords && keywords.length > 0) {
                            const objL = (obj.name || '').toLowerCase();
                            const withObjName = allObjAnims2D.find(a => {
                                if (!a.frames || a.frames.length === 0) return false;
                                const nl = (a.name || '').toLowerCase();
                                return nl.includes(objL) && keywords.some(kw => nl.includes(kw));
                            });
                            if (withObjName) return withObjName;
                            const anyAnim = allObjAnims2D.find(a => {
                                if (!a.frames || a.frames.length === 0) return false;
                                const nl = (a.name || '').toLowerCase();
                                return keywords.some(kw => nl.includes(kw));
                            });
                            if (anyAnim) return anyAnim;
                        }
                        return null;
                    };

                    const activeBehav = rpgMovement || platBehav;
                    const idleAnimId = activeBehav?.properties?.idleAnimId;
                    const runAnimId = activeBehav?.properties?.runAnimId;
                    const jumpAnimId = activeBehav?.properties?.jumpAnimId;
                    const fallAnimId = activeBehav?.properties?.fallAnimId;
                    const attackAnimId = activeBehav?.properties?.attackAnimId;

                    const remoteAttack2D = Boolean(obj._netRemoteAttack);
                    obj._netRemoteAttack = false;
                    const localAttack2D = (isControllable && activeActions.attackAction) || frameAttacks.some(a => a.id === obj.id);
                    if (!isRemoteNetControlled2D && localAttack2D) obj._pendingNetAttack = true;
                    const isAttackingNow = localAttack2D || remoteAttack2D;
                    const nowTime = performance.now();

                    // 1. Resolve Attack Animation
                    if (isAttackingNow) {
                        const matchingAttackAnim = resolve2DAnimByIdOrKeywords(attackAnimId, ['attack', 'atacar', 'golpe']);

                        let attackDuration = 350;
                        if (matchingAttackAnim) {
                            attackDuration = matchingAttackAnim.frames.reduce((sum, f) => sum + Math.max(20, Number(f?.duration) || 100), 0);
                            if (attackDuration <= 0) attackDuration = 350;
                        }

                        obj.rpgAttackEndTime = nowTime + attackDuration;

                        if (matchingAttackAnim) {
                            const currentAnim = activeAnimations.get(obj.id);
                            if (!currentAnim || String(currentAnim.animation.id) !== String(matchingAttackAnim.id)) {
                                const animCopy = JSON.parse(JSON.stringify(matchingAttackAnim));
                                animCopy.loop = false;
                                activeAnimations.set(obj.id, {
                                    animation: animCopy,
                                    startTime: nowTime,
                                    startedContinuous: false,
                                    isOneShotProtected: true,
                                    isAutoAnim: true,
                                    autoKind: 'attack'
                                });
                            }
                        }
                    }

                    const isCurrentlyAttacking = nowTime < (obj.rpgAttackEndTime || 0);
                    const hasScriptAnimActive = obj._scriptAnimTime && (nowTime - obj._scriptAnimTime < 120);

                    if (!isCurrentlyAttacking && !hasScriptAnimActive) {
                        // 2. Resolve Jump / Fall Animation (Platformer only, when not grounded and not climbing)
                        const isJumpingState = platBehav && !obj.grounded && !obj.isClimbing;

                        if (isJumpingState) {
                            const isFalling2D = (obj.vy || 0) > 0.5;
                            let targetAirAnim = undefined;

                            if (isFalling2D) {
                                targetAirAnim = resolve2DAnimByIdOrKeywords(fallAnimId, ['fall', 'caer', 'caida', 'caída']) ||
                                    resolve2DAnimByIdOrKeywords(jumpAnimId, ['jump', 'salto', 'saltar', 'brinco']);
                            } else {
                                targetAirAnim = resolve2DAnimByIdOrKeywords(jumpAnimId, ['jump', 'salto', 'saltar', 'brinco']) ||
                                    resolve2DAnimByIdOrKeywords(fallAnimId, ['fall', 'caer', 'caida', 'caída']);
                            }

                            if (targetAirAnim) {
                                const currentAnim = activeAnimations.get(obj.id);
                                if (!currentAnim || String(currentAnim.animation.id) !== String(targetAirAnim.id)) {
                                    const animCopy = JSON.parse(JSON.stringify(targetAirAnim));
                                    animCopy.loop = true;
                                    activeAnimations.set(obj.id, {
                                        animation: animCopy,
                                        startTime: nowTime,
                                        startedContinuous: true,
                                        isOneShotProtected: false,
                                        isAutoAnim: true,
                                        autoKind: 'air'
                                    });
                                }
                            }
                        }
                        // 3. Resolve Running / Walking Animation
                        else if (Math.abs(obj.vx || 0) > 1 || (platBehav ? false : Math.abs(obj.vy || 0) > 1)) {
                            const matchingWalkAnim = resolve2DAnimByIdOrKeywords(runAnimId, ['walk', 'run', 'move', 'caminar', 'correr', 'moverse']);

                            if (matchingWalkAnim) {
                                const currentAnim = activeAnimations.get(obj.id);
                                if (!currentAnim || String(currentAnim.animation.id) !== String(matchingWalkAnim.id)) {
                                    const animCopy = JSON.parse(JSON.stringify(matchingWalkAnim));
                                    animCopy.loop = true;
                                    activeAnimations.set(obj.id, {
                                        animation: animCopy,
                                        startTime: nowTime,
                                        startedContinuous: true,
                                        isOneShotProtected: false,
                                        isAutoAnim: true,
                                        autoKind: 'run'
                                    });
                                }
                            } else {
                                clearAutoAnim2D(true);
                            }
                        }
                        // 4. Resolve Idle Animation
                        else {
                            const matchingIdleAnim = resolve2DAnimByIdOrKeywords(idleAnimId, ['idle', 'quieto', 'parado', 'stand', 'reposo']);

                            if (matchingIdleAnim) {
                                const currentAnim = activeAnimations.get(obj.id);
                                if (!currentAnim || String(currentAnim.animation.id) !== String(matchingIdleAnim.id)) {
                                    const animCopy = JSON.parse(JSON.stringify(matchingIdleAnim));
                                    animCopy.loop = true;
                                    activeAnimations.set(obj.id, {
                                        animation: animCopy,
                                        startTime: nowTime,
                                        startedContinuous: true,
                                        isOneShotProtected: false,
                                        isAutoAnim: true,
                                        autoKind: 'idle'
                                    });
                                }
                            } else {
                                clearAutoAnim2D(false);
                            }
                        }
                    }
                } else {
                    clearAutoAnim2D(false);
                }

                // Centralized Online Multiplayer sync for local player character in exported build
                if (typeof socket !== 'undefined' && socket && isControllable) {
                    const now = Date.now();
                    const stateString = JSON.stringify({
                        x: obj.x,
                        y: obj.y,
                        vx: obj.vx,
                        vy: obj.vy,
                        direction: obj.direction,
                        isClimbing: obj.isClimbing,
                        grounded: obj.grounded,
                        actions: activeActions
                    });
                    
                    if (typeof lastEmittedState === 'undefined') {
                        window._lastEmittedState = stateString;
                        window._lastEmitTime = now;
                    }
                    const stateChanged = stateString !== (window._lastEmittedState || '');
                    const timeElapsed = now - (window._lastEmitTime || 0);
                    
                    if (stateChanged || timeElapsed >= 40) {
                        window._lastEmitTime = now;
                        window._lastEmittedState = stateString;
                        
                        if (typeof socket.emit === 'function') {
                            socket.emit('update-player', {
                                roomId: currentScene.name || 'default-room',
                                playerState: {
                                    x: obj.x,
                                    y: obj.y,
                                    vx: obj.vx,
                                    vy: obj.vy,
                                    direction: obj.direction,
                                    isClimbing: obj.isClimbing,
                                    grounded: obj.grounded,
                                    actions: activeActions
                                }
                            });
                        }
                    }
                }
            });

            const collidables = gameObjects.map(o => ({...o, ...getObjectAbsolutePosition(o.id, objectsById)})).filter(o => !o.isUI && o.visible !== false && (o.isTouchable ?? true) && isObjectActiveInScene(o));
            for (let i = 0; i < collidables.length; i++) {
                if (sceneGeneration !== loopGen) return;
                for (let j = i + 1; j < collidables.length; j++) {
                    if (sceneGeneration !== loopGen) return;
                    const box1 = getCollisionBox(collidables[i]);
                    const box2 = getCollisionBox(collidables[j]);
                    if (isColliding(box1, box2)) {
                        pushCollisionEvent({ obj1Name: collidables[i].name, obj2Name: collidables[j].name, type: 'OnCollisionWith', obj1Id: collidables[i].id, obj2Id: collidables[j].id });
                        const originalObj1 = objectsById.get(collidables[i].id);
                        const originalObj2 = objectsById.get(collidables[j].id);
                        handleTeamCollisionPair(originalObj1, originalObj2);
                        const overlapX = Math.min(box1.x + box1.width, box2.x + box2.width) - Math.max(box1.x, box2.x);
                        const overlapY = Math.min(box1.y + box1.height, box2.y + box2.height) - Math.max(box1.y, box2.y);
                        const c1x = box1.cx ?? (box1.x + box1.width / 2);
                        const c1y = box1.cy ?? (box1.y + box1.height / 2);
                        const c2x = box2.cx ?? (box2.x + box2.width / 2);
                        const c2y = box2.cy ?? (box2.y + box2.height / 2);
                        const prev1 = originalObj1?._prevColBox2D;
                        const prev2 = originalObj2?._prevColBox2D;
                        const wasSepV = prev1 && prev2 && ((prev1.y + prev1.height <= prev2.y + 4) || (prev1.y >= prev2.y + prev2.height - 4));
                        const wasSepH = prev1 && prev2 && ((prev1.x + prev1.width <= prev2.x + 4) || (prev1.x >= prev2.x + prev2.width - 4));
                        const dirXVal = c1x <= c2x ? -1 : 1;
                        const dirYVal = c1y <= c2y ? -1 : 1;
                        let axisType;
                        let finalDirX = 0;
                        let finalDirY = 0;
                        if (wasSepV && !wasSepH) {
                            axisType = 'OnVerticalCollision';
                            finalDirY = (prev1.y + prev1.height / 2) <= (prev2.y + prev2.height / 2) ? -1 : 1;
                        } else if (wasSepH && !wasSepV) {
                            axisType = 'OnHorizontalCollision';
                            finalDirX = (prev1.x + prev1.width / 2) <= (prev2.x + prev2.width / 2) ? -1 : 1;
                        } else {
                            const mtvCol = (box1.rotRad || box2.rotRad) ? getCollisionMTV2D(box1, box2) : null;
                            if (mtvCol && Math.abs(Math.abs(mtvCol.x) - Math.abs(mtvCol.y)) > 0.5) {
                                if (Math.abs(mtvCol.x) > Math.abs(mtvCol.y)) {
                                    axisType = 'OnHorizontalCollision';
                                    finalDirX = dirXVal;
                                } else {
                                    axisType = 'OnVerticalCollision';
                                    finalDirY = dirYVal;
                                }
                            } else if (Math.abs(overlapX - overlapY) > 1) {
                                if (overlapX < overlapY) {
                                    axisType = 'OnHorizontalCollision';
                                    finalDirX = dirXVal;
                                } else {
                                    axisType = 'OnVerticalCollision';
                                    finalDirY = dirYVal;
                                }
                            } else {
                                const relVx = Math.abs((collidables[i].vx || 0) - (collidables[j].vx || 0));
                                const relVy = Math.abs((collidables[i].vy || 0) - (collidables[j].vy || 0));
                                if (relVx > relVy + 1 || (Math.abs(relVx - relVy) <= 1 && Math.abs(c1x - c2x) / Math.max(1, box1.width + box2.width) >= Math.abs(c1y - c2y) / Math.max(1, box1.height + box2.height))) {
                                    axisType = 'OnHorizontalCollision';
                                    finalDirX = dirXVal;
                                } else {
                                    axisType = 'OnVerticalCollision';
                                    finalDirY = dirYVal;
                                }
                            }
                        }
                        pushCollisionEvent({ obj1Name: collidables[i].name, obj2Name: collidables[j].name, type: axisType, obj1Id: collidables[i].id, obj2Id: collidables[j].id, dirX: finalDirX, dirY: finalDirY });
                    }
                }
            }
            const dispatchedColScripts2D = new Set();
            frameCollisions.forEach(c => {
                if (sceneGeneration !== loopGen) return;
                const o1 = objectsById.get(c.obj1Id);
                const o2 = objectsById.get(c.obj2Id);
                if (o1?.scripts) {
                    const targetsDict1 = o2 ? { [o2.name]: [o2] } : {};
                    o1.scripts.forEach(s => {
                        if (sceneGeneration !== loopGen) return;
                        if (s.trigger === 'OnTeamCollision') {
                            if (o2 && matchesTeamQuery(o2, s.params?.teamName || s.params?.targetObjectName)) {
                                const sId = s.id || s.trigger;
                                const k = o1.id + ':' + o2.id + ':' + sId;
                                if (!dispatchedColScripts2D.has(k)) {
                                    dispatchedColScripts2D.add(k);
                                    executeActionsSequential(s.actions, o1, false, deltaTime, false, targetsDict1, 'obj-' + o1.id + '-script-' + sId);
                                }
                            }
                        } else if (['OnCollisionWith', 'OnVerticalCollision', 'OnHorizontalCollision'].includes(s.trigger)) {
                            const condObj = { object: o1.name, trigger: s.trigger, target: s.params?.targetObjectName, params: s.params };
                            const res = matchesCollisionCondition(c, condObj);
                            if (res.matched && res.obj1Id === o1.id) {
                                const sId = s.id || s.trigger;
                                const k = o1.id + ':' + res.obj2Id + ':' + sId;
                                if (!dispatchedColScripts2D.has(k)) {
                                    dispatchedColScripts2D.add(k);
                                    executeActionsSequential(s.actions, o1, false, deltaTime, false, targetsDict1, 'obj-' + o1.id + '-script-' + sId);
                                }
                            }
                        }
                    });
                }
                if (sceneGeneration !== loopGen) return;
                if (o2?.scripts) {
                    const targetsDict2 = o1 ? { [o1.name]: [o1] } : {};
                    o2.scripts.forEach(s => {
                        if (sceneGeneration !== loopGen) return;
                        if (s.trigger === 'OnTeamCollision') {
                            if (o1 && matchesTeamQuery(o1, s.params?.teamName || s.params?.targetObjectName)) {
                                const sId = s.id || s.trigger;
                                const k = o2.id + ':' + o1.id + ':' + sId;
                                if (!dispatchedColScripts2D.has(k)) {
                                    dispatchedColScripts2D.add(k);
                                    executeActionsSequential(s.actions, o2, false, deltaTime, false, targetsDict2, 'obj-' + o2.id + '-script-' + sId);
                                }
                            }
                        } else if (['OnCollisionWith', 'OnVerticalCollision', 'OnHorizontalCollision'].includes(s.trigger)) {
                            const condObj = { object: o2.name, trigger: s.trigger, target: s.params?.targetObjectName, params: s.params };
                            const res = matchesCollisionCondition(c, condObj);
                            if (res.matched && res.obj1Id === o2.id) {
                                const sId = s.id || s.trigger;
                                const k = o2.id + ':' + res.obj2Id + ':' + sId;
                                if (!dispatchedColScripts2D.has(k)) {
                                    dispatchedColScripts2D.add(k);
                                    executeActionsSequential(s.actions, o2, false, deltaTime, false, targetsDict2, 'obj-' + o2.id + '-script-' + sId);
                                }
                            }
                        }
                    });
                }
            });
            if (sceneGeneration !== loopGen) return;
            
            gameObjects.forEach(obj => {
                if (sceneGeneration !== loopGen) return;
                obj.scripts?.forEach(script => {
                    if (sceneGeneration !== loopGen) return;
                    const scriptId = script.id || script.trigger;
                    if (script.trigger === 'OnUpdate' || script.trigger === 'Always') {
                        executeActionsSequential(script.actions, obj, true, deltaTime, false, undefined, 'obj-' + obj.id + '-script-' + scriptId);
                    } else if (!['OnStart', 'OnClick', 'OnCollisionWith', 'OnVerticalCollision', 'OnHorizontalCollision', 'OnTimerElapsed', 'OnObjectReleased'].includes(script.trigger)) {
                        const mockCond = { trigger: script.trigger, object: obj.name, params: script.params, target: script.params?.targetObjectName };
                        if (checkCondition(mockCond, obj)) {
                            const isOneShotScript = ONE_SHOT_TRIGGERS.has(script.trigger);
                            if (script.trigger === 'OnPlayerJoined' && !Number(script.params?.playerSlot || 0) && frameJoinedSlots.length > 0) {
                                frameJoinedSlots.forEach(jSlot2D => {
                                    executeActionsSequential(script.actions, obj, false, deltaTime, false, undefined, 'obj-' + obj.id + '-script-' + scriptId + '-join-' + jSlot2D);
                                });
                            } else if (script.trigger === 'OnPlayerLeft' && !Number(script.params?.playerSlot || 0) && frameLeftSlots.length > 0) {
                                frameLeftSlots.forEach(lSlot2D => {
                                    executeActionsSequential(script.actions, obj, false, deltaTime, false, undefined, 'obj-' + obj.id + '-script-' + scriptId + '-left-' + lSlot2D);
                                });
                            } else {
                                executeActionsSequential(script.actions, obj, !isOneShotScript, deltaTime, false, undefined, 'obj-' + obj.id + '-script-' + scriptId);
                            }
                        }
                    }
                });
                if (sceneGeneration !== loopGen) return;

                if (!obj._solidUpdatedInPrepass && obj.tweens) {
                    obj.tweens = obj.tweens.filter(tween => {
                        const elapsed = sceneElapsedMs - tween.startTime;
                        const progress = Math.min(1, elapsed / Math.max(1, tween.duration));
                        
                        if (tween.type === 'position') {
                            obj.x = tween.startX + (tween.endX - tween.startX) * progress;
                            obj.y = tween.startY + (tween.endY - tween.startY) * progress;
                        } else if (tween.type === 'rotation') {
                            obj.rotation = tween.startRotation + (tween.endRotation - tween.startRotation) * progress;
                        } else if (tween.type === 'scale') {
                            obj.scaleX = Math.max(0.01, tween.startScaleX + (tween.endScaleX - tween.startScaleX) * progress);
                            obj.scaleY = Math.max(0.01, tween.startScaleY + (tween.endScaleY - tween.startScaleY) * progress);
                        }
                        
                        return progress < 1;
                    });
                }
            });
            if (sceneGeneration !== loopGen) return;

            updateInteractables();

            evaluateEvents(deltaTime);
            if (sceneGeneration !== loopGen) return;
            stepActiveSequences(deltaTime);
            if (sceneGeneration !== loopGen) return;

            // Save end-of-frame solid positions for accurate platform carry on the next 2D frame
            gameObjects.forEach(s => {
                s._solidUpdatedInPrepass = false;
                if (!s.isUI && s.behaviors?.some(b => b.name === 'Solid')) {
                    s._lastSolidX = s.x;
                    s._lastSolidY = s.y;
                }
            });
            frameKeyPresses = [];
            frameKeyReleases = [];
            frameCollisions = []; frameClicks = []; frameObjectReleases = []; frameInteractions = []; frameTimerEvents = []; frameAttacks = []; frameDialogueEnd = false;
            frameConsoleCommands = []; frameNetworkMessages = [];
            framePlayerJoined = false; framePlayerLeft = false;
            frameJoinedSlots = []; frameLeftSlots = [];
            frameMatchFound = false; frameReceiveNetworkMessage = false;

            stepActiveAnimations2D(now);
            
            gameObjects.forEach(obj => {
                if (obj.attackEndTime !== undefined && Date.now() < obj.attackEndTime) {
                    const remaining = obj.attackEndTime - Date.now();
                    const progress = Math.max(0, Math.min(1, remaining / 150));
                    const swingAngle = 45 * progress;
                    obj.animRotation = (obj.direction === 'left' ? -swingAngle : swingAngle);
                }
            });
            
            
            stepMultiplayerNetSync();

            const netFollowTarget2D = (isOnlineNetActive() && !playerWindowsEnabled)
                ? gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === netMpState.localSlot && isObjectActiveInScene(o))
                : null;
            let followTarget = netFollowTarget2D || gameObjects.find(o => o.behaviors?.some(b => b.name === 'FollowCamera'));
            if (currentScene?.cameraBounds?.enabled) {
                const bounds = currentScene.cameraBounds;
                const bX = Number(bounds.x || 0);
                const bY = Number(bounds.y || 0);
                const bW = Math.max(10, Number(bounds.width || 100));
                const bH = Math.max(10, Number(bounds.height || 100));
                const safeZoom = Math.max(0.05, camera.zoom || 1);
                const zoomedWidth = canvas.width / safeZoom;
                const zoomedHeight = canvas.height / safeZoom;
                
                let targetX = bX + bW / 2;
                let targetY = bY + bH / 2;

                if (followTarget) {
                    const absPos = getObjectAbsolutePosition(followTarget.id, objectsById);
                    const followTargetWithAbsPos = {...followTarget, ...absPos};
                    const collisionBox = getCollisionBox(followTargetWithAbsPos);
                    targetX = collisionBox.x + collisionBox.width / 2;
                    targetY = collisionBox.y + collisionBox.height / 2;
                }

                const minCamX = bX + zoomedWidth / 2;
                const maxCamX = bX + bW - zoomedWidth / 2;
                if (bW <= zoomedWidth || maxCamX < minCamX) {
                    camera.x = bX + bW / 2;
                } else {
                    camera.x = Math.max(minCamX, Math.min(targetX, maxCamX));
                }

                const minCamY = bY + zoomedHeight / 2;
                const maxCamY = bY + bH - zoomedHeight / 2;
                if (bH <= zoomedHeight || maxCamY < minCamY) {
                    camera.y = bY + bH / 2;
                } else {
                    camera.y = Math.max(minCamY, Math.min(targetY, maxCamY));
                }
            } else if (followTarget) {
                const absPos = getObjectAbsolutePosition(followTarget.id, objectsById);
                const followTargetWithAbsPos = {...followTarget, ...absPos};
                const collisionBox = getCollisionBox(followTargetWithAbsPos);
                camera.x = collisionBox.x + collisionBox.width / 2;
                camera.y = collisionBox.y + collisionBox.height / 2;
            } else {
                camera.x = canvas.width / 2;
                camera.y = canvas.height / 2;
            }

            updateViewportBadgesOverlay([], [], 0, 0);
            if (!ctx) {
                updateUIDOMElements();
                if (sceneGeneration === loopGen) {
                    animationFrameId = requestAnimationFrame(gameLoop);
                }
                return;
            }
            const isPixelArt = currentScene?.pixelArt === true || window.projectData?.pixelArt === true;
            const isSmoothGraphics = !isPixelArt;
            ctx.imageSmoothingEnabled = isSmoothGraphics;
            if (isSmoothGraphics) ctx.imageSmoothingQuality = 'high';
            ctx.fillStyle = runtimeBackgroundColor;
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            const allDrawable = gameObjects.map(o => {
                const absPos = getObjectAbsolutePosition(o.id, objectsById);
                return { ...o, absX: absPos.x, absY: absPos.y, absRotation: absPos.rotation };
            });

            floatingFeedbacks.forEach(f => {
                f.x += f.vx * deltaTime;
                f.y += f.vy * deltaTime;
                f.lifetime -= deltaTime;
                f.opacity = Math.max(0, f.lifetime);
            });
            floatingFeedbacks = floatingFeedbacks.filter(f => f.lifetime > 0);

            const render2DWorldViewport = (vx, vy, vw, vh, camX, camY, slotBadge, viewportSlot = 1) => {
                ctx.save();
                ctx.beginPath();
                ctx.rect(vx, vy, vw, vh);
                ctx.clip();

                ctx.translate(vx + vw / 2, vy + vh / 2);
                ctx.scale(camera.zoom, camera.zoom);
                ctx.translate(-camX, -camY);

                allDrawable
                    .filter(o => !o.isUI && o.visible !== false && isObjectActiveInScene(o))
                    .sort((a, b) => a.zIndex - b.zIndex)
                    .forEach(obj => renderObject(ctx, obj));

                allDrawable
                    .filter(o => o.isUI && o.visible !== false && isObjectActiveInScene(o) && isUIObjectVisible(o, objectsById, viewportSlot))
                    .sort((a, b) => a.zIndex - b.zIndex)
                    .forEach(obj => renderObject(ctx, obj, true));

                floatingFeedbacks.forEach(f => {
                    ctx.save();
                    ctx.globalAlpha = f.opacity;
                    ctx.fillStyle = f.color;
                    ctx.strokeStyle = '#000000';
                    ctx.lineWidth = 4;
                    ctx.font = 'bold 18px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.strokeText(f.text, f.x, f.y);
                    ctx.fillText(f.text, f.x, f.y);
                    ctx.restore();
                });

                ctx.restore();

                if (slotBadge) {
                    ctx.save();
                    ctx.strokeStyle = '#272c38';
                    ctx.lineWidth = 2;
                    ctx.strokeRect(vx, vy, vw, vh);
                    ctx.fillStyle = 'rgba(9, 10, 15, 0.85)';
                    const badgeW = Math.min(vw - 16, Math.max(88, slotBadge.length * 7.5 + 18));
                    ctx.fillRect(vx + 8, vy + 8, badgeW, 22);
                    ctx.strokeStyle = '#38bdf8';
                    ctx.lineWidth = 1;
                    ctx.strokeRect(vx + 8, vy + 8, badgeW, 22);
                    ctx.fillStyle = '#e2e8f0';
                    ctx.font = 'bold 11px sans-serif';
                    ctx.textAlign = 'left';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(slotBadge, vx + 15, vy + 19);
                    ctx.restore();
                }
            };

            const active2DWinSlots = playerWindowsEnabled ? getActiveWindowSlots() : [];
            const active2DWindowEntries = active2DWinSlots.map(slot => ({
                slot,
                isJoined: Boolean(joinedPlayers[slot]),
                isSelecting: Boolean(pendingSelectSlots[slot]),
                obj: allDrawable.find(o => !o.isUI && getObjectPlayerNumber(o) === slot && isObjectActiveInScene(o))
            }));

            if (playerWindowsEnabled) {
                const vps = active2DWindowEntries.length > 0
                    ? computePlayerViewports(active2DWindowEntries.length, canvas.width, canvas.height, currentScene?.playerWindowLayout, MP_WINDOW_TOP_RESERVE)
                    : [];
                updateViewportBadgesOverlay(vps, active2DWindowEntries, canvas.width, canvas.height, false);
                vps.forEach((vp, idx) => {
                    const entry = active2DWindowEntries[idx];
                    if (!entry || !entry.isJoined || !entry.obj) return;
                    const bx = vp.bodyX !== undefined ? vp.bodyX : vp.x;
                    const by = vp.bodyY !== undefined ? vp.bodyY : vp.y;
                    const bw = vp.bodyW !== undefined ? vp.bodyW : vp.w;
                    const bh = vp.bodyH !== undefined ? vp.bodyH : vp.h;
                    const { cx, cy } = computeCamForObj2DExport(entry.obj, bw, bh);
                    render2DWorldViewport(bx, by, bw, bh, cx, cy, null, entry.slot);
                });
            } else {
                updateViewportBadgesOverlay([], [], canvas.width, canvas.height, false);
                render2DWorldViewport(0, 0, canvas.width, canvas.height, camera.x, camera.y, null, netMpState?.localSlot || 1);
            }
            
            // Update the premium crisp HTML UI overlay with variable interpolation and image character mapping
            updateUIDOMElements();

            frameCollisions = [];
            frameClicks = [];
            frameInteractions = [];
            frameJoystickEvents = [];
            frameTimerEvents = [];
            frameAttacks = [];
            frameKeyPresses = [];
            frameKeyReleases = [];
            frameObjectReleases = [];
            frameButtonDown = [];
            frameButtonUp = [];
            frameTriggerDown = [];
            frameTriggerUp = [];

            if (sceneGeneration === loopGen) {
                animationFrameId = requestAnimationFrame(gameLoop);
            }
        };
        
        function renderObject(context, obj, isUI = false) {
            const tilemapBehavior = obj.behaviors?.find(b => b.name === 'Tilemap');
            if (tilemapBehavior && obj.imageUrl) {
                const img = imageCache.get(obj.imageUrl);
                if (img && img.complete) {
                    const { tileSize = 32, collisionData = '' } = tilemapBehavior.properties || {};
                    const rows = String(collisionData).split('\\n');
                    rows.forEach((row, y) => {
                        for (let x = 0; x < row.length; x++) {
                            if (row[x] !== ' ' && row[x] !== '0') {
                                context.drawImage(img, (obj.absX || obj.x) + x * tileSize, (obj.absY || obj.y) + y * tileSize, tileSize, tileSize);
                            }
                        }
                    });
                }
                return;
            }

            context.save();
            if (obj.visible === false) { context.restore(); return; }
            context.globalAlpha = obj.opacity ?? 1;

            const baseDrawX = obj.absX !== undefined ? obj.absX : (obj.x || 0);
            const baseDrawY = obj.absY !== undefined ? obj.absY : (obj.y || 0);
            const centerX = baseDrawX + obj.width / 2;
            const centerY = baseDrawY + obj.height / 2;
            context.translate(centerX + (obj.animOffsetX || 0), centerY + (obj.animOffsetY || 0));
            const rotDeg = obj.absRotation !== undefined ? obj.absRotation : ((obj.rotation || 0) + (obj.animRotation || 0));
            context.rotate(rotDeg * Math.PI / 180);
            const scaleX = (obj.scaleX ?? 1) * (obj.animScaleX ?? 1) * (obj.direction === 'left' ? -1 : 1);
            const scaleY = (obj.scaleY ?? 1) * (obj.animScaleY ?? 1) * (obj.flipY ? -1 : 1);
            context.scale(scaleX, scaleY);
            const drawX = -obj.width/2, drawY = -obj.height/2;

            if (obj.isHealthBar) {
                let targetObj = gameObjects.find(o => o.name === obj.healthBarTarget);
                if (!targetObj && obj.healthBarTarget) {
                    targetObj = gameObjects.find(o => o.name.toLowerCase().includes(obj.healthBarTarget.toLowerCase()));
                }
                if (!targetObj) {
                    targetObj = gameObjects.find(o => o.name.toLowerCase().includes('jugador') || o.name.toLowerCase().includes('player'));
                }
                if (!targetObj) {
                    targetObj = gameObjects.find(o => o.stats && typeof o.stats.hp === 'number');
                }

                const hp = targetObj?.stats?.hp ?? 100;
                const maxHp = targetObj?.stats?.maxHp ?? 100;
                const hpPercent = Math.max(0, Math.min(100, (hp / maxHp) * 100));

                let barColor = '#10b981'; // green-500
                if (hpPercent < 25) {
                    barColor = '#ef4444'; // red-500
                } else if (hpPercent < 50) {
                    barColor = '#f59e0b'; // amber-500
                }

                // Draw background box
                context.fillStyle = 'rgba(15, 23, 42, 0.85)';
                context.fillRect(drawX, drawY, obj.width, obj.height);
                
                // Draw border
                context.strokeStyle = 'rgba(255, 255, 255, 0.15)';
                context.lineWidth = 1;
                context.strokeRect(drawX, drawY, obj.width, obj.height);

                // Calculate inner dimensions
                const margin = 6;
                const contentWidth = obj.width - (margin * 2);

                // Draw Name Text (left-aligned)
                context.fillStyle = 'white';
                context.font = 'bold 11px sans-serif';
                context.textAlign = 'left';
                context.textBaseline = 'top';
                const nameStr = '❤️ ' + (targetObj ? targetObj.name : (obj.healthBarTarget || 'Jugador'));
                context.fillText(nameStr, drawX + margin, drawY + margin);

                // Draw Stats Text (right-aligned)
                context.fillStyle = '#cbd5e1';
                context.font = 'bold 11px monospace';
                context.textAlign = 'right';
                const statsStr = Math.round(hp) + '/' + maxHp;
                context.fillText(statsStr, drawX + obj.width - margin, drawY + margin);

                // Draw health bar container
                const barY = drawY + 22;
                const barHeight = 8;
                context.fillStyle = '#020617';
                context.fillRect(drawX + margin, barY, contentWidth, barHeight);

                // Draw filled health bar
                context.fillStyle = barColor;
                context.fillRect(drawX + margin, barY, contentWidth * (hpPercent / 100), barHeight);

                context.restore();
                return;
            }

            if (obj.videoUrl) {
                let video = videoCache.get(obj.videoUrl);
                if (!video) {
                    video = document.createElement('video');
                    video.muted = obj.videoMuted !== false;
                    video.playsInline = true;
                    video.setAttribute('webkit-playsinline', 'true');
                    video.loop = obj.videoLoop !== false;
                    video.src = obj.videoUrl;
                    video.load();
                    videoCache.set(obj.videoUrl, video);
                }
                if (video) {
                    if (video.paused && (obj.videoAutoplay ?? true) && video.dataset.playState !== 'paused') {
                        video.dataset.playState = 'playing';
                        video.play().catch(()=>{});
                    }
                    video.loop = obj.videoLoop !== false;
                    video.muted = obj.videoMuted !== false;
                    try { context.drawImage(video, drawX, drawY, obj.width, obj.height); } catch (e) {}
                }
            } else if (obj.imageUrl || obj.assetId) {
                let rawUrl = obj.imageUrl || '';
                if (!rawUrl && obj.assetId) {
                    const foundAsset = (assets || []).find(a => String(a.id) === String(obj.assetId));
                    if (foundAsset) rawUrl = foundAsset.url;
                }
                if (rawUrl && !rawUrl.startsWith('data:') && !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://') && !rawUrl.startsWith('/')) {
                    const foundAsset = (assets || []).find(a => String(a.id) === String(rawUrl) || a.name === rawUrl);
                    if (foundAsset) rawUrl = foundAsset.url;
                }

                if (rawUrl) {
                    let img = imageCache.get(rawUrl) || (obj.imageUrl ? imageCache.get(obj.imageUrl) : undefined);
                    if (!img) {
                        img = new Image();
                        img.src = rawUrl;
                        imageCache.set(rawUrl, img);
                        if (obj.imageUrl) imageCache.set(obj.imageUrl, img);
                    }
                    if (img && img.complete && img.naturalWidth > 0) {
                        context.drawImage(img, drawX, drawY, obj.width, obj.height);
                    } else {
                        context.fillStyle = (obj.color && obj.color !== 'transparent') ? obj.color : '#4f46e5';
                        context.fillRect(drawX, drawY, obj.width, obj.height);
                    }
                } else {
                    context.fillStyle = (obj.color && obj.color !== 'transparent') ? obj.color : '#4f46e5';
                    context.fillRect(drawX, drawY, obj.width, obj.height);
                }
            } else {
                context.fillStyle = (obj.color && obj.color !== 'transparent') ? obj.color : '#4f46e5';
                context.fillRect(drawX, drawY, obj.width, obj.height);
            }
            
            // Draw Health Bar
            const healthBehavior = obj.behaviors?.find(b => b.name === 'Health');
            if (healthBehavior && healthBehavior.properties.showHealthBar !== false && obj.stats) {
                const hp = obj.stats.hp ?? 100;
                const maxHp = obj.stats.maxHp ?? 100;
                const hpPercent = Math.max(0, Math.min(1, hp / maxHp));
                
                const barWidth = obj.width;
                const barHeight = 6;
                const barY = drawY - barHeight - 4;
                const barX = drawX;
                
                context.fillStyle = 'rgba(0,0,0,0.6)';
                context.fillRect(barX, barY, barWidth, barHeight);
                context.fillStyle = hpPercent > 0.5 ? '#22c55e' : (hpPercent > 0.25 ? '#eab308' : '#ef4444');
                context.fillRect(barX, barY, barWidth * hpPercent, barHeight);
            }

            if (obj.text) {
                if (scaleX < 0) context.scale(-1, 1);
                context.fillStyle = obj.textColor || (isUI ? 'white' : (obj.color === 'transparent' ? 'white' : 'black'));
                context.font = "bold " + (obj.fontSize || 16) + "px sans-serif";
                context.textAlign = 'center';
                context.textBaseline = 'middle';
                let newText = obj.text;
                for (const key in gameVariables) newText = newText.replace(new RegExp('\\\\{' + key + '\\\\}', 'g'), String(gameVariables[key]));
                if (obj.variables) {
                    obj.variables.forEach(v => {
                        newText = newText.replace(new RegExp('\\\\{' + v.name + '\\\\}', 'g'), String(v.value));
                    });
                }
                context.fillText(newText, 0, 0);
            }
            context.restore();
        }

        let isGameStarted = false;

        function renderSingleFrame() {
            try {
                if (!ctx) {
                    setupUI();
                    return;
                }
                const isPixelArt = currentScene?.pixelArt === true || window.projectData?.pixelArt === true;
                ctx.imageSmoothingEnabled = !isPixelArt;
                if (!isPixelArt) ctx.imageSmoothingQuality = 'high';
                ctx.fillStyle = runtimeBackgroundColor || '#111827';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.save();
                ctx.translate(canvas.width / 2, canvas.height / 2);
                ctx.scale(camera.zoom || 1, camera.zoom || 1);
                ctx.translate(-camera.x, -camera.y);
                const objectsById = new Map(gameObjects.map(o => [o.id, o]));
                const allDrawable = gameObjects.map(o => {
                    const absPos = getObjectAbsolutePosition(o.id, objectsById);
                    return { ...o, absX: absPos.x, absY: absPos.y, absRotation: absPos.rotation };
                });
                allDrawable
                    .filter(o => !o.isUI)
                    .sort((a,b) => (a.zIndex || 0) - (b.zIndex || 0))
                    .forEach(obj => renderObject(ctx, obj));
                ctx.restore();
                setupUI();
            } catch(e) {
                console.error('Error in renderSingleFrame:', e);
            }
        }

        function showGamepadNotification(msg) {
            const toast = document.getElementById('toast-notify');
            if (!toast) return;
            toast.textContent = msg;
            toast.style.opacity = '1';
            toast.style.transform = 'translateX(-50%) translateY(0)';
            clearTimeout(toast._timer);
            toast._timer = setTimeout(() => {
                toast.style.opacity = '0';
                toast.style.transform = 'translateX(-50%) translateY(-10px)';
            }, 3000);
        }

        function setupGamepadSupport() {
            window.addEventListener('gamepadconnected', (e) => {
                const gp = e.gamepad;
                const name = gp.id ? gp.id.split('(')[0].trim() : 'Gamepad';
                console.log('Gamepad Bluetooth / USB conectado:', gp.id);
                showGamepadNotification('🎮 ' + name + ' conectado');
                const indicator = document.getElementById('gamepad-status-indicator');
                if (indicator) {
                    indicator.innerHTML = '🎮 <b>' + name + '</b> listo. Presiona cualquier botón.';
                    indicator.style.borderColor = 'rgba(52, 211, 153, 0.6)';
                    indicator.style.color = '#6ee7b7';
                }
            });

            window.addEventListener('gamepaddisconnected', (e) => {
                console.log('Gamepad desconectado:', e.gamepad.id);
                showGamepadNotification('🎮 Gamepad desconectado');
                const indicator = document.getElementById('gamepad-status-indicator');
                if (indicator) {
                    indicator.innerHTML = '🎮 Gamepad (Bluetooth / USB) Compatible';
                    indicator.style.borderColor = 'rgba(129, 140, 248, 0.3)';
                    indicator.style.color = '#c7d2fe';
                }
            });
        }

        function pollStartGamepad() {
            if (isGameStarted) return;
            try {
                const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
                for (const gp of gamepads) {
                    if (!gp) continue;
                    if (gp.buttons && gp.buttons.some(b => b && (b.pressed || b.value > 0.5))) {
                        unlockAudioAndStart();
                        return;
                    }
                    if (gp.axes && gp.axes.some(a => Math.abs(a) > 0.5)) {
                        unlockAudioAndStart();
                        return;
                    }
                }
            } catch(e) {}
            if (!isGameStarted) {
                requestAnimationFrame(pollStartGamepad);
            }
        }

        function unlockAudioAndStart() {
            if (isGameStarted) return;
            isGameStarted = true;

            try {
                if (!window.audioContext) {
                    window.audioContext = new (window.AudioContext || window.webkitAudioContext)();
                }
                if (window.audioContext && window.audioContext.state === 'suspended') {
                    window.audioContext.resume().catch(()=>{});
                }
            } catch(e) {}

            const startScreen = document.getElementById('start-screen');
            if (startScreen) {
                startScreen.classList.add('hidden');
                setTimeout(() => {
                    try { startScreen.style.display = 'none'; } catch(e) {}
                }, 400);
            }

            if (currentScene?.backgroundMusicId) {
                playBackgroundMusicTrack(currentScene.backgroundMusicId, true, false);
            } else if (backgroundMusicPlayer && backgroundMusicPlayer.paused) {
                backgroundMusicPlayer.play().catch(()=>{});
            }

            (currentScene?.events || []).forEach(e => {
                const hasOnStart = (e.conditions || []).some(c => c.trigger === 'OnStart');
                if (hasOnStart) {
                    evaluateSingleEvent(e, 0, { skipTrigger: 'OnStart', forceOneShot: true });
                }
            });
            gameObjects.forEach(o => o.scripts?.forEach(s => {
                if (s.trigger === 'OnStart') {
                    const sId = s.id || s.trigger;
                    executeActionsSequential(s.actions, o, false, 0, false, undefined, 'obj-' + o.id + '-script-' + sId);
                }
            }));

            if (!animationFrameId) {
                lastTime = performance.now();
                animationFrameId = requestAnimationFrame(gameLoop);
            }
            try { canvas.focus(); } catch(e) {}
        }

        function loadSceneByName(sceneName, savedState = null) {
            console.log('loadSceneByName called', sceneName, allScenes);
            if (animationFrameId) {
                cancelAnimationFrame(animationFrameId);
                animationFrameId = null;
            }
            const sceneToLoad = allScenes.find(s => s.name === sceneName) || allScenes.find(s => s.id === sceneName) || allScenes[0];
            if (!sceneToLoad) {
                console.error('Scene not found:', sceneName);
                if (!animationFrameId) animationFrameId = requestAnimationFrame(gameLoop);
                return;
            }
            sceneGeneration++;
            sceneChangeRequested = false;
            sequenceStates.clear();
            activeInteractable = null;
            resetAllInputs(true);
            hidePlayerSelectModalDOM();
            updateViewportBadgesOverlay([], [], 0, 0);
            const prevInteractOv = document.getElementById('engine-interact-overlay');
            if (prevInteractOv) prevInteractOv.style.display = 'none';
            const prevInteractBtn = document.getElementById('engine-interact-btn');
            if (prevInteractBtn) prevInteractBtn.style.display = 'none';

            lastTime = 0;
            lastFrameTime = 0;
            currentScene = sceneToLoad;
            isCurrentScene3D = resolveSceneIs3D(currentScene);
            var initialOff = currentScene?.camera3DOffset ? { ...currentScene.camera3DOffset } : { x: 0, y: 5, z: 9 };
            var initDist = Math.hypot(initialOff.x || 0, initialOff.z || 9);
            camera3DRuntime = {
                mode: currentScene?.camera3DMode || '',
                offset: initialOff,
                targetObjectName: '',
                fogEnabled: !!currentScene?.fogEnabled,
                fogColor: currentScene?.fogColor || currentScene?.backgroundColor || '#111827',
                fogDensity: currentScene?.fogDensity ?? 0.02,
                ambientIntensity: currentScene?.ambientLightIntensity ?? 0.85,
                sunIntensity: currentScene?.sunLightIntensity ?? 1.55,
                sunColor: currentScene?.sunLightColor || '#fffbeb',
                skyboxImageUrl: currentScene?.skyboxImageUrl || '',
                movementEnabled: currentScene?.camera3DMovementEnabled !== false,
                rightStickEnabled: currentScene?.camera3DRightStickEnabled === true,
                rightStickSensitivity: currentScene?.camera3DRightStickSensitivity ?? 2.4,
                yaw: Math.atan2(initialOff.x || 0, initialOff.z || 9),
                pitch: Math.max(-0.35, Math.min(1.45, Math.atan2(initialOff.y ?? 5, Math.max(0.1, initDist || 9)))),
                fpPitch: 0,
                distance: Math.max(2.5, Math.min(35, initDist || 9)),
                isOrbiting: false,
                lastPointerX: 0,
                lastPointerY: 0,
                activePointers: new Map(),
                pinchDist: null,
                pinchBaseDistance: null
            };
            const div3d = document.getElementById('game3d-container');
            if (div3d) div3d.style.display = isCurrentScene3D ? 'block' : 'none';
            if (canvas) canvas.style.display = isCurrentScene3D ? 'none' : 'block';
            clearThreeMeshes();
            initUILayersForScene(currentScene);
            
            teamDamageCooldowns.clear();
            if (savedState) {
                sceneElapsedMs = typeof savedState.sceneElapsedMs === 'number' ? savedState.sceneElapsedMs : 0;
                gameObjects = sanitizeLoadedGameObjects(savedState.gameObjects || [], isCurrentScene3D);
                gameVariables = (savedState.gameVariables && typeof savedState.gameVariables === 'object')
                    ? JSON.parse(JSON.stringify(savedState.gameVariables))
                    : {};
                if (savedState.camera && typeof savedState.camera === 'object') {
                    camera = { ...camera, ...savedState.camera };
                }
                if (savedState.camera3DRuntime && camera3DRuntime) {
                    Object.assign(camera3DRuntime, savedState.camera3DRuntime);
                    camera3DRuntime.skyboxImageUrl = savedState.camera3DRuntime.skyboxImageUrl !== undefined
                        ? savedState.camera3DRuntime.skyboxImageUrl
                        : (currentScene?.skyboxImageUrl || '');
                    camera3DRuntime.activePointers = new Map();
                    camera3DRuntime.isOrbiting = false;
                    camera3DRuntime.pinchDist = null;
                    camera3DRuntime.pinchBaseDistance = null;
                }
                if (savedState.selectedPlayerId !== undefined) {
                    selectedPlayerId = savedState.selectedPlayerId;
                }
                runtimeBackgroundColor = savedState.backgroundColor || sceneToLoad.backgroundColor || '#111827';
                if (savedState.joystickEnabled !== undefined) {
                    const joyBase = document.getElementById('joystick-base');
                    if (joyBase) {
                        joyBase.style.display = savedState.joystickEnabled ? 'block' : 'none';
                    }
                }
                activePoseAnimations.clear();
                if (savedState.activePoseAnimations && Array.isArray(savedState.activePoseAnimations)) {
                    const nowPoseLoad = performance.now();
                    savedState.activePoseAnimations.forEach(item => {
                        if (item && item.id && item.poseAnimation) {
                            activePoseAnimations.set(item.id, {
                                poseAnimation: item.poseAnimation,
                                startTime: nowPoseLoad - (item.elapsedMs || 0),
                                loop: item.loop !== false,
                                speed: item.speed || 1,
                                origVisual: undefined
                            });
                        }
                    });
                }
            } else {
                sceneElapsedMs = 0;
                runtimeBackgroundColor = currentScene?.backgroundColor || '#111827';
                let dZoom = Number(currentScene?.defaultZoom);
                if (isNaN(dZoom) || dZoom <= 0.01) dZoom = 1;
                camera.zoom = dZoom;
                gameObjects = JSON.parse(JSON.stringify((currentScene?.gameObjects || []).map(o => {
                    const hasHealthB = o.behaviors?.some(b => b.name === 'Health');
                    const bossB = o.behaviors?.find(b => b.name === 'Boss' || b.name === 'Boss3D');
                    let stats = o.stats;
                    if (!stats) {
                        if (bossB) {
                            const hp = Number(bossB.properties?.hp !== undefined ? bossB.properties.hp : 500);
                            const maxHp = Number(bossB.properties?.maxHp !== undefined ? bossB.properties.maxHp : 500);
                            stats = { hp, maxHp, attack: 15 };
                        } else if (hasHealthB) {
                            stats = { hp: 100, maxHp: 100, attack: 10 };
                        }
                    }
                    const initO = { ...o, vx: 0, vy: 0, grounded: false, vx3D: 0, vy3D: 0, vz3D: 0, grounded3D: false, _customVx: undefined, _customVy: undefined, rpgKnockbackVx: 0, rpgKnockbackVy: 0, pendingMovements: [], tweens: undefined, _pendingLoopImpulse3D: undefined, _burstImpulse3D: undefined, _effectiveVel3D: undefined, stats };
                    delete initO.initialX;
                    delete initO.initialY;
                    delete initO.initialScaleX;
                    delete initO.initialScaleY;
                    delete initO.initial3D;
                    delete initO.patrolStartX;
                    delete initO.oscillation;
                    delete initO.scaleOscillation;
                    delete initO.tweenPathIndex;
                    delete initO.tweenPathProgress;
                    delete initO.rotationSpeed;
                    delete initO.rotationSpeed3D;
                    delete initO.scaleSpeedX;
                    delete initO.scaleSpeedY;
                    delete initO.followTarget;
                    delete initO.followSpeed;
                    delete initO.animOffsetX;
                    delete initO.animOffsetY;
                    delete initO.animRotation;
                    delete initO.animScaleX;
                    delete initO.animScaleY;
                    delete initO._invincibleUntil;
                    delete initO._lastAttackTime;
                    delete initO.lastX;
                    delete initO.platformVx;
                    delete initO.platformVy;
                    if (isCurrentScene3D && !initO.isUI) {
                        initO.position3D = getObject3DPosition(initO);
                        const dInitO = getObject3DDimensions(initO);
                        initO.scale3D = { x: dInitO.w, y: dInitO.h, z: dInitO.d };
                        initO.rotation3D = getObject3DRotation(initO);
                        sync3DTo2D(initO);
                    }
                    return initO;
                })));
                
                // Ensure global variables are initialized if not already present
                (window.projectData?.globalVariables || []).forEach(v => {
                    if (gameVariables[v.name] === undefined) gameVariables[v.name] = v.value;
                });
                activePoseAnimations.clear();
            }

            if (!isCurrentScene3D) {
                const initTarget = gameObjects.find(o => !o.isUI && o.behaviors?.some(b => b.name === 'FollowCamera')) ||
                                   gameObjects.find(o => !o.isUI && o.behaviors?.some(b => b.name === 'PlatformerCharacter' || b.name === 'TopDownRPGMovement'));
                if (initTarget) {
                    camera.x = (initTarget.x || 0) + (initTarget.width || 50) / 2;
                    camera.y = (initTarget.y || 0) + (initTarget.height || 50) / 2;
                } else {
                    camera.x = canvas.width / 2;
                    camera.y = canvas.height / 2;
                }
            }

            const netActiveInit = Boolean(netMpState.manualActive || currentScene?.onlineMultiplayerEnabled);
            playerWindowsEnabled = Boolean(currentScene?.playerWindowsEnabled && !netActiveInit);
            playerMaxCount = Math.max(
                (playerWindowsEnabled || netActiveInit) ? 2 : 1,
                Math.min(8, Number(currentScene?.maxPlayers ?? ((playerWindowsEnabled || netActiveInit) ? 4 : 1)))
            );
            playerControlOverrides = {};
            pendingSelectSlots = {};
            pendingSelectPrompts = {};
            camera3DStateBySlot = {};
            activeCamera3DOrbitSlot = null;
            lastViewportSig = '';
            const initJoined = {};
            if (!playerWindowsEnabled && !netActiveInit) {
                gameObjects.forEach(o => {
                    if (!o.isUI) {
                        const pNum = getObjectPlayerNumber(o);
                        if (pNum >= 1 && pNum <= playerMaxCount) initJoined[pNum] = true;
                    }
                });
            } else if (netActiveInit) {
                initJoined[netMpState.localSlot || 1] = true;
            }
            joinedPlayers = initJoined;
            const initialSlots = Object.keys(initJoined).map(k => Number(k)).sort((a, b) => a - b);
            focusedPlayerSlot = initialSlots[0] || 1;
            if (netMpState.announcedJoinSlots) netMpState.announcedJoinSlots = {};
            framePlayerJoined = false;
            framePlayerLeft = false;
            frameJoinedSlots = [];
            frameLeftSlots = [];

            if (playerWindowsEnabled && currentScene?.playerJoinSelectEnabled) {
                framePlayerJoined = true;
                frameJoinedSlots.push(1);
                showPlayerSelectModalDOM(1, 'Elige tu personaje (Player 1)');
            } else if (!netActiveInit) {
                initialSlots.forEach(s => {
                    framePlayerJoined = true;
                    if (!frameJoinedSlots.includes(s)) frameJoinedSlots.push(s);
                });
            }
            renderMultiplayerHudDOM();
            if (isOnlineNetActive()) {
                startMultiplayerNetForScene();
            } else {
                closeMultiplayerNet();
            }

            if (isGameStarted && currentScene?.backgroundMusicId) {
                playBackgroundMusicTrack(currentScene.backgroundMusicId, true, false);
            }

            activeAnimations.clear();
            timers.clear();
            intervals.clear();
            if (dialogueElement) dialogueElement.remove();
            dialogueElement = null;
            setupUI();
            if (savedState && savedState.joystickEnabled !== undefined) {
                const joyBaseAfterUI = document.getElementById('joystick-base');
                if (joyBaseAfterUI) {
                    joyBaseAfterUI.style.display = savedState.joystickEnabled ? 'block' : 'none';
                }
            }
            resetJoystick();
            if (!savedState && isGameStarted) {
                (currentScene?.events || []).forEach(e => {
                    const hasOnStart = (e.conditions || []).some(c => c.trigger === 'OnStart');
                    if (hasOnStart) {
                        evaluateSingleEvent(e, 0, { skipTrigger: 'OnStart', forceOneShot: true });
                    }
                });
                gameObjects.forEach(o => o.scripts?.forEach(s => {
                    if (s.trigger === 'OnStart') {
                        const sId = s.id || s.trigger;
                        executeActionsSequential(s.actions, o, false, 0, false, undefined, 'obj-' + o.id + '-script-' + sId);
                    }
                }));
            }
            updateUIDOMElements();
            if (isGameStarted) {
                animationFrameId = requestAnimationFrame(gameLoop);
            } else {
                if (isCurrentScene3D) {
                    var engInit3 = ensureThreeEngine();
                    if (engInit3 && typeof stepAndRender3D === 'function') {
                        stepAndRender3D(0.016, {});
                    }
                } else {
                    renderSingleFrame();
                }
            }
        }
        
        async function startGame(data) {
            console.log('startGame called', data);
            canvas.width = data.gameWidth || 1024;
            canvas.height = data.gameHeight || 768;
            allScenes = data.scenes || []; 
            assets = data.assets || []; 
            animations = data.animations || [];
            poseAnimations = data.poseAnimations || [];
            globalObjects = data.globalObjects || [];

            const preservedVars = { ...gameVariables };
            (data.globalVariables || []).forEach(v => {
                if (preservedVars[v.name] === undefined) preservedVars[v.name] = v.value;
            });
            gameVariables = preservedVars;

            const startingScene = (data.scenes && data.scenes.length > 0)
                ? (data.scenes.find(s => s.id === data.activeSceneId) || data.scenes[0])
                : null;
            if (startingScene) {
                loadSceneByName(startingScene.name);
            } else {
                if (!animationFrameId) animationFrameId = requestAnimationFrame(gameLoop);
            }

            const assetPromises = assets.map(asset => new Promise((resolve) => {
                const timeoutId = setTimeout(() => {
                    resolve();
                }, 1500);

                if (asset.type === 'image') {
                    const img = new Image();
                    img.onload = () => { 
                        imageCache.set(asset.url, img);
                        imageCache.set(asset.id, img);
                        if (asset.name) imageCache.set(asset.name, img);
                        clearTimeout(timeoutId);
                        resolve(); 
                    };
                    img.onerror = () => { 
                        clearTimeout(timeoutId);
                        resolve(); 
                    };
                    img.src = asset.url;
                    
                    if (asset.url.toLowerCase().includes('.gif') || asset.url.toLowerCase().startsWith('data:image/gif')) {
                        img.style.position = 'fixed';
                        img.style.left = '-9999px';
                        img.style.top = '0';
                        img.style.width = '1px';
                        img.style.height = '1px';
                        img.style.opacity = '0';
                        img.style.pointerEvents = 'none';
                        document.body.appendChild(img);
                    }
                } else if (asset.type === 'audio') {
                    const audio = new Audio();
                    audio.preload = 'auto';
                    audio.oncanplaythrough = () => { 
                        audioCache.set(asset.url, audio);
                        audioCache.set(asset.id, audio);
                        if (asset.name) audioCache.set(asset.name, audio);
                        clearTimeout(timeoutId);
                        resolve(); 
                    };
                    audio.onerror = () => { 
                        clearTimeout(timeoutId);
                        resolve(); 
                    };
                    audio.src = asset.url;
                    audio.load();
                } else if (asset.type === 'video') {
                    const video = document.createElement('video');
                    video.preload = 'auto';
                    video.oncanplaythrough = () => {
                        video.muted = true; video.playsInline = true;
                        videoCache.set(asset.url, video);
                        videoCache.set(asset.id, video);
                        if (asset.name) videoCache.set(asset.name, video);
                        clearTimeout(timeoutId);
                        resolve(); 
                    };
                    video.onerror = () => { 
                        clearTimeout(timeoutId);
                        resolve(); 
                    };
                    video.src = asset.url; 
                    video.load();
                } else {
                    clearTimeout(timeoutId);
                    resolve();
                }
            }));

            Promise.allSettled(assetPromises).then(() => {
                if (!isGameStarted && !isCurrentScene3D) {
                    renderSingleFrame();
                }
                const glbModelUrls = [];
                allScenes.forEach(sc => (sc.gameObjects || []).forEach(o => { if (o.modelUrl) glbModelUrls.push(o.modelUrl); }));
                globalObjects.forEach(o => { if (o.modelUrl) glbModelUrls.push(o.modelUrl); });
                assets.forEach(a => {
                    if (a.url && (a.type === '3d-model' || a.type === 'model' || a.url.endsWith('.glb') || a.url.endsWith('.gltf'))) {
                        glbModelUrls.push(a.url);
                    }
                });
                poseAnimations.forEach(pa => (pa.frames || []).forEach(f => { if (f.modelUrl) glbModelUrls.push(f.modelUrl); }));
                if (glbModelUrls.length > 0 && typeof preloadExportedGLTFs === 'function') {
                    preloadExportedGLTFs(glbModelUrls);
                }
            });
        }

        let consoleActive = false;
        
        const showConsole = () => {
            consoleActive = true;
            setupConsoleUI();
        };

        const setupConsoleUI = () => {
             let consoleUI = document.getElementById('engine-console');
             if (!consoleUI) {
                 consoleUI = document.createElement('div');
                 consoleUI.id = 'engine-console';
                 consoleUI.style.position = 'fixed';
                 consoleUI.style.bottom = '20px';
                 consoleUI.style.left = '50%';
                 consoleUI.style.transform = 'translateX(-50%)';
                 consoleUI.style.width = '80%';
                 consoleUI.style.maxWidth = '600px';
                 consoleUI.style.backgroundColor = 'rgba(0,0,0,0.85)';
                 consoleUI.style.padding = '10px';
                 consoleUI.style.borderRadius = '8px';
                 consoleUI.style.zIndex = '2000000';
                 consoleUI.innerHTML = '<input id="console-input" type="text" style="width:100%; background:transparent; border:none; color:white; outline:none; font-family:monospace; font-size:16px;" placeholder="Ingresa comando...">';
                 document.body.appendChild(consoleUI);
                 
                 const input = consoleUI.querySelector('input');
                 input.addEventListener('keydown', (e) => {
                     if (e.key === 'Enter') {
                         const cmd = input.value.trim();
                         if (cmd) frameConsoleCommands.push(cmd);
                         input.value = '';
                         consoleActive = false;
                         consoleUI.style.display = 'none';
                     } else if (e.key === 'Escape') {
                         consoleActive = false;
                         consoleUI.style.display = 'none';
                     }
                     e.stopPropagation();
                 });
             }
             consoleUI.style.display = 'block';
             setTimeout(() => consoleUI.querySelector('input').focus(), 10);
        };

        window.addEventListener('keydown', (e) => { 
            if (e.key === 'Tab') {
                e.preventDefault();
                if (consoleActive) {
                    consoleActive = false;
                    document.getElementById('engine-console').style.display = 'none';
                } else {
                    showConsole();
                }
                return;
            }
            if (consoleActive) return;

            const tokensDown = expandKeyboardEventTokens(e.key, e.code);
            let isSuppressed = false;
            for (const t of tokensDown) {
                if (suppressedKeysUntilRelease.has(t)) {
                    isSuppressed = true;
                    break;
                }
            }
            if (isSuppressed) {
                if (e.repeat) return;
                tokensDown.forEach(t => suppressedKeysUntilRelease.delete(t));
            } else if (e.repeat && !tokensDown.some(t => keysPressed[t])) {
                return;
            }
            if (tokensDown.includes('e') && activeInteractable) {
                frameInteractions.push({
                    id: activeInteractable.id,
                    name: activeInteractable.name
                });
            }
            const wasAlreadyDown = tokensDown.some(t => keysPressed[t]);
            if (!wasAlreadyDown) {
                tokensDown.forEach(t => {
                    if (!frameKeyPresses.includes(t)) frameKeyPresses.push(t);
                });
            }
            tokensDown.forEach(t => { keysPressed[t] = true; });
        });
        window.addEventListener('keyup', (e) => {
            const tokensUp = expandKeyboardEventTokens(e.key, e.code);
            tokensUp.forEach(t => {
                suppressedKeysUntilRelease.delete(t);
                keysPressed[t] = false;
                if (!frameKeyReleases.includes(t)) frameKeyReleases.push(t);
            });
        });
        window.addEventListener('blur', () => resetAllInputs(false));
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) resetAllInputs(false);
        });
        
        const handlePointerDown = (e) => {
            if (!window.audioContext) {
                try { window.audioContext = new (window.AudioContext || window.webkitAudioContext)(); } catch(err) {}
            }
            if (window.audioContext?.state === 'suspended') window.audioContext.resume();

            if (dialogueElement) {
                const dCb2 = dialogueElement._onComplete;
                dialogueElement.remove();
                dialogueElement = null;
                frameDialogueEnd = true;
                if (typeof dCb2 === 'function') dCb2();
                return;
            }

            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / Math.max(1, rect.width), scaleY = canvas.height / Math.max(1, rect.height);
            const mouseX = (e.clientX - rect.left) * scaleX, mouseY = (e.clientY - rect.top) * scaleY;
            const objectsById = new Map(gameObjects.map(o => [o.id, o]));
            const vpHit2D = resolve2DViewportAtCanvasPoint(mouseX, mouseY);
            if (playerWindowsEnabled && vpHit2D.slot > 0) {
                setFocusedPlayerSlot(vpHit2D.slot);
            }
            const vpBodyX = vpHit2D.vp.bodyX !== undefined ? vpHit2D.vp.bodyX : vpHit2D.vp.x;
            const vpBodyY = vpHit2D.vp.bodyY !== undefined ? vpHit2D.vp.bodyY : vpHit2D.vp.y;
            const vpBodyW = vpHit2D.vp.bodyW !== undefined ? vpHit2D.vp.bodyW : vpHit2D.vp.w;
            const vpBodyH = vpHit2D.vp.bodyH !== undefined ? vpHit2D.vp.bodyH : vpHit2D.vp.h;
            const worldMouseX = ((mouseX - vpBodyX - vpBodyW / 2) / (camera.zoom || 1)) + vpHit2D.camX;
            const worldMouseY = ((mouseY - vpBodyY - vpBodyH / 2) / (camera.zoom || 1)) + vpHit2D.camY;

            const clickedObject = [...gameObjects]
                .filter(o => o.visible !== false && isObjectActiveInScene(o) && (!isObjectUI(o, objectsById) || isUIObjectVisible(o, objectsById)))
                .sort((a,b)=> (b.zIndex || 0) - (a.zIndex || 0))
                .find(obj => {
                if (playerWindowsEnabled && vpHit2D.slot > 0 && !obj.isUI) {
                    const oSlot = getObjectPlayerNumber(obj);
                    if (oSlot > 0 && oSlot !== vpHit2D.slot) return false;
                }
                const absPos = getObjectAbsolutePosition(obj.id, objectsById);
                const collisionBox = getCollisionBox({...obj, ...absPos});
                if (isObjectUI(obj, objectsById)) {
                    return mouseX >= absPos.x && mouseX <= absPos.x + obj.width &&
                           mouseY >= absPos.y && mouseY <= absPos.y + obj.height;
                }
                return worldMouseX >= collisionBox.x && worldMouseX <= collisionBox.x + collisionBox.width &&
                       worldMouseY >= collisionBox.y && worldMouseY <= collisionBox.y + collisionBox.height;
            });

            if (clickedObject) {
                pointerDownObject = { id: clickedObject.id, name: clickedObject.name };
                const chain = [];
                let curr = clickedObject;
                let safety = 100;
                while (curr && safety-- > 0) {
                    chain.push(curr);
                    if (!curr.parentId) break;
                    curr = objectsById.get(curr.parentId);
                }

                chain.forEach(o => {
                    frameClicks.push({ name: o.name, id: o.id });
                    o.scripts?.forEach(s => {
                        if (s.trigger === 'OnClick') {
                            const sId = s.id || s.trigger;
                            executeActionsSequential(s.actions, o, true, 0, false, undefined, 'obj-' + o.id + '-script-' + sId);
                        }
                    });
                });
                
                if (clickedObject.isDraggable) {
                    const isUI = !!clickedObject.isUI;
                    const clickPos = isUI ? { x: mouseX, y: mouseY } : { x: worldMouseX, y: worldMouseY };
                    dragging = {
                        objectId: clickedObject.id,
                        isUI: isUI,
                        viewportSlot: vpHit2D.slot || 0,
                        offsetX: clickedObject.x - clickPos.x,
                        offsetY: clickedObject.y - clickPos.y,
                        initialX: clickedObject.x,
                        initialY: clickedObject.y
                    };
                }
            }
        };

        const handlePointerMove = (e) => {
            if (!dragging) return;
            const targetObj = gameObjects.find(o => o.id === dragging.objectId);
            if (!targetObj) { dragging = null; return; }

            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / Math.max(1, rect.width), scaleY = canvas.height / Math.max(1, rect.height);
            const mouseX = (e.clientX - rect.left) * scaleX, mouseY = (e.clientY - rect.top) * scaleY;
            let worldMouseX = (mouseX / (camera.zoom || 1)) + camera.x - (canvas.width / (2 * (camera.zoom || 1)));
            let worldMouseY = (mouseY / (camera.zoom || 1)) + camera.y - (canvas.height / (2 * (camera.zoom || 1)));
            if (playerWindowsEnabled && dragging.viewportSlot > 0) {
                const activeSlots = getActiveWindowSlots();
                const idx = activeSlots.indexOf(dragging.viewportSlot);
                if (idx !== -1) {
                    const vps = computePlayerViewports(activeSlots.length, canvas.width, canvas.height, currentScene?.playerWindowLayout, MP_WINDOW_TOP_RESERVE);
                    const vpD = vps[idx];
                    const slotObjD = gameObjects.find(o => !o.isUI && getObjectPlayerNumber(o) === dragging.viewportSlot && isObjectActiveInScene(o));
                    const { cx, cy } = computeCamForObj2DExport(slotObjD, vpD.bodyW, vpD.bodyH);
                    worldMouseX = ((mouseX - vpD.bodyX - vpD.bodyW / 2) / (camera.zoom || 1)) + cx;
                    worldMouseY = ((mouseY - vpD.bodyY - vpD.bodyH / 2) / (camera.zoom || 1)) + cy;
                }
            }

            const isUI = !!targetObj.isUI;
            const targetX = isUI ? mouseX : worldMouseX;
            const targetY = isUI ? mouseY : worldMouseY;

            let newX = targetX + dragging.offsetX;
            let newY = targetY + dragging.offsetY;

            if (targetObj.dragMinX != null) newX = Math.max(targetObj.dragMinX, newX);
            if (targetObj.dragMaxX != null) newX = Math.min(targetObj.dragMaxX, newX);
            if (targetObj.dragMinY != null) newY = Math.max(targetObj.dragMinY, newY);
            if (targetObj.dragMaxY != null) newY = Math.min(targetObj.dragMaxY, newY);

            if (!targetObj.dragXLocked) targetObj.x = Math.round(newX);
            if (!targetObj.dragYLocked) targetObj.y = Math.round(newY);
        };

        const handlePointerUp = (e) => {
            if (isCurrentScene3D) {
                if (pointerDownUiId !== null && !threeEngine) {
                    const uiObjFallback = gameObjects.find(o => o.id === pointerDownUiId);
                    if (uiObjFallback) {
                        if (!frameObjectReleases.some(r => r.id === uiObjFallback.id)) {
                            frameObjectReleases.push({ id: uiObjFallback.id, name: uiObjFallback.name });
                        }
                        if (uiObjFallback.scripts) {
                            uiObjFallback.scripts.forEach(s => {
                                if (s.trigger === 'OnObjectReleased') {
                                    const sId = s.id || s.trigger;
                                    executeActionsSequential(s.actions, uiObjFallback, false, 0, false, undefined, 'obj-' + uiObjFallback.id + '-script-' + sId);
                                }
                            });
                        }
                    }
                    pointerDownUiId = null;
                }
                return;
            }
            const objectsById = new Map(gameObjects.map(o => [o.id, o]));
            const releasedSeeds = [];
            if (dragging && dragging.objectId) {
                const draggedObj = objectsById.get(dragging.objectId);
                if (draggedObj) {
                    releasedSeeds.push(draggedObj);
                    draggedObj.vx = 0;
                    draggedObj.vy = 0;

                    if (draggedObj.dragDropBehavior === 'return' && dragging.initialX !== undefined) {
                        draggedObj.x = dragging.initialX;
                        draggedObj.y = dragging.initialY;
                    } else if (draggedObj.dragDropBehavior === 'random') {
                        const minX = draggedObj.dragRandomMinX ?? (draggedObj.dragMinX ?? 50);
                        const maxX = draggedObj.dragRandomMaxX ?? (draggedObj.dragMaxX ?? ((canvas?.width || 800) - draggedObj.width));
                        const minY = draggedObj.dragRandomMinY ?? (draggedObj.dragMinY ?? 50);
                        const maxY = draggedObj.dragRandomMaxY ?? (draggedObj.dragMaxY ?? ((canvas?.height || 600) - draggedObj.height));
                        draggedObj.x = Math.round(minX + Math.random() * Math.max(1, maxX - minX));
                        draggedObj.y = Math.round(minY + Math.random() * Math.max(1, maxY - minY));
                    }
                }
            }
            if (pointerDownObject) {
                const downObj = objectsById.get(pointerDownObject.id);
                if (downObj && !releasedSeeds.some(r => r.id === downObj.id)) {
                    releasedSeeds.push(downObj);
                }
            }
            if (pointerDownUiId !== null) {
                const downUi = objectsById.get(pointerDownUiId);
                if (downUi && !releasedSeeds.some(r => r.id === downUi.id)) {
                    releasedSeeds.push(downUi);
                }
            }
            if (releasedSeeds.length === 0 && e && e.clientX !== undefined && e.clientY !== undefined) {
                const rect = canvas.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0 && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
                    const scaleX = canvas.width / rect.width, scaleY = canvas.height / rect.height;
                    const mouseX = (e.clientX - rect.left) * scaleX, mouseY = (e.clientY - rect.top) * scaleY;
                    const vpUp2D = resolve2DViewportAtCanvasPoint(mouseX, mouseY);
                    const upBodyX = vpUp2D.vp.bodyX !== undefined ? vpUp2D.vp.bodyX : vpUp2D.vp.x;
                    const upBodyY = vpUp2D.vp.bodyY !== undefined ? vpUp2D.vp.bodyY : vpUp2D.vp.y;
                    const upBodyW = vpUp2D.vp.bodyW !== undefined ? vpUp2D.vp.bodyW : vpUp2D.vp.w;
                    const upBodyH = vpUp2D.vp.bodyH !== undefined ? vpUp2D.vp.bodyH : vpUp2D.vp.h;
                    const worldMouseX = ((mouseX - upBodyX - upBodyW / 2) / (camera.zoom || 1)) + vpUp2D.camX;
                    const worldMouseY = ((mouseY - upBodyY - upBodyH / 2) / (camera.zoom || 1)) + vpUp2D.camY;
                    const hovered = [...gameObjects]
                        .filter(o => o.visible !== false && !o.isUI && isObjectActiveInScene(o))
                        .sort((a, b) => (b.zIndex || 0) - (a.zIndex || 0))
                        .find(obj => {
                            if (playerWindowsEnabled && vpUp2D.slot > 0) {
                                const oSlot = getObjectPlayerNumber(obj);
                                if (oSlot > 0 && oSlot !== vpUp2D.slot) return false;
                            }
                            const absPos = getObjectAbsolutePosition(obj.id, objectsById);
                            const collisionBox = getCollisionBox({ ...obj, ...absPos });
                            return worldMouseX >= collisionBox.x && worldMouseX <= collisionBox.x + collisionBox.width &&
                                   worldMouseY >= collisionBox.y && worldMouseY <= collisionBox.y + collisionBox.height;
                        });
                    if (hovered) releasedSeeds.push(hovered);
                }
            }
            const releasedChain = new Map();
            releasedSeeds.forEach(seed => {
                let curr = seed;
                let safety = 100;
                while (curr && safety-- > 0) {
                    if (!releasedChain.has(curr.id)) releasedChain.set(curr.id, curr);
                    if (!curr.parentId) break;
                    curr = objectsById.get(curr.parentId);
                }
            });
            releasedChain.forEach(obj => {
                if (!frameObjectReleases.some(r => r.id === obj.id)) {
                    frameObjectReleases.push({ id: obj.id, name: obj.name });
                }
                if (obj.scripts) {
                    obj.scripts.forEach(s => {
                        if (s.trigger === 'OnObjectReleased') {
                            const sId = s.id || s.trigger;
                            executeActionsSequential(s.actions, obj, false, 0, false, undefined, 'obj-' + obj.id + '-script-' + sId);
                        }
                    });
                }
            });
            dragging = null;
            pointerDownObject = null;
            pointerDownUiId = null;
        };

        canvas.addEventListener('pointerdown', handlePointerDown);
        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', handlePointerUp);
        window.addEventListener('pointercancel', handlePointerUp);
        
        function stepActiveAnimations2D(now) {
            const getAnimFrameDuration = (f) => Math.max(20, Number(f?.duration) || 100);
            activeAnimations.forEach((activeAnim, objId) => {
                const obj = gameObjects.find(o => o.id === objId);
                if (!obj || !activeAnim.animation || !activeAnim.animation.frames || activeAnim.animation.frames.length === 0) {
                    activeAnimations.delete(objId);
                    return;
                }
                const totalDuration = activeAnim.animation.frames.reduce((sum, f) => sum + getAnimFrameDuration(f), 0);
                if (totalDuration <= 0) {
                    activeAnimations.delete(objId);
                    return;
                }
                const elapsed = now - activeAnim.startTime;
                if (elapsed >= totalDuration) {
                    if (activeAnim.animation.loop) {
                        activeAnim.startTime = now - (elapsed % totalDuration);
                    } else {
                        activeAnimations.delete(objId);
                        const originalObject = (currentScene?.gameObjects || []).find(o => o.id === objId);
                        if (originalObject) obj.imageUrl = originalObject.imageUrl;
                        obj.animOffsetX = 0;
                        obj.animOffsetY = 0;
                        obj.animRotation = 0;
                        obj.animScaleX = 1;
                        obj.animScaleY = 1;
                        return;
                    }
                }
                const currentElapsed = (now - activeAnim.startTime) % totalDuration;
                let cumulativeTime = 0;
                let currentFrameIndex = 0;
                for (let i = 0; i < activeAnim.animation.frames.length; i++) {
                    cumulativeTime += getAnimFrameDuration(activeAnim.animation.frames[i]);
                    if (currentElapsed < cumulativeTime) {
                        currentFrameIndex = i;
                        break;
                    }
                }
                const currentFrame = activeAnim.animation.frames[currentFrameIndex];
                const nextFrameIndex = (currentFrameIndex + 1) % activeAnim.animation.frames.length;
                const nextFrame = activeAnim.animation.frames[nextFrameIndex];
                const curFrameDur = getAnimFrameDuration(currentFrame);
                const frameStartTime = cumulativeTime - curFrameDur;
                const frameElapsed = Math.max(0, currentElapsed - frameStartTime);
                const t = frameElapsed / curFrameDur;
                if (currentFrame) {
                    const asset = currentFrame.assetId
                        ? assets.find(a => String(a.id) === String(currentFrame.assetId) || a.name === currentFrame.assetId || a.url === currentFrame.assetId)
                        : null;
                    if (asset && asset.url) obj.imageUrl = asset.url;
                    else if (currentFrame.imageUrl) obj.imageUrl = currentFrame.imageUrl;
                    const lerp = (a, b, tt) => a + (b - a) * tt;
                    const shouldInterpolate = activeAnim.animation.loop || currentFrameIndex < activeAnim.animation.frames.length - 1;
                    obj.animOffsetX = shouldInterpolate ? lerp(currentFrame.x ?? 0, nextFrame.x ?? currentFrame.x ?? 0, t) : (currentFrame.x ?? 0);
                    obj.animOffsetY = shouldInterpolate ? lerp(currentFrame.y ?? 0, nextFrame.y ?? currentFrame.y ?? 0, t) : (currentFrame.y ?? 0);
                    obj.animRotation = shouldInterpolate ? lerp(currentFrame.rotation ?? 0, nextFrame.rotation ?? currentFrame.rotation ?? 0, t) : (currentFrame.rotation ?? 0);
                    obj.animScaleX = shouldInterpolate ? lerp(currentFrame.scaleX ?? 1, nextFrame.scaleX ?? currentFrame.scaleX ?? 1, t) : (currentFrame.scaleX ?? 1);
                    obj.animScaleY = shouldInterpolate ? lerp(currentFrame.scaleY ?? 1, nextFrame.scaleY ?? currentFrame.scaleY ?? 1, t) : (currentFrame.scaleY ?? 1);
                }
            });
        }

        function resolveUIImageUrl(obj) {
            let url = obj.imageUrl || '';
            if (!url && obj.assetId) {
                const foundAsset = assets.find(a => String(a.id) === String(obj.assetId));
                if (foundAsset) url = foundAsset.url;
            }
            if (url && !url.startsWith('data:') && !url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/') && !url.startsWith('assets/')) {
                const foundByName = assets.find(a => String(a.id) === String(url) || a.name === url);
                if (foundByName) url = foundByName.url;
            }
            return url;
        }

        function createUIElementDOM(obj, uiContainer) {
            const isControlButton = Boolean((obj.controlAction && obj.controlAction !== 'none') || (obj.name || '').toLowerCase().includes('btn') || (obj.name || '').toLowerCase().includes('boton') || (obj.name || '').toLowerCase().includes('button'));
            const hasClickScript = Boolean(obj.scripts && obj.scripts.some(s => s.trigger === 'OnClick' || s.trigger === 'OnObjectReleased'));
            const hasEventClick = Boolean(currentScene?.events && currentScene.events.some(evt => evt.conditions && evt.conditions.some(c => (c.trigger === 'OnObjectClicked' || c.trigger === 'OnClick' || c.trigger === 'OnObjectClicked3D' || c.trigger === 'OnObjectReleased') && (c.object === obj.name || (!c.object && c.id === obj.id)))));
            const isInteractive = isControlButton || hasClickScript || hasEventClick;

            const elem = document.createElement(isControlButton ? 'button' : 'div');
            elem.id = 'ui-elem-' + obj.id;
            elem.dataset.isControlButton = isControlButton ? '1' : '0';
            elem.style.position = 'absolute';
            elem.style.display = 'flex';
            elem.style.alignItems = 'center';
            elem.style.justifyContent = 'center';
            elem.style.color = obj.textColor || 'white';
            elem.style.borderRadius = '8px';
            elem.style.userSelect = 'none';
            elem.style.touchAction = 'none';
            elem.style.outline = 'none';
            elem.style.transformOrigin = 'center center';
            elem.style.overflow = obj.videoUrl ? 'hidden' : 'visible';

            if (isControlButton) {
                elem.style.border = obj.imageUrl ? 'none' : '2px solid rgba(255,255,255,0.3)';
                elem.style.cursor = 'pointer';
            } else {
                elem.style.border = 'none';
                elem.style.pointerEvents = isInteractive ? 'auto' : 'none';
                if (isInteractive) elem.style.cursor = 'pointer';
            }

            if (obj.isHealthBar) {
                elem.style.flexDirection = 'column';
                elem.style.alignItems = 'stretch';
                elem.style.backgroundColor = 'rgba(15, 23, 42, 0.85)';
                elem.style.border = '1px solid rgba(255, 255, 255, 0.15)';
                elem.style.padding = '6px 8px';
                elem.style.boxShadow = '0 4px 6px -1px rgba(0,0,0,0.3)';
                elem.style.pointerEvents = 'none';
                elem.innerHTML = '<div class="hp-label" style="display: flex; align-items: center; justify-content: space-between; text-align: left; font-size: 11px; font-weight: bold; color: white; margin-bottom: 6px; font-family: sans-serif; width: 100%;">❤️ ' + (obj.healthBarTarget || 'Jugador') + '</div><div class="hp-track" style="width: 100%; background-color: #020617; border-radius: 9999px; height: 10px; overflow: hidden; border: 1px solid rgba(255,255,255,0.05); position: relative;"><div class="hp-fill" style="width: 100%; height: 100%; border-radius: 9999px; background-color: #10b981; transition: width 0.3s ease;"></div></div>';
            } else {
                const textInner = document.createElement('div');
                textInner.className = 'text-inner';
                textInner.style.position = 'relative';
                textInner.style.zIndex = '2';
                textInner.style.width = '100%';
                textInner.style.height = '100%';
                textInner.style.display = 'flex';
                textInner.style.alignItems = 'center';
                textInner.style.justifyContent = 'center';
                elem.appendChild(textInner);
            }

            const joyBaseEl = document.getElementById('joystick-base');
            if (joyBaseEl && joyBaseEl.parentNode === uiContainer) {
                uiContainer.insertBefore(elem, joyBaseEl);
            } else {
                uiContainer.appendChild(elem);
            }

            elem.dataset.isInteractive = isInteractive ? '1' : '0';

            if (isControlButton && obj.controlAction && obj.controlAction !== 'none') {
                const handlePress = e => {
                    if (!isUIObjectVisible(obj)) return;
                    e.preventDefault();
                    actionsPressed[obj.controlAction] = true;
                    actionsPressed[obj.controlAction + '_ui'] = true;
                };
                const handleRelease = e => {
                    e.preventDefault();
                    actionsPressed[obj.controlAction] = false;
                    actionsPressed[obj.controlAction + '_ui'] = false;
                };
                elem.addEventListener('mousedown', handlePress);
                elem.addEventListener('mouseup', handleRelease);
                elem.addEventListener('mouseleave', handleRelease);
                elem.addEventListener('touchstart', handlePress, { passive: false });
                elem.addEventListener('touchend', handleRelease, { passive: false });
                elem.addEventListener('touchcancel', handleRelease, { passive: false });
            }

            let lastClickTime = 0;
            const handleUIClick = (e) => {
                if (!isUIObjectVisible(obj)) return;
                pointerDownUiId = obj.id;
                if (e.type === 'click' && e.pointerType === 'touch') return;
                const nowClk = Date.now();
                if (nowClk - lastClickTime < 150) return;
                lastClickTime = nowClk;
                if (!window.audioContext) {
                    try { window.audioContext = new (window.AudioContext || window.webkitAudioContext)(); } catch(err) {}
                }
                if (window.audioContext?.state === 'suspended') window.audioContext.resume();

                const objectsById = new Map(gameObjects.map(o => [o.id, o]));
                const chain = [];
                let curr = obj;
                let safety = 100;
                while (curr && safety-- > 0) {
                    chain.push(curr);
                    if (!curr.parentId) break;
                    curr = objectsById.get(curr.parentId);
                }

                chain.forEach(o => {
                    frameClicks.push({ name: o.name, id: o.id });
                    o.scripts?.forEach(s => {
                        if (s.trigger === 'OnClick') {
                            const sId = s.id || s.trigger;
                            executeActionsSequential(s.actions, o, false, 0, false, undefined, 'obj-' + o.id + '-script-' + sId);
                        }
                    });
                });
            };
            if (isInteractive) {
                elem.style.pointerEvents = 'auto';
                elem.style.cursor = 'pointer';
                elem.addEventListener('pointerdown', handleUIClick);
            }
            return elem;
        }

        function setupUI() {
            const uiContainer = document.getElementById('ui-container');
            if (!uiContainer) return;
            uiContainer.innerHTML = '';
            activeJoystickBase = null;
            activeJoystickHandle = null;
            
            const uiControls = gameObjects.filter(o => o.isUI);
            uiControls.forEach(obj => {
                createUIElementDOM(obj, uiContainer);
            });
            
            const joyConfig = window.projectData?.joystick || { enabled: false, size: 120, position: 'left' };
            if (joyConfig) {
                joystickSize = joyConfig.size || 120;
                const joystickBase = document.createElement('div');
                joystickBase.id = 'joystick-base';
                joystickBase.style.display = joyConfig.enabled ? 'block' : 'none';
                const joystickHandle = document.createElement('div');
                joystickHandle.id = 'joystick-handle';
                const handleSize = joystickSize / 2.4;
                
                joystickBase.style.position = 'absolute';
                joystickBase.style.bottom = '40px';
                joystickBase.style[joyConfig.position || 'left'] = '40px';
                joystickBase.style.width = joystickSize + 'px';
                joystickBase.style.height = joystickSize + 'px';
                joystickBase.style.backgroundColor = joyConfig.backgroundImageUrl ? 'transparent' : 'rgba(255, 255, 255, ' + (joyConfig.opacity ?? 0.1) + ')';
                if (joyConfig.backgroundImageUrl) {
                    joystickBase.style.backgroundImage = 'url(' + joyConfig.backgroundImageUrl + ')';
                    joystickBase.style.backgroundSize = 'cover';
                    joystickBase.style.backgroundPosition = 'center';
                }
                joystickBase.style.borderRadius = '50%';
                joystickBase.style.pointerEvents = 'auto';
                joystickBase.style.userSelect = 'none';
                joystickBase.style.touchAction = 'none';

                joystickHandle.style.position = 'absolute';
                joystickHandle.style.width = handleSize + 'px';
                joystickHandle.style.height = handleSize + 'px';
                joystickHandle.style.backgroundColor = joyConfig.handleImageUrl ? 'transparent' : 'rgba(255, 255, 255, 0.3)';
                if (joyConfig.handleImageUrl) {
                    joystickHandle.style.backgroundImage = 'url(' + joyConfig.handleImageUrl + ')';
                    joystickHandle.style.backgroundSize = 'cover';
                    joystickHandle.style.backgroundPosition = 'center';
                }
                joystickHandle.style.borderRadius = '50%';
                joystickHandle.style.left = 'calc(50% - ' + (handleSize / 2) + 'px)';
                joystickHandle.style.top = 'calc(50% - ' + (handleSize / 2) + 'px)';
                joystickHandle.style.transition = 'transform 50ms linear';
                joystickHandle.style.pointerEvents = 'none';

                joystickBase.appendChild(joystickHandle);
                uiContainer.appendChild(joystickBase);
                activeJoystickBase = joystickBase;
                activeJoystickHandle = joystickHandle;
                updateJoystickVisualsDOM();

                joystickBase.addEventListener('touchstart', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const touch = e.changedTouches[0];
                    if (touch) {
                        joystickPointerId = null;
                        joystickTouchId = touch.identifier;
                        updateJoystickFromClient(touch.clientX, touch.clientY);
                    }
                }, { passive: false });

                joystickBase.addEventListener('pointerdown', (e) => {
                    if (e.pointerType === 'touch') return;
                    e.preventDefault();
                    e.stopPropagation();
                    joystickTouchId = null;
                    joystickPointerId = e.pointerId;
                    updateJoystickFromClient(e.clientX, e.clientY);
                });

                if (!joystickWindowListenersAttached) {
                    joystickWindowListenersAttached = true;

                    const handleJoystickTouchMove = (e) => {
                        if (joystickTouchId !== null) {
                            let matchedTouch = null;
                            for (let i = 0; i < e.changedTouches.length; i++) {
                                if (e.changedTouches[i].identifier === joystickTouchId) {
                                    matchedTouch = e.changedTouches[i];
                                    break;
                                }
                            }
                            if (!matchedTouch && e.touches) {
                                for (let i = 0; i < e.touches.length; i++) {
                                    if (e.touches[i].identifier === joystickTouchId) {
                                        matchedTouch = e.touches[i];
                                        break;
                                    }
                                }
                            }
                            if (matchedTouch) {
                                e.preventDefault();
                                updateJoystickFromClient(matchedTouch.clientX, matchedTouch.clientY);
                                return;
                            }
                            if (e.touches && !Array.from(e.touches).some(t => t.identifier === joystickTouchId)) {
                                resetJoystick();
                            }
                        }
                    };

                    const handleJoystickTouchEndOrCancel = (e) => {
                        if (joystickTouchId !== null) {
                            let ended = false;
                            for (let i = 0; i < e.changedTouches.length; i++) {
                                if (e.changedTouches[i].identifier === joystickTouchId) {
                                    ended = true;
                                    break;
                                }
                            }
                            if (!ended && (!e.touches || !Array.from(e.touches).some(t => t.identifier === joystickTouchId))) {
                                ended = true;
                            }
                            if (ended) {
                                e.preventDefault();
                                resetJoystick();
                            }
                        }
                    };

                    const handleJoystickPointerMove = (e) => {
                        if (joystickPointerId !== null && e.pointerId === joystickPointerId) {
                            if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
                                resetJoystick();
                                return;
                            }
                            updateJoystickFromClient(e.clientX, e.clientY);
                        }
                    };

                    const handleJoystickPointerEnd = (e) => {
                        if (joystickPointerId !== null && e.pointerId === joystickPointerId) {
                            resetJoystick();
                        }
                    };

                    window.addEventListener('touchmove', handleJoystickTouchMove, { passive: false });
                    window.addEventListener('touchend', handleJoystickTouchEndOrCancel, { passive: false, capture: true });
                    window.addEventListener('touchcancel', handleJoystickTouchEndOrCancel, { passive: false, capture: true });
                    window.addEventListener('pointermove', handleJoystickPointerMove);
                    window.addEventListener('pointerup', handleJoystickPointerEnd, { capture: true });
                    window.addEventListener('pointercancel', handleJoystickPointerEnd, { capture: true });
                }
            }
        }

        function updateUIDOMElements() {
            const uiContainer = document.getElementById('ui-container');
            if (!uiContainer) return;
            const uiControls = gameObjects.filter(o => o.isUI);
            const activeUiIds = new Set(uiControls.map(o => 'ui-elem-' + o.id));
            Array.from(uiContainer.children).forEach(child => {
                if (child.id && child.id.startsWith('ui-elem-') && !activeUiIds.has(child.id)) {
                    child.remove();
                }
            });

            const gameW = window.projectData?.gameWidth || 1024;
            const gameH = window.projectData?.gameHeight || 768;
            const scaleX = uiContainer.clientWidth / gameW;
            const scaleY = uiContainer.clientHeight / gameH;
            const fontScale = Math.min(scaleX, scaleY);
            
            const uiObjectsMap = new Map(gameObjects.map(o => [o.id, o]));
            uiControls.forEach(obj => {
                let elem = document.getElementById('ui-elem-' + obj.id);
                if (!elem) {
                    elem = createUIElementDOM(obj, uiContainer);
                }
                if (!elem) return;

                const isUiVis = isUIObjectVisible(obj, uiObjectsMap);
                const dispStr = isUiVis ? 'flex' : 'none';
                if (elem.dataset.lastDisplay !== dispStr) {
                    elem.dataset.lastDisplay = dispStr;
                    elem.style.display = dispStr;
                }
                const targetPe = (!isUiVis || obj.isHealthBar) ? 'none' : (elem.dataset.isInteractive === '1' ? 'auto' : 'none');
                if (elem.style.pointerEvents !== targetPe) {
                    elem.style.pointerEvents = targetPe;
                }
                if (!isUiVis) {
                    const hidVid = elem.querySelector('video.ui-video-bg');
                    if (hidVid && !hidVid.paused) { try { hidVid.pause(); } catch (eV) {} }
                    return;
                }

                const uiX = (obj.x || 0) + (obj.animOffsetX || 0);
                const uiY = (obj.y || 0) + (obj.animOffsetY || 0);
                const sx = (obj.scaleX !== undefined ? obj.scaleX : 1) * (obj.animScaleX !== undefined ? obj.animScaleX : 1) * (obj.direction === 'left' ? -1 : 1);
                const sy = (obj.scaleY !== undefined ? obj.scaleY : 1) * (obj.animScaleY !== undefined ? obj.animScaleY : 1) * (obj.flipY ? -1 : 1);
                const rot = (obj.rotation || 0) + (obj.animRotation || 0);

                const leftStr = (uiX * scaleX).toFixed(2) + 'px';
                const topStr = (uiY * scaleY).toFixed(2) + 'px';
                const widthStr = ((obj.width || 50) * scaleX).toFixed(2) + 'px';
                const heightStr = ((obj.height || 50) * scaleY).toFixed(2) + 'px';
                const zStr = String(obj.zIndex ?? 0);
                const opStr = String(obj.opacity ?? 1);
                const transStr = 'rotate(' + rot + 'deg) scale(' + sx + ', ' + sy + ')';

                if (elem.dataset.lastLeft !== leftStr) { elem.dataset.lastLeft = leftStr; elem.style.left = leftStr; }
                if (elem.dataset.lastTop !== topStr) { elem.dataset.lastTop = topStr; elem.style.top = topStr; }
                if (elem.dataset.lastWidth !== widthStr) { elem.dataset.lastWidth = widthStr; elem.style.width = widthStr; }
                if (elem.dataset.lastHeight !== heightStr) { elem.dataset.lastHeight = heightStr; elem.style.height = heightStr; }
                if (elem.dataset.lastZIndex !== zStr) { elem.dataset.lastZIndex = zStr; elem.style.zIndex = zStr; }
                if (elem.dataset.lastOpacity !== opStr) { elem.dataset.lastOpacity = opStr; elem.style.opacity = opStr; }
                if (!elem.dataset.originSet) { elem.dataset.originSet = '1'; elem.style.transformOrigin = 'center center'; }
                if (elem.dataset.lastTransform !== transStr) { elem.dataset.lastTransform = transStr; elem.style.transform = transStr; }

                const resolvedBg = obj.videoUrl ? '' : resolveUIImageUrl(obj);
                if (elem.dataset.currentBgUrl !== resolvedBg) {
                    elem.dataset.currentBgUrl = resolvedBg;
                    if (resolvedBg) {
                        elem.style.backgroundImage = 'url("' + resolvedBg.replace(/"/g, '\\"') + '")';
                        elem.style.backgroundSize = '100% 100%';
                        elem.style.backgroundRepeat = 'no-repeat';
                        elem.style.backgroundPosition = 'center';
                    } else {
                        elem.style.backgroundImage = 'none';
                    }
                }

                if (obj.videoUrl) {
                    let vidEl = elem.querySelector('video.ui-video-bg');
                    if (!vidEl) {
                        vidEl = document.createElement('video');
                        vidEl.className = 'ui-video-bg';
                        vidEl.autoplay = obj.videoAutoplay !== false;
                        vidEl.loop = obj.videoLoop !== false;
                        vidEl.muted = obj.videoMuted !== false;
                        vidEl.playsInline = true;
                        vidEl.style.position = 'absolute';
                        vidEl.style.inset = '0';
                        vidEl.style.width = '100%';
                        vidEl.style.height = '100%';
                        vidEl.style.objectFit = 'fill';
                        vidEl.style.pointerEvents = 'none';
                        elem.insertBefore(vidEl, elem.firstChild);
                    }
                    if (vidEl.dataset.srcUrl !== obj.videoUrl) {
                        vidEl.dataset.srcUrl = obj.videoUrl;
                        vidEl.src = obj.videoUrl;
                    }
                }

                if (!obj.isHealthBar) {
                    if (resolvedBg || obj.videoUrl) {
                        elem.style.backgroundColor = 'transparent';
                        if (elem.dataset.isControlButton === '1') elem.style.border = 'none';
                    } else if (elem.dataset.isControlButton === '1') {
                        elem.style.backgroundColor = (obj.color && obj.color !== 'transparent') ? obj.color : 'rgba(0,0,0,0.4)';
                        elem.style.border = '2px solid rgba(255,255,255,0.3)';
                    } else {
                        elem.style.backgroundColor = (obj.color && obj.color !== 'transparent') ? obj.color : 'transparent';
                    }
                }
                
                const scBehUI = (obj.behaviors || []).find(b => b.name === 'ScoreCounter');
                if (scBehUI) {
                    const varN = String(scBehUI.properties?.variableName || 'score').trim() || 'score';
                    const fmt = scBehUI.properties?.format || 'Score: {value}';
                    const val = gameVariables[varN] ?? 0;
                    obj.text = String(fmt).replace('{value}', String(val));
                }
                const tvBehUI = (obj.behaviors || []).find(b => b.name === 'TextVariable');
                if (tvBehUI) {
                    const varN = String(tvBehUI.properties?.variableName || '').trim();
                    const prefix = tvBehUI.properties?.prefix || '';
                    const suffix = tvBehUI.properties?.suffix || '';
                    const val = varN ? (gameVariables[varN] ?? 0) : '';
                    obj.text = String(prefix || '') + String(val) + String(suffix || '');
                }

                if (obj.isHealthBar) {
                    let targetObj = gameObjects.find(o => o.name === obj.healthBarTarget);
                    if (!targetObj && obj.healthBarTarget) {
                        targetObj = gameObjects.find(o => o.name.toLowerCase().includes(obj.healthBarTarget.toLowerCase()));
                    }
                    if (!targetObj) {
                        targetObj = gameObjects.find(o => o.name.toLowerCase().includes('jugador') || o.name.toLowerCase().includes('player'));
                    }
                    if (!targetObj) {
                        targetObj = gameObjects.find(o => o.stats && typeof o.stats.hp === 'number');
                    }
                    
                    const hp = targetObj?.stats?.hp ?? 100;
                    const maxHp = targetObj?.stats?.maxHp ?? 100;
                    const hpPercent = Math.max(0, Math.min(100, (hp / maxHp) * 100));
                    
                    const labelElem = elem.querySelector('.hp-label');
                    const fillElem = elem.querySelector('.hp-fill');
                    const hpCacheKey = (targetObj ? targetObj.name : (obj.healthBarTarget || 'Jugador')) + '|' + Math.round(hp) + '|' + maxHp + '|' + fontScale.toFixed(3);

                    if (elem.dataset.lastHpKey !== hpCacheKey) {
                        elem.dataset.lastHpKey = hpCacheKey;
                        if (labelElem) {
                            labelElem.style.fontSize = Math.max(9, Math.round(11 * fontScale)) + 'px';
                            labelElem.innerHTML = '❤️ ' + (targetObj ? targetObj.name : (obj.healthBarTarget || 'Jugador')) + ' <span style="font-family: monospace; opacity: 0.8; margin-left: auto;">' + Math.round(hp) + '/' + maxHp + '</span>';
                        }
                        if (fillElem) {
                            fillElem.style.width = hpPercent + '%';
                            if (hpPercent < 25) {
                                fillElem.style.backgroundColor = '#ef4444';
                            } else if (hpPercent < 50) {
                                fillElem.style.backgroundColor = '#f59e0b';
                            } else {
                                fillElem.style.backgroundColor = '#10b981';
                            }
                        }
                    }
                } else {
                    let innerTextContainer = elem.querySelector('.text-inner');
                    if (obj.text !== undefined && obj.text !== null && obj.text !== '') {
                        if (!innerTextContainer) {
                            innerTextContainer = document.createElement('div');
                            innerTextContainer.className = 'text-inner';
                            innerTextContainer.style.position = 'relative';
                            innerTextContainer.style.zIndex = '2';
                            innerTextContainer.style.width = '100%';
                            innerTextContainer.style.height = '100%';
                            innerTextContainer.style.display = 'flex';
                            innerTextContainer.style.alignItems = 'center';
                            innerTextContainer.style.justifyContent = 'center';
                            elem.appendChild(innerTextContainer);
                        }
                        innerTextContainer.style.transform = sx < 0 ? 'scaleX(-1)' : 'none';
                        let textVal = String(obj.text);
                        for (const key in gameVariables) {
                            textVal = textVal.replace(new RegExp('\\\\{' + key + '\\\\}', 'g'), String(gameVariables[key]));
                        }
                        if (obj.variables) {
                            obj.variables.forEach(v => {
                                textVal = textVal.replace(new RegExp('\\\\{' + v.name + '\\\\}', 'g'), String(v.value));
                            });
                        }
                        if (obj.characterImageMapping) {
                            const map = parseCharacterImageMapping(obj.characterImageMapping);
                            if (Object.keys(map).length > 0) {
                                let html = '<div style="display: flex; align-items: center; justify-content: center; gap: 2px; flex-wrap: wrap;">';
                                Array.from(textVal).forEach(char => {
                                    const imgUrl = map[char] || map[char.toLowerCase()] || map[char.toUpperCase()];
                                    if (imgUrl) {
                                        html += '<img src="' + imgUrl + '" alt="' + char + '" style="height: ' + ((obj.fontSize || 24) * fontScale) + 'px; min-width: ' + ((obj.fontSize || 24) * fontScale * 0.6) + 'px; object-fit: contain; image-rendering: auto;" referrerpolicy="no-referrer" />';
                                    } else {
                                        html += '<span style="font-size: ' + ((obj.fontSize || 16) * fontScale) + 'px; font-weight: bold; color: ' + (obj.textColor || 'white') + ';">' + char + '</span>';
                                    }
                                });
                                html += '</div>';
                                if (innerTextContainer.dataset.lastHtml !== html) {
                                    innerTextContainer.dataset.lastHtml = html;
                                    innerTextContainer.innerHTML = html;
                                }
                            } else {
                                const htmlSimple = '<span style="font-size: ' + ((obj.fontSize || 16) * fontScale) + 'px; font-weight: bold; color: ' + (obj.textColor || 'white') + ';">' + textVal + '</span>';
                                if (innerTextContainer.dataset.lastHtml !== htmlSimple) {
                                    innerTextContainer.dataset.lastHtml = htmlSimple;
                                    innerTextContainer.innerHTML = htmlSimple;
                                }
                            }
                        } else {
                            const htmlSimple = '<span style="font-size: ' + ((obj.fontSize || 16) * fontScale) + 'px; font-weight: bold; color: ' + (obj.textColor || 'white') + ';">' + textVal + '</span>';
                            if (innerTextContainer.dataset.lastHtml !== htmlSimple) {
                                innerTextContainer.dataset.lastHtml = htmlSimple;
                                innerTextContainer.innerHTML = htmlSimple;
                            }
                        }
                    } else if (innerTextContainer && innerTextContainer.dataset.lastHtml) {
                        innerTextContainer.dataset.lastHtml = '';
                        innerTextContainer.innerHTML = '';
                    }
                }
            });
        }

        function applyResponsiveViewportLayout() {
             const gameContainer = document.getElementById('game-container');
             const uiContainer = document.getElementById('ui-container');
             if (!gameContainer || !canvas) return;
             const w = gameContainer.clientWidth || window.innerWidth || 1024;
             const h = gameContainer.clientHeight || window.innerHeight || 768;
             const gW = (window.projectData && window.projectData.gameWidth) ? Number(window.projectData.gameWidth) : 1024;
             const gH = (window.projectData && window.projectData.gameHeight) ? Number(window.projectData.gameHeight) : 768;
             const ratio = (gW > 0 && gH > 0) ? (gW / gH) : (1024 / 768);
             
             let newCanvasWidth, newCanvasHeight;
             if (w / h > ratio) {
                newCanvasHeight = h;
                newCanvasWidth = h * ratio;
             } else {
                newCanvasWidth = w;
                newCanvasHeight = w / ratio;
             }

             if (isNaN(newCanvasWidth) || newCanvasWidth <= 0) newCanvasWidth = w;
             if (isNaN(newCanvasHeight) || newCanvasHeight <= 0) newCanvasHeight = h;

             canvas.style.height = Math.round(newCanvasHeight) + 'px';
             canvas.style.width = Math.round(newCanvasWidth) + 'px';
             if (uiContainer) {
                 uiContainer.style.height = Math.round(newCanvasHeight) + 'px';
                 uiContainer.style.width = Math.round(newCanvasWidth) + 'px';
             }
             if (typeof threeEngine !== 'undefined' && threeEngine && threeEngine.renderer && isCurrentScene3D) {
                 const c3d = document.getElementById('game3d-container');
                 const w3 = Math.max(1, (c3d && c3d.clientWidth) || w);
                 const h3 = Math.max(1, (c3d && c3d.clientHeight) || h);
                 if (threeEngine.camera) {
                     threeEngine.camera.aspect = w3 / h3;
                     threeEngine.camera.updateProjectionMatrix();
                 }
                 threeEngine.renderer.setSize(w3, h3);
             }
             setupUI();
             updateUIDOMElements();
        }

        window.addEventListener('resize', applyResponsiveViewportLayout);
        window.addEventListener('r2d-three-ready', () => {
            if (isCurrentScene3D) {
                const engReady = ensureThreeEngine();
                if (engReady && !isGameStarted && typeof stepAndRender3D === 'function') {
                    stepAndRender3D(0.016, {});
                }
            }
        });
        
        const initGameBoot = () => {
            applyResponsiveViewportLayout();
            const gameContainerEl = document.getElementById('game-container');
            if (gameContainerEl && typeof ResizeObserver !== 'undefined') {
                const vpResizeObs = new ResizeObserver(() => {
                    applyResponsiveViewportLayout();
                });
                vpResizeObs.observe(gameContainerEl);
            }
            setupGamepadSupport();

            if (${resolvedInstantStart}) {
                unlockAudioAndStart();
                const resumeOnGesture = () => {
                    try {
                        if (window.audioContext && window.audioContext.state === 'suspended') {
                            window.audioContext.resume().catch(() => {});
                        }
                        if (backgroundMusicPlayer && backgroundMusicPlayer.paused) {
                            backgroundMusicPlayer.play().catch(() => {});
                        }
                    } catch(e) {}
                };
                window.addEventListener('pointerdown', resumeOnGesture, { once: true, capture: true });
                window.addEventListener('keydown', resumeOnGesture, { once: true, capture: true });
            } else {
                const playBtn = document.getElementById('btn-play-game');
                const startScreen = document.getElementById('start-screen');
                if (playBtn) {
                    playBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        unlockAudioAndStart();
                    });
                    playBtn.addEventListener('touchend', (e) => {
                        e.stopPropagation();
                        unlockAudioAndStart();
                    });
                }
                if (startScreen) {
                    startScreen.addEventListener('click', (e) => {
                        unlockAudioAndStart();
                    });
                }
                window.addEventListener('keydown', (e) => {
                    if (!isGameStarted) {
                        unlockAudioAndStart();
                    }
                });
            }

            requestAnimationFrame(pollStartGamepad);

            if (window.projectData) {
                startGame(window.projectData).catch(err => {
                    console.error('Error in startGame:', err);
                    if (isGameStarted && !animationFrameId) animationFrameId = requestAnimationFrame(gameLoop);
                });
            } else {
                if (isGameStarted && !animationFrameId) animationFrameId = requestAnimationFrame(gameLoop);
            }

            applyResponsiveViewportLayout();
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initGameBoot);
        } else {
            initGameBoot();
        }
    `;

    const imageRenderingStyle = filteredProjectData?.pixelArt === true ? 'pixelated; image-rendering: -moz-crisp-edges; image-rendering: crisp-edges' : 'auto';

    const escapeHtml = (str: string) => String(str || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m] || m);
    const gameTitle = filteredProjectData?.name ? escapeHtml(filteredProjectData.name) : 'RETURN GAME ENGINE';

    const minifyJS = (js: string): string => {
        const len = js.length;
        const out: string[] = [];
        const stack: Array<{ type: 'code'; braceDepth: number } | { type: 'template' }> = [{ type: 'code', braceDepth: 0 }];
        const regexKeywords = new Set(['return', 'throw', 'case', 'delete', 'void', 'typeof', 'in', 'instanceof', 'new', 'else', 'do', 'yield', 'await', 'export', 'default', 'of']);
        let lastToken: 'start' | 'op' | 'exprEnd' = 'start';
        let atLineStart = true;
        let pendingSpace = false;
        let i = 0;

        while (i < len) {
            const top = stack[stack.length - 1];
            const ch = js[i];

            if (top.type === 'template') {
                if (ch === '\\') {
                    out.push(ch, i + 1 < len ? js[i + 1] : '');
                    i += 2;
                    continue;
                }
                if (ch === '$' && i + 1 < len && js[i + 1] === '{') {
                    out.push('${');
                    stack.push({ type: 'code', braceDepth: 1 });
                    lastToken = 'op';
                    atLineStart = false;
                    pendingSpace = false;
                    i += 2;
                    continue;
                }
                if (ch === '`') {
                    out.push('`');
                    stack.pop();
                    lastToken = 'exprEnd';
                    atLineStart = false;
                    pendingSpace = false;
                    i++;
                    continue;
                }
                out.push(ch);
                i++;
                continue;
            }

            if (ch === '\r') {
                i++;
                continue;
            }

            if (ch === '\n') {
                pendingSpace = false;
                if (!atLineStart) {
                    out.push('\n');
                    atLineStart = true;
                }
                i++;
                continue;
            }

            if (ch === ' ' || ch === '\t') {
                if (!atLineStart) pendingSpace = true;
                i++;
                continue;
            }

            if (ch === '/' && i + 1 < len) {
                const next = js[i + 1];
                if (next === '/') {
                    i += 2;
                    while (i < len && js[i] !== '\n') i++;
                    continue;
                }
                if (next === '*') {
                    i += 2;
                    while (i < len && !(js[i] === '*' && i + 1 < len && js[i + 1] === '/')) i++;
                    i += 2;
                    if (!atLineStart) pendingSpace = true;
                    continue;
                }
                if (lastToken === 'start' || lastToken === 'op') {
                    if (pendingSpace) { out.push(' '); pendingSpace = false; }
                    atLineStart = false;
                    const start = i;
                    i++;
                    let inClass = false;
                    while (i < len) {
                        const rc = js[i];
                        if (rc === '\\') { i += 2; continue; }
                        if (rc === '[') inClass = true;
                        else if (rc === ']') inClass = false;
                        else if (rc === '/' && !inClass) { i++; break; }
                        else if (rc === '\n') break;
                        i++;
                    }
                    while (i < len && /[a-zA-Z]/.test(js[i])) i++;
                    out.push(js.slice(start, i));
                    lastToken = 'exprEnd';
                    continue;
                }
            }

            if (pendingSpace) {
                out.push(' ');
                pendingSpace = false;
            }
            atLineStart = false;

            if (ch === '\'' || ch === '"') {
                const quote = ch;
                const start = i;
                i++;
                while (i < len) {
                    const sc = js[i];
                    if (sc === '\\') { i += 2; continue; }
                    if (sc === quote) { i++; break; }
                    i++;
                }
                out.push(js.slice(start, i));
                lastToken = 'exprEnd';
                continue;
            }

            if (ch === '`') {
                out.push('`');
                stack.push({ type: 'template' });
                i++;
                continue;
            }

            if (/[a-zA-Z_$]/.test(ch)) {
                const start = i;
                i++;
                while (i < len && /[a-zA-Z0-9_$]/.test(js[i])) i++;
                const ident = js.slice(start, i);
                out.push(ident);
                lastToken = regexKeywords.has(ident) ? 'op' : 'exprEnd';
                continue;
            }

            if (/[0-9]/.test(ch)) {
                const start = i;
                i++;
                while (i < len && /[0-9a-fA-FxXoObBn._eE]/.test(js[i])) {
                    if ((js[i] === 'e' || js[i] === 'E') && i + 1 < len && (js[i + 1] === '+' || js[i + 1] === '-')) {
                        i += 2;
                        continue;
                    }
                    i++;
                }
                out.push(js.slice(start, i));
                lastToken = 'exprEnd';
                continue;
            }

            if (ch === '{') {
                if (stack.length > 1) top.braceDepth++;
                out.push('{');
                lastToken = 'op';
                i++;
                continue;
            }

            if (ch === '}') {
                if (stack.length > 1) {
                    top.braceDepth--;
                    if (top.braceDepth === 0) {
                        out.push('}');
                        stack.pop();
                        i++;
                        continue;
                    }
                }
                out.push('}');
                lastToken = 'op';
                i++;
                continue;
            }

            out.push(ch);
            if (ch === ')' || ch === ']') {
                lastToken = 'exprEnd';
            } else {
                lastToken = 'op';
            }
            i++;
        }

        return out.join('');
    };

    const minifiedEngine = minifyJS(gameEngineScript);
    const useVendorSrc = has3DScenes && Boolean(options?.useLocalThreeVendor);
    const inlineThreeVendor = has3DScenes && !useVendorSrc && Boolean(options?.threeVendorScript);
    const safeInlineThreeScript = inlineThreeVendor
        ? String(options!.threeVendorScript).replace(/<\/script/gi, '<\\/script')
        : '';
    const threeModuleScripts = has3DScenes ? (useVendorSrc
        ? `
    <script src="vendor/three-bundle.min.js"></script>`
        : inlineThreeVendor
        ? `
    <script>${safeInlineThreeScript}</script>`
        : `
    <script type="importmap">
    {
        "imports": {
            "three": "https://cdn.jsdelivr.net/npm/three@0.158.0/build/three.module.js",
            "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.158.0/examples/jsm/"
        }
    }
    </script>
    <script type="module">
        import * as THREE from 'three';
        import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
        import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
        import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
        import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
        window.__R2D_THREE__ = { THREE, OrbitControls, RoomEnvironment, GLTFLoader, SkeletonUtils };
        window.dispatchEvent(new CustomEvent('r2d-three-ready'));
    </script>`) : '';

    return `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <title>${gameTitle}</title>
    ${threeModuleScripts}
    <style>
        body, html { margin: 0; padding: 0; height: 100%; width: 100%; overflow: hidden; background-color: #000; display: flex; justify-content: center; align-items: center; font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif; color: white; }
        #game-container { position: relative; width: 100%; height: 100%; display: flex; justify-content: center; align-items: center; }
        canvas { display: block; image-rendering: ${imageRenderingStyle}; max-width: 100%; max-height: 100%; outline: none; }
        #game3d-container { position: absolute; inset: 0; width: 100%; height: 100%; display: none; touch-action: none; }
        #ui-container { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); pointer-events: none; z-index: 1000; }
        #ui-container button { pointer-events: auto; }

        /* Start Screen (Logo + Jugar + Gamepad) */
        #start-screen {
            position: absolute;
            inset: 0;
            background: radial-gradient(circle at center, rgba(20, 18, 30, 0.96) 0%, rgba(6, 6, 10, 0.98) 100%);
            display: ${resolvedInstantStart ? 'none !important' : 'flex'};
            flex-direction: column;
            justify-content: center;
            align-items: center;
            z-index: 100000;
            color: #ffffff;
            text-align: center;
            transition: opacity 0.35s cubic-bezier(0.16, 1, 0.3, 1), visibility 0.35s;
            user-select: none;
            -webkit-user-select: none;
            padding: 24px;
            box-sizing: border-box;
            backdrop-filter: blur(8px);
            -webkit-backdrop-filter: blur(8px);
        }
        #start-screen.hidden {
            opacity: 0;
            visibility: hidden;
            pointer-events: none;
        }
        .start-logo-box {
            position: relative;
            width: 88px;
            height: 88px;
            background: linear-gradient(135deg, #6366f1 0%, #4338ca 100%);
            border-radius: 24px;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 0 45px rgba(99, 102, 241, 0.45);
            margin-bottom: 20px;
            animation: pulse-glow 3s infinite alternate ease-in-out;
            border: 1px solid rgba(255, 255, 255, 0.2);
        }
        .start-logo-dot {
            position: absolute;
            top: -4px;
            right: -4px;
            width: 18px;
            height: 18px;
            background: #ffffff;
            border-radius: 7px;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 2px 8px rgba(0,0,0,0.4);
        }
        .start-logo-dot::after {
            content: '';
            width: 8px;
            height: 8px;
            background: #4f46e5;
            border-radius: 50%;
        }
        .start-title {
            font-size: 32px;
            font-weight: 900;
            letter-spacing: -0.5px;
            text-transform: uppercase;
            font-style: italic;
            margin: 0 0 6px 0;
            text-shadow: 0 4px 20px rgba(0,0,0,0.6);
            max-width: 90%;
            word-wrap: break-word;
        }
        .start-subtitle {
            font-size: 11px;
            font-weight: 700;
            color: #a5b4fc;
            text-transform: uppercase;
            letter-spacing: 0.35em;
            margin-bottom: 32px;
        }
        .start-play-btn {
            background: linear-gradient(135deg, #4f46e5 0%, #3730a3 100%);
            color: #ffffff;
            border: 1px solid rgba(255, 255, 255, 0.25);
            padding: 16px 48px;
            font-size: 18px;
            font-weight: 800;
            letter-spacing: 0.15em;
            text-transform: uppercase;
            border-radius: 16px;
            cursor: pointer;
            box-shadow: 0 0 35px rgba(79, 70, 229, 0.5), inset 0 1px 0 rgba(255,255,255,0.3);
            display: inline-flex;
            align-items: center;
            gap: 12px;
            transition: transform 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
            outline: none;
        }
        .start-play-btn:hover {
            transform: scale(1.05);
            box-shadow: 0 0 50px rgba(99, 102, 241, 0.7), inset 0 1px 0 rgba(255,255,255,0.5);
            background: linear-gradient(135deg, #6366f1 0%, #4338ca 100%);
        }
        .start-play-btn:active {
            transform: scale(0.97);
        }
        .start-hints {
            margin-top: 28px;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 10px;
        }
        .start-hint-text {
            font-size: 11px;
            color: #94a3b8;
            font-weight: 500;
            letter-spacing: 0.04em;
        }
        .gamepad-indicator {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            background: rgba(30, 27, 75, 0.7);
            border: 1px solid rgba(129, 140, 248, 0.3);
            color: #c7d2fe;
            padding: 6px 14px;
            border-radius: 9999px;
            font-size: 10px;
            font-weight: 600;
            letter-spacing: 0.04em;
            transition: all 0.2s ease;
        }
        @keyframes pulse-glow {
            from { box-shadow: 0 0 30px rgba(99, 102, 241, 0.35); }
            to { box-shadow: 0 0 60px rgba(99, 102, 241, 0.65); }
        }
        .toast-notification {
            position: fixed;
            top: 20px;
            left: 50%;
            transform: translateX(-50%) translateY(-10px);
            background: rgba(15, 15, 25, 0.94);
            color: #ffffff;
            border: 1px solid rgba(99, 102, 241, 0.4);
            padding: 8px 20px;
            border-radius: 20px;
            font-size: 12px;
            font-weight: 600;
            box-shadow: 0 8px 24px rgba(0,0,0,0.5);
            z-index: 200000;
            pointer-events: none;
            opacity: 0;
            transition: opacity 0.3s ease, transform 0.3s ease;
        }
    </style>
</head>
<body>
    <div id="game-container">
        <div id="game3d-container"></div>
        <canvas id="gameCanvas" tabindex="0"></canvas>
        <div id="viewport-badges-overlay" style="position: absolute; inset: 0; pointer-events: none; z-index: 950; display: none;"></div>
        <div id="ui-container"></div>
${resolvedInstantStart ? '' : `        <div id="start-screen">
            <div class="start-logo-box">
                <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"></path>
                    <path d="m3.3 7 8.7 5 8.7-5"></path>
                    <path d="M12 22V12"></path>
                </svg>
                <div class="start-logo-dot"></div>
            </div>
            <h1 class="start-title">${gameTitle}</h1>
            <div class="start-subtitle">Return Game Engine</div>
            <button id="btn-play-game" class="start-play-btn" type="button">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="6 3 20 12 6 21 6 3"></polygon>
                </svg>
                JUGAR
            </button>
            <div class="start-hints">
                <div class="start-hint-text">Haz clic en JUGAR, toca la pantalla o presiona cualquier tecla / botón</div>
                <div id="gamepad-status-indicator" class="gamepad-indicator">
                    🎮 Gamepad (Bluetooth / USB) Compatible
                </div>
            </div>
        </div>`}
    </div>
    <div id="toast-notify" class="toast-notification"></div>
    <script>
        window.projectData = ${JSON.stringify(filteredProjectData || null).replace(/<\/script/gi, '<\\/script').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')};
        window.MULTIPLAYER_SERVER = ${JSON.stringify(options?.networkServerUrl || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'))};
        ${minifiedEngine}
    </script>
</body>
</html>`;
};

// Fast persistent asset compression cache so repeated exports / preset previews complete almost instantly
const GLOBAL_ASSET_COMPRESSION_CACHE = new Map<string, string>();
const MAX_GLOBAL_ASSET_CACHE = 320;

function computeFastMediaCacheKey(val: string, scopeKey: string): string {
    const len = val.length;
    const head = val.slice(0, 64);
    const mid = val.slice(Math.floor(len * 0.5), Math.floor(len * 0.5) + 32);
    const tail = val.slice(Math.max(0, len - 32));
    return `${scopeKey}:${len}:${head}:${mid}:${tail}`;
}

function getCachedCompressedMedia(key: string): string | undefined {
    const hit = GLOBAL_ASSET_COMPRESSION_CACHE.get(key);
    if (hit !== undefined) {
        GLOBAL_ASSET_COMPRESSION_CACHE.delete(key);
        GLOBAL_ASSET_COMPRESSION_CACHE.set(key, hit);
    }
    return hit;
}

function setCachedCompressedMedia(key: string, compressed: string) {
    if (GLOBAL_ASSET_COMPRESSION_CACHE.size >= MAX_GLOBAL_ASSET_CACHE) {
        const oldestKey = GLOBAL_ASSET_COMPRESSION_CACHE.keys().next().value;
        if (oldestKey !== undefined) GLOBAL_ASSET_COMPRESSION_CACHE.delete(oldestKey);
    }
    GLOBAL_ASSET_COMPRESSION_CACHE.set(key, compressed);
}

const IMAGE_PRESET_PARAMS: Record<CompressionPreset, { maxDim: number; webpQ: number; alphaWebpQ: number; minSkipBytes: number }> = {
    quality: { maxDim: 1440, webpQ: 0.88, alphaWebpQ: 0.92, minSkipBytes: 18000 },
    balanced: { maxDim: 1024, webpQ: 0.80, alphaWebpQ: 0.86, minSkipBytes: 10000 },
    ultra: { maxDim: 768, webpQ: 0.66, alphaWebpQ: 0.74, minSkipBytes: 5000 },
};

const AUDIO_PRESET_PARAMS: Record<CompressionPreset, { sampleRate: number; musicKbps: number; sfxKbps: number; minCompressedSkipBytes: number }> = {
    quality: { sampleRate: 24000, musicKbps: 48, sfxKbps: 64, minCompressedSkipBytes: 72000 },
    balanced: { sampleRate: 22050, musicKbps: 32, sfxKbps: 48, minCompressedSkipBytes: 48000 },
    ultra: { sampleRate: 16000, musicKbps: 24, sfxKbps: 32, minCompressedSkipBytes: 30000 },
};

const VIDEO_PRESET_PARAMS: Record<CompressionPreset, { maxDim: number; fps: number; videoBps: number; minSkipBytes: number; maxSeconds: number }> = {
    quality: { maxDim: 480, fps: 18, videoBps: 220000, minSkipBytes: 120000, maxSeconds: 18 },
    balanced: { maxDim: 360, fps: 14, videoBps: 110000, minSkipBytes: 30000, maxSeconds: 14 },
    ultra: { maxDim: 280, fps: 10, videoBps: 70000, minSkipBytes: 20000, maxSeconds: 12 },
};

export function isModel3DDataUri(val: string, typeHint?: string, keyHint?: string): boolean {
    if (!val || typeof val !== 'string' || !val.startsWith('data:')) return false;
    if (typeHint === '3d-model' || typeHint === 'model' || keyHint === 'modelUrl') return true;
    const head = val.slice(0, 72).toLowerCase();
    if (head.includes('model/gltf-binary') || head.includes('model/gltf+json')) return true;
    const commaIdx = val.indexOf(',');
    if (commaIdx !== -1 && head.includes(';base64')) {
        const prefixB64 = val.slice(commaIdx + 1, commaIdx + 13).trim();
        try {
            if (typeof atob === 'function' && prefixB64.length >= 8) {
                if (atob(prefixB64.slice(0, 8)).startsWith('glTF')) return true;
            }
        } catch {}
    }
    return false;
}

export function measureProjectMediaStats(projectData?: ProjectData | null): ProjectMediaStats {
    const empty: ProjectMediaStats = {
        imageCount: 0,
        imageBytes: 0,
        audioCount: 0,
        audioBytes: 0,
        videoCount: 0,
        videoBytes: 0,
        model3DCount: 0,
        model3DBytes: 0,
        otherCount: 0,
        otherBytes: 0,
        totalMediaBytes: 0,
        totalProjectBytes: 0,
    };
    if (!projectData) return empty;

    const seen = new Set<string>();
    const classifyAndAdd = (val: string, typeHint?: string, keyHint?: string) => {
        if (seen.has(val)) return;
        seen.add(val);
        const bytes = val.length;
        const head = val.slice(0, 48).toLowerCase();
        if (isModel3DDataUri(val, typeHint, keyHint)) {
            empty.model3DCount++;
            empty.model3DBytes += bytes;
        } else if (head.includes('data:image/') || typeHint === 'image') {
            empty.imageCount++;
            empty.imageBytes += bytes;
        } else if (head.includes('data:audio/') || typeHint === 'audio') {
            empty.audioCount++;
            empty.audioBytes += bytes;
        } else if (head.includes('data:video/') || typeHint === 'video') {
            empty.videoCount++;
            empty.videoBytes += bytes;
        } else {
            empty.otherCount++;
            empty.otherBytes += bytes;
        }
    };

    const scan = (obj: any) => {
        if (!obj || typeof obj !== 'object') return;
        for (const key in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, key)) {
                const val = obj[key];
                if (typeof val === 'string' && val.startsWith('data:')) {
                    const hint = obj.type || (key === 'backgroundMusicId' ? 'audio' : key === 'videoUrl' ? 'video' : key === 'imageUrl' || key === 'skyboxImageUrl' ? 'image' : key === 'modelUrl' ? '3d-model' : undefined);
                    classifyAndAdd(val, hint, key);
                } else if (typeof val === 'object') {
                    scan(val);
                }
            }
        }
    };

    scan(projectData);
    empty.totalMediaBytes = empty.imageBytes + empty.audioBytes + empty.videoBytes + empty.model3DBytes + empty.otherBytes;
    try {
        empty.totalProjectBytes = JSON.stringify(projectData).length;
    } catch {
        empty.totalProjectBytes = empty.totalMediaBytes;
    }
    return empty;
}

// Compression utilities to reduce exported HTML file size from MB to KB
export async function compressImageBase64(
    base64: string,
    options?: { preset?: CompressionPreset }
): Promise<string> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return base64;
    }

    const preset: CompressionPreset = options?.preset || 'balanced';
    const cfg = IMAGE_PRESET_PARAMS[preset];

    if (base64.length < cfg.minSkipBytes || base64.includes('image/svg+xml') || base64.includes('image/gif')) {
        return base64;
    }

    const cacheKey = computeFastMediaCacheKey(base64, `img:${preset}`);
    const cached = getCachedCompressedMedia(cacheKey);
    if (cached) return cached;

    if (base64.includes('image/webp')) {
        try {
            const commaIdx = base64.indexOf(',');
            const payload = commaIdx !== -1 ? base64.slice(commaIdx + 1, commaIdx + 200) : '';
            if (payload) {
                const rawHead = atob(payload.slice(0, Math.floor(payload.length / 4) * 4));
                if (rawHead.includes('ANIM') || rawHead.includes('ANMF') || (rawHead.slice(12, 16) === 'VP8X' && rawHead.length > 20 && (rawHead.charCodeAt(20) & 0x02) !== 0)) {
                    setCachedCompressedMedia(cacheKey, base64);
                    return base64;
                }
            }
        } catch {
            // proceed with static webp check
        }
    }

    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            try {
                const maxDim = cfg.maxDim;
                let width = img.width;
                let height = img.height;
                
                if (!width || !height) {
                    resolve(base64);
                    return;
                }

                if (width <= 128 && height <= 128 && base64.length < 24000) {
                    setCachedCompressedMedia(cacheKey, base64);
                    resolve(base64);
                    return;
                }

                if (width > maxDim || height > maxDim) {
                    if (width > height) {
                        height = Math.round((height * maxDim) / width);
                        width = maxDim;
                    } else {
                        width = Math.round((width * maxDim) / height);
                        height = maxDim;
                    }
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    resolve(base64);
                    return;
                }

                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, width, height);

                const mightHaveAlpha = base64.includes('image/png') || base64.includes('image/webp') || base64.includes('image/gif') || base64.includes('image/svg');
                let compressed = '';

                if (mightHaveAlpha) {
                    let hasTransparentPixels = true;
                    try {
                        const imgData = ctx.getImageData(0, 0, width, height).data;
                        hasTransparentPixels = false;
                        // Sample every 2nd pixel (stride 8 bytes) for faster scan
                        for (let p = 3; p < imgData.length; p += 8) {
                            if (imgData[p] < 252) {
                                hasTransparentPixels = true;
                                break;
                            }
                        }
                    } catch {
                        hasTransparentPixels = true;
                    }

                    if (!hasTransparentPixels) {
                        compressed = canvas.toDataURL('image/webp', cfg.webpQ);
                        if (!compressed.startsWith('data:image/webp')) {
                            compressed = canvas.toDataURL('image/jpeg', cfg.webpQ);
                        }
                    } else {
                        const webpAlpha = canvas.toDataURL('image/webp', cfg.alphaWebpQ);
                        const pngOut = canvas.toDataURL('image/png');
                        if (webpAlpha.startsWith('data:image/webp') && webpAlpha.length < pngOut.length) {
                            compressed = webpAlpha;
                        } else {
                            compressed = pngOut;
                        }
                    }
                } else {
                    compressed = canvas.toDataURL('image/webp', cfg.webpQ);
                    if (!compressed.startsWith('data:image/webp')) {
                        compressed = canvas.toDataURL('image/jpeg', cfg.webpQ);
                    }
                }
                
                const best = (compressed && compressed.length < base64.length) ? compressed : base64;
                setCachedCompressedMedia(cacheKey, best);
                resolve(best);
            } catch (e) {
                console.error('Image compression failed:', e);
                resolve(base64);
            }
        };
        img.onerror = () => {
            resolve(base64);
        };
        img.src = base64;
    });
}

function writeString(view: DataView, offset: number, string: string) {
    for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
    }
}

function encodeWAV(audioBuffer: AudioBuffer): ArrayBuffer {
    const sampleRate = audioBuffer.sampleRate;
    const numChannels = audioBuffer.numberOfChannels;
    const channelData = audioBuffer.getChannelData(0);
    const numSamples = channelData.length;
    
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);
    
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * 2, true);
    view.setUint16(32, numChannels * 2, true);
    view.setUint16(34, 16, true);
    writeString(view, 36, 'data');
    view.setUint32(40, numSamples * 2, true);
    
    let offset = 44;
    for (let i = 0; i < numSamples; i++, offset += 2) {
        const s = Math.max(-1, Math.min(1, channelData[i]));
        const val = s < 0 ? s * 0x8000 : s * 0x7FFF;
        view.setInt16(offset, val, true);
    }
    
    return buffer;
}

function decodeDataUriBytesQuick(dataUri: string): Uint8Array | null {
    const commaIdx = dataUri.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUri.slice(0, commaIdx);
    const payload = dataUri.slice(commaIdx + 1).trim();
    if (header.includes(';base64')) {
        if (typeof atob === 'function') {
            const binaryStr = atob(payload);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
            }
            return bytes;
        }
        if (typeof Buffer !== 'undefined') {
            return new Uint8Array(Buffer.from(payload, 'base64'));
        }
    }
    return null;
}

function encodeBytesToBase64Chunked(bytes: Uint8Array): string {
    if (typeof btoa === 'function') {
        const CHUNK = 0x8000;
        const parts: string[] = [];
        for (let i = 0; i < bytes.length; i += CHUNK) {
            const sub = bytes.subarray(i, i + CHUNK);
            parts.push(String.fromCharCode.apply(null, sub as unknown as number[]));
        }
        return btoa(parts.join(''));
    }
    if (typeof Buffer !== 'undefined') {
        return Buffer.from(bytes).toString('base64');
    }
    return '';
}

function decodeWavPcmToMonoResampled(
    wavBytes: Uint8Array,
    targetSampleRate: number
): { samples: Float32Array; duration: number } | null {
    if (wavBytes.length < 44) return null;
    const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
    if (
        view.getUint32(0, false) !== 0x52494646 || // 'RIFF'
        view.getUint32(8, false) !== 0x57415645    // 'WAVE'
    ) {
        return null;
    }

    let audioFormat = 1;
    let numChannels = 1;
    let sampleRate = 44100;
    let bitsPerSample = 16;
    let dataOffset = -1;
    let dataSize = 0;

    let offset = 12;
    while (offset + 8 <= wavBytes.length) {
        const chunkId = view.getUint32(offset, false);
        const chunkSize = view.getUint32(offset + 4, true);
        if (chunkId === 0x666d7420 && offset + 24 <= wavBytes.length) { // 'fmt '
            audioFormat = view.getUint16(offset + 8, true);
            numChannels = Math.max(1, view.getUint16(offset + 10, true));
            sampleRate = Math.max(4000, view.getUint32(offset + 12, true));
            bitsPerSample = view.getUint16(offset + 22, true);
        } else if (chunkId === 0x64617461) { // 'data'
            dataOffset = offset + 8;
            dataSize = Math.min(chunkSize, wavBytes.length - dataOffset);
            break;
        }
        offset += 8 + chunkSize + (chunkSize & 1);
    }

    if (dataOffset < 0 || dataSize <= 0) return null;
    if (audioFormat !== 1 && audioFormat !== 3) return null; // Only PCM & IEEE Float

    const bytesPerSample = Math.max(1, bitsPerSample >> 3);
    const frameStride = bytesPerSample * numChannels;
    const srcFrames = Math.floor(dataSize / frameStride);
    if (srcFrames <= 0) return null;

    const srcMono = new Float32Array(srcFrames);
    const invChan = 1 / numChannels;

    for (let i = 0; i < srcFrames; i++) {
        let sum = 0;
        const base = dataOffset + i * frameStride;
        for (let ch = 0; ch < numChannels; ch++) {
            const p = base + ch * bytesPerSample;
            let s = 0;
            if (audioFormat === 3 && bitsPerSample === 32) {
                s = view.getFloat32(p, true);
            } else if (bitsPerSample === 8) {
                s = (view.getUint8(p) - 128) / 128;
            } else if (bitsPerSample === 16) {
                s = view.getInt16(p, true) / 32768;
            } else if (bitsPerSample === 24) {
                let v = view.getUint8(p) | (view.getUint8(p + 1) << 8) | (view.getUint8(p + 2) << 16);
                if (v & 0x800000) v |= ~0xffffff;
                s = v / 8388608;
            } else if (bitsPerSample === 32) {
                s = view.getInt32(p, true) / 2147483648;
            }
            sum += s;
        }
        srcMono[i] = Math.max(-1, Math.min(1, sum * invChan));
    }

    const duration = srcFrames / sampleRate;
    if (sampleRate === targetSampleRate) {
        return { samples: srcMono, duration };
    }

    const dstLen = Math.max(1, Math.round(duration * targetSampleRate));
    const dst = new Float32Array(dstLen);
    const ratio = (srcFrames - 1) / Math.max(1, dstLen - 1);
    for (let i = 0; i < dstLen; i++) {
        const pos = i * ratio;
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const a = srcMono[idx];
        const b = srcMono[Math.min(srcFrames - 1, idx + 1)];
        dst[i] = a + (b - a) * frac;
    }
    return { samples: dst, duration };
}

function encodeWAV8BitMono(samples: Float32Array, sampleRate: number): Uint8Array {
    const numSamples = samples.length;
    const buffer = new ArrayBuffer(44 + numSamples);
    const view = new DataView(buffer);
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + numSamples, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    writeString(view, 36, 'data');
    view.setUint32(40, numSamples, true);
    for (let i = 0; i < numSamples; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        view.setUint8(44 + i, Math.round((s + 1) * 127.5));
    }
    return new Uint8Array(buffer);
}

async function encodeFloat32ToMp3DataUri(
    samples: Float32Array,
    sampleRate: number,
    kbps: number
): Promise<string> {
    let EncoderCtor: any = Mp3Encoder;
    if (typeof EncoderCtor !== 'function') {
        try {
            const mod: any = await import('@breezystack/lamejs');
            EncoderCtor = mod?.Mp3Encoder || mod?.default?.Mp3Encoder || (globalThis as any)?.lamejs?.Mp3Encoder;
        } catch {
            EncoderCtor = (globalThis as any)?.lamejs?.Mp3Encoder;
        }
    }
    if (typeof EncoderCtor !== 'function') {
        throw new Error('Mp3Encoder constructor unavailable');
    }
    const encoder = new EncoderCtor(1, sampleRate, kbps);
    const pcm16 = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        pcm16[i] = s < 0 ? (s * 0x8000) | 0 : (s * 0x7fff) | 0;
    }

    const blockSize = 1152;
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    let frameCount = 0;
    const canYield = typeof window !== 'undefined';

    for (let i = 0; i < pcm16.length; i += blockSize) {
        const slice = pcm16.subarray(i, Math.min(i + blockSize, pcm16.length));
        const mp3buf = encoder.encodeBuffer(slice);
        if (mp3buf && mp3buf.length > 0) {
            chunks.push(mp3buf);
            totalBytes += mp3buf.length;
        }
        frameCount++;
        if (canYield && frameCount % 320 === 0) {
            await new Promise(r => setTimeout(r, 0));
        }
    }
    const tail = encoder.flush();
    if (tail && tail.length > 0) {
        chunks.push(tail);
        totalBytes += tail.length;
    }

    const out = new Uint8Array(totalBytes);
    let offset = 0;
    for (const c of chunks) {
        out.set(c, offset);
        offset += c.length;
    }
    const b64 = encodeBytesToBase64Chunked(out);
    return b64 ? `data:audio/mpeg;base64,${b64}` : '';
}

export interface AudioCompressOptions {
    mode?: 'music' | 'sfx';
    preset?: CompressionPreset;
}

export async function compressAudioBase64(
    base64: string,
    options?: AudioCompressOptions
): Promise<string> {
    if (!base64 || base64.length < 4000) {
        return base64;
    }

    const preset: CompressionPreset = options?.preset || 'balanced';
    const cfg = AUDIO_PRESET_PARAMS[preset];
    const cacheKey = computeFastMediaCacheKey(base64, `aud:${preset}:${options?.mode || 'auto'}`);
    const cached = getCachedCompressedMedia(cacheKey);
    if (cached) return cached;

    const lowerHead = base64.slice(0, 64).toLowerCase();
    const isAlreadyCompressedAudio =
        lowerHead.includes('audio/mpeg') ||
        lowerHead.includes('audio/mp3') ||
        lowerHead.includes('audio/ogg') ||
        lowerHead.includes('audio/webm') ||
        lowerHead.includes('audio/aac') ||
        lowerHead.includes('audio/mp4');
    if (isAlreadyCompressedAudio && base64.length < cfg.minCompressedSkipBytes) {
        setCachedCompressedMedia(cacheKey, base64);
        return base64;
    }

    try {
        const bytes = decodeDataUriBytesQuick(base64);
        if (!bytes || bytes.length === 0) return base64;

        const targetSampleRate = cfg.sampleRate;
        let monoSamples: Float32Array | null = null;
        let duration = 0;

        const hasBrowserAudio =
            typeof window !== 'undefined' &&
            Boolean(window.AudioContext || (window as any).webkitAudioContext);

        if (hasBrowserAudio) {
            try {
                const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
                const ctx = new AudioCtxClass();
                const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
                await ctx.close().catch(() => {});

                duration = audioBuffer.duration;
                const OfflineCtxClass = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
                if (OfflineCtxClass) {
                    const targetFrames = Math.max(1, Math.floor(duration * targetSampleRate));
                    const offlineCtx = new OfflineCtxClass(1, targetFrames, targetSampleRate);
                    const source = offlineCtx.createBufferSource();
                    source.buffer = audioBuffer;
                    source.connect(offlineCtx.destination);
                    source.start(0);
                    const resampledBuffer = await offlineCtx.startRendering();
                    monoSamples = resampledBuffer.getChannelData(0);
                } else {
                    monoSamples = audioBuffer.getChannelData(0);
                }
            } catch {
                // Fallback to synchronous WAV PCM decoder below
            }
        }

        if (!monoSamples) {
            const wavDecoded = decodeWavPcmToMonoResampled(bytes, targetSampleRate);
            if (wavDecoded) {
                monoSamples = wavDecoded.samples;
                duration = wavDecoded.duration;
            }
        }

        if (!monoSamples || monoSamples.length === 0) {
            return base64;
        }

        const isMusic = options?.mode === 'music' || duration >= 3.5;
        const kbps = isMusic ? cfg.musicKbps : cfg.sfxKbps;

        try {
            const mp3DataUri = await encodeFloat32ToMp3DataUri(monoSamples, targetSampleRate, kbps);
            if (mp3DataUri && mp3DataUri.length < base64.length) {
                setCachedCompressedMedia(cacheKey, mp3DataUri);
                return mp3DataUri;
            }
        } catch (mp3Err) {
            console.warn('MP3 encoder failed, trying compact 8-bit WAV fallback:', mp3Err);
        }

        const wav8Bytes = encodeWAV8BitMono(monoSamples, targetSampleRate);
        const wav8Uri = `data:audio/wav;base64,${encodeBytesToBase64Chunked(wav8Bytes)}`;
        const best = wav8Uri.length < base64.length ? wav8Uri : base64;
        setCachedCompressedMedia(cacheKey, best);
        return best;
    } catch (err) {
        console.error('Audio compression failed, using original:', err);
        return base64;
    }
}

export async function compressVideoBase64(
    base64: string,
    options?: { preset?: CompressionPreset }
): Promise<string> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return base64;
    }

    const preset: CompressionPreset = options?.preset || 'balanced';
    const cfg = VIDEO_PRESET_PARAMS[preset];

    if (base64.length < cfg.minSkipBytes) {
        return base64;
    }

    const cacheKey = computeFastMediaCacheKey(base64, `vid:${preset}`);
    const cached = getCachedCompressedMedia(cacheKey);
    if (cached) return cached;

    return new Promise((resolve) => {
        let isResolved = false;
        const done = (result: string) => {
            if (!isResolved) {
                isResolved = true;
                setCachedCompressedMedia(cacheKey, result);
                resolve(result);
            }
        };

        const safetyTimeout = setTimeout(() => {
            console.warn('Video compression timed out, using original.');
            done(base64);
        }, Math.max(8000, cfg.maxSeconds * 1000 + 2000));

        try {
            const video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.crossOrigin = 'anonymous';

            video.onloadedmetadata = () => {
                try {
                    const width = video.videoWidth;
                    const height = video.videoHeight;
                    const duration = video.duration || 5;

                    if (!width || !height) {
                        clearTimeout(safetyTimeout);
                        done(base64);
                        return;
                    }

                    const maxDim = cfg.maxDim;
                    let targetW = width;
                    let targetH = height;
                    if (width > maxDim || height > maxDim) {
                        if (width > height) {
                            targetH = Math.max(2, Math.round((height * maxDim) / width));
                            targetW = maxDim;
                        } else {
                            targetW = Math.max(2, Math.round((width * maxDim) / height));
                            targetH = maxDim;
                        }
                    }

                    const canvas = document.createElement('canvas');
                    canvas.width = targetW;
                    canvas.height = targetH;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        clearTimeout(safetyTimeout);
                        done(base64);
                        return;
                    }

                    if (typeof (canvas as any).captureStream !== 'function' || typeof window.MediaRecorder === 'undefined') {
                        clearTimeout(safetyTimeout);
                        done(base64);
                        return;
                    }

                    const stream = (canvas as any).captureStream(cfg.fps);
                    const mimeTypes = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1'];
                    let chosenMime = '';
                    for (const mime of mimeTypes) {
                        if (MediaRecorder.isTypeSupported(mime)) {
                            chosenMime = mime;
                            break;
                        }
                    }

                    const recOptions: any = { videoBitsPerSecond: cfg.videoBps };
                    if (chosenMime) recOptions.mimeType = chosenMime;

                    const mediaRecorder = new MediaRecorder(stream, recOptions);
                    const chunks: Blob[] = [];

                    mediaRecorder.ondataavailable = (event) => {
                        if (event.data && event.data.size > 0) {
                            chunks.push(event.data);
                        }
                    };

                    let animationId: number;
                    const drawLoop = () => {
                        if (video.paused || video.ended) return;
                        ctx.drawImage(video, 0, 0, targetW, targetH);
                        animationId = requestAnimationFrame(drawLoop);
                    };

                    const stopAndFinish = () => {
                        try {
                            cancelAnimationFrame(animationId);
                            if (mediaRecorder.state !== 'inactive') {
                                mediaRecorder.stop();
                            }
                        } catch {
                            clearTimeout(safetyTimeout);
                            done(base64);
                        }
                    };

                    mediaRecorder.onstop = () => {
                        try {
                            clearTimeout(safetyTimeout);
                            const blob = new Blob(chunks, { type: chosenMime || 'video/webm' });
                            const reader = new FileReader();
                            reader.onloadend = () => {
                                const compressedResult = reader.result as string;
                                if (compressedResult && compressedResult.length < base64.length) {
                                    done(compressedResult);
                                } else {
                                    done(base64);
                                }
                            };
                            reader.readAsDataURL(blob);
                        } catch {
                            done(base64);
                        }
                    };

                    mediaRecorder.start();
                    video.play().catch(() => stopAndFinish());
                    animationId = requestAnimationFrame(drawLoop);
                    video.onended = stopAndFinish;
                    setTimeout(stopAndFinish, Math.min(cfg.maxSeconds, duration) * 1000 + 100);

                } catch {
                    clearTimeout(safetyTimeout);
                    done(base64);
                }
            };

            video.onerror = () => {
                clearTimeout(safetyTimeout);
                done(base64);
            };

            video.src = base64;
            video.load();

        } catch {
            clearTimeout(safetyTimeout);
            done(base64);
        }
    });
}

const MODEL3D_PRESET_PARAMS: Record<CompressionPreset, { minSkipBytes: number; texPreset: CompressionPreset }> = {
    quality: { minSkipBytes: 40000, texPreset: 'quality' },
    balanced: { minSkipBytes: 12000, texPreset: 'balanced' },
    ultra: { minSkipBytes: 6000, texPreset: 'ultra' },
};

export async function compressModel3DBase64(
    base64: string,
    options?: { preset?: CompressionPreset }
): Promise<string> {
    if (!base64 || typeof base64 !== 'string' || !base64.startsWith('data:')) {
        return base64;
    }
    const preset: CompressionPreset = options?.preset || 'balanced';
    const cfg = MODEL3D_PRESET_PARAMS[preset];
    if (base64.length < cfg.minSkipBytes) {
        return base64;
    }

    const cacheKey = computeFastMediaCacheKey(base64, `glb:${preset}`);
    const cached = getCachedCompressedMedia(cacheKey);
    if (cached) return cached;

    try {
        const commaIdx = base64.indexOf(',');
        if (commaIdx === -1) return base64;
        const header = base64.slice(0, commaIdx).toLowerCase();
        const bytes = decodeDataUriBytesQuick(base64);

        // Case 1: GLB binary (magic 0x46546C67 = "glTF" LE)
        if (bytes && bytes.length >= 20) {
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const magic = view.getUint32(0, true);
            const version = view.getUint32(4, true);
            if (magic === 0x46546c67 && version === 2) {
                const jsonChunkLen = view.getUint32(12, true);
                const jsonChunkType = view.getUint32(16, true);
                if (jsonChunkType === 0x4e4f534a && 20 + jsonChunkLen <= bytes.length) {
                    const jsonSlice = bytes.subarray(20, 20 + jsonChunkLen);
                    const jsonText = new TextDecoder('utf-8').decode(jsonSlice).replace(/\0+$/, '').trim();
                    const gltf = JSON.parse(jsonText);

                    let binBytes: Uint8Array | null = null;
                    const binStart = 20 + jsonChunkLen;
                    if (binStart + 8 <= bytes.length) {
                        const binChunkLen = view.getUint32(binStart, true);
                        const binChunkType = view.getUint32(binStart + 4, true);
                        if (binChunkType === 0x004e4942 && binStart + 8 + binChunkLen <= bytes.length) {
                            binBytes = bytes.subarray(binStart + 8, binStart + 8 + binChunkLen);
                        }
                    }

                    // Compress embedded images inside GLB (via bufferView or data: URI)
                    if (Array.isArray(gltf.images) && gltf.images.length > 0 && Array.isArray(gltf.bufferViews) && binBytes) {
                        const imageViewReplacement = new Map<number, { bytes: Uint8Array; mimeType: string }>();

                        for (let imgIdx = 0; imgIdx < gltf.images.length; imgIdx++) {
                            const imgDef = gltf.images[imgIdx];
                            if (typeof imgDef?.uri === 'string' && imgDef.uri.startsWith('data:image/')) {
                                imgDef.uri = await compressImageBase64(imgDef.uri, { preset: cfg.texPreset });
                                continue;
                            }
                            if (typeof imgDef?.bufferView === 'number' && gltf.bufferViews[imgDef.bufferView]) {
                                const bv = gltf.bufferViews[imgDef.bufferView];
                                if ((bv.buffer ?? 0) !== 0) continue;
                                const offset = Number(bv.byteOffset || 0);
                                const length = Number(bv.byteLength || 0);
                                if (length <= 0 || offset + length > binBytes.length) continue;

                                const origSlice = binBytes.subarray(offset, offset + length);
                                const mime = imgDef.mimeType || 'image/png';
                                const imgDataUri = `data:${mime};base64,${encodeBytesToBase64Chunked(origSlice)}`;
                                const compUri = await compressImageBase64(imgDataUri, { preset: cfg.texPreset });
                                if (compUri && compUri.length < imgDataUri.length) {
                                    const compComma = compUri.indexOf(',');
                                    const compHeader = compComma !== -1 ? compUri.slice(5, compComma) : '';
                                    const nextMime = compHeader.split(';')[0] || mime;
                                    const compBytes = decodeDataUriBytesQuick(compUri);
                                    if (compBytes && compBytes.length < origSlice.length) {
                                        imageViewReplacement.set(imgDef.bufferView, { bytes: compBytes, mimeType: nextMime });
                                        imgDef.mimeType = nextMime;
                                    }
                                }
                            }
                        }

                        // Rebuild BIN chunk neatly with 4-byte alignment if any bufferView changed
                        if (imageViewReplacement.size > 0) {
                            const segments: Uint8Array[] = [];
                            let cursor = 0;
                            for (let bvIdx = 0; bvIdx < gltf.bufferViews.length; bvIdx++) {
                                const bv = gltf.bufferViews[bvIdx];
                                if ((bv.buffer ?? 0) !== 0) continue;
                                const origOffset = Number(bv.byteOffset || 0);
                                const origLength = Number(bv.byteLength || 0);
                                const repl = imageViewReplacement.get(bvIdx);
                                const chunkData = repl ? repl.bytes : binBytes.subarray(origOffset, origOffset + origLength);

                                const pad = (4 - (cursor % 4)) % 4;
                                if (pad > 0) {
                                    segments.push(new Uint8Array(pad));
                                    cursor += pad;
                                }
                                bv.byteOffset = cursor;
                                bv.byteLength = chunkData.length;
                                segments.push(chunkData);
                                cursor += chunkData.length;
                            }
                            const finalPad = (4 - (cursor % 4)) % 4;
                            if (finalPad > 0) {
                                segments.push(new Uint8Array(finalPad));
                                cursor += finalPad;
                            }
                            const rebuiltBin = new Uint8Array(cursor);
                            let writePos = 0;
                            for (const seg of segments) {
                                rebuiltBin.set(seg, writePos);
                                writePos += seg.length;
                            }
                            binBytes = rebuiltBin;
                            if (Array.isArray(gltf.buffers) && gltf.buffers[0]) {
                                gltf.buffers[0].byteLength = rebuiltBin.length;
                            }
                        }
                    } else if (Array.isArray(gltf.images)) {
                        for (const imgDef of gltf.images) {
                            if (typeof imgDef?.uri === 'string' && imgDef.uri.startsWith('data:image/')) {
                                imgDef.uri = await compressImageBase64(imgDef.uri, { preset: cfg.texPreset });
                            }
                        }
                    }

                    // Minify JSON chunk and pad with spaces (0x20) to 4-byte alignment
                    const minJsonBytes = new TextEncoder().encode(JSON.stringify(gltf));
                    const jsonPad = (4 - (minJsonBytes.length % 4)) % 4;
                    const paddedJsonLen = minJsonBytes.length + jsonPad;
                    const binPad = binBytes ? ((4 - (binBytes.length % 4)) % 4) : 0;
                    const paddedBinLen = binBytes ? (binBytes.length + binPad) : 0;
                    const totalLength = 12 + 8 + paddedJsonLen + (binBytes ? 8 + paddedBinLen : 0);

                    const out = new Uint8Array(totalLength);
                    const outView = new DataView(out.buffer);
                    outView.setUint32(0, 0x46546c67, true);
                    outView.setUint32(4, 2, true);
                    outView.setUint32(8, totalLength, true);
                    outView.setUint32(12, paddedJsonLen, true);
                    outView.setUint32(16, 0x4e4f534a, true);
                    out.set(minJsonBytes, 20);
                    for (let p = 0; p < jsonPad; p++) out[20 + minJsonBytes.length + p] = 0x20;

                    if (binBytes) {
                        const binChunkOffset = 20 + paddedJsonLen;
                        outView.setUint32(binChunkOffset, paddedBinLen, true);
                        outView.setUint32(binChunkOffset + 4, 0x004e4942, true);
                        out.set(binBytes, binChunkOffset + 8);
                    }

                    const glbDataUri = `data:model/gltf-binary;base64,${encodeBytesToBase64Chunked(out)}`;
                    const best = glbDataUri.length < base64.length ? glbDataUri : base64;
                    setCachedCompressedMedia(cacheKey, best);
                    return best;
                }
            }
        }

        // Case 2: .gltf JSON embedded
        if (header.includes('model/gltf+json') || header.includes('application/json') || header.includes('text/plain')) {
            const rawJsonText = bytes
                ? new TextDecoder('utf-8').decode(bytes)
                : decodeURIComponent(base64.slice(commaIdx + 1));
            const gltf = JSON.parse(rawJsonText);
            if (gltf && typeof gltf === 'object' && gltf.asset) {
                if (Array.isArray(gltf.images)) {
                    for (const imgDef of gltf.images) {
                        if (typeof imgDef?.uri === 'string' && imgDef.uri.startsWith('data:image/')) {
                            imgDef.uri = await compressImageBase64(imgDef.uri, { preset: cfg.texPreset });
                        }
                    }
                }
                const compactJson = JSON.stringify(gltf);
                const encodedBytes = new TextEncoder().encode(compactJson);
                const gltfDataUri = `data:model/gltf+json;base64,${encodeBytesToBase64Chunked(encodedBytes)}`;
                const best = gltfDataUri.length < base64.length ? gltfDataUri : base64;
                setCachedCompressedMedia(cacheKey, best);
                return best;
            }
        }
    } catch (err) {
        console.warn('3D model compression skipped, keeping original:', err);
    }
    return base64;
}

export async function compressProjectAssets(
    projectData: ProjectData, 
    onProgress?: (msg: string, progressRatio?: number) => void,
    compressionConfig?: MediaCompressionConfig
): Promise<ProjectData> {
    // Deep clone so we do not mutate the main editor state
    const data = JSON.parse(JSON.stringify(projectData)) as ProjectData;
    const preset: CompressionPreset = compressionConfig?.preset || 'balanced';
    const doImages = compressionConfig?.compressImages !== false;
    const doAudio = compressionConfig?.compressAudio !== false;
    const doVideo = compressionConfig?.compressVideo !== false;
    const doModels3D = compressionConfig?.compressModels3D !== false;

    const base64Values: { obj: any; key: string; value: string; typeHint?: string; isMusic?: boolean }[] = [];
    
    function scan(obj: any) {
        if (!obj || typeof obj !== 'object') return;
        for (const key in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, key)) {
                const val = obj[key];
                if (typeof val === 'string' && val.startsWith('data:')) {
                    const objNameL = String(obj.name || '').toLowerCase();
                    const isMusicHint = key === 'backgroundMusicId' || objNameL.includes('music') || objNameL.includes('música') || objNameL.includes('soundtrack') || objNameL.includes('bgm') || val.length > 200000;
                    const hint = obj.type || (key === 'modelUrl' ? '3d-model' : undefined);
                    base64Values.push({ 
                        obj, 
                        key, 
                        value: val,
                        typeHint: hint,
                        isMusic: isMusicHint,
                    });
                } else if (typeof val === 'object') {
                    scan(val);
                }
            }
        }
    }
    
    scan(data);
    
    if (base64Values.length === 0) {
        if (onProgress) onProgress('Sin recursos multimedia que comprimir', 1);
        return data;
    }
    
    const uniqueRefs = new Map<string, { refs: { obj: any; key: string }[]; typeHint?: string; keyHint?: string; name?: string; isMusic?: boolean }>();
    for (const item of base64Values) {
        let entry = uniqueRefs.get(item.value);
        if (!entry) {
            entry = { refs: [], typeHint: item.typeHint, keyHint: item.key, name: item.obj.name, isMusic: item.isMusic };
            uniqueRefs.set(item.value, entry);
        } else if (item.isMusic) {
            entry.isMusic = true;
        }
        entry.refs.push({ obj: item.obj, key: item.key });
    }

    const uniqueList = Array.from(uniqueRefs.entries());
    const total = uniqueList.length;
    let current = 0;
    const BATCH_SIZE = 6;

    for (let i = 0; i < uniqueList.length; i += BATCH_SIZE) {
        const batch = uniqueList.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async ([val, entry]) => {
            const idx = ++current;
            const name = entry.name ? ` "${entry.name}"` : '';
            const isModel3D = isModel3DDataUri(val, entry.typeHint, entry.keyHint);
            const isImg = !isModel3D && (val.startsWith('data:image/') || entry.typeHint === 'image');
            const isAud = !isModel3D && (val.startsWith('data:audio/') || entry.typeHint === 'audio');
            const isVid = !isModel3D && (val.startsWith('data:video/') || entry.typeHint === 'video');

            if (onProgress) {
                const kindLabel = isModel3D ? 'modelo 3D' : isImg ? 'imagen' : isAud ? 'audio' : isVid ? 'video' : 'recurso';
                onProgress(`Optimizando ${kindLabel} ${idx}/${total}${name}...`, idx / total);
            }
            let compressed = val;
            try {
                if (isModel3D && doModels3D) {
                    compressed = await compressModel3DBase64(val, { preset });
                } else if (isImg && doImages) {
                    compressed = await compressImageBase64(val, { preset });
                } else if (isAud && doAudio) {
                    compressed = await compressAudioBase64(val, { mode: entry.isMusic ? 'music' : 'sfx', preset });
                } else if (isVid && doVideo) {
                    compressed = await compressVideoBase64(val, { preset });
                }
            } catch (e) {
                console.error('Compression of asset failed:', e);
            }
            for (const ref of entry.refs) {
                ref.obj[ref.key] = compressed;
            }
        }));
    }
    
    if (onProgress) {
        onProgress('¡Optimización completada!', 1);
    }
    
    return data;
}

const PRECOMPRESSED_MEDIA_EXTS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'webm', 'mp4', 'png', 'jpg', 'jpeg', 'webp', 'gif']);

export async function generateGameZIP(
    projectData: ProjectData,
    onProgress?: (msg: string, progressRatio?: number) => void,
    options?: ExportOptions
): Promise<Blob> {
    const zip = new JSZip();

    if (onProgress) onProgress('Filtrando escenas y optimizando recursos...', 0.1);
    const filteredData = applyExportDimensionFilter(projectData, options);
    const optimizedData = options?.alreadyOptimized
        ? filteredData
        : await compressProjectAssets(filteredData, onProgress, options?.compression);

    // Deep clone optimized project data
    const cleanData = JSON.parse(JSON.stringify(optimizedData)) as ProjectData;
    const assetsFolder = zip.folder('assets');

    let assetCount = 0;
    const base64ToPathMap = new Map<string, string>();

    function decodeDataUriToBytes(dataUri: string): Uint8Array | null {
        const commaIdx = dataUri.indexOf(',');
        if (commaIdx === -1) return null;
        const header = dataUri.slice(0, commaIdx);
        const payload = dataUri.slice(commaIdx + 1);
        if (header.includes(';base64')) {
            const binaryStr = atob(payload.replace(/\s+/g, ''));
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
            }
            return bytes;
        }
        let decodedText = payload;
        try { decodedText = decodeURIComponent(payload); } catch {}
        return new TextEncoder().encode(decodedText);
    }

    function extractAndReplace(obj: any) {
        if (!obj || typeof obj !== 'object') return;
        for (const key in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, key)) {
                const val = obj[key];
                if (typeof val === 'string' && val.startsWith('data:')) {
                    let relativePath = base64ToPathMap.get(val);
                    if (!relativePath) {
                        const commaIdx = val.indexOf(',');
                        let ext = 'bin';

                        if (commaIdx !== -1) {
                            const header = val.slice(0, commaIdx).toLowerCase();
                            const rawPayload = val.slice(commaIdx + 1);
                            if (header.includes('image/png')) ext = 'png';
                            else if (header.includes('image/jpeg') || header.includes('image/jpg')) ext = 'jpg';
                            else if (header.includes('image/webp')) ext = 'webp';
                            else if (header.includes('image/gif')) ext = 'gif';
                            else if (header.includes('image/svg')) ext = 'svg';
                            else if (header.includes('audio/wav')) ext = 'wav';
                            else if (header.includes('audio/mp3') || header.includes('audio/mpeg')) ext = 'mp3';
                            else if (header.includes('audio/mp4') || header.includes('audio/m4a')) ext = 'm4a';
                            else if (header.includes('audio/aac')) ext = 'aac';
                            else if (header.includes('audio/ogg')) ext = 'ogg';
                            else if (header.includes('audio/webm') || header.includes('video/webm')) ext = 'webm';
                            else if (header.includes('video/mp4')) ext = 'mp4';
                            else if (header.includes('model/gltf-binary')) ext = 'glb';
                            else if (header.includes('model/gltf+json')) ext = 'gltf';
                            else {
                                try {
                                    if (header.includes(';base64') && atob(rawPayload.slice(0, 12)).startsWith('glTF')) ext = 'glb';
                                    else if ((key === 'modelUrl' || obj.type === '3d-model') && (header.includes('application/json') || header.includes('text/plain'))) ext = 'gltf';
                                    else if (key === 'modelUrl' || obj.type === '3d-model') ext = 'glb';
                                } catch (eMagic) {
                                    if (key === 'modelUrl' || obj.type === '3d-model') ext = 'glb';
                                }
                            }
                        }

                        try {
                            const bytes = decodeDataUriToBytes(val);
                            if (bytes && assetsFolder) {
                                assetCount++;
                                const nameSanitized = obj.name ? String(obj.name).toLowerCase().replace(/[^a-z0-9]/gi, '_') : 'asset';
                                const filename = `${assetCount}_${nameSanitized}.${ext}`;
                                const candidatePath = `assets/${filename}`;
                                const useStore = PRECOMPRESSED_MEDIA_EXTS.has(ext);
                                assetsFolder.file(filename, bytes, useStore
                                    ? { compression: 'STORE' }
                                    : { compression: 'DEFLATE', compressionOptions: { level: 6 } });
                                base64ToPathMap.set(val, candidatePath);
                                relativePath = candidatePath;
                            }
                        } catch (e) {
                            console.error('Error al convertir data URI a binario para ZIP:', e);
                        }
                    }
                    if (relativePath) {
                        obj[key] = relativePath;
                    }
                } else if (typeof val === 'object') {
                    extractAndReplace(val);
                }
            }
        }
    }

    if (onProgress) onProgress('Extrayendo assets multimedia a archivos individuales en assets/...');
    extractAndReplace(cleanData);

    // Save compact project.json
    zip.file('project.json', JSON.stringify(cleanData), { compression: 'DEFLATE', compressionOptions: { level: 6 } });

    const has3DScenes = Boolean(cleanData.scenes?.some(s => getSceneDimension(s) === '3d'));
    if (has3DScenes && options?.threeVendorScript) {
        zip.file('vendor/three-bundle.min.js', options.threeVendorScript, { compression: 'DEFLATE', compressionOptions: { level: 6 } });
    }

    // Generate HTML with cleanData (relative paths) directly without splash screen by default
    if (onProgress) onProgress('Generando index.html y motor optimizado...');
    const shouldInstantStart = options?.skipStartScreen !== undefined ? Boolean(options.skipStartScreen) : true;
    const standaloneHtml = generateGameHTML(cleanData, shouldInstantStart, {
        ...options,
        useLocalThreeVendor: Boolean(has3DScenes && options?.threeVendorScript),
    });
    zip.file('index.html', standaloneHtml, { compression: 'DEFLATE', compressionOptions: { level: 6 } });

    // Add LEEME.txt
    const gameName = projectData.name || projectData.scenes?.[0]?.name || 'Juego Return Game Engine';
    zip.file('LEEME.txt', `================================================
${gameName} - Return Game Engine
================================================

¡Proyecto exportado exitosamente a ZIP comprimido!

CONTENIDO DEL PAQUETE:
- index.html: Archivo HTML ejecutable del juego (inicio directo, súper ligero).
- project.json: Datos y configuración del proyecto para reimportar en el editor.
- assets/: Carpeta independiente con todas las imágenes, sonidos y videos en formato binario.
${has3DScenes && options?.threeVendorScript ? '- vendor/three-bundle.min.js: Motor Three.js 3D integrado para ejecución 100% offline.\n' : ''}
CÓMO EJECUTAR EL JUEGO:
1. Extrae todo el contenido del archivo .ZIP en una carpeta de tu ordenador.
2. Haz doble clic en "index.html" para abrirlo en tu navegador o súbelo a un servidor de hosting (Netlify, itch.io, GitHub Pages, Vercel).

Return Game Engine
`, { compression: 'DEFLATE', compressionOptions: { level: 6 } });

    if (onProgress) onProgress('Empaquetando paquete ZIP optimizado...');
    const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 }
    }, (metadata) => {
        if (onProgress) {
            onProgress(`Empaquetando ZIP: ${Math.round(metadata.percent)}%`);
        }
    });

    return zipBlob;
}

export async function generateGameAPKPackage(
    projectData: ProjectData,
    onProgress?: (msg: string) => void,
    options?: ExportOptions
): Promise<Blob> {
    const zip = new JSZip();

    if (onProgress) onProgress('Filtrando escenas y optimizando recursos para APK...');
    const filteredData = applyExportDimensionFilter(projectData, options);
    const optimizedData = await compressProjectAssets(filteredData, onProgress);
    const cleanData = JSON.parse(JSON.stringify(optimizedData)) as ProjectData;
    const wwwFolder = zip.folder('www');
    const assetsFolder = wwwFolder?.folder('assets');

    let assetCount = 0;
    const base64ToPathMap = new Map<string, string>();

    function decodeDataUriToBytesApk(dataUri: string): Uint8Array | null {
        const commaIdx = dataUri.indexOf(',');
        if (commaIdx === -1) return null;
        const header = dataUri.slice(0, commaIdx);
        const payload = dataUri.slice(commaIdx + 1);
        if (header.includes(';base64')) {
            const binaryStr = atob(payload.replace(/\s+/g, ''));
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
            }
            return bytes;
        }
        let decodedText = payload;
        try { decodedText = decodeURIComponent(payload); } catch {}
        return new TextEncoder().encode(decodedText);
    }

    function extractAndReplace(obj: any) {
        if (!obj || typeof obj !== 'object') return;
        for (const key in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, key)) {
                const val = obj[key];
                if (typeof val === 'string' && val.startsWith('data:')) {
                    let relativePath = base64ToPathMap.get(val);
                    if (!relativePath) {
                        const commaIdx = val.indexOf(',');
                        let ext = 'bin';

                        if (commaIdx !== -1) {
                            const header = val.slice(0, commaIdx).toLowerCase();
                            const rawPayload = val.slice(commaIdx + 1);
                            if (header.includes('image/png')) ext = 'png';
                            else if (header.includes('image/jpeg') || header.includes('image/jpg')) ext = 'jpg';
                            else if (header.includes('image/webp')) ext = 'webp';
                            else if (header.includes('image/gif')) ext = 'gif';
                            else if (header.includes('image/svg')) ext = 'svg';
                            else if (header.includes('audio/wav')) ext = 'wav';
                            else if (header.includes('audio/mp3') || header.includes('audio/mpeg')) ext = 'mp3';
                            else if (header.includes('audio/mp4') || header.includes('audio/m4a')) ext = 'm4a';
                            else if (header.includes('audio/aac')) ext = 'aac';
                            else if (header.includes('audio/ogg')) ext = 'ogg';
                            else if (header.includes('audio/webm') || header.includes('video/webm')) ext = 'webm';
                            else if (header.includes('video/mp4')) ext = 'mp4';
                            else if (header.includes('model/gltf-binary')) ext = 'glb';
                            else if (header.includes('model/gltf+json')) ext = 'gltf';
                            else {
                                try {
                                    if (header.includes(';base64') && atob(rawPayload.slice(0, 12)).startsWith('glTF')) ext = 'glb';
                                    else if ((key === 'modelUrl' || obj.type === '3d-model') && (header.includes('application/json') || header.includes('text/plain'))) ext = 'gltf';
                                    else if (key === 'modelUrl' || obj.type === '3d-model') ext = 'glb';
                                } catch (eMagic) {
                                    if (key === 'modelUrl' || obj.type === '3d-model') ext = 'glb';
                                }
                            }
                        }

                        try {
                            const bytes = decodeDataUriToBytesApk(val);
                            if (bytes && assetsFolder) {
                                assetCount++;
                                const nameSanitized = obj.name ? String(obj.name).toLowerCase().replace(/[^a-z0-9]/gi, '_') : 'asset';
                                const filename = `${assetCount}_${nameSanitized}.${ext}`;
                                const candidatePath = `assets/${filename}`;
                                const useStore = PRECOMPRESSED_MEDIA_EXTS.has(ext);
                                assetsFolder.file(filename, bytes, useStore
                                    ? { compression: 'STORE' }
                                    : { compression: 'DEFLATE', compressionOptions: { level: 6 } });
                                base64ToPathMap.set(val, candidatePath);
                                relativePath = candidatePath;
                            }
                        } catch (e) {
                            console.error('Error al convertir data URI a binario para APK:', e);
                        }
                    }
                    if (relativePath) {
                        obj[key] = relativePath;
                    }
                } else if (typeof val === 'object') {
                    extractAndReplace(val);
                }
            }
        }
    }

    if (onProgress) onProgress('Extrayendo assets multimedia para APK...');
    extractAndReplace(cleanData);

    // Save compact project.json inside www/
    wwwFolder?.file('project.json', JSON.stringify(cleanData));

    const has3DScenes = Boolean(cleanData.scenes?.some(s => getSceneDimension(s) === '3d'));
    if (has3DScenes && options?.threeVendorScript) {
        wwwFolder?.file('vendor/three-bundle.min.js', options.threeVendorScript);
    }

    // Generate HTML with instant start (no splash, instant audio)
    if (onProgress) onProgress('Generando index.html optimizado con arranque instantáneo...');
    const apkHtml = generateGameHTML(cleanData, true, {
        ...options,
        useLocalThreeVendor: Boolean(has3DScenes && options?.threeVendorScript),
    });
    wwwFolder?.file('index.html', apkHtml);

    if (options?.wwwOnly) {
        if (onProgress) onProgress('Empaquetando recursos www/ para compilación APK directa...');
        return await zip.generateAsync({
            type: 'blob',
            compression: 'DEFLATE',
            compressionOptions: { level: 4 }
        });
    }

    const signing = options?.signing;
    const buildType = signing?.buildType === 'release' ? 'release' : 'debug';
    const rawPackageName = (signing?.packageName || 'com.return2d.game').replace(/[^a-zA-Z0-9_.]/g, '') || 'com.return2d.game';
    const packageName = rawPackageName.includes('.') ? rawPackageName : `com.return2d.${rawPackageName}`;
    const versionName = (signing?.versionName || '1.0.0').replace(/["<>]/g, '') || '1.0.0';
    const versionCode = Math.max(1, Number(signing?.versionCode || 1) || 1);
    const appDisplayName = (signing?.appName || projectData.name || projectData.scenes?.[0]?.name || 'Return Game').replace(/[<>&"']/g, '').trim() || 'Return Game';
    const storePassword = (signing?.storePassword || (buildType === 'release' ? 'return2d123' : 'android')).replace(/"/g, '\\"');
    const keyPassword = (signing?.keyPassword || signing?.storePassword || (buildType === 'release' ? 'return2d123' : 'android')).replace(/"/g, '\\"');
    const keyAlias = (signing?.alias || (buildType === 'release' ? 'releasekey' : 'androiddebugkey')).replace(/"/g, '\\"');
    const keystoreType = signing?.keystoreType === 'jks' ? 'jks' : 'pkcs12';
    const defaultKsName = buildType === 'release' ? 'release.keystore' : 'debug.keystore';
    const keystoreFileName = (signing?.keystoreFileName || defaultKsName).replace(/[^a-zA-Z0-9._-]/g, '_') || defaultKsName;
    const hasCustomKeystore = Boolean(signing?.keystoreBase64 && signing.keystoreBase64.length > 0);
    const isReleaseAutoKeystore = buildType === 'release' && Boolean(signing?.generateKeystore) && !hasCustomKeystore;
    const effectiveKeystoreFile = (hasCustomKeystore || isReleaseAutoKeystore) ? keystoreFileName : 'debug.keystore';
    const effectiveStorePass = (hasCustomKeystore || isReleaseAutoKeystore) ? storePassword : 'android';
    const effectiveKeyPass = (hasCustomKeystore || isReleaseAutoKeystore) ? keyPassword : 'android';
    const effectiveAlias = (hasCustomKeystore || isReleaseAutoKeystore) ? keyAlias : 'androiddebugkey';
    const orientationPref = projectData.orientation === 'portrait' ? 'portrait' : 'landscape';

    // Cordova configuration: config.xml
    zip.file('config.xml', `<?xml version='1.0' encoding='utf-8'?>
<widget id="${packageName}" version="${versionName}" android-versionCode="${versionCode}" xmlns="http://www.w3.org/ns/widgets" xmlns:cdv="http://cordova.apache.org/ns/1.0">
    <name>${appDisplayName}</name>
    <description>Juego exportado desde Return Game Engine</description>
    <author email="dev@return2d.engine" href="https://return2d.engine">Return Game Engine Team</author>
    <content src="index.html" />
    <preference name="Orientation" value="${orientationPref}" />
    <preference name="Fullscreen" value="true" />
    <preference name="HideSplashScreenSpinner" value="true" />
    <preference name="SplashScreenDelay" value="0" />
    <platform name="android">
        <allow-intent href="http://*/*" />
        <allow-intent href="https://*/*" />
    </platform>
    <engine name="android" spec="^12.0.0" />
</widget>`);

    // Default Android Debug Keystore (Valid for 10000 days with standard alias 'androiddebugkey' and pass 'android')
    const defaultKeystoreBase64 = "MIIKfgIBAzCCCjQGCSqGSIb3DQEHAaCCCiUEggohMIIKHTCCBGIGCSqGSIb3DQEHBqCCBFMwggRPAgEAMIIESAYJKoZIhvcNAQcBMFcGCSqGSIb3DQEFDTBKMCkGCSqGSIb3DQEFDDAcBAhreo34Y4LatQICCAAwDAYIKoZIhvcNAgkFADAdBglghkgBZQMEASoEEK3qfE3QOYSnp+OEgSwAj1WAggPgyeyU0K5lWApYzXNDziX01kwEU93/jASwW+hA7PlMkqETNrtYP+KAKUrkXXxurjDcquwiVOc7F076F6Apb7VqUaeNItV/wggateHlah8HUH0Q8exwb6NlL7h2FFbau8xWyj2PSw6qfp5C0Cu6QkiSfFd9PKGTPFr70mqnZ8sK4cBHN64wy0EMJTJnjSa+wWI+8JSehuV/4BL6vIQEiALyqQaqbuZzpHzQ/82kbms4UzMoR2HlE3uQvVkkeqcsFhGlv+IBch2lCaNaYUuCdk2qaSehUjAk4vdzjJvJFwG15N1gU55/rxJXjP8ANfxJMoUcX6gRy8Idg50HhhgZxVZiSTwm9vRRORLfoeUFjMz3X4kyzIA7xLTdT/UT4bQVXhCiCYIY86zO33hp4AuDMaP9xuOJuIyeqa38t43GJjb1+TynXLZ9Ce4ATj5DhLMmUakKbkHwZmgSocWEaFjcfOo7GwNyL48oMU/TePTU9EL3RSF3g+14SFVFfKjxxSn2dEQvU3pDAqS6ctnxBq7Gl30R3WaVc3K/SIIcktL/HmojCzugdrVFmtOS0F+yheNJrXCong5SZzCPGiz92HUekm5Uf74NaobYRhQ9RU1nvLawib7oYYTdX6sD4UJ+0HwPhju34aJuOhJO3Af29XNsXbJQqGbN/0uA52UmjAiLLElGaEt4OLuwq6jseRmsKLxGwPVx7AJ7hhF9MgkwlJ46nDcustv0hobfOinSxyYbYdvW/WU076//Gyzif9vNeSgIrNElcqXJmW7eTJ8IKQr0i2zLHK5PvQ3k9WeMUTCawSOiZ28BLLG5TZoeaPA05i8k3QZYmdKsATrv/Ci3TLSLC917t3kbOka2gMUB0UxVpT8DcsJqjNHvYbD8GZQYD0Sf8sSVlZ8bFQIwgddUYr6umn8tB7huM3IcBYGpCMqRxSaFtPjEMCdPelJAYXcAvW0cApVm3Sbb8/hBfJ+suee349Azb3O26fVtwowPES6G/Xi+q71MiIHsA8qtsts6iEws/E9ddSNyIa+9x+niYzMKK90HrFNuGN8RK1fQdDboYFqPPbRD9epU4zXxWLETN6zNNfU1IaBOslZnXxkGz4O6XVUSUHqJukcRXy1RuG2DLhNiVZeFPpbb1px2NUvEG6gADHj/ccKxhu0qiXk6R+wx9OlD94nD7LBYXHNaPL9xIsLTjS1zD1KznXxZ2ZLLsYjtOCm5ZqVo7yHUOShguM7K9h09ZQpXO7Jt7LjjMfkxG5wilqgewxQQR3cSdwNKKfw3vHB0CbaP9/4cwMyYkljxEJLGtNgBjlaKm+mNf2gnhmiBMiswggWzBgkqhkiG9w0BBwGgggWkBIIFoDCCBZwwggWYBgsqhkiG9w0BDAoBAqCCBTEwggUtMFcGCSqGSIb3DQEFDTBKMCkGCSqGSIb3DQEFDDAcBAiyBuVV45Nd7QICCAAwDAYIKoZIhvcNAgkFADAdBglghkgBZQMEASoEELlektFrG/C4oNsv0GZkP00EggTQ/esORYU4IKh8JHBCifn6sIB6efhx7QVrNwmd2SSjAtLYPfrrVbq0FDm9u7T7+piAz0FAj/Fm5ADJuiPPBbbgxTdEFGuiBhF3X3JjB8lEEyMWS2i4TMimMDOTDNG/GxtN5fH3HH9J6EZ3EOwJIH/zZpkVZ/PjSRw5yxP+ucbmzcefO8+ue8Vv1fwNgQg+CH0YSyLNosYzbtukw5boVdNgX2RNUh1vJT/BkGuEiGmD15ifsb6dkfFxc05hrPp/RXf5ZtjGJSh+da/XXf+UguEnjfvagXkZoIzxr7t5+Ot8cw6YOh6pLsc1lhsamxHemca11oNXdbc9USeivR0+HjYxXV5eFoG1Wq9jgeUfoclXPHXBevQmSichBQFFJSCROGO/Yz5G7gHfPzecfbB0KpgA+SfOkKzbj9ehvb/j/2NSs1TS4BkWeGpjOU/m5akH0gKdV5x2gTRAVEkHM21A+xggz7DDNZCWs97MOhESmm50hHMBRuMwcROeleNgME38k0E8BHFq4+5VpHYZF2bCr4nROkgWH9fJhiRYcxC4W7N1QNR5EdxuL4STC//Qh3rhgdesVWy44+aZhPe2mLgOXw7TdNA6LYGzJadLYmjimzojjx2d06KIc+omsPabA8VxS7BnkGrXCOcO8dA9g/0SkGd4E2a2xTU2VYWXDediaWyT/mlqKoxoaI2Ygc9HbxLG3WesSJk82TGnCXzHHDLamwxW9c0pC0byEgmKzQoOdVRxwz8CzjZcxHIqGipJ67EPy2xFiuLgtruH7EfSLibu7VWu+H1tGfFEkPb5ORain2p8S25d9QE6q8fwYYW4MYsLb62q1kmtTYTKnW9gmdkEYFyTF94CMBIuez5JmrJenAGezvzj/UQ/DdmUY/mWmR3Akwlm3d+F/K3vxkckbuP5Z8zShyjucep4u5hORJhxSvTO7x5ciELi1h3/pSIbw7mGTai3kaDGu2GZtM1k6Wf6/SIiXqqfrEGzDrVaK9TX7OO6kdmQOheupMYuwTHfFSpKkMpPebEx3sUQ+43F8CNiBlh48OU24di8lKUdqWA71ACyUgC7bvnWD7K2MMWdFQpW0BrhzotPiSP8Q3HOyKh3aAlOE18mCjRdtj1QgWARRqSudESC+cz/+tmVh8L/ZCAi+YJtiSl/6k4UZwa1auEcUBpclGkP+4vx+k74jmewtoM2Vp147GTAg16iCGgVZAMMTeJp/NY4Hp56ElUtCfTdHrQxsEvtY1z/G3gV3t5r+PqlTHht+L2xpDupX4Q4JLgOX4M2y6ZparnNkhFi0UrC7l9sjmbXwm6I50CBz+P8VhZC2zd6/ZeQlMWJncmxjIyRh4uAreVWYJIGAB965MzoGf//hhjFFJa12F8Xa9Ra4wwUiq2hsfZbQwiIdhf49Ro2ml6RUaLp+t6UhAdleTKDp53xgrbgP2Us9CgOMS2dmQiUGl9m/XutOByFIyr+DTrFfOwekR/i+oh1RgzdVMkhsiODOnahT9B4o7lD4B8QUgr8YAnIucGNczAdzUJXrnjMNLGV1ol3NDEUpoZQrQTXVrAeJ4E17iuRZGRDm2EWnp7GKij2t9b6/UUNE+xTDgJUhV2V73jgemNfPOeZHITsARyYzqxpCP2G8lE+xRCZtZTUAcYxVDAjBgkqhkiG9w0BCRUxFgQUPt6vXvkstryCw/F/h8exrEVlAKcwLQYJKoZIhvcNAQkUMSAeHgBhAG4AZAByAG8AaQBkAGQAZQBiAHUAZwBrAGUAeTBBMDEwDQYJYIZIAWUDBAIBBQAEICIKh2wN9rn5mkxYOMMj619fTSHvVmme4mvccefUjPqABAj8JgI+bQuTxAICCAA=";

    const decodeBase64ToBytes = (b64: string) => {
        const cleanB64 = b64.includes(',') ? b64.split(',')[1] : b64;
        const raw = atob(cleanB64);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) {
            bytes[i] = raw.charCodeAt(i);
        }
        return bytes;
    };

    try {
        const debugBytes = decodeBase64ToBytes(defaultKeystoreBase64);
        zip.file('debug.keystore', debugBytes);
        zip.file('platforms/android/debug.keystore', debugBytes);
        if (hasCustomKeystore && signing?.keystoreBase64) {
            const customBytes = decodeBase64ToBytes(signing.keystoreBase64);
            zip.file(keystoreFileName, customBytes);
            zip.file(`platforms/android/${keystoreFileName}`, customBytes);
        }
    } catch (e) {
        console.error('Error al empaquetar keystore:', e);
    }

    // Cordova build.json signing config (debug & release)
    zip.file('build.json', JSON.stringify({
        android: {
            debug: {
                keystore: 'debug.keystore',
                storePassword: 'android',
                alias: 'androiddebugkey',
                password: 'android',
                keystoreType: 'pkcs12'
            },
            release: {
                keystore: effectiveKeystoreFile,
                storePassword: effectiveStorePass,
                alias: effectiveAlias,
                password: effectiveKeyPass,
                keystoreType
            }
        }
    }, null, 2));

    // Android Manifest
    const androidFolder = zip.folder('platforms/android/app/src/main');
    androidFolder?.file('AndroidManifest.xml', `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${packageName}">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="${appDisplayName}"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:supportsRtl="true"
        android:theme="@style/AppTheme">
        <activity
            android:name=".MainActivity"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
            android:label="${appDisplayName}"
            android:launchMode="singleTop"
            android:theme="@style/Theme.AppCompat.NoActionBar"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>`);

    // Root Gradle config
    const gradleFolder = zip.folder('platforms/android');
    gradleFolder?.file('build.gradle', `buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        classpath 'com.android.tools.build:gradle:7.4.2'
    }
}
allprojects {
    repositories {
        google()
        mavenCentral()
    }
}`);

    // App Module Gradle with debug & release signingConfigs configured
    const appFolder = zip.folder('platforms/android/app');
    appFolder?.file('build.gradle', `apply plugin: 'com.android.application'

android {
    namespace "${packageName}"
    compileSdkVersion 33
    defaultConfig {
        applicationId "${packageName}"
        minSdkVersion 22
        targetSdkVersion 33
        versionCode ${versionCode}
        versionName "${versionName}"
    }
    signingConfigs {
        debugSignature {
            storeFile file("../../debug.keystore")
            storePassword "android"
            keyAlias "androiddebugkey"
            keyPassword "android"
        }
        releaseSignature {
            storeFile file("../../${effectiveKeystoreFile}")
            storePassword "${effectiveStorePass}"
            keyAlias "${effectiveAlias}"
            keyPassword "${effectiveKeyPass}"
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debugSignature
        }
        release {
            signingConfig signingConfigs.releaseSignature
            minifyEnabled false
        }
    }
}

dependencies {
    implementation 'androidx.appcompat:appcompat:1.6.1'
}`);

    const cordovaBuildFlag = buildType === 'release' ? '--release' : '--debug';
    const expectedApkSubpath = buildType === 'release'
        ? 'platforms/android/app/build/outputs/apk/release/app-release.apk'
        : 'platforms/android/app/build/outputs/apk/debug/app-debug.apk';
    const expectedApkSubpathWin = expectedApkSubpath.replace(/\//g, '\\');

    // Helper scripts for 1-click compiling
    zip.file('compilar-apk.bat', `@echo off
echo ================================================
echo Compilando APK Android (${buildType.toUpperCase()}) con Keystore
echo ================================================
${isReleaseAutoKeystore ? `if not exist "${keystoreFileName}" (\r\n  keytool -genkeypair -v -keystore "${keystoreFileName}" -storetype ${keystoreType === 'jks' ? 'JKS' : 'PKCS12'} -keyalg RSA -keysize 2048 -validity 10000 -alias "${effectiveAlias}" -storepass "${effectiveStorePass}" -keypass "${effectiveKeyPass}" -dname "CN=${signing?.distinguishedName?.commonName || 'Return Game'}, O=${signing?.distinguishedName?.organization || 'Return Studio'}, C=${signing?.distinguishedName?.country || 'ES'}"\r\n)\r\ncopy /Y "${keystoreFileName}" "platforms\\android\\${keystoreFileName}" >nul 2>&1\r\n` : ''}cordova build android ${cordovaBuildFlag} --buildConfig=build.json
echo ================================================
echo APK generado y firmado exitosamente en:
echo ${expectedApkSubpathWin}
echo ================================================
pause
`);

    zip.file('compilar-apk.sh', `#!/bin/bash
set -e
echo "================================================"
echo "Compilando APK Android (${buildType.toUpperCase()}) con Keystore"
echo "================================================"
${isReleaseAutoKeystore ? `if [ ! -f "${keystoreFileName}" ]; then
  keytool -genkeypair -v -keystore "${keystoreFileName}" -storetype ${keystoreType === 'jks' ? 'JKS' : 'PKCS12'} -keyalg RSA -keysize 2048 -validity 10000 -alias "${effectiveAlias}" -storepass "${effectiveStorePass}" -keypass "${effectiveKeyPass}" -dname "CN=${signing?.distinguishedName?.commonName || 'Return Game'}, O=${signing?.distinguishedName?.organization || 'Return Studio'}, C=${signing?.distinguishedName?.country || 'ES'}"
fi
cp -f "${keystoreFileName}" "platforms/android/${keystoreFileName}" 2>/dev/null || true
` : ''}cordova build android ${cordovaBuildFlag} --buildConfig=build.json
echo "================================================"
echo "APK generado y firmado exitosamente en:"
echo "${expectedApkSubpath}"
echo "================================================"
`);

    // README / LEEME
    zip.file('LEEME_APK_SIGNING.txt', `================================================================
${appDisplayName} (${packageName}) - Paquete Android APK (${buildType.toUpperCase()})
================================================================

Modo de compilación: ${buildType.toUpperCase()}
Application ID: ${packageName}
Versión: ${versionName} (versionCode ${versionCode})
Keystore configurada: ${hasCustomKeystore ? keystoreFileName : (signing?.generateKeystore ? `${keystoreFileName} (autogenerada con keytool)` : 'debug.keystore predeterminada')}
Alias: ${effectiveAlias}

ARCHIVOS INCLUIDOS:
- build.json configurado para Cordova android.debug y android.release.
- config.xml y AndroidManifest.xml con ID "${packageName}".
- platforms/android/app/build.gradle con signingConfigs listas.
- Scripts automáticos: compilar-apk.bat (Windows) y compilar-apk.sh (Linux/Mac).

COMANDO MANUAL:
cordova build android ${cordovaBuildFlag} --buildConfig=build.json

El APK firmado se generará en:
${expectedApkSubpath}
`);

    if (onProgress) onProgress('Comprimiendo paquete APK ZIP...');
    const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 }
    }, (metadata) => {
        if (onProgress) {
            onProgress(`Empaquetando APK con Firma: ${Math.round(metadata.percent)}%`);
        }
    });

    return zipBlob;
}

export async function generateWindowsElectronZIP(
    projectData: ProjectData,
    onProgress?: (msg: string) => void,
    options?: ExportOptions
): Promise<Blob> {
    const zip = new JSZip();

    if (onProgress) onProgress('Filtrando escenas y optimizando recursos para Windows Electron...');
    const filteredData = applyExportDimensionFilter(projectData, options);
    const optimizedData = await compressProjectAssets(filteredData, onProgress);
    const cleanData = JSON.parse(JSON.stringify(optimizedData)) as ProjectData;

    const appFolder = zip.folder('app');
    const assetsFolder = appFolder?.folder('assets');

    let assetCount = 0;
    const base64ToPathMap = new Map<string, string>();

    function decodeDataUriToBytesWin(dataUri: string): Uint8Array | null {
        const commaIdx = dataUri.indexOf(',');
        if (commaIdx === -1) return null;
        const header = dataUri.slice(0, commaIdx);
        const payload = dataUri.slice(commaIdx + 1);
        if (header.includes(';base64')) {
            const binaryStr = atob(payload.replace(/\s+/g, ''));
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
            }
            return bytes;
        }
        let decodedText = payload;
        try { decodedText = decodeURIComponent(payload); } catch {}
        return new TextEncoder().encode(decodedText);
    }

    function extractAndReplaceWin(obj: any) {
        if (!obj || typeof obj !== 'object') return;
        for (const key in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, key)) {
                const val = obj[key];
                if (typeof val === 'string' && val.startsWith('data:')) {
                    let relativePath = base64ToPathMap.get(val);
                    if (!relativePath) {
                        const commaIdx = val.indexOf(',');
                        let ext = 'bin';
                        if (commaIdx !== -1) {
                            const header = val.slice(0, commaIdx).toLowerCase();
                            const rawPayload = val.slice(commaIdx + 1);
                            if (header.includes('image/png')) ext = 'png';
                            else if (header.includes('image/jpeg') || header.includes('image/jpg')) ext = 'jpg';
                            else if (header.includes('image/webp')) ext = 'webp';
                            else if (header.includes('image/gif')) ext = 'gif';
                            else if (header.includes('image/svg')) ext = 'svg';
                            else if (header.includes('audio/wav')) ext = 'wav';
                            else if (header.includes('audio/mp3') || header.includes('audio/mpeg')) ext = 'mp3';
                            else if (header.includes('audio/mp4') || header.includes('audio/m4a')) ext = 'm4a';
                            else if (header.includes('audio/aac')) ext = 'aac';
                            else if (header.includes('audio/ogg')) ext = 'ogg';
                            else if (header.includes('audio/webm') || header.includes('video/webm')) ext = 'webm';
                            else if (header.includes('video/mp4')) ext = 'mp4';
                            else if (header.includes('model/gltf-binary')) ext = 'glb';
                            else if (header.includes('model/gltf+json')) ext = 'gltf';
                            else {
                                try {
                                    if (header.includes(';base64') && atob(rawPayload.slice(0, 12)).startsWith('glTF')) ext = 'glb';
                                    else if ((key === 'modelUrl' || obj.type === '3d-model') && (header.includes('application/json') || header.includes('text/plain'))) ext = 'gltf';
                                    else if (key === 'modelUrl' || obj.type === '3d-model') ext = 'glb';
                                } catch {
                                    if (key === 'modelUrl' || obj.type === '3d-model') ext = 'glb';
                                }
                            }
                        }

                        try {
                            const bytes = decodeDataUriToBytesWin(val);
                            if (bytes && assetsFolder) {
                                assetCount++;
                                const nameSanitized = obj.name ? String(obj.name).toLowerCase().replace(/[^a-z0-9]/gi, '_') : 'asset';
                                const filename = `${assetCount}_${nameSanitized}.${ext}`;
                                const candidatePath = `assets/${filename}`;
                                const useStore = PRECOMPRESSED_MEDIA_EXTS.has(ext);
                                assetsFolder.file(filename, bytes, useStore
                                    ? { compression: 'STORE' }
                                    : { compression: 'DEFLATE', compressionOptions: { level: 6 } });
                                base64ToPathMap.set(val, candidatePath);
                                relativePath = candidatePath;
                            }
                        } catch (e) {
                            console.error('Error al extraer asset para Windows Electron:', e);
                        }
                    }
                    if (relativePath) {
                        obj[key] = relativePath;
                    }
                } else if (typeof val === 'object') {
                    extractAndReplaceWin(val);
                }
            }
        }
    }

    if (onProgress) onProgress('Extrayendo assets multimedia en app/assets/...');
    extractAndReplaceWin(cleanData);

    appFolder?.file('project.json', JSON.stringify(cleanData));

    const has3DScenes = Boolean(cleanData.scenes?.some(s => getSceneDimension(s) === '3d'));
    if (has3DScenes && options?.threeVendorScript) {
        appFolder?.file('vendor/three-bundle.min.js', options.threeVendorScript);
    }

    if (onProgress) onProgress('Generando app/index.html optimizado para Electron desktop...');
    const shouldInstantStart = options?.skipStartScreen !== undefined ? Boolean(options.skipStartScreen) : true;
    const electronHtml = generateGameHTML(cleanData, shouldInstantStart, {
        ...options,
        useLocalThreeVendor: Boolean(has3DScenes && options?.threeVendorScript),
    });
    appFolder?.file('index.html', electronHtml);

    if (onProgress) onProgress('Generando icono Windows (.ico multi-resolución) y scripts Electron...');
    const winCfg: WindowsExportConfig = {
        appName: options?.windowsConfig?.appName || projectData.name || projectData.scenes?.[0]?.name || 'Return Game',
        appId: options?.windowsConfig?.appId,
        version: options?.windowsConfig?.version || '1.0.0',
        fullscreen: options?.windowsConfig?.fullscreen ?? false,
        resizable: options?.windowsConfig?.resizable ?? true,
        width: options?.windowsConfig?.width || projectData.gameWidth || 1280,
        height: options?.windowsConfig?.height || projectData.gameHeight || 720,
    };

    const { iconPng, iconIco } = generateDefaultWindowsIcons();
    const buildFolder = zip.folder('build');
    buildFolder?.file('icon.png', iconPng);
    buildFolder?.file('icon.ico', iconIco);

    zip.file('main.js', generateElectronMainJs(winCfg));
    zip.file('preload.js', generateElectronPreloadJs());
    zip.file('package.json', generateElectronPackageJson(winCfg));

    const scripts = generateWindowsBatchScripts(winCfg.appName || 'Return Game');
    zip.file('JUGAR_EN_WINDOWS.bat', scripts.playBat);
    zip.file('COMPILAR_ELECTRON_EXE.bat', scripts.buildPortableBat);
    zip.file('COMPILAR_INSTALADOR_EXE.bat', scripts.buildInstallerBat);
    zip.file('LEEME_WINDOWS.txt', scripts.readmeTxt);
    zip.file('.github/workflows/build-windows-exe.yml', scripts.githubActionYml);

    if (onProgress) onProgress('Comprimiendo paquete Windows Electron ZIP...');
    return await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 }
    }, (metadata) => {
        if (onProgress) {
            onProgress(`Empaquetando Windows Electron: ${Math.round(metadata.percent)}%`);
        }
    });
}


