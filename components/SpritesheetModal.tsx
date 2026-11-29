import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Scissors, Image as ImageIcon, Play, Pause, Sparkles, Check, Grid } from 'lucide-react';
import type { Animation, GameAsset } from '../types';
import { compressImageBase64 } from '../services/exportService';
import { createUniqueId } from '../utils/threeObjectBuilder';

export interface SpritesheetSliceResult {
  mode: 'single' | 'spritesheet';
  singleAsset?: GameAsset;
  frameAssets?: GameAsset[];
  animation?: Animation;
}

interface SpritesheetModalProps {
  isOpen: boolean;
  fileName: string;
  imageDataUrl: string;
  defaultMode?: 'single' | 'spritesheet';
  allowSingleChoice?: boolean;
  onCancel: () => void;
  onConfirm: (result: SpritesheetSliceResult) => void;
}

interface ExtractedFrame {
  index: number;
  dataUrl: string;
  isEmpty: boolean;
}

const SpritesheetModal: React.FC<SpritesheetModalProps> = ({
  isOpen,
  fileName,
  imageDataUrl,
  defaultMode = 'spritesheet',
  allowSingleChoice = true,
  onCancel,
  onConfirm,
}) => {
  const baseName = useMemo(() => {
    const cleaned = (fileName || 'sprite').replace(/\.[^/.]+$/, '').trim();
    return cleaned || 'sprite';
  }, [fileName]);

  const [mode, setMode] = useState<'single' | 'spritesheet'>(defaultMode);
  const [cols, setCols] = useState<number>(4);
  const [rows, setRows] = useState<number>(1);
  const [maxCuts, setMaxCuts] = useState<number>(4);
  const [skipEmpty, setSkipEmpty] = useState<boolean>(true);
  const [frameDurationMs, setFrameDurationMs] = useState<number>(100);
  const [loop, setLoop] = useState<boolean>(true);
  const [animName, setAnimName] = useState<string>(baseName);
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState<boolean>(true);
  const [previewFrameIdx, setPreviewFrameIdx] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const gridCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode, imageDataUrl]);

  useEffect(() => {
    setAnimName(baseName);
  }, [baseName]);

  useEffect(() => {
    if (!isOpen || !imageDataUrl) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = img.naturalWidth || img.width || 64;
      const h = img.naturalHeight || img.height || 64;
      setImgDims({ w, h });
      setLoadedImg(img);
      if (w >= h * 2) {
        const autoCols = Math.max(2, Math.min(16, Math.round(w / Math.max(1, h))));
        setCols(autoCols);
        setRows(1);
        setMaxCuts(autoCols);
      } else {
        setCols(2);
        setRows(2);
        setMaxCuts(4);
      }
    };
    img.src = imageDataUrl;
    return () => {
      cancelled = true;
    };
  }, [isOpen, imageDataUrl]);

  const totalCells = Math.max(1, cols * rows);
  const effectiveCutLimit = Math.max(1, Math.min(totalCells, maxCuts));

  useEffect(() => {
    setMaxCuts(prev => {
      const clamped = Math.max(1, Math.min(totalCells, prev));
      return prev === 0 ? totalCells : clamped;
    });
  }, [totalCells]);

  const extractedFrames: ExtractedFrame[] = useMemo(() => {
    if (!loadedImg || imgDims.w <= 0 || imgDims.h <= 0 || mode !== 'spritesheet') return [];
    const safeCols = Math.max(1, Math.min(32, Math.floor(cols)));
    const safeRows = Math.max(1, Math.min(32, Math.floor(rows)));
    const frameW = Math.max(1, Math.floor(imgDims.w / safeCols));
    const frameH = Math.max(1, Math.floor(imgDims.h / safeRows));

    const off = document.createElement('canvas');
    off.width = frameW;
    off.height = frameH;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];

    const out: ExtractedFrame[] = [];
    let cutCount = 0;
    for (let r = 0; r < safeRows; r++) {
      for (let c = 0; c < safeCols; c++) {
        if (cutCount >= effectiveCutLimit) break;
        cutCount++;
        const sx = Math.floor((c * imgDims.w) / safeCols);
        const sy = Math.floor((r * imgDims.h) / safeRows);
        const sw = Math.max(1, Math.floor(((c + 1) * imgDims.w) / safeCols) - sx);
        const sh = Math.max(1, Math.floor(((r + 1) * imgDims.h) / safeRows) - sy);
        ctx.clearRect(0, 0, frameW, frameH);
        ctx.drawImage(loadedImg, sx, sy, sw, sh, 0, 0, frameW, frameH);

        let empty = false;
        try {
          const pixels = ctx.getImageData(0, 0, frameW, frameH).data;
          let hasVisible = false;
          for (let p = 3; p < pixels.length; p += 16) {
            if (pixels[p] > 8) {
              hasVisible = true;
              break;
            }
          }
          if (!hasVisible) {
            for (let p = 3; p < pixels.length; p += 4) {
              if (pixels[p] > 8) {
                hasVisible = true;
                break;
              }
            }
          }
          empty = !hasVisible;
        } catch {
          empty = false;
        }

        if (skipEmpty && empty) continue;
        out.push({
          index: out.length + 1,
          dataUrl: off.toDataURL('image/png'),
          isEmpty: empty,
        });
      }
    }
    return out;
  }, [loadedImg, imgDims, cols, rows, effectiveCutLimit, skipEmpty, mode]);

  // Draw preview grid on canvas
  useEffect(() => {
    const cvs = gridCanvasRef.current;
    if (!cvs || !loadedImg || imgDims.w <= 0 || imgDims.h <= 0) return;
    const maxPreviewW = 460;
    const maxPreviewH = 260;
    const scale = Math.min(maxPreviewW / imgDims.w, maxPreviewH / imgDims.h, 4);
    cvs.width = Math.max(120, Math.round(imgDims.w * scale));
    cvs.height = Math.max(80, Math.round(imgDims.h * scale));
    const ctx = cvs.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, cvs.width, cvs.height);
    // Checkerboard background
    const chk = 10;
    for (let y = 0; y < cvs.height; y += chk) {
      for (let x = 0; x < cvs.width; x += chk) {
        ctx.fillStyle = ((Math.floor(x / chk) + Math.floor(y / chk)) % 2 === 0) ? '#1e222e' : '#151821';
        ctx.fillRect(x, y, chk, chk);
      }
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(loadedImg, 0, 0, cvs.width, cvs.height);

    if (mode === 'spritesheet') {
      const safeCols = Math.max(1, Math.min(32, Math.floor(cols)));
      const safeRows = Math.max(1, Math.min(32, Math.floor(rows)));
      let count = 0;
      for (let r = 0; r < safeRows; r++) {
        for (let c = 0; c < safeCols; c++) {
          count++;
          const x = (c * cvs.width) / safeCols;
          const y = (r * cvs.height) / safeRows;
          const w = cvs.width / safeCols;
          const h = cvs.height / safeRows;
          if (count > effectiveCutLimit) {
            ctx.fillStyle = 'rgba(10, 12, 18, 0.72)';
            ctx.fillRect(x, y, w, h);
          }
          ctx.strokeStyle = count <= effectiveCutLimit ? 'rgba(56, 189, 248, 0.85)' : 'rgba(148, 163, 184, 0.3)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
          if (count <= effectiveCutLimit && w >= 18 && h >= 16) {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
            ctx.fillRect(x + 2, y + 2, 18, 13);
            ctx.fillStyle = '#38bdf8';
            ctx.font = 'bold 9px monospace';
            ctx.fillText(String(count), x + 5, y + 11.5);
          }
        }
      }
    }
  }, [loadedImg, imgDims, cols, rows, effectiveCutLimit, mode]);

  useEffect(() => {
    if (!isOpen || mode !== 'spritesheet' || !isPlayingPreview || extractedFrames.length <= 1) return;
    const id = window.setInterval(() => {
      setPreviewFrameIdx(prev => (prev + 1) % extractedFrames.length);
    }, Math.max(30, Number(frameDurationMs) || 100));
    return () => window.clearInterval(id);
  }, [isOpen, mode, isPlayingPreview, extractedFrames.length, frameDurationMs]);

  useEffect(() => {
    if (previewFrameIdx >= extractedFrames.length) {
      setPreviewFrameIdx(0);
    }
  }, [extractedFrames.length, previewFrameIdx]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      if (mode === 'single') {
        const compressedUrl = await compressImageBase64(imageDataUrl).catch(() => imageDataUrl);
        const asset: GameAsset = {
          id: String(createUniqueId()),
          name: fileName,
          type: 'image',
          url: compressedUrl,
        };
        onConfirm({ mode: 'single', singleAsset: asset });
        return;
      }

      const framesToSave = extractedFrames.length > 0
        ? extractedFrames
        : [{ index: 1, dataUrl: imageDataUrl, isEmpty: false }];

      const cleanAnimName = (animName || baseName || 'Spritesheet').trim();
      const createdAssets: GameAsset[] = [];
      for (let i = 0; i < framesToSave.length; i++) {
        const fr = framesToSave[i];
        const compressedFrame = await compressImageBase64(fr.dataUrl).catch(() => fr.dataUrl);
        createdAssets.push({
          id: `${Date.now()}_${i}_${Math.floor(Math.random() * 10000)}`,
          name: `${cleanAnimName}_f${i + 1}`,
          type: 'image',
          url: compressedFrame,
        });
      }

      const anim: Animation = {
        id: `anim_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        name: cleanAnimName,
        loop,
        frames: createdAssets.map(a => ({
          assetId: a.id,
          duration: Math.max(20, Number(frameDurationMs) || 100),
        })),
      };

      onConfirm({
        mode: 'spritesheet',
        frameAssets: createdAssets,
        animation: anim,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const activePreviewFrame = extractedFrames[previewFrameIdx] || extractedFrames[0];
  const cellW = imgDims.w > 0 ? Math.max(1, Math.floor(imgDims.w / Math.max(1, cols))) : 0;
  const cellH = imgDims.h > 0 ? Math.max(1, Math.floor(imgDims.h / Math.max(1, rows))) : 0;

  return (
    <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={onCancel}>
      <div
        className="w-full max-w-3xl bg-[#111319] border border-white/[0.1] rounded-2xl shadow-2xl overflow-hidden text-gray-100 flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] bg-[#171a23]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
              <Scissors size={16} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">Importar Imagen / Spritesheet</h3>
              <p className="text-[11px] text-gray-400 truncate">
                {fileName} {imgDims.w > 0 ? `· ${imgDims.w}×${imgDims.h} px` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/[0.06]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {allowSingleChoice && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMode('single')}
                className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all ${
                  mode === 'single'
                    ? 'bg-indigo-500/15 border-indigo-400/60 text-white'
                    : 'bg-[#171a23] border-white/[0.08] text-gray-400 hover:text-gray-200'
                }`}
              >
                <ImageIcon size={18} className={mode === 'single' ? 'text-indigo-400' : 'text-gray-500'} />
                <div>
                  <div className="text-xs font-bold">Imagen única (Normal)</div>
                  <div className="text-[10px] text-gray-400">Subir la imagen completa tal cual</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMode('spritesheet')}
                className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all ${
                  mode === 'spritesheet'
                    ? 'bg-cyan-500/15 border-cyan-400/60 text-white'
                    : 'bg-[#171a23] border-white/[0.08] text-gray-400 hover:text-gray-200'
                }`}
              >
                <Grid size={18} className={mode === 'spritesheet' ? 'text-cyan-400' : 'text-gray-500'} />
                <div>
                  <div className="text-xs font-bold">Crear Spritesheet (Cortar)</div>
                  <div className="text-[10px] text-gray-400">Elige el número de cortes y crea animación</div>
                </div>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            <div className="md:col-span-7 bg-[#0b0d12] border border-white/[0.08] rounded-xl p-3 flex flex-col items-center justify-center min-h-[240px]">
              <canvas ref={gridCanvasRef} className="max-w-full rounded border border-white/[0.06]" />
              {mode === 'spritesheet' && imgDims.w > 0 && (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-3 text-[11px] text-gray-400">
                  <span>Cuadro: <b className="text-gray-200">{cellW}×{cellH} px</b></span>
                  <span>Cortes válidos: <b className="text-cyan-300">{extractedFrames.length}</b></span>
                </div>
              )}
            </div>

            <div className="md:col-span-5 space-y-3">
              {mode === 'spritesheet' ? (
                <>
                  <div className="bg-[#171a23] border border-white/[0.08] rounded-xl p-3 space-y-2.5">
                    <div className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Scissors size={12} /> Número de Cortes
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-gray-400 mb-1">Cortes Horiz. (Columnas)</label>
                        <input
                          type="number"
                          min={1}
                          max={32}
                          value={cols}
                          onChange={(e) => {
                            const nextCols = Math.max(1, Math.min(32, parseInt(e.target.value, 10) || 1));
                            setCols(nextCols);
                            setMaxCuts(nextCols * rows);
                          }}
                          className="w-full bg-[#0d0f14] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-gray-400 mb-1">Cortes Vert. (Filas)</label>
                        <input
                          type="number"
                          min={1}
                          max={32}
                          value={rows}
                          onChange={(e) => {
                            const nextRows = Math.max(1, Math.min(32, parseInt(e.target.value, 10) || 1));
                            setRows(nextRows);
                            setMaxCuts(cols * nextRows);
                          }}
                          className="w-full bg-[#0d0f14] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-gray-400 mb-1">Cantidad de cortes (Max)</label>
                        <input
                          type="number"
                          min={1}
                          max={totalCells}
                          value={effectiveCutLimit}
                          onChange={(e) => setMaxCuts(Math.max(1, Math.min(totalCells, parseInt(e.target.value, 10) || 1)))}
                          className="w-full bg-[#0d0f14] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-gray-400 mb-1">Velocidad (ms/cuadro)</label>
                        <input
                          type="number"
                          min={20}
                          max={2000}
                          step={10}
                          value={frameDurationMs}
                          onChange={(e) => setFrameDurationMs(Math.max(20, parseInt(e.target.value, 10) || 100))}
                          className="w-full bg-[#0d0f14] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] text-gray-400 mb-1">Nombre de la animación</label>
                      <input
                        type="text"
                        value={animName}
                        onChange={(e) => setAnimName(e.target.value)}
                        placeholder="Ej: Caminar_Heroe"
                        className="w-full bg-[#0d0f14] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <label className="flex items-center gap-2 text-[11px] text-gray-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={skipEmpty}
                          onChange={(e) => setSkipEmpty(e.target.checked)}
                          className="rounded border-gray-600 bg-gray-900 text-cyan-500"
                        />
                        Omitir cuadros vacíos
                      </label>
                      <label className="flex items-center gap-2 text-[11px] text-gray-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={loop}
                          onChange={(e) => setLoop(e.target.checked)}
                          className="rounded border-gray-600 bg-gray-900 text-cyan-500"
                        />
                        Bucle (Loop)
                      </label>
                    </div>
                  </div>

                  {/* Animated Frame Preview */}
                  <div className="bg-[#171a23] border border-white/[0.08] rounded-xl p-3 flex items-center gap-3">
                    <div className="w-16 h-16 rounded-lg bg-[#0d0f14] border border-white/[0.08] flex items-center justify-center shrink-0 overflow-hidden">
                      {activePreviewFrame ? (
                        <img
                          src={activePreviewFrame.dataUrl}
                          alt="Frame preview"
                          className="max-w-full max-h-full object-contain"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      ) : (
                        <span className="text-[10px] text-gray-500">Sin cuadros</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-white flex items-center justify-between">
                        <span>Vista Previa</span>
                        <button
                          type="button"
                          onClick={() => setIsPlayingPreview(v => !v)}
                          className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10px] flex items-center gap-1 text-gray-200"
                        >
                          {isPlayingPreview ? <><Pause size={10} /> Pausar</> : <><Play size={10} /> Reproducir</>}
                        </button>
                      </div>
                      <p className="text-[10px] text-gray-400 mt-1">
                        Cuadro {extractedFrames.length > 0 ? (previewFrameIdx % extractedFrames.length) + 1 : 0} de {extractedFrames.length} · Se guardarán los cuadros en Recursos y la animación lista para usar.
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <div className="bg-[#171a23] border border-white/[0.08] rounded-xl p-4 text-xs text-gray-300 space-y-2">
                  <div className="font-bold text-white flex items-center gap-1.5">
                    <Sparkles size={14} className="text-indigo-400" /> Subida directa
                  </div>
                  <p className="text-[11px] text-gray-400 leading-relaxed">
                    La imagen se comprimirá y agregará como un solo recurso al proyecto sin recortarla.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#171a23] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-gray-300 hover:text-white hover:bg-white/[0.06]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isProcessing || (mode === 'spritesheet' && extractedFrames.length === 0)}
            onClick={handleConfirm}
            className="px-4 py-1.5 rounded-lg text-xs font-bold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white flex items-center gap-1.5 shadow-lg shadow-cyan-500/20"
          >
            <Check size={14} />
            {isProcessing
              ? 'Procesando...'
              : mode === 'spritesheet'
                ? `Cortar y Crear (${extractedFrames.length} cuadros)`
                : 'Subir Imagen'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SpritesheetModal;
