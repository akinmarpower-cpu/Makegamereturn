import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { ProjectData } from '../types';
import {
  generateGameHTML,
  compressProjectAssets,
  generateGameZIP,
  applyExportDimensionFilter,
  getSceneDimension,
  measureProjectMediaStats,
  type ExportDimensionMode,
  type CompressionPreset,
  type MediaCompressionConfig,
} from '../services/exportService';
import { useLanguage } from '../LanguageContext';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Download,
  FileCode2,
  FolderArchive,
  FileJson,
  FolderOutput,
  Copy,
  Eye,
  Link2,
  SlidersHorizontal,
  Image as ImageIcon,
  Music,
  Video,
  Zap,
  Check,
  Sparkles,
  ExternalLink,
  Lightbulb,
  ArrowLeft,
  Box,
} from 'lucide-react';

interface ExportModalProps {
  onClose: () => void;
  projectData?: ProjectData | null;
  initialShowCode?: boolean;
  onApplyOptimizedProjectData?: (optimizedData: ProjectData) => void;
}

const TURTLE_COMPILER_URL = 'https://turtle-forge-1--68lbstae.preview.emergentagent.com/';
const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export const ExportModal: React.FC<ExportModalProps> = ({
  onClose,
  projectData,
  initialShowCode = false,
  onApplyOptimizedProjectData,
}) => {
  const { t } = useLanguage();
  const [showCode, setShowCode] = useState(initialShowCode);
  const [viewType, setViewType] = useState<'HTML' | 'JSON'>('HTML');
  const [dimensionMode, setDimensionMode] = useState<ExportDimensionMode>('all');
  const [skipStartScreen, setSkipStartScreen] = useState<boolean>(true);
  const [joystickEnabled, setJoystickEnabled] = useState<boolean>(() => Boolean(projectData?.joystick?.enabled));
  const [exportFileName, setExportFileName] = useState(() => {
    if (projectData && projectData.scenes && projectData.scenes.length > 0) {
      return projectData.scenes[0].name.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    }
    return 'mi_juego';
  });

  // Media compression controls
  const [compressionPreset, setCompressionPreset] = useState<CompressionPreset>('balanced');
  const [compressImages, setCompressImages] = useState(true);
  const [compressAudio, setCompressAudio] = useState(true);
  const [compressVideo, setCompressVideo] = useState(true);
  const [compressModels3D, setCompressModels3D] = useState(true);
  const [appliedToProject, setAppliedToProject] = useState(false);

  const [isOptimizing, setIsOptimizing] = useState(false);
  const [optimizationProgress, setOptimizationProgress] = useState('');
  const [optimizationRatio, setOptimizationRatio] = useState(0);
  const [optimizedProjectData, setOptimizedProjectData] = useState<ProjectData | null>(null);
  const [optimizationStats, setOptimizationStats] = useState<{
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
    durationMs: number;
  } | null>(null);
  const [generatedCode, setGeneratedCode] = useState('');
  const threeVendorCacheRef = useRef<string | null>(null);

  const [customConfirm, setCustomConfirm] = useState<{
    title?: string;
    message: string;
    confirmText: string;
    cancelText: string;
    onConfirm: () => void;
  } | null>(null);

  const [customAlert, setCustomAlert] = useState<{
    title?: string;
    message: string;
  } | null>(null);

  const scenesList = projectData?.scenes || [];
  const scenes2DCount = scenesList.filter((s) => getSceneDimension(s) === '2d').length;
  const scenes3DCount = scenesList.filter((s) => getSceneDimension(s) === '3d').length;

  const compressionConfig: MediaCompressionConfig = useMemo(
    () => ({
      preset: compressionPreset,
      compressImages,
      compressAudio,
      compressVideo,
      compressModels3D,
    }),
    [compressionPreset, compressImages, compressAudio, compressVideo, compressModels3D]
  );

  // Invalidate cached optimized preview when project or compression settings change
  useEffect(() => {
    setOptimizedProjectData(null);
    setOptimizationStats(null);
    setAppliedToProject(false);
  }, [projectData, compressionPreset, compressImages, compressAudio, compressVideo, compressModels3D]);

  const rawMediaStats = useMemo(() => measureProjectMediaStats(projectData), [projectData]);

  const formatBytesCompact = (bytes: number): string => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
  };

  const getEffectiveProjectData = useCallback((): ProjectData | null => {
    if (!projectData) return null;
    if (!projectData.joystick) return projectData;
    return {
      ...projectData,
      joystick: {
        ...projectData.joystick,
        enabled: joystickEnabled,
      },
    };
  }, [projectData, joystickEnabled]);

  const fetchLocalThreeVendorScript = useCallback(async (filtered: ProjectData | null): Promise<string | undefined> => {
    if (!filtered) return undefined;
    const needs3D = Boolean(filtered.scenes?.some((s) => getSceneDimension(s) === '3d'));
    if (!needs3D) return undefined;
    if (threeVendorCacheRef.current) return threeVendorCacheRef.current;
    try {
      const resp = await fetch('/api/vendor/three-bundle.js');
      if (resp.ok) {
        const code = await resp.text();
        if (code && code.length > 1000) {
          threeVendorCacheRef.current = code;
          return code;
        }
      }
    } catch {
      // Fallback to CDN importmap if offline vendor bundle fetch fails
    }
    return undefined;
  }, []);

  const getOptimizedData = async (forceRefresh = false): Promise<ProjectData | null> => {
    const baseData = getEffectiveProjectData();
    if (!baseData) return null;
    if (optimizedProjectData && !forceRefresh) {
      return {
        ...optimizedProjectData,
        joystick: baseData.joystick,
      };
    }

    const startedAt = performance.now();
    setIsOptimizing(true);
    setOptimizationRatio(0.08);
    setOptimizationProgress('Analizando imágenes, audios, videos y modelos 3D...');
    try {
      const beforeStats = measureProjectMediaStats(baseData);
      const beforeBytes = beforeStats.totalProjectBytes || JSON.stringify(baseData).length;
      const optimized = await compressProjectAssets(
        baseData,
        (msg, ratio) => {
          setOptimizationProgress(msg);
          if (typeof ratio === 'number' && !Number.isNaN(ratio)) {
            setOptimizationRatio(Math.max(0.08, Math.min(1, ratio)));
          }
        },
        compressionConfig
      );
      const leanFiltered = applyExportDimensionFilter(optimized, { dimensionMode: 'all' });
      const afterStats = measureProjectMediaStats(leanFiltered);
      const afterBytes = afterStats.totalProjectBytes || JSON.stringify(leanFiltered).length;
      const savedPct =
        beforeBytes > 0 ? Math.max(0, Math.round(((beforeBytes - afterBytes) / beforeBytes) * 100)) : 0;

      setOptimizationStats({
        beforeBytes,
        afterBytes,
        imageBeforeBytes: beforeStats.imageBytes,
        imageAfterBytes: afterStats.imageBytes,
        audioBeforeBytes: beforeStats.audioBytes,
        audioAfterBytes: afterStats.audioBytes,
        videoBeforeBytes: beforeStats.videoBytes,
        videoAfterBytes: afterStats.videoBytes,
        model3DBeforeBytes: beforeStats.model3DBytes,
        model3DAfterBytes: afterStats.model3DBytes,
        savedPct,
        durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      });
      setOptimizedProjectData(optimized);
      return optimized;
    } catch (err) {
      console.error('Asset optimization failed:', err);
      return baseData;
    } finally {
      setIsOptimizing(false);
    }
  };

  useEffect(() => {
    if (initialShowCode && projectData) {
      getOptimizedData().then((optimized) => {
        if (optimized) {
          const networkServerUrl = typeof window !== 'undefined' ? window.location.origin : '';
          setGeneratedCode(generateGameHTML(optimized, skipStartScreen, { dimensionMode, skipStartScreen, networkServerUrl }));
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialShowCode, projectData, dimensionMode, skipStartScreen]);

  const triggerStandardDownload = (content: string | Blob, filename: string, mimeType: string, closeModal = true) => {
    const blob = typeof content !== 'string' ? content : new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
    if (closeModal) onClose();
  };

  const handleExport = async (platform: string) => {
    let extension = '.html';
    let mimeType = 'text/html';
    let content: string | Blob = '';

    if (platform === 'HTML5') {
      const dataToUse = await getOptimizedData();
      if (!dataToUse) {
        setCustomAlert({
          title: 'Sin Datos',
          message: t('export.noData') || 'No hay datos del proyecto',
        });
        return;
      }
      const filtered = applyExportDimensionFilter(dataToUse, { dimensionMode });
      const threeVendorScript = await fetchLocalThreeVendorScript(filtered);
      const networkServerUrl = typeof window !== 'undefined' ? window.location.origin : '';
      content = generateGameHTML(dataToUse, skipStartScreen, {
        dimensionMode,
        skipStartScreen,
        networkServerUrl,
        threeVendorScript,
      });
      if (!content) {
        setCustomAlert({
          title: 'Sin Datos',
          message: t('export.noData') || 'No hay datos del proyecto',
        });
        return;
      }
      extension = '.html';
      mimeType = 'text/html';
    } else if (platform === 'JSON') {
      const dataToUse = await getOptimizedData();
      if (!dataToUse) return;
      const filtered = applyExportDimensionFilter(dataToUse, { dimensionMode });
      content = JSON.stringify(filtered);
      extension = '.json';
      mimeType = 'application/json';
    }

    const baseName = exportFileName.trim() || 'juego';
    const finalFilename = baseName.toLowerCase().endsWith(extension) ? baseName : baseName + extension;

    if ('showSaveFilePicker' in window) {
      try {
        const handle = await (window as any).showSaveFilePicker({
          suggestedName: finalFilename,
          types: [
            {
              description: platform === 'JSON' ? 'JSON Project File' : 'HTML5 Game File',
              accept: { [mimeType]: [extension] },
            },
          ],
        });
        const writable = await handle.createWritable();
        const blobContent = typeof content !== 'string' ? content : new Blob([content], { type: mimeType });
        await writable.write(blobContent);
        await writable.close();
        onClose();
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setCustomConfirm({
          title: 'Selector bloqueado',
          message:
            'El navegador bloquea el selector de archivos dentro del visor por seguridad.\n\nPara elegir carpeta en tu PC abre la app en una pestaña nueva, o descárgalo directamente en "Descargas" ahora.',
          confirmText: 'Descargar ahora',
          cancelText: 'Cancelar',
          onConfirm: () => triggerStandardDownload(content, finalFilename, mimeType),
        });
        return;
      }
    } else {
      triggerStandardDownload(content, finalFilename, mimeType);
    }
  };

  const handleExportBoth = async () => {
    const dataToUse = await getOptimizedData();
    if (!dataToUse) {
      setCustomAlert({
        title: 'Sin Datos',
        message: t('export.noData') || 'No hay datos del proyecto',
      });
      return;
    }
    const filtered = applyExportDimensionFilter(dataToUse, { dimensionMode });
    const threeVendorScript = await fetchLocalThreeVendorScript(filtered);
    const networkServerUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const htmlContent = generateGameHTML(dataToUse, skipStartScreen, {
      dimensionMode,
      skipStartScreen,
      networkServerUrl,
      threeVendorScript,
    });
    if (!htmlContent) {
      setCustomAlert({
        title: 'Sin Datos',
        message: t('export.noData') || 'No hay datos del proyecto',
      });
      return;
    }
    const jsonContent = JSON.stringify(filtered);

    const baseName = exportFileName.trim() || 'juego';
    const htmlFilename = baseName.toLowerCase().endsWith('.html') ? baseName : baseName + '.html';
    const jsonFilename = baseName.toLowerCase().endsWith('.json') ? baseName : baseName + '.json';

    const triggerBothDownloadsFallback = () => {
      const htmlBlob = new Blob([htmlContent], { type: 'text/html' });
      const htmlUrl = URL.createObjectURL(htmlBlob);
      const aHtml = document.createElement('a');
      aHtml.href = htmlUrl;
      aHtml.download = htmlFilename;
      document.body.appendChild(aHtml);
      aHtml.click();

      setTimeout(() => {
        document.body.removeChild(aHtml);
        URL.revokeObjectURL(htmlUrl);

        if (jsonContent) {
          const jsonBlob = new Blob([jsonContent], { type: 'application/json' });
          const jsonUrl = URL.createObjectURL(jsonBlob);
          const aJson = document.createElement('a');
          aJson.href = jsonUrl;
          aJson.download = jsonFilename;
          document.body.appendChild(aJson);
          aJson.click();

          setTimeout(() => {
            document.body.removeChild(aJson);
            URL.revokeObjectURL(jsonUrl);
          }, 100);
        }
      }, 150);
      onClose();
    };

    if ('showDirectoryPicker' in window) {
      try {
        const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });

        const htmlFileHandle = await dirHandle.getFileHandle(htmlFilename, { create: true });
        const htmlWritable = await htmlFileHandle.createWritable();
        await htmlWritable.write(new Blob([htmlContent], { type: 'text/html' }));
        await htmlWritable.close();

        if (jsonContent) {
          const jsonFileHandle = await dirHandle.getFileHandle(jsonFilename, { create: true });
          const jsonWritable = await jsonFileHandle.createWritable();
          await jsonWritable.write(new Blob([jsonContent], { type: 'application/json' }));
          await jsonWritable.close();
        }

        setCustomAlert({
          title: 'Guardado con éxito',
          message: 'Los archivos HTML5 y JSON se guardaron correctamente en la carpeta seleccionada.',
        });
        onClose();
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setCustomConfirm({
          title: 'Selector de carpeta bloqueado',
          message:
            'El navegador bloquea el selector de carpetas en el visor integrado.\n\n¿Quieres descargar ambos archivos directamente a tu carpeta de Descargas?',
          confirmText: 'Descargar ambos',
          cancelText: 'Cancelar',
          onConfirm: triggerBothDownloadsFallback,
        });
        return;
      }
    } else {
      triggerBothDownloadsFallback();
    }
  };

  const handleExportZip = async () => {
    const optimizedData = await getOptimizedData();
    if (!optimizedData) return;
    setIsOptimizing(true);
    setOptimizationRatio(0.4);
    setOptimizationProgress('Empaquetando paquete ZIP optimizado...');
    try {
      const filtered = applyExportDimensionFilter(optimizedData, { dimensionMode });
      const threeVendorScript = await fetchLocalThreeVendorScript(filtered);
      const zipBlob = await generateGameZIP(
        optimizedData,
        (msg, ratio) => {
          setOptimizationProgress(msg);
          if (typeof ratio === 'number') setOptimizationRatio(Math.max(0.4, ratio));
        },
        {
          dimensionMode,
          skipStartScreen,
          useLocalThreeVendor: Boolean(threeVendorScript),
          threeVendorScript,
          alreadyOptimized: true,
          compression: compressionConfig,
          networkServerUrl: typeof window !== 'undefined' ? window.location.origin : '',
        }
      );
      const baseName = exportFileName.trim() || 'mi_juego';
      const finalFilename = baseName.toLowerCase().endsWith('.zip') ? baseName : `${baseName}.zip`;

      triggerStandardDownload(zipBlob, finalFilename, 'application/zip');
    } catch (err) {
      console.error('Error al exportar ZIP:', err);
      setCustomAlert({
        title: 'Error de Exportación ZIP',
        message: 'Ocurrió un fallo al empaquetar los archivos multimedia en el archivo ZIP. Inténtalo nuevamente.',
      });
    } finally {
      setIsOptimizing(false);
    }
  };

  const handleCopyUrl = async () => {
    const optimizedData = await getOptimizedData();
    if (!optimizedData) return;
    const filtered = applyExportDimensionFilter(optimizedData, { dimensionMode });
    const content = JSON.stringify(filtered);
    const mimeType = 'application/json';

    try {
      const base64Data = btoa(unescape(encodeURIComponent(content)));
      const dataUrl = `data:${mimeType};charset=utf-8;base64,${base64Data}`;

      await navigator.clipboard.writeText(dataUrl);

      setCustomAlert({
        title: 'URL Copiada al Portapapeles',
        message: `Se ha copiado la URL Data del JSON optimizado (${formatBytesCompact(content.length)}).`,
      });
    } catch (err) {
      console.error('Error copying URL:', err);
      setCustomAlert({
        title: 'Error al Copiar URL',
        message: 'No se pudo copiar la URL al portapapeles.',
      });
    }
  };

  const handleViewJsonCode = async () => {
    const optimizedData = await getOptimizedData();
    if (!optimizedData) return;
    const filtered = applyExportDimensionFilter(optimizedData, { dimensionMode });
    const compact = JSON.stringify(filtered);
    setGeneratedCode(compact.length > 200000 ? compact : JSON.stringify(filtered, null, 2));
    setViewType('JSON');
    setShowCode(true);
  };

  const handleApplyCompressionToProject = () => {
    if (!optimizedProjectData || !onApplyOptimizedProjectData) return;
    onApplyOptimizedProjectData(optimizedProjectData);
    setAppliedToProject(true);
  };

  const presetOptions: { id: CompressionPreset; label: string; desc: string }[] = [
    { id: 'balanced', label: 'Equilibrado', desc: 'Audio 32k MP3 · WebP 1024px' },
    { id: 'ultra', label: 'Máxima Compresión', desc: 'Más rápido y ultra ligero' },
    { id: 'quality', label: 'Alta Calidad', desc: 'Mayor fidelidad multimedia' },
  ];

  const hasMediaToCompress =
    rawMediaStats.imageCount + rawMediaStats.audioCount + rawMediaStats.videoCount + rawMediaStats.model3DCount > 0;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-5"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        transition={{ duration: 0.26, ease: EASE_OUT }}
        className="bg-[#111319] rounded-2xl shadow-[0_30px_90px_-15px_rgba(0,0,0,0.85)] w-full max-w-3xl flex flex-col border border-white/[0.1] max-h-[92vh] relative overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Optimizing Overlay */}
        <AnimatePresence>
          {isOptimizing && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-[#090a0f]/95 backdrop-blur-md flex flex-col items-center justify-center z-50 p-6 text-center"
            >
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ repeat: Infinity, duration: 1.4, ease: 'linear' }}
                className="w-12 h-12 rounded-2xl border-2 border-indigo-500/20 border-t-indigo-400 mb-5"
              />
              <h3 className="font-display text-lg font-bold text-white mb-1.5">
                Comprimiendo y Optimizando Multimedia
              </h3>
              <p className="text-xs text-gray-300 font-mono max-w-md mb-4 truncate">
                {optimizationProgress}
              </p>
              <div className="w-64 h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
                <motion.div
                  className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 rounded-full"
                  initial={{ scaleX: 0.08 }}
                  animate={{ scaleX: Math.max(0.08, Math.min(1, optimizationRatio)) }}
                  transition={{ duration: 0.2 }}
                  style={{ transformOrigin: 'left' }}
                />
              </div>
              <span className="text-[11px] font-mono text-gray-400 mt-2 tabular-nums">
                {Math.round(optimizationRatio * 100)}%
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Modal Header */}
        <header className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08] bg-[#141720]/80 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Download size={18} />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-white leading-tight">
                {showCode
                  ? viewType === 'HTML'
                    ? t('export.codeTitle') || 'Código HTML5 Generado'
                    : 'Datos JSON del Proyecto'
                  : t('export.title') || 'Exportar y Optimizar Juego'}
              </h2>
              <p className="text-[11px] text-gray-400">
                Compila, comprime multimedia y empaqueta tu proyecto listo para publicar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-white hover:bg-white/[0.06] rounded-xl transition-colors cursor-pointer"
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </header>

        {/* Main Body */}
        <main className="p-5 sm:p-6 space-y-5 overflow-y-auto custom-scrollbar">
          {showCode ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="space-y-4"
            >
              <div className="flex flex-wrap justify-between items-center gap-3 bg-[#171a23] p-3.5 rounded-xl border border-white/[0.08]">
                <p className="text-gray-300 text-xs">
                  {viewType === 'HTML'
                    ? t('export.codeDescription') || 'Código HTML5 autónomo optimizado:'
                    : 'Configuración JSON optimizada de tu proyecto:'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(generatedCode);
                    setCustomAlert({
                      title: 'Copiado con éxito',
                      message: t('export.codeCopied') || 'El código se ha copiado al portapapeles.',
                    });
                  }}
                  className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                >
                  <Copy size={13} />
                  <span>{t('export.copyCode') || 'Copiar'}</span>
                </button>
              </div>
              <pre className="bg-[#090a0f] p-4 rounded-xl overflow-x-auto text-xs font-mono text-indigo-200 border border-white/[0.08] max-h-[48vh] custom-scrollbar select-text">
                {generatedCode}
              </pre>
              <button
                type="button"
                onClick={() => setShowCode(false)}
                className="w-full py-2.5 bg-[#171a23] hover:bg-[#1e222d] border border-white/[0.08] text-gray-200 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>{t('export.backToOptions') || 'Volver a opciones de exportación'}</span>
              </button>
            </motion.div>
          ) : (
            <>
              {/* Top Row: Filename + Dimension Switcher */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#171a23] p-4 rounded-xl border border-white/[0.08] space-y-2">
                  <label className="text-[11px] font-semibold text-gray-300 block">
                    Nombre del archivo
                  </label>
                  <div className="flex gap-2 items-center">
                    <input
                      type="text"
                      value={exportFileName}
                      onChange={(e) => setExportFileName(e.target.value.replace(/[^a-zA-Z0-9_-]/g, '_'))}
                      placeholder="mi_juego"
                      className="bg-[#0d0f15] border border-white/[0.09] focus:border-indigo-500 rounded-lg px-3 py-2 text-xs text-gray-100 outline-none w-full font-mono"
                    />
                    <span className="text-[11px] font-mono text-gray-400 bg-[#0d0f15] px-2.5 py-2 rounded-lg border border-white/[0.08] shrink-0">
                      .html / .zip
                    </span>
                  </div>
                </div>

                <div className="bg-[#171a23] p-4 rounded-xl border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-gray-300">
                      Escenas a exportar
                    </label>
                    <span className="text-[11px] text-gray-400 font-mono tabular-nums">
                      {scenes2DCount} 2D · {scenes3DCount} 3D
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 bg-[#0d0f15] p-1 rounded-xl border border-white/[0.07]">
                    <button
                      type="button"
                      data-testid="export-dim-all"
                      onClick={() => setDimensionMode('all')}
                      className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        dimensionMode === 'all'
                          ? 'bg-indigo-600 text-white'
                          : 'text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      Todas ({scenesList.length})
                    </button>
                    <button
                      type="button"
                      data-testid="export-dim-2d"
                      onClick={() => setDimensionMode('2d')}
                      className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        dimensionMode === '2d'
                          ? 'bg-cyan-600 text-white'
                          : 'text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      Escenas 2D ({scenes2DCount})
                    </button>
                    <button
                      type="button"
                      data-testid="export-dim-3d"
                      onClick={() => setDimensionMode('3d')}
                      className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        dimensionMode === '3d'
                          ? 'bg-emerald-600 text-white'
                          : 'text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      Escenas 3D ({scenes3DCount})
                    </button>
                  </div>
                </div>
              </div>

              {/* Media Compression Optimizer Panel */}
              <section className="bg-[#171a23] p-4 sm:p-5 rounded-2xl border border-indigo-500/25 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
                      <SlidersHorizontal size={15} />
                    </div>
                    <div>
                      <h3 className="font-display text-sm font-bold text-white">
                        Compresor Rápido de Medios
                      </h3>
                      <p className="text-[11px] text-gray-400">
                        Optimiza imágenes, audios, videos y modelos 3D para acelerar compilación y reducir peso final
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => getOptimizedData(true)}
                      disabled={isOptimizing}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Zap size={13} />
                      <span>{optimizedProjectData ? 'Recomprimir' : 'Comprimir Medios'}</span>
                    </button>

                    {optimizedProjectData && onApplyOptimizedProjectData && (
                      <button
                        type="button"
                        onClick={handleApplyCompressionToProject}
                        disabled={appliedToProject}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer border ${
                          appliedToProject
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : 'bg-[#1e222d] hover:bg-[#272c3a] border-white/[0.1] text-gray-200'
                        }`}
                        title="Guarda los medios comprimidos en tu proyecto para que futuras exportaciones sean instantáneas"
                      >
                        <Check size={13} />
                        <span>{appliedToProject ? 'Aplicado al proyecto' : 'Guardar en proyecto'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Preset Picker */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {presetOptions.map((opt) => {
                    const active = compressionPreset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCompressionPreset(opt.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-indigo-600/15 border-indigo-500/60 text-white'
                            : 'bg-[#111319] border-white/[0.07] text-gray-400 hover:border-white/[0.16] hover:text-gray-200'
                        }`}
                      >
                        <div className="text-xs font-semibold flex items-center justify-between">
                          <span>{opt.label}</span>
                          {active && <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />}
                        </div>
                        <div className="text-[10px] text-gray-400 mt-0.5">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Per-Media Category Toggles & Live Size Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCompressImages((v) => !v)}
                    className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      compressImages
                        ? 'bg-[#111319] border-cyan-500/35 text-gray-100'
                        : 'bg-[#111319]/60 border-white/[0.06] text-gray-500'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <ImageIcon size={14} className={compressImages ? 'text-cyan-400 shrink-0' : 'text-gray-600 shrink-0'} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">Imágenes ({rawMediaStats.imageCount})</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          {optimizationStats && optimizationStats.imageBeforeBytes !== optimizationStats.imageAfterBytes
                            ? `${formatBytesCompact(optimizationStats.imageBeforeBytes)} → ${formatBytesCompact(optimizationStats.imageAfterBytes)}`
                            : formatBytesCompact(rawMediaStats.imageBytes)}
                        </div>
                      </div>
                    </div>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${compressImages ? 'bg-cyan-500/15 text-cyan-300' : 'bg-white/5 text-gray-500'}`}>
                      {compressImages ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCompressAudio((v) => !v)}
                    className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      compressAudio
                        ? 'bg-[#111319] border-emerald-500/35 text-gray-100'
                        : 'bg-[#111319]/60 border-white/[0.06] text-gray-500'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Music size={14} className={compressAudio ? 'text-emerald-400 shrink-0' : 'text-gray-600 shrink-0'} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">Audios ({rawMediaStats.audioCount})</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          {optimizationStats && optimizationStats.audioBeforeBytes !== optimizationStats.audioAfterBytes
                            ? `${formatBytesCompact(optimizationStats.audioBeforeBytes)} → ${formatBytesCompact(optimizationStats.audioAfterBytes)}`
                            : formatBytesCompact(rawMediaStats.audioBytes)}
                        </div>
                      </div>
                    </div>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${compressAudio ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-gray-500'}`}>
                      {compressAudio ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCompressVideo((v) => !v)}
                    className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      compressVideo
                        ? 'bg-[#111319] border-indigo-500/35 text-gray-100'
                        : 'bg-[#111319]/60 border-white/[0.06] text-gray-500'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Video size={14} className={compressVideo ? 'text-indigo-400 shrink-0' : 'text-gray-600 shrink-0'} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">Videos ({rawMediaStats.videoCount})</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          {optimizationStats && optimizationStats.videoBeforeBytes !== optimizationStats.videoAfterBytes
                            ? `${formatBytesCompact(optimizationStats.videoBeforeBytes)} → ${formatBytesCompact(optimizationStats.videoAfterBytes)}`
                            : formatBytesCompact(rawMediaStats.videoBytes)}
                        </div>
                      </div>
                    </div>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${compressVideo ? 'bg-indigo-500/15 text-indigo-300' : 'bg-white/5 text-gray-500'}`}>
                      {compressVideo ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="export-compress-models3d-toggle"
                    onClick={() => setCompressModels3D((v) => !v)}
                    className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      compressModels3D
                        ? 'bg-[#111319] border-amber-500/35 text-gray-100'
                        : 'bg-[#111319]/60 border-white/[0.06] text-gray-500'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Box size={14} className={compressModels3D ? 'text-amber-400 shrink-0' : 'text-gray-600 shrink-0'} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">Modelos 3D ({rawMediaStats.model3DCount})</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          {optimizationStats && optimizationStats.model3DBeforeBytes !== optimizationStats.model3DAfterBytes
                            ? `${formatBytesCompact(optimizationStats.model3DBeforeBytes)} → ${formatBytesCompact(optimizationStats.model3DAfterBytes)}`
                            : formatBytesCompact(rawMediaStats.model3DBytes)}
                        </div>
                      </div>
                    </div>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${compressModels3D ? 'bg-amber-500/15 text-amber-300' : 'bg-white/5 text-gray-500'}`}>
                      {compressModels3D ? 'ON' : 'OFF'}
                    </span>
                  </button>
                </div>

                {/* Live Savings Summary */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-gray-400 border-t border-white/[0.06]">
                  <span className="tabular-nums">
                    Peso actual del proyecto:{' '}
                    <strong className="text-gray-200 font-mono">
                      {formatBytesCompact(rawMediaStats.totalProjectBytes)}
                    </strong>
                    {!hasMediaToCompress && ' · Sin multimedia pesado'}
                  </span>
                  {optimizationStats && (
                    <span className="font-mono text-xs text-emerald-300 tabular-nums inline-flex items-center gap-1.5">
                      <Sparkles size={12} />
                      {formatBytesCompact(optimizationStats.beforeBytes)} → {formatBytesCompact(optimizationStats.afterBytes)}
                      {optimizationStats.savedPct > 0 ? ` (-${optimizationStats.savedPct}%)` : ' (Ya óptimo)'}
                      <span className="text-gray-500">· {optimizationStats.durationMs}ms</span>
                    </span>
                  )}
                </div>
              </section>

              {/* Runtime Options Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-[#171a23] p-3.5 rounded-xl border border-white/[0.08] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-white block">Inicio directo en HTML / ZIP</span>
                    <span className="text-[11px] text-gray-400 block truncate">
                      {skipStartScreen ? 'Arranca directo sin portada' : 'Muestra pantalla previa de JUGAR'}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="export-skip-startscreen-toggle"
                    onClick={() => setSkipStartScreen((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors border whitespace-nowrap shrink-0 cursor-pointer ${
                      skipStartScreen
                        ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                        : 'bg-[#111319] border-white/[0.1] text-gray-400'
                    }`}
                  >
                    {skipStartScreen ? 'Directo' : 'Con Pantalla'}
                  </button>
                </div>

                {projectData?.joystick && (
                  <div className="bg-[#171a23] p-3.5 rounded-xl border border-white/[0.08] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-white block">Joystick Táctil</span>
                      <span className="text-[11px] text-gray-400 block truncate">
                        Controles virtuales en móvil y tablet
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (projectData.joystick) {
                          const nextVal = !joystickEnabled;
                          projectData.joystick.enabled = nextVal;
                          setJoystickEnabled(nextVal);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors border whitespace-nowrap shrink-0 cursor-pointer ${
                        joystickEnabled
                          ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300'
                          : 'bg-[#111319] border-white/[0.1] text-gray-400'
                      }`}
                    >
                      {joystickEnabled ? 'Activado' : 'Desactivado'}
                    </button>
                  </div>
                )}
              </div>

              {/* Export Format Targets */}
              <div className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 px-0.5">
                  Formatos de Exportación
                </div>

                {/* HTML5 */}
                <div className="p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#171a23] border border-white/[0.08] hover:border-indigo-500/35 transition-colors">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-center text-indigo-400 shrink-0">
                      <FileCode2 size={18} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-white">HTML5 (Archivo Único)</h4>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {t('export.webDescription') || 'Juego completo en un único archivo .html listo para cualquier navegador.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleExport('HTML5')}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Exportar HTML
                  </button>
                </div>

                {/* ZIP */}
                <div className="p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#171a23] border border-white/[0.08] hover:border-emerald-500/35 transition-colors">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                      <FolderArchive size={18} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-white">Paquete ZIP Optimizado (Web / itch.io)</h4>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Archivo .ZIP con audios, videos e imágenes binarias en assets/ listo para Netlify, itch.io o GitHub Pages.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportZip}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Exportar ZIP
                  </button>
                </div>

                {/* JSON */}
                <div className="p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#171a23] border border-white/[0.08] hover:border-cyan-500/35 transition-colors">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-cyan-500/12 border border-cyan-500/25 flex items-center justify-center text-cyan-400 shrink-0">
                      <FileJson size={18} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-white">{t('export.jsonTitle') || 'Proyecto JSON'}</h4>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {t('export.jsonDescription') || 'Respaldo editable comprimido para compartir o reimportar.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111319] hover:bg-[#1e222d] text-emerald-300 text-xs font-semibold border border-white/[0.09] whitespace-nowrap cursor-pointer"
                    >
                      <Link2 size={13} />
                      <span>Copiar URL</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleViewJsonCode}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111319] hover:bg-[#1e222d] text-gray-200 text-xs font-semibold border border-white/[0.09] whitespace-nowrap cursor-pointer"
                    >
                      <Eye size={13} />
                      <span>Ver JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport('JSON')}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Exportar JSON
                    </button>
                  </div>
                </div>

                {/* Both in folder */}
                <div className="p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#171a23] border border-white/[0.08] hover:border-indigo-500/35 transition-colors">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/12 border border-amber-500/25 flex items-center justify-center text-amber-400 shrink-0">
                      <FolderOutput size={18} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-white">Guardar Ambos en Carpeta (HTML + JSON)</h4>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Guarda simultáneamente el juego ejecutable HTML5 y su respaldo JSON.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportBoth}
                    className="px-4 py-2 rounded-xl bg-[#1e222d] hover:bg-[#272c3a] text-white text-xs font-semibold border border-white/[0.1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Exportar Ambos
                  </button>
                </div>
              </div>

              {/* Turtle Compiler APK & EXE */}
              <div
                data-testid="turtle-compiler-card"
                className="p-4 rounded-2xl bg-emerald-950/20 border border-emerald-500/25 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-[220px]">
                    <h4 className="font-display font-bold text-white text-sm flex items-center gap-2">
                      <span>🐢</span> Exportar a APK (Android) y EXE (Windows) con Turtle Compiler
                    </h4>
                    <p className="text-xs text-gray-300 leading-relaxed">
                      Exporta primero en <strong className="text-indigo-300">HTML5</strong> o{' '}
                      <strong className="text-emerald-300">ZIP</strong> y compílalo fácilmente a{' '}
                      <strong className="text-white">.APK</strong> y <strong className="text-white">.EXE</strong> desde{' '}
                      <strong className="text-emerald-300">Turtle Compiler</strong>.
                    </p>
                  </div>
                  <a
                    data-testid="turtle-compiler-link"
                    href={TURTLE_COMPILER_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>Abrir Turtle Compiler</span>
                    <ExternalLink size={13} />
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-2 bg-[#0d1214] border border-emerald-500/20 rounded-xl px-3 py-2">
                  <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                    URL Oficial:
                  </span>
                  <code className="text-[11px] font-mono text-emerald-200 truncate flex-1">
                    {TURTLE_COMPILER_URL}
                  </code>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(TURTLE_COMPILER_URL);
                        setCustomAlert({
                          title: 'URL Copiada',
                          message: `Se ha copiado el enlace:\n${TURTLE_COMPILER_URL}`,
                        });
                      } catch {
                        setCustomAlert({
                          title: 'Enlace Turtle Compiler',
                          message: TURTLE_COMPILER_URL,
                        });
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[11px] font-semibold border border-emerald-500/25 shrink-0 cursor-pointer"
                  >
                    Copiar URL
                  </button>
                </div>

                <div
                  data-testid="turtle-compiler-tip"
                  className="p-3 rounded-xl bg-amber-950/25 border border-amber-500/30 text-amber-100 text-xs leading-relaxed flex items-start gap-2.5"
                >
                  <Lightbulb size={15} className="text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-amber-300 text-[11px] font-semibold block mb-0.5">
                      Consejo importante
                    </strong>
                    <span>
                      Cuando se conecte al servidor del desarrollador podrás empezar con el proceso de compilación a APK o EXE. Esto puede tardar un poco, así que deberás tener paciencia.
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}
        </main>
      </motion.div>

      {/* Non-blocking confirmation overlay */}
      <AnimatePresence>
        {customConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[99999] p-4"
            onClick={() => setCustomConfirm(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="bg-[#171a23] rounded-2xl shadow-2xl p-6 max-w-md w-full border border-white/[0.1]"
              onClick={(e) => e.stopPropagation()}
            >
              {customConfirm.title && (
                <h3 className="font-display text-base font-bold text-white mb-2">
                  {customConfirm.title}
                </h3>
              )}
              <p className="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap mb-5">
                {customConfirm.message}
              </p>
              <div className="flex gap-2.5 justify-end">
                <button
                  type="button"
                  onClick={() => setCustomConfirm(null)}
                  className="px-4 py-2 bg-[#1e222d] hover:bg-[#272c3a] text-gray-300 text-xs font-semibold rounded-xl border border-white/[0.08] cursor-pointer"
                >
                  {customConfirm.cancelText}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const confirmAction = customConfirm.onConfirm;
                    setCustomConfirm(null);
                    confirmAction();
                  }}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  {customConfirm.confirmText}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Non-blocking alert overlay */}
      <AnimatePresence>
        {customAlert && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[99999] p-4"
            onClick={() => setCustomAlert(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="bg-[#171a23] rounded-2xl shadow-2xl p-6 max-w-md w-full border border-white/[0.1]"
              onClick={(e) => e.stopPropagation()}
            >
              {customAlert.title && (
                <h3 className="font-display text-base font-bold text-white mb-2">
                  {customAlert.title}
                </h3>
              )}
              <p className="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap mb-5">
                {customAlert.message}
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setCustomAlert(null)}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Entendido
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
