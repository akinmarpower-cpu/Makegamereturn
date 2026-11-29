import React, { useRef, useState } from 'react';
import {
  Play,
  Square,
  Save,
  Download,
  Code,
  ChevronLeft,
  Globe,
  Upload,
  Box,
  Sparkles,
  Shield,
  Undo2,
  Redo2,
} from 'lucide-react';
import { useLanguage } from '../LanguageContext';
import { Language } from '../translations';
import SmartCommandBar from './SmartCommandBar';
import type { Scene, GameObject, ProjectData } from '../types';
import { motion, AnimatePresence } from 'motion/react';

interface HeaderProps {
  onSave: () => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onExport: () => void;
  onViewCode: () => void;
  onReturnToStart: () => void;
  onImportProject: (e: React.ChangeEvent<HTMLInputElement>) => void;
  projectName: string;
  onUpdateProjectName: (newName: string) => void;
  projectIcon: string;
  onUpdateProjectIcon: (newIcon: string) => void;
  activeScene: Scene | undefined;
  projectData: ProjectData | null;
  onUpdateProjectData: (updates: Partial<ProjectData>) => void;
  onAddObject: (props?: Partial<GameObject>) => void;
  sceneMode?: '2d' | '3d';
  onChangeSceneMode?: (mode: '2d' | '3d') => void;
  onOpenCharacterSkins?: () => void;
  onOpenPoseAnimationEditor?: () => void;
  onOpenGlobalObjects?: () => void;
  globalObjectsCount?: number;
  onOpenPrivacyPolicy?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}

const GAME_ICONS = ['🎮', '👾', '🚀', '🧱', '🤠', '⚔️', '⚽', '🪄', '🏰', '💎', '🍎', '🦖', '👻', '👽', '👑', '🌟', '🐱', '🦊', '🦄', '🍕', '🚗', '✈️', '🏝️', '🌋', '🎯', '🎸', '🎨', '🧩', '🔑', '❤️'];

const Header: React.FC<HeaderProps> = ({
  onSave,
  isPlaying,
  onTogglePlay,
  onExport,
  onViewCode,
  onReturnToStart,
  projectName,
  onUpdateProjectName,
  projectIcon,
  onUpdateProjectIcon,
  activeScene,
  projectData,
  onUpdateProjectData,
  onAddObject,
  sceneMode = '2d',
  onChangeSceneMode,
  onOpenCharacterSkins,
  onOpenPoseAnimationEditor,
  onOpenGlobalObjects,
  globalObjectsCount = 0,
  onOpenPrivacyPolicy,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
}) => {
  const { t, language, setLanguage } = useLanguage();
  const [showIconPicker, setShowIconPicker] = useState(false);

  const languages: { code: Language; label: string }[] = [
    { code: 'es', label: 'ESP' },
    { code: 'en', label: 'ENG' },
    { code: 'pt-BR', label: 'POR' },
    { code: 'fr', label: 'FRA' },
    { code: 'it', label: 'ITA' },
  ];

  return (
    <header className="flex items-center justify-between px-2.5 bg-[#111319] border-b border-white/[0.08] shrink-0 h-11 select-none gap-2 z-30">
      {/* Left: Return, Project Icon & Name, Smart Command Bar */}
      <div className="flex items-center gap-2.5 flex-1 min-w-0">
        <button
          type="button"
          onClick={onReturnToStart}
          title={t('header.return') || 'Volver al inicio'}
          className="p-1.5 hover:bg-white/[0.07] rounded-lg transition-colors text-gray-400 hover:text-white shrink-0 cursor-pointer"
        >
          <ChevronLeft size={17} />
        </button>

        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowIconPicker(!showIconPicker)}
              className="w-7 h-7 bg-[#171a23] border border-white/[0.1] hover:border-indigo-400/60 rounded-lg flex items-center justify-center text-sm transition-transform hover:scale-105 active:scale-95 overflow-hidden p-0 cursor-pointer"
              title="Cambiar icono del proyecto"
            >
              {projectIcon &&
              (projectIcon.startsWith('data:image/') ||
                projectIcon.startsWith('http://') ||
                projectIcon.startsWith('https://')) ? (
                <img src={projectIcon} alt="Project Icon" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                projectIcon || '🎮'
              )}
            </button>

            <AnimatePresence>
              {showIconPicker && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.96 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute top-9 left-0 bg-[#171a23] border border-white/[0.12] rounded-xl shadow-2xl p-2.5 z-[100] w-52 flex flex-col gap-2"
                >
                  <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1">
                    Elegir Icono
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {GAME_ICONS.map((icon) => (
                      <button
                        key={icon}
                        type="button"
                        onClick={() => {
                          onUpdateProjectIcon(icon);
                          setShowIconPicker(false);
                        }}
                        className={`w-8 h-8 rounded-lg text-center text-sm flex items-center justify-center hover:bg-indigo-500/20 transition-colors cursor-pointer ${
                          projectIcon === icon ? 'bg-indigo-600/40 ring-1 ring-indigo-400 text-white' : 'text-gray-300'
                        }`}
                      >
                        {icon}
                      </button>
                    ))}
                  </div>
                  <div className="pt-1.5 border-t border-white/[0.08]">
                    <label className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] cursor-pointer transition-colors font-semibold">
                      <Upload size={12} />
                      <span>Subir Imagen</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = () => {
                              if (typeof reader.result === 'string') {
                                onUpdateProjectIcon(reader.result);
                                setShowIconPicker(false);
                              }
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                      />
                    </label>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex flex-col min-w-0">
            <span className="text-[10px] font-medium text-gray-500 leading-none truncate">
              Return Game Engine · Guardado automático
            </span>
            <input
              type="text"
              value={projectName}
              onChange={(e) => onUpdateProjectName(e.target.value)}
              className="bg-transparent border-none p-0 text-xs font-semibold text-gray-100 focus:outline-none focus:ring-0 w-28 sm:w-36 md:w-44 placeholder-gray-600 truncate"
              placeholder="Nombre del proyecto"
            />
          </div>
        </div>

        <SmartCommandBar
          activeScene={activeScene}
          projectData={projectData}
          onUpdateProjectData={onUpdateProjectData}
          onAddObject={onAddObject}
        />
      </div>

      {/* Center: Mode Switch, Play/Stop & Studio Tools */}
      <div className="flex items-center justify-center gap-1.5 shrink-0">
        {onChangeSceneMode && (
          <div className="hidden sm:flex items-center bg-[#0d0f15] p-0.5 rounded-lg border border-white/[0.08]">
            <button
              type="button"
              onClick={() => onChangeSceneMode('2d')}
              className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase transition-colors cursor-pointer whitespace-nowrap ${
                sceneMode === '2d' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
              }`}
              title="Modo Escena 2D"
            >
              2D
            </button>
            <button
              type="button"
              onClick={() => onChangeSceneMode('3d')}
              className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase transition-colors cursor-pointer whitespace-nowrap ${
                sceneMode === '3d' ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-white'
              }`}
              title="Modo Escena 3D"
            >
              3D
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onTogglePlay}
          className={`flex items-center gap-1.5 px-3.5 h-7 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isPlaying
              ? 'bg-red-600 hover:bg-red-500 text-white'
              : 'bg-emerald-600/90 hover:bg-emerald-500 text-white'
          }`}
          title={isPlaying ? t('header.stop') : t('header.play')}
        >
          {isPlaying ? <Square size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}
          <span>{isPlaying ? 'Detener' : 'Ejecutar'}</span>
        </button>

        <div className="flex bg-[#171a23] rounded-lg overflow-hidden border border-white/[0.08]">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className={`p-1.5 px-2.5 transition-colors flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              canUndo
                ? 'hover:bg-white/[0.06] text-gray-200 hover:text-white cursor-pointer active:scale-95'
                : 'text-gray-600 opacity-40 cursor-not-allowed'
            }`}
            title="Deshacer cambio (Ctrl+Z)"
          >
            <Undo2 size={13} />
            <span className="hidden sm:inline">Deshacer</span>
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            className={`p-1.5 px-2.5 border-l border-white/[0.07] transition-colors flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              canRedo
                ? 'hover:bg-white/[0.06] text-gray-200 hover:text-white cursor-pointer active:scale-95'
                : 'text-gray-600 opacity-40 cursor-not-allowed'
            }`}
            title="Rehacer cambio (Ctrl+Y / Ctrl+Shift+Z)"
          >
            <Redo2 size={13} />
            <span className="hidden sm:inline">Rehacer</span>
          </button>
          <button
            type="button"
            onClick={onViewCode}
            className="p-1.5 px-2.5 border-l border-white/[0.07] hover:bg-white/[0.06] text-gray-400 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Ver Código Exportado"
          >
            <Code size={14} />
          </button>
          {onOpenCharacterSkins && (
            <button
              type="button"
              onClick={onOpenCharacterSkins}
              className="p-1.5 px-2.5 border-l border-white/[0.07] hover:bg-white/[0.06] text-violet-400 hover:text-violet-300 transition-colors flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
              title="Skins y Personajes"
            >
              <Sparkles size={12} />
              <span className="hidden xl:inline">Skins</span>
            </button>
          )}
          {onOpenPoseAnimationEditor && (
            <button
              type="button"
              onClick={onOpenPoseAnimationEditor}
              data-testid="header-pose-editor-btn"
              className="p-1.5 px-2.5 border-l border-white/[0.07] hover:bg-white/[0.06] text-pink-400 hover:text-pink-300 transition-colors flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
              title="Editor de Poses y Formas 3D"
            >
              <Box size={12} />
              <span className="hidden xl:inline">Poses 3D</span>
            </button>
          )}
          {onOpenGlobalObjects && (
            <button
              type="button"
              onClick={onOpenGlobalObjects}
              data-testid="header-globals-btn"
              className="p-1.5 px-2.5 border-l border-white/[0.07] hover:bg-white/[0.06] text-amber-400 hover:text-amber-300 transition-colors flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
              title="Ventana de Objetos Globales"
            >
              <Globe size={12} />
              <span className="hidden xl:inline">Globales</span>
              {globalObjectsCount > 0 && (
                <span className="text-[10px] font-mono tabular-nums text-amber-200">
                  ({globalObjectsCount})
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onSave}
            data-testid="header-save-btn"
            className="p-1.5 px-2.5 border-l border-white/[0.07] hover:bg-indigo-500/20 text-indigo-300 hover:text-white transition-colors flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            title="Guardar Proyecto (Ctrl+S)"
          >
            <Save size={13} />
            <span className="hidden sm:inline">Guardar</span>
          </button>
        </div>
      </div>

      {/* Right: Language & Export */}
      <div className="flex items-center justify-end gap-1.5 shrink-0">
        {onOpenPrivacyPolicy && (
          <button
            type="button"
            onClick={onOpenPrivacyPolicy}
            className="hidden lg:inline-flex p-1.5 text-gray-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
            title="Política de Privacidad"
          >
            <Shield size={14} />
          </button>
        )}

        <div className="flex items-center gap-1 bg-[#171a23] border border-white/[0.08] rounded-lg px-1.5 h-7">
          <Globe size={12} className="text-gray-500" />
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as Language)}
            className="bg-transparent border-none text-[11px] font-semibold text-gray-300 focus:outline-none focus:ring-0 p-0 pr-1 cursor-pointer"
          >
            {languages.map((lang) => (
              <option key={lang.code} value={lang.code} className="bg-[#171a23]">
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onExport}
          className="flex items-center gap-1.5 px-3 h-7 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title={t('header.export')}
        >
          <Download size={13} />
          <span className="hidden sm:inline">Exportar</span>
        </button>
      </div>
    </header>
  );
};

export default Header;
