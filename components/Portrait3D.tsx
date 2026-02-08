
import React, { useRef, useEffect, useCallback, useState } from 'react';

// ─── Types ──────────────────────────────────────────────────────────────────
interface Portrait3DProps {
  /** base64-encoded image (current visible frame) */
  imageSrc: string;
  /** base64-encoded image to use for depth estimation (typically first frame) */
  depthSourceSrc?: string;
  /** Canvas width */
  width?: number;
  /** Canvas height */
  height?: number;
  /** Depth effect strength — positive value, default 5.0 (demo uses 5.0) */
  depthStrength?: number;
  /** Auto-animate orbit when not hovering */
  autoAnimate?: boolean;
}

// ─── Config matching the TF.js 3D photo demo ────────────────────────────────
const CAMERA = {
  fov: 27,
  near: 0.001,
  far: 3500,
  z: 9.5,            // camera distance (demo: 9.5)
  lookAtX: 0,
  lookAtY: 0,
  lookAtZ: -1,       // look slightly behind mesh (demo: -1)
  orbitRadius: 0.32, // orbit amplitude (slightly tighter than demo's 0.4 to reduce edge artifacts)
  orbitSpeed: 0.005, // orbit speed (demo: 0.005)
};

const MESH = {
  // Demo uses 0.025 for 192px images (192*0.025=4.8 world units).
  // Our images are 512px, so scale down proportionally.
  // Using 0.0098 so the mesh slightly overfills the viewport — no visible border gaps.
  imageScale: 0.0098,
  gridStep: 2,       // subsample every N pixels for performance
  invalidDepthThres: 0.1,
  invalidDepth: 10000,
};

// ─── Helpers ────────────────────────────────────────────────────────────────

function loadImg(b64: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = `data:image/png;base64,${b64}`;
  });
}

/** Decode 24-bit RGB-encoded depth (matching demo) */
function decodeRGBDepth(r: number, g: number, b: number): number {
  // Demo encoding: depth = (R*255*255 + G*255 + B) / (255*255*255)
  let depth = (r * 255 * 255 + g * 255 + b) / (255 * 255 * 255);
  if (isNaN(depth)) depth = 0;
  return depth;
}

/** Build a radial fallback depth map (center=near=1, edges=far=0.1) */
function buildFallbackDepth(w: number, h: number): Float32Array {
  const data = new Float32Array(w * h);
  const cx = w / 2, cy = h / 2.3;
  const maxDist = Math.max(w, h) * 0.55;
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const dx = j - cx, dy = i - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) / maxDist;
      data[i * w + j] = Math.max(0.15, 1 - dist * dist * 0.8);
    }
  }
  return data;
}

/** Separable box-blur on depth data to smooth depth boundaries.
 *  Eliminates sharp face-to-background transitions that cause torn triangles. */
function blurDepth(data: Float32Array, w: number, h: number, radius: number): Float32Array {
  const temp = new Float32Array(data.length);
  const out = new Float32Array(data.length);
  // Horizontal pass
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, count = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = x + dx;
        if (nx >= 0 && nx < w) { sum += data[y * w + nx]; count++; }
      }
      temp[y * w + x] = sum / count;
    }
  }
  // Vertical pass
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, count = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny >= 0 && ny < h) { sum += temp[ny * w + x]; count++; }
      }
      out[y * w + x] = sum / count;
    }
  }
  return out;
}

/** Fade depth toward median near image edges so the mesh stays flat at borders.
 *  Prevents neck/hair/side distortion where depth transitions are sharp. */
function fadeEdgeDepth(data: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(data.length);

  // Compute median depth — the "flat" value edges fade toward
  const sorted = Array.from(data).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];

  const MARGIN_X = 0.12;       // 12% fade on left/right
  const MARGIN_TOP = 0.10;     // 10% fade on top (hair)
  const MARGIN_BOTTOM = 0.22;  // 22% fade on bottom (neck/shirt — strongest)

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = x / (w - 1);
      const ny = y / (h - 1);

      const edgeL = Math.min(nx / MARGIN_X, 1);
      const edgeR = Math.min((1 - nx) / MARGIN_X, 1);
      const edgeT = Math.min(ny / MARGIN_TOP, 1);
      const edgeB = Math.min((1 - ny) / MARGIN_BOTTOM, 1);

      const fade = Math.min(edgeL, edgeR, edgeT, edgeB);
      // Smoothstep for a gentle transition
      const t = fade * fade * (3 - 2 * fade);

      const idx = y * w + x;
      out[idx] = median + (data[idx] - median) * t;
    }
  }
  return out;
}

// ─── Component ──────────────────────────────────────────────────────────────
const Portrait3D: React.FC<Portrait3DProps> = ({
  imageSrc,
  depthSourceSrc,
  width = 512,
  height = 512,
  depthStrength = 5.0,
  autoAnimate = true,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{
    renderer: any;
    scene: any;
    camera: any;
    mesh: any;
    texture: any;
    textureCanvas: HTMLCanvasElement | null;
    raf: number;
    hovering: boolean;
    mouse: { x: number; y: number };
    smoothCam: { x: number; y: number; z: number };
    depthSrcKey: string;
    estimator: any;
  }>({
    renderer: null, scene: null, camera: null,
    mesh: null, texture: null, textureCanvas: null,
    raf: 0, hovering: false,
    mouse: { x: 0, y: 0 },
    smoothCam: { x: 0, y: 0, z: CAMERA.z },
    depthSrcKey: '', estimator: null,
  });
  const [depthStatus, setDepthStatus] = useState<'idle' | 'loading' | 'ready' | 'fallback'>('idle');

  // ── Init Three.js scene (once) ──────────────────────────────────────────
  useEffect(() => {
    // @ts-ignore — loaded via CDN script
    const THREE = window.THREE;
    if (!THREE) {
      console.error('Three.js not loaded');
      return;
    }
    const container = containerRef.current;
    if (!container) return;
    const S = stateRef.current;

    // Scene — transparent background so the card/page bg shows through edges
    const scene = new THREE.Scene();
    scene.background = null;

    // PerspectiveCamera (matching demo: FOV=27)
    const camera = new THREE.PerspectiveCamera(
      CAMERA.fov, width / height, CAMERA.near, CAMERA.far,
    );
    camera.position.set(0, 0, CAMERA.z);

    // Renderer — alpha:true for transparent background through mesh edges
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.borderRadius = '1.5rem';
    container.appendChild(renderer.domElement);

    S.scene = scene;
    S.camera = camera;
    S.renderer = renderer;

    // Reusable canvas for texture updates
    S.textureCanvas = document.createElement('canvas');

    // ── Animation loop (camera orbit matching demo) ───────────────────────
    const animate = () => {
      if (!S.renderer || !S.scene || !S.camera) return;

      let targetX: number, targetY: number, targetZ: number;

      if (S.hovering) {
        // Mouse-driven camera
        targetX = S.mouse.x * CAMERA.orbitRadius;
        targetY = S.mouse.y * CAMERA.orbitRadius;
        targetZ = CAMERA.z;
      } else if (autoAnimate) {
        // Demo orbit: Lissajous-like 3D camera motion
        const theta = Date.now() * CAMERA.orbitSpeed;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        // dirA = (1,1,0)*cos(θ), dirB = (0,1,1)*sin(θ)
        targetX = cosT * CAMERA.orbitRadius;
        targetY = (cosT + sinT) * CAMERA.orbitRadius;
        targetZ = CAMERA.z + sinT * CAMERA.orbitRadius;
      } else {
        targetX = 0;
        targetY = 0;
        targetZ = CAMERA.z;
      }

      // Smooth interpolation
      const lerp = 0.06;
      S.smoothCam.x += (targetX - S.smoothCam.x) * lerp;
      S.smoothCam.y += (targetY - S.smoothCam.y) * lerp;
      S.smoothCam.z += (targetZ - S.smoothCam.z) * lerp;

      S.camera.position.set(S.smoothCam.x, S.smoothCam.y, S.smoothCam.z);
      S.camera.lookAt(CAMERA.lookAtX, CAMERA.lookAtY, CAMERA.lookAtZ);

      S.renderer.render(S.scene, S.camera);
      S.raf = requestAnimationFrame(animate);
    };

    S.raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(S.raf);
      if (S.renderer && container.contains(S.renderer.domElement)) {
        container.removeChild(S.renderer.domElement);
      }
      S.renderer?.dispose();
      S.renderer = null;
    };
  }, [width, height, autoAnimate]);

  // ── Build 3D mesh from depth data (once, from depthSourceSrc) ───────────
  useEffect(() => {
    const S = stateRef.current;
    if (!S.scene) return;

    // @ts-ignore
    const THREE = window.THREE;
    if (!THREE) return;

    const srcToUse = depthSourceSrc || imageSrc;
    if (!srcToUse) return;
    if (S.depthSrcKey === srcToUse) return;
    S.depthSrcKey = srcToUse;

    const buildMesh = async () => {
      try {
        setDepthStatus('loading');

        const img = await loadImg(srcToUse);
        const IMG_W = img.width;
        const IMG_H = img.height;

        // ── Setup image texture ──────────────────────────────────────────
        S.textureCanvas!.width = IMG_W;
        S.textureCanvas!.height = IMG_H;
        S.textureCanvas!.getContext('2d')!.drawImage(img, 0, 0);
        const texture = new THREE.CanvasTexture(S.textureCanvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        S.texture = texture;

        // ── Estimate depth ───────────────────────────────────────────────
        let depthData: Float32Array | null = null;
        let depthW = IMG_W;
        let depthH = IMG_H;

        // @ts-ignore
        const depthAPI = window.depthEstimation;
        if (depthAPI) {
          try {
            if (!S.estimator) {
              const model = depthAPI.SupportedModels.ARPortraitDepth;
              S.estimator = await depthAPI.createEstimator(model);
            }

            const result = await S.estimator.estimateDepth(img, {
              minDepth: 0.2,
              maxDepth: 0.9,
            });

            // Get depth canvas and read pixel data (RGB-encoded depth)
            const depthBitmap = await result.toCanvasImageSource();
            const dCanvas = document.createElement('canvas');
            const dW = (depthBitmap as any).width || IMG_W;
            const dH = (depthBitmap as any).height || IMG_H;
            dCanvas.width = dW;
            dCanvas.height = dH;
            const dCtx = dCanvas.getContext('2d')!;
            dCtx.drawImage(depthBitmap as CanvasImageSource, 0, 0);
            const pixels = dCtx.getImageData(0, 0, dW, dH);

            depthW = dW;
            depthH = dH;
            depthData = new Float32Array(dW * dH);
            for (let i = 0; i < dW * dH; i++) {
              depthData[i] = decodeRGBDepth(
                pixels.data[i * 4],
                pixels.data[i * 4 + 1],
                pixels.data[i * 4 + 2],
              );
            }

            setDepthStatus('ready');
          } catch (err) {
            console.error('Depth estimation failed:', err);
            depthData = null;
          }
        }

        // Fallback depth
        if (!depthData) {
          depthW = IMG_W;
          depthH = IMG_H;
          depthData = buildFallbackDepth(IMG_W, IMG_H);
          setDepthStatus('fallback');
        }

        // ── Blur depth map to eliminate sharp face/background boundaries ──
        // Without blur, triangles at depth edges get stretched/torn.
        // A smooth depth field means the mesh transitions gradually.
        const BLUR_RADIUS = 8;
        depthData = blurDepth(depthData, depthW, depthH, BLUR_RADIUS);

        // ── Fade depth to flat near edges (especially bottom for neck) ──
        depthData = fadeEdgeDepth(depthData, depthW, depthH);

        // ── Build vertex-displaced mesh (matching demo index_3d.js) ──────
        const STEP = MESH.gridStep;
        const SCALE = MESH.imageScale;
        const scaleRatio = SCALE / 0.025;
        const DEPTH_SCALE = -depthStrength * scaleRatio;

        const GRID_W = Math.floor(IMG_W / STEP);
        const GRID_H = Math.floor(IMG_H / STEP);

        const vertices: number[] = [];
        const uvs: number[] = [];

        for (let gi = 0; gi <= GRID_H; gi++) {
          for (let gj = 0; gj <= GRID_W; gj++) {
            const imgX = Math.min(gj * STEP, IMG_W - 1);
            const imgY = Math.min(gi * STEP, IMG_H - 1);

            const x = (imgX - IMG_W * 0.5) * SCALE;
            const y = -(imgY - IMG_H * 0.5) * SCALE;

            const dx = Math.min(Math.round(imgX * depthW / IMG_W), depthW - 1);
            const dy = Math.min(Math.round(imgY * depthH / IMG_H), depthH - 1);
            const depth = Math.max(depthData[dy * depthW + dx], MESH.invalidDepthThres);
            const z = depth * DEPTH_SCALE;

            vertices.push(x, y, z);
            uvs.push(gj / GRID_W, 1.0 - gi / GRID_H);
          }
        }

        // Build indices — all faces included (blur ensures no sharp edges)
        const indices: number[] = [];
        for (let gi = 0; gi < GRID_H; gi++) {
          for (let gj = 0; gj < GRID_W; gj++) {
            const a = gi * (GRID_W + 1) + (gj + 1);
            const b = gi * (GRID_W + 1) + gj;
            const c = (gi + 1) * (GRID_W + 1) + gj;
            const d = (gi + 1) * (GRID_W + 1) + (gj + 1);
            indices.push(a, b, d);
            indices.push(b, c, d);
          }
        }

        // ── Create Three.js geometry ─────────────────────────────────────
        const geometry = new THREE.BufferGeometry();
        geometry.setIndex(indices);
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();

        // Material — simple texture mapping (demo uses ShaderMaterial
        // but the fragment shader just does `texture(iChannel1, uv)`)
        const material = new THREE.MeshBasicMaterial({
          map: texture,
          side: THREE.DoubleSide,
        });

        // Remove old mesh
        if (S.mesh) {
          S.scene.remove(S.mesh);
          if (S.mesh.geometry) S.mesh.geometry.dispose();
          if (S.mesh.material) S.mesh.material.dispose();
        }

        // Single depth-displaced mesh — no background plane needed.
        // The depth blur ensures smooth edge transitions, and alpha:true
        // lets the page background show through cleanly at the edges.
        const mesh = new THREE.Mesh(geometry, material);
        S.scene.add(mesh);
        S.mesh = mesh;

      } catch (err) {
        console.error('Failed to build 3D mesh:', err);
        setDepthStatus('fallback');
      }
    };

    buildMesh();
  }, [depthSourceSrc, imageSrc, depthStrength, width, height]);

  // ── Update texture when frame changes ───────────────────────────────────
  useEffect(() => {
    const S = stateRef.current;
    if (!S.texture || !S.textureCanvas || !imageSrc) return;

    loadImg(imageSrc).then(img => {
      const ctx = S.textureCanvas!.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      S.texture.needsUpdate = true;
    });
  }, [imageSrc]);

  // ── Mouse handlers ────────────────────────────────────────────────────
  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    stateRef.current.mouse.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    stateRef.current.mouse.y = -((e.clientY - rect.top) / rect.height - 0.5) * 2;
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative"
      onMouseEnter={() => { stateRef.current.hovering = true; }}
      onMouseLeave={() => { stateRef.current.hovering = false; }}
      onMouseMove={handleMouseMove}
    >
      {depthStatus === 'loading' && (
        <div className="absolute bottom-2 right-2 px-2 py-1 bg-black/50 rounded text-[8px] text-white/70 font-mono flex items-center gap-1.5 z-10">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
          Loading 3D depth...
        </div>
      )}
    </div>
  );
};

export default Portrait3D;
